/* 31-mc-chunks.js  (owner: ADAPTER)  THREE adapter for the voxel world: MC.renderer.
 * Depends on (call time only): MC.CFG, MC.mesher (fillPadded/meshChunk/makePadded), MC.World instance API (peek/getChunk/takeDirty/unload*),
 * MC.atlas.build (only when no atlas texture is handed to init), THREE r128 (global THREE, or MC.env.THREE / init({THREE}) for tests).
 *
 * API
 *   MC.renderer.init({scene, world, atlasTexture?, renderDistance?=6, THREE?, now?, budgetMs?})   builds MC.renderer.group (added to scene)
 *   MC.renderer.update(focusX, focusZ, dt)         per frame: streaming, nearest-first generation + meshing under a time budget, dirty remesh
 *   MC.renderer.syncLoad(radius, focusX, focusZ)   generate + mesh everything within `radius` chunks right now (ignores the budget)
 *   MC.renderer.setRenderDistance(n) / setDaylight(f) / rebuildAll() / reset(world) / stats() / dispose()
 *   MC.renderer.makeAtlasTexture(THREE?)           CanvasTexture of MC.atlas.build().canvas with the contract filter settings (cached per THREE)
 *   Readable: group, solidMaterial, waterMaterial, atlasTexture, renderDistance, world; writable: budgetMs (default 4)
 *
 * Decisions where the contract is silent (all covered by tests):
 *  - Streaming unit of work = generate ONE chunk (world.getChunk) or mesh ONE chunk.  A chunk is meshed only when all 8 neighbours exist, so
 *    the effective data radius is renderDistance+1 and the mesher never sees a missing neighbour (no border re-mesh storms).  update() always
 *    performs at least one unit of work when something is pending, then stops once `budgetMs` (performance.now) is spent.  Generation
 *    counts against the budget too (a chunk costs about as much to generate as to mesh).
 *  - Order: dirty chunks (edits, externally generated chunks) first, nearest to the focus; then the circular ring(renderDistance) nearest-first.
 *  - "Up to date" == chunk.meshVersion === chunk.version (the World's documented protocol); the renderer writes meshVersion.  Dropping a mesh
 *    resets meshVersion to -1 so re-entering the ring re-meshes it.
 *  - Meshes are kept while dx^2+dz^2 <= (R+1)^2 and disposed (geometry.dispose, group.remove) beyond that.  World data is unloaded with
 *    world.unloadOutside / world.unload beyond (R+3)^2; World keeps edits.  Both happen only when the focus CHUNK changes.
 *  - Water uses side:DoubleSide (the mesher emits no bottom faces, so the surface must be visible from below); contract text omitted `side`.
 *  - rebuildAll() marks every mesh stale and re-meshes progressively (old meshes stay until replaced, so the world never flashes empty).
 *  - Empty chunks (all air / fully hidden) get an entry but no Mesh objects.  stats().drawCalls = number of chunk Mesh objects (upper bound
 *    before frustum culling).
 *  - setDaylight multiplies material.color: lerp((0.22,0.26,0.42) night -> (1,1,1) day); skipped when the value did not change.
 */
(function () {
  'use strict';

  const NIGHT_R = 0.22, NIGHT_G = 0.26, NIGHT_B = 0.42;
  const MIN_RD = 2, MAX_RD = 16;

  const S = {
    inited: false, T: null, scene: null, world: null, group: null, solidMat: null, waterMat: null, tex: null, ownTex: false,
    R: 6, fcx: 0x7fffffff, fcz: 0x7fffffff, meshes: new Map(), dirtyQ: [], tmp: [], padded: null, peekFn: null,
    needScan: true, scanIdx: 0, day: NaN, tris: 0, nMeshes: 0, lastBuildMs: 0, now: null, ringCache: Object.create(null), texCache: null
  };

  // ---- helpers ------------------------------------------------------------------------------------------------------------------
  function resolveTHREE(explicit) {
    if (explicit) return explicit;
    if (MC.env && MC.env.THREE) return MC.env.THREE;
    if (typeof THREE !== 'undefined') return THREE;
    throw new Error('MC.renderer: THREE is not available');
  }

  function defaultNow() {
    return (typeof performance !== 'undefined' && performance && performance.now) ? performance.now() : Date.now();
  }

  function applyAtlasSettings(tex, T) {
    tex.magFilter = T.NearestFilter;
    tex.minFilter = T.NearestMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 1;
    tex.needsUpdate = true;
    return tex;
  }

  function makeAtlasTexture(Tx) {
    const T = resolveTHREE(Tx);
    if (S.texCache && S.texCache.T === T) return S.texCache.tex;
    const tex = applyAtlasSettings(new T.CanvasTexture(MC.atlas.build().canvas), T);
    S.texCache = { T: T, tex: tex };
    return tex;
  }

  /** circular chunk offsets within radius r, nearest first (ties by dz then dx, same order as MC.World.ring) */
  function getRing(r) {
    let ring = S.ringCache[r];
    if (ring) return ring;
    const list = [], R = Math.floor(r);
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const d = dx * dx + dz * dz;
      if (d <= r * r) list.push([dx, dz, d]);
    }
    list.sort(function (a, b) { return (a[2] - b[2]) || (a[1] - b[1]) || (a[0] - b[0]); });
    const n = list.length, dxs = new Int16Array(n), dzs = new Int16Array(n);
    for (let i = 0; i < n; i++) { dxs[i] = list[i][0]; dzs[i] = list[i][1]; }
    ring = S.ringCache[r] = { n: n, dx: dxs, dz: dzs };
    return ring;
  }

  const stale = function (c) { return c.meshVersion !== c.version; };

  // ---- meshes ----------------------------------------------------------------------------------------------------------------------
  function makeGeometry(m) {
    const T = S.T, g = new T.BufferGeometry(), pos = m.position;
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.BufferAttribute(m.uv, 2));
    g.setAttribute('color', new T.BufferAttribute(m.color, 3));
    // Uint16Array or Uint32Array exactly as the mesher produced it; setIndex(BufferAttribute) keeps the type (an Array would be re-typed)
    g.setIndex(new T.BufferAttribute(m.index, 1));
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0, n = pos.length; i < n; i += 3) {
      const x = pos[i], y = pos[i + 1], z = pos[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    g.boundingBox = new T.Box3(new T.Vector3(x0, y0, z0), new T.Vector3(x1, y1, z1));
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
    const hx = x1 - cx, hy = y1 - cy, hz = z1 - cz;
    g.boundingSphere = new T.Sphere(new T.Vector3(cx, cy, cz), Math.sqrt(hx * hx + hy * hy + hz * hz));
    return g;
  }

  function removeMesh(e, kind) {
    const mesh = e[kind];
    if (!mesh) return;
    S.group.remove(mesh);
    mesh.geometry.dispose();
    e[kind] = null;
    S.nMeshes--;
    S.tris -= (kind === 'solid' ? e.ts : e.tw);
    if (kind === 'solid') e.ts = 0; else e.tw = 0;
  }

  function applyGeometry(e, kind, g) {
    const T = S.T, mesh = e[kind];
    if (!g || !g.indexCount || !g.vertexCount) { removeMesh(e, kind); return; }
    const geo = makeGeometry(g), tris = (g.indexCount / 3) | 0;
    if (mesh) {
      const old = mesh.geometry;
      mesh.geometry = geo;
      old.dispose();
      S.tris += tris - (kind === 'solid' ? e.ts : e.tw);
    } else {
      const mm = new T.Mesh(geo, kind === 'solid' ? S.solidMat : S.waterMat);
      mm.position.set(e.cx * 16, 0, e.cz * 16);
      mm.matrixAutoUpdate = false;
      mm.updateMatrix();
      mm.frustumCulled = true;
      mm.castShadow = false;
      mm.receiveShadow = false;
      mm.name = 'mc-chunk';
      mm.userData.mcChunk = { cx: e.cx, cz: e.cz };
      mm.userData.mcLayer = kind;
      S.group.add(mm);
      e[kind] = mm;
      S.nMeshes++;
      S.tris += tris;
    }
    if (kind === 'solid') e.ts = tris; else e.tw = tris;
  }

  function dropEntry(e) {
    removeMesh(e, 'solid');
    removeMesh(e, 'water');
    if (e.chunk && e.chunk.meshVersion === e.version) e.chunk.meshVersion = -1;
    S.meshes.delete(e.key);
  }

  function buildChunk(c) {
    const world = S.world, mesher = MC.mesher, t0 = S.now();
    const key = c.cx + ',' + c.cz;
    let e = S.meshes.get(key);
    if (!e) {
      e = { key: key, cx: c.cx, cz: c.cz, chunk: c, version: -1, solid: null, water: null, ts: 0, tw: 0 };
      S.meshes.set(key, e);
    }
    e.chunk = c;
    try {
      let padded = null;
      if (world.fillPaddedFor) padded = world.fillPaddedFor(c.cx, c.cz, S.padded);
      else padded = mesher.fillPadded(S.padded, S.peekFn, c.cx, c.cz);
      const m = mesher.meshChunk(padded || S.padded);
      applyGeometry(e, 'solid', m.solid);
      applyGeometry(e, 'water', m.water);
    } catch (err) {
      MC.reportError('renderer:mesh ' + key, err); // mark as done: a throwing chunk must not be retried every frame
    }
    e.version = c.version;
    c.meshVersion = c.version;
    S.lastBuildMs = S.now() - t0;
  }

  // ---- streaming ---------------------------------------------------------------------------------------------------------------
  /** 0 = nothing to do, 1 = generated a chunk (call again), 2 = meshed it */
  function workOn(cx, cz) {
    const world = S.world;
    const c = world.peek(cx, cz);
    if (c && !stale(c)) return 0;
    if (!c) return world.getChunk(cx, cz) ? 1 : 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if ((dx || dz) && !world.peek(cx + dx, cz + dz)) return world.getChunk(cx + dx, cz + dz) ? 1 : 0;
    }
    buildChunk(c);
    return 2;
  }

  /** performs one unit of work; false when nothing is pending */
  function step() {
    const q = S.dirtyQ;
    while (q.length) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < q.length; i++) {
        const dx = q[i].cx - S.fcx, dz = q[i].cz - S.fcz, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
      const c = q[bi];
      const r = workOn(c.cx, c.cz);
      if (r !== 1) { q[bi] = q[q.length - 1]; q.pop(); }
      if (r !== 0) return true;
    }
    if (!S.needScan) return false;
    const ring = getRing(S.R);
    while (S.scanIdx < ring.n) {
      const r = workOn(S.fcx + ring.dx[S.scanIdx], S.fcz + ring.dz[S.scanIdx]);
      if (r !== 1) S.scanIdx++;
      if (r !== 0) return true;
    }
    S.needScan = false;
    return false;
  }

  function onFocusChange(cx, cz) {
    const world = S.world, R = S.R;
    S.fcx = cx; S.fcz = cz;
    if (world.focus && typeof world.focus === 'object') { world.focus.cx = cx; world.focus.cz = cz; } else world.focus = { cx: cx, cz: cz };
    // dispose meshes that left renderDistance+1
    const keep = (R + 1) * (R + 1), tmp = S.tmp;
    tmp.length = 0;
    S.meshes.forEach(function (e) {
      const dx = e.cx - cx, dz = e.cz - cz;
      if (dx * dx + dz * dz > keep) tmp.push(e);
    });
    for (let i = 0; i < tmp.length; i++) dropEntry(tmp[i]);
    tmp.length = 0;
    // unload world data beyond renderDistance+3 (the World keeps the edits)
    const far = (R + 3) * (R + 3);
    if (world.unloadOutside) world.unloadOutside(cx, cz, R + 3);
    else if (world.chunks && world.unload) {
      world.chunks.forEach(function (c) {
        const dx = c.cx - cx, dz = c.cz - cz;
        if (dx * dx + dz * dz > far) tmp.push(c);
      });
      for (let i = 0; i < tmp.length; i++) world.unload(tmp[i].cx, tmp[i].cz);
      tmp.length = 0;
    }
    // drop queued dirty chunks that are gone
    const q = S.dirtyQ;
    for (let i = q.length - 1; i >= 0; i--) {
      const dx = q[i].cx - cx, dz = q[i].cz - cz;
      if (dx * dx + dz * dz > keep) { q[i] = q[q.length - 1]; q.pop(); }
    }
    S.needScan = true;
    S.scanIdx = 0;
  }

  function drainDirty() {
    const world = S.world;
    const dc = world.dirtyCount;
    if (dc !== undefined && !dc) return;
    if (!world.takeDirty) return;
    // only chunks inside the ring, or ones that already have a mesh (an edit), are worth work: chunks in the retention band that were
    // merely dirtied by a neighbour's generation must not cascade further generation
    const list = world.takeDirty(Infinity), inner = S.R * S.R, q = S.dirtyQ;
    for (let i = 0; i < list.length; i++) {
      const c = list[i], dx = c.cx - S.fcx, dz = c.cz - S.fcz;
      if (stale(c) && (dx * dx + dz * dz <= inner || S.meshes.has(c.cx + ',' + c.cz))) q.push(c);
    }
  }

  // ---- public ------------------------------------------------------------------------------------------------------------------------
  function disposeEntries() {
    const all = [];
    S.meshes.forEach(function (e) { all.push(e); });
    for (let i = 0; i < all.length; i++) dropEntry(all[i]);
    S.dirtyQ.length = 0;
    S.tris = 0; S.nMeshes = 0;
  }

  const renderer = MC.renderer = {
    group: null, solidMaterial: null, waterMaterial: null, atlasTexture: null, world: null, renderDistance: 6, budgetMs: 4,
    makeAtlasTexture: makeAtlasTexture,

    init: function (opts) {
      opts = opts || {};
      if (S.inited) renderer.dispose();
      const T = S.T = resolveTHREE(opts.THREE);
      S.scene = opts.scene || null;
      S.world = opts.world;
      if (!S.world) throw new Error('MC.renderer.init: world is required');
      S.now = typeof opts.now === 'function' ? opts.now : defaultNow;
      if (opts.budgetMs != null) renderer.budgetMs = +opts.budgetMs;
      S.R = Math.max(MIN_RD, Math.min(MAX_RD, Math.round(opts.renderDistance == null ? (MC.CFG.RENDER_RADIUS || 6) : opts.renderDistance)));
      if (opts.atlasTexture) { S.tex = applyAtlasSettings(opts.atlasTexture, T); S.ownTex = false; }
      else { S.tex = makeAtlasTexture(T); S.ownTex = true; }
      S.solidMat = new T.MeshBasicMaterial({ map: S.tex, vertexColors: true, alphaTest: 0.5, side: T.FrontSide, fog: true });
      S.waterMat = new T.MeshBasicMaterial({ map: S.tex, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false, side: T.DoubleSide, fog: true });
      S.group = new T.Group();
      S.group.name = 'mc-world';
      if (S.scene) S.scene.add(S.group);
      S.padded = MC.mesher.makePadded ? MC.mesher.makePadded() : null;
      S.peekFn = function (x, z) { return S.world.peek(x, z); };
      S.fcx = S.fcz = 0x7fffffff; S.needScan = true; S.scanIdx = 0; S.day = NaN; S.lastBuildMs = 0;
      S.tris = 0; S.nMeshes = 0; S.dirtyQ.length = 0; S.meshes.clear();
      S.inited = true;
      renderer.group = S.group; renderer.solidMaterial = S.solidMat; renderer.waterMaterial = S.waterMat;
      renderer.atlasTexture = S.tex; renderer.world = S.world; renderer.renderDistance = S.R;
      renderer.setDaylight(1);
      return renderer;
    },

    update: function (focusX, focusZ, dt) {
      if (!S.inited) return;
      const cx = (Math.floor(+focusX || 0)) >> 4, cz = (Math.floor(+focusZ || 0)) >> 4;
      if (cx !== S.fcx || cz !== S.fcz) onFocusChange(cx, cz);
      drainDirty();
      if (!S.dirtyQ.length && !S.needScan) return;
      const t0 = S.now(), budget = renderer.budgetMs;
      let did = 0;
      while (step()) {
        did++;
        if (S.now() - t0 >= budget) break;
      }
      return did;
    },

    syncLoad: function (radius, focusX, focusZ) {
      if (!S.inited) return;
      const world = S.world, cx = (Math.floor(+focusX || 0)) >> 4, cz = (Math.floor(+focusZ || 0)) >> 4;
      if (cx !== S.fcx || cz !== S.fcz) onFocusChange(cx, cz);
      radius = Math.max(1, radius == null ? S.R : radius);
      const ring = getRing(radius);
      for (let i = 0; i < ring.n; i++) {
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
          const x = cx + ring.dx[i] + dx, z = cz + ring.dz[i] + dz;
          if (!world.peek(x, z)) world.getChunk(x, z);
        }
      }
      for (let i = 0; i < ring.n; i++) {
        const c = world.peek(cx + ring.dx[i], cz + ring.dz[i]);
        if (c && stale(c)) buildChunk(c);
      }
    },

    setRenderDistance: function (n) {
      n = +n;
      if (n !== n) return;
      n = Math.max(MIN_RD, Math.min(MAX_RD, Math.round(n)));
      if (n === S.R) return;
      S.R = n; renderer.renderDistance = n;
      S.fcx = S.fcz = 0x7fffffff; // next update() re-runs the focus bookkeeping (unload, rescan)
      S.needScan = true; S.scanIdx = 0;
    },

    setDaylight: function (f) {
      if (!S.inited) return;
      f = +f; f = f < 0 ? 0 : (f > 1 ? 1 : (f === f ? f : 1));
      if (f === S.day) return;
      S.day = f;
      const r = NIGHT_R + (1 - NIGHT_R) * f, g = NIGHT_G + (1 - NIGHT_G) * f, b = NIGHT_B + (1 - NIGHT_B) * f;
      S.solidMat.color.setRGB(r, g, b);
      S.waterMat.color.setRGB(r, g, b);
    },

    rebuildAll: function () {
      if (!S.inited) return;
      S.meshes.forEach(function (e) { if (e.chunk) e.chunk.meshVersion = -1; });
      if (S.world.chunks) S.world.chunks.forEach(function (c) { c.meshVersion = -1; });
      S.needScan = true; S.scanIdx = 0;
    },

    reset: function (world) {
      if (!S.inited) return;
      disposeEntries();
      if (world) { S.world = world; renderer.world = world; }
      S.fcx = S.fcz = 0x7fffffff; S.needScan = true; S.scanIdx = 0;
    },

    stats: function () {
      let pending = 0;
      if (S.inited) {
        const ring = getRing(S.R), world = S.world;
        if (S.fcx === 0x7fffffff) pending = ring.n; // before the first update() the focus is unknown
        else {
          for (let i = 0; i < ring.n; i++) {
            const c = world.peek(S.fcx + ring.dx[i], S.fcz + ring.dz[i]);
            if (!c || stale(c)) pending++;
          }
        }
      }
      let meshed = 0;
      S.meshes.forEach(function (e) { if (e.chunk && !stale(e.chunk)) meshed++; });
      return { meshedChunks: meshed, pendingChunks: pending, triangles: S.tris, drawCalls: S.nMeshes, lastBuildMs: S.lastBuildMs };
    },

    dispose: function () {
      if (!S.inited) return;
      disposeEntries();
      if (S.scene && S.group) S.scene.remove(S.group);
      S.solidMat.dispose(); S.waterMat.dispose();
      if (S.ownTex && S.tex) { S.tex.dispose(); S.texCache = null; }
      S.inited = false;
      renderer.group = null; renderer.solidMaterial = null; renderer.waterMaterial = null; renderer.atlasTexture = null;
    }
  };
})();
