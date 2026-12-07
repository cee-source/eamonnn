// Tests for 31-mc-chunks.js (MC.renderer) and for test/spy-three.mjs itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';
import { makeSpyTHREE } from './spy-three.mjs';
import { GENCFG } from './fixtures/engine-setup.mjs';

// ------------------------------------------------------------------------------------------------------------------ spy self-checks
test('spy-three: mirrors r128 shapes and rejects non-r128 names', () => {
  const T = makeSpyTHREE();
  assert.throws(() => T.Geometry, /does not exist in three r128/);
  assert.throws(() => T.Math, /does not exist in three r128/);
  assert.throws(() => T.NearestMipmapLinearFilters, /does not exist/);         // a typo is a classic silent bug (undefined in real three.js)
  assert.throws(() => T.SphereGeometry, /exists in r128 but is not implemented/);
  assert.equal(T.NearestFilter, 1003);
  assert.equal(T.NearestMipmapLinearFilter, 1005);
  assert.equal(T.DoubleSide, 2);
  const g = new T.BufferGeometry();
  assert.equal(g.addAttribute, undefined, 'addAttribute was removed before r128');
  assert.equal(typeof g.setAttribute, 'function');
  assert.throws(() => g.setAttribute('position', new Float32Array(3), 3), /needs a BufferAttribute/);
  assert.throws(() => new T.BufferAttribute([1, 2, 3], 1), /Typed Array/);
  const a = new T.BufferAttribute(new Uint32Array(12), 3);
  assert.equal(a.count, 4);
  g.setAttribute('position', a);
  g.setIndex(new T.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  assert.equal(g.index.array.constructor.name, 'Uint32Array');
  g.setIndex([0, 1, 70000]);
  assert.equal(g.index.array.constructor.name, 'Uint32Array', 'array index over 65535 becomes Uint32');
  const m = new T.MeshBasicMaterial({ vertexColors: true, alphaTest: 0.5, color: 0x102030 });
  assert.equal(m.vertexColors, true);
  assert.ok(Math.abs(m.color.r - 0x10 / 255) < 1e-9);
  assert.throws(() => new T.MeshBasicMaterial({ vertexColors: 2 }), /boolean/);
  assert.throws(() => new T.MeshBasicMaterial({ nonsense: 1 }), /not a property/);
  assert.throws(() => new T.MeshBasicMaterial({ map: undefined }), /undefined/);
  const mesh = new T.Mesh(g, m);
  assert.throws(() => { mesh.visble = false; }, /no such property/);
  assert.throws(() => { m.colour = 1; }, /no such property/);
  const tex = new T.CanvasTexture({});
  assert.throws(() => { tex.colorSpace = 'srgb'; }, /no such property/, 'colorSpace is newer than r128');
  assert.equal(tex.version, 1, 'CanvasTexture sets needsUpdate in its constructor');
  assert.equal(tex.flipY, true);
  const grp = new T.Group();
  grp.add(mesh);
  assert.equal(mesh.parent, grp);
  assert.throws(() => grp.add({}), /not an instance/);
  grp.remove(mesh);
  assert.equal(mesh.parent, null);
  assert.equal(new T.BoxGeometry(1, 1, 1).index.count, 36);
  assert.equal(new T.EdgesGeometry(new T.BoxGeometry(1, 1, 1)).attributes.position.count, 24);
  const plane = new T.PlaneGeometry(600, 600);
  assert.equal(plane.attributes.position.count, 4);
  assert.equal(new T.InstancedMesh(plane, m, 5).instanceMatrix.count, 5);
  // logs
  T.reset();
  const mm = new T.Mesh(new T.BufferGeometry(), new T.MeshBasicMaterial());
  mm.matrixAutoUpdate = false;
  assert.equal(T.count('new', 'Mesh'), 1);
  assert.equal(T.callsOf('set', 'Mesh').some((c) => c.prop === 'matrixAutoUpdate' && c.value === false), true);
  mm.geometry.dispose();
  assert.equal(T.count('call', 'BufferGeometry', 'dispose'), 1);
});

test('spy-three: matrices compose and decompose', () => {
  const T = makeSpyTHREE();
  const o = new T.Object3D();
  o.position.set(16, 0, -32);
  o.updateMatrix();
  const e = o.matrix.elements;
  assert.deepEqual([e[12], e[13], e[14]], [16, 0, -32]);
  const parent = new T.Group(); parent.position.set(1, 2, 3); parent.add(o);
  parent.updateMatrixWorld(true);
  const wp = o.getWorldPosition(new T.Vector3());
  assert.deepEqual([wp.x, wp.y, wp.z], [17, 2, -29]);
});

// ------------------------------------------------------------------------------------------------------------------ fake world / mesher
const CH_FILES = ['00-mc-core.js', '31-mc-chunks.js'];

function ringList(r) {
  const l = [];
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r) l.push([dx, dz, dx * dx + dz * dz]);
  l.sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
  return l;
}

class FakeWorld {
  constructor(clock, genCost) {
    this.chunks = new Map(); this._dirty = new Map(); this.focus = null; this.clock = clock; this.genCost = genCost;
    this.genLog = []; this.unloadLog = []; this.takeDirtyCalls = 0;
  }
  get dirtyCount() { return this._dirty.size; }
  peek(cx, cz) { return this.chunks.get(cx + ',' + cz) || null; }
  _mark(c) { c.version++; if (!c.dirty) { c.dirty = true; this._dirty.set(c.cx + ',' + c.cz, c); } }
  getChunk(cx, cz) {
    let c = this.peek(cx, cz);
    if (c) return c;
    this.clock.t += this.genCost;
    this.genLog.push([cx, cz]);
    c = { cx, cz, blocks: null, heights: null, version: 0, meshVersion: -1, dirty: false };
    this.chunks.set(cx + ',' + cz, c);
    this._mark(c);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const n = (dx || dz) && this.peek(cx + dx, cz + dz); if (n) this._mark(n); }
    return c;
  }
  touch(cx, cz) { this._mark(this.peek(cx, cz)); }
  takeDirty(max) {
    this.takeDirtyCalls++;
    const f = this.focus || { cx: 0, cz: 0 };
    const list = Array.from(this._dirty.values()).sort((a, b) => ((a.cx - f.cx) ** 2 + (a.cz - f.cz) ** 2) - ((b.cx - f.cx) ** 2 + (b.cz - f.cz) ** 2));
    const out = list.slice(0, max);
    for (const c of out) { c.dirty = false; this._dirty.delete(c.cx + ',' + c.cz); }
    return out;
  }
  unload(cx, cz) { this.unloadLog.push([cx, cz]); this._dirty.delete(cx + ',' + cz); return this.chunks.delete(cx + ',' + cz); }
}

function quad(cx, cz, big) {
  const z = 2 + (((cx % 4) + 4) % 4);
  if (big) {
    const n = 70000;
    const position = new Float32Array(n * 3), uv = new Float32Array(n * 2), color = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { position[i * 3] = i % 16; position[i * 3 + 1] = (i % 97) * 0.5 - 3.3; position[i * 3 + 2] = (i >> 4) % 16; color[i * 3] = 1; }
    const index = new Uint32Array(n);
    for (let i = 0; i < n; i++) index[i] = i;
    return { position, uv, color, index, vertexCount: n, indexCount: n };
  }
  return {
    position: new Float32Array([1, 1, z, 5, 1, z, 5, 3, z, 1, 3, z]),
    uv: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    color: new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]),
    index: new Uint16Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, indexCount: 6
  };
}
const EMPTY = () => ({ position: new Float32Array(0), uv: new Float32Array(0), color: new Float32Array(0), index: new Uint16Array(0), vertexCount: 0, indexCount: 0 });

function makeFakeMesher(clock, cost, cfg) {
  const log = [], missing = [];
  let cur = null;
  return {
    log, missing,
    makePadded: () => ({ blocks: null }),
    fillPadded(p, peek, cx, cz) {
      cur = [cx, cz];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (!peek(cx + dx, cz + dz)) missing.push([cx, cz, dx, dz]);
      return p;
    },
    meshChunk() {
      clock.t += cost; log.push(cur);
      const c = cfg || {};
      return { solid: c.empty ? EMPTY() : quad(cur[0], cur[1], c.big), water: c.water ? quad(cur[0], cur[1], false) : EMPTY() };
    }
  };
}

function boot(o) {
  o = Object.assign({ R: 3, gen: 1, mesh: 1, budget: 4 }, o || {});
  const THREE = makeSpyTHREE();
  const MC = loadMC(CH_FILES, { THREE });
  const clock = { t: 0 };
  const world = new FakeWorld(clock, o.gen);
  const mesher = makeFakeMesher(clock, o.mesh, o.mesherCfg);
  MC.mesher = mesher;
  const scene = new THREE.Scene();
  const atlas = new THREE.CanvasTexture({});
  MC.renderer.init({ scene, world, atlasTexture: atlas, renderDistance: o.R, now: () => clock.t, budgetMs: o.budget, THREE });
  return { MC, THREE, world, mesher, clock, scene, atlas, R: MC.renderer };
}

function settle(b, fx, fz, max = 500) {
  for (let i = 0; i < max; i++) {
    const did = b.R.update(fx, fz, 0.016);
    if (!did && b.R.stats().pendingChunks === 0) return i;
  }
  throw new Error('did not settle');
}
const meshesOf = (b) => b.R.group.children.slice();
const chunkOf = (m) => m.userData.mcChunk;

// ------------------------------------------------------------------------------------------------------------------ init / materials
test('init: group, materials and atlas texture settings', () => {
  const b = boot();
  const { THREE, R, scene, atlas } = b;
  assert.equal(R.group.name, 'mc-world');
  assert.equal(scene.children.includes(R.group), true);
  assert.equal(atlas.magFilter, THREE.NearestFilter);
  assert.equal(atlas.minFilter, THREE.NearestMipmapLinearFilter);
  assert.equal(atlas.generateMipmaps, true);
  assert.equal(atlas.anisotropy, 1);
  assert.equal(atlas.flipY, true);
  const s = R.solidMaterial, w = R.waterMaterial;
  assert.equal(s.map, atlas); assert.equal(w.map, atlas);
  assert.equal(s.vertexColors, true); assert.equal(s.alphaTest, 0.5); assert.equal(s.side, THREE.FrontSide); assert.equal(s.fog, true);
  assert.equal(s.transparent, false); assert.equal(s.depthWrite, true);
  assert.equal(w.vertexColors, true); assert.equal(w.transparent, true); assert.equal(w.opacity, 0.75);
  assert.equal(w.depthWrite, false); assert.equal(w.fog, true); assert.equal(w.side, THREE.DoubleSide);
  assert.equal(R.renderDistance, 3);
});

test('makeAtlasTexture wraps MC.atlas.build().canvas with the contract filters and caches', () => {
  const THREE = makeSpyTHREE();
  const MC = loadMC(CH_FILES, { THREE });
  const canvas = { tag: 'atlas-canvas' };
  MC.atlas = { build: () => ({ canvas, tilesPerRow: 16 }) };
  const t = MC.renderer.makeAtlasTexture();
  assert.equal(t.image, canvas);
  assert.equal(t.magFilter, THREE.NearestFilter);
  assert.equal(t.minFilter, THREE.NearestMipmapLinearFilter);
  assert.equal(t.generateMipmaps, true);
  assert.equal(t.anisotropy, 1);
  assert.equal(THREE.count('new', 'CanvasTexture'), 1);
  assert.equal(MC.renderer.makeAtlasTexture(), t);
  assert.equal(THREE.count('new', 'CanvasTexture'), 1);
});

test('init without an explicit atlas texture builds one from MC.atlas', () => {
  const THREE = makeSpyTHREE();
  const MC = loadMC(CH_FILES, { THREE });
  MC.atlas = { build: () => ({ canvas: {} }) };
  MC.mesher = makeFakeMesher({ t: 0 }, 0);
  MC.renderer.init({ scene: new THREE.Scene(), world: new FakeWorld({ t: 0 }, 0) });
  assert.ok(MC.renderer.atlasTexture.isCanvasTexture);
  assert.equal(MC.renderer.solidMaterial.map, MC.renderer.atlasTexture);
  assert.equal(MC.renderer.renderDistance, 6);
});

// ------------------------------------------------------------------------------------------------------------------ syncLoad
test('syncLoad generates the 3x3 dilation of the ring and meshes the ring, ignoring the budget', () => {
  const b = boot({ R: 3, budget: 0.001, gen: 5, mesh: 5 });
  b.R.syncLoad(2, 8, 8);
  const ring = ringList(2);
  assert.equal(meshesOf(b).length, ring.length);
  const want = new Set();
  for (const [dx, dz] of ring) for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) want.add(`${dx + a},${dz + c}`);
  assert.equal(b.world.chunks.size, want.size);
  for (const k of want) assert.ok(b.world.chunks.has(k), 'generated ' + k);
  assert.equal(b.mesher.log.length, ring.length, 'every ring chunk meshed exactly once');
  assert.equal(b.mesher.missing.length, 0, 'the mesher never saw a missing neighbour');
  const st = b.R.stats();
  assert.equal(st.meshedChunks, ring.length);
  assert.equal(st.triangles, ring.length * 2);
  assert.equal(st.drawCalls, ring.length);
});

test('syncLoad with a larger radius than renderDistance works and later update() does not redo it', () => {
  const b = boot({ R: 2 });
  b.R.syncLoad(3, 0, 0);
  const n = b.mesher.log.length;
  assert.equal(n, ringList(3).length);
  settle(b, 0, 0);
  assert.equal(b.mesher.log.length, n, 'nothing re-meshed');
});

// ------------------------------------------------------------------------------------------------------------------ streaming
test('streaming meshes nearest-first, once per chunk, never against missing neighbours', () => {
  const b = boot({ R: 4, budget: 1e9 });
  b.R.update(8, 8, 0.016); // unlimited budget: one call does everything
  const ring = ringList(4);
  assert.equal(b.mesher.log.length, ring.length, 'no storm of re-meshes');
  assert.equal(b.mesher.missing.length, 0);
  const d = b.mesher.log.map(([x, z]) => x * x + z * z);
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1], 'meshing order is nearest-first at ' + i);
  assert.deepEqual(b.mesher.log[0], [0, 0]);
  assert.equal(b.R.stats().pendingChunks, 0);
  // generation radius is renderDistance + 1 (3x3 of the ring), nothing farther
  let far = 0;
  for (const c of b.world.chunks.values()) far = Math.max(far, Math.hypot(c.cx, c.cz));
  assert.ok(far <= 4 + Math.SQRT2 + 1e-9);
});

test('per-frame budget: units of work stop once the budget is spent, but at least one unit runs', () => {
  const b = boot({ R: 3, gen: 1.5, mesh: 1.5, budget: 4 });
  let units = b.R.update(8, 8, 0.016);
  assert.equal(units, 3, '1.5 + 1.5 + 1.5 >= 4 -> three units');
  assert.ok(b.R.stats().pendingChunks > 0);
  const total0 = b.clock.t;
  assert.equal(total0, 4.5);

  const slow = boot({ R: 3, gen: 10, mesh: 10, budget: 4 });
  for (let i = 0; i < 5; i++) assert.equal(slow.R.update(8, 8, 0.016), 1, 'exactly one unit when a unit exceeds the budget');
  // first unit generates the focus chunk, the following ones its neighbours (the mesher needs all 8)
  assert.equal(slow.world.chunks.size, 5);
  assert.equal(slow.mesher.log.length, 0);

  const fast = boot({ R: 3, gen: 0.01, mesh: 0.01, budget: 4 });
  fast.R.update(8, 8, 0.016);
  assert.equal(fast.R.stats().pendingChunks, 0, 'cheap work finishes inside one frame');
  assert.equal(fast.R.update(8, 8, 0.016), undefined, 'idle update does nothing');
});

test('pendingChunks counts down to zero and lastBuildMs is measured', () => {
  const b = boot({ R: 3, gen: 1, mesh: 2, budget: 4 });
  const first = b.R.stats().pendingChunks;
  assert.equal(first, ringList(3).length, 'before the first update everything is pending');
  let prev = Infinity;
  for (let i = 0; i < 200; i++) {
    b.R.update(8, 8, 0.016);
    const p = b.R.stats().pendingChunks;
    assert.ok(p <= prev); prev = p;
    if (!p) break;
  }
  assert.equal(prev, 0);
  assert.equal(b.R.stats().lastBuildMs, 2);
});

test('focus is world-space: moving the focus streams the new area', () => {
  const b = boot({ R: 2, budget: 1e9 });
  b.R.update(8, 8, 0.016);
  b.R.update(-1000 + 8, 500 + 8, 0.016);
  const cs = meshesOf(b).map(chunkOf);
  assert.ok(cs.some((c) => c.cx === -62 && c.cz === 31), 'centre chunk of the far focus is meshed');
  assert.equal(b.world.focus.cx, -62);
  assert.equal(b.world.focus.cz, 31);
});

// ------------------------------------------------------------------------------------------------------------------ meshes
test('chunk meshes: name, userData, transform flags, positions, shadows off', () => {
  const b = boot({ R: 2, budget: 1e9, mesherCfg: { water: true } });
  b.R.update(3 * 16 + 5, -2 * 16 + 5, 0.016); // focus chunk (3,-2)
  const meshes = meshesOf(b);
  assert.equal(meshes.length, ringList(2).length * 2, 'solid + water per chunk');
  for (const m of meshes) {
    const { cx, cz } = chunkOf(m);
    assert.equal(m.name, 'mc-chunk');
    assert.equal(m.matrixAutoUpdate, false);
    assert.equal(m.frustumCulled, true);
    assert.equal(m.castShadow, false); assert.equal(m.receiveShadow, false);
    const e = m.matrix.elements;
    assert.deepEqual([e[12], e[13], e[14]], [cx * 16, 0, cz * 16]);
    assert.equal(m.material, m.userData.mcLayer === 'water' ? b.R.waterMaterial : b.R.solidMaterial);
  }
  assert.equal(meshes.filter((m) => m.userData.mcLayer === 'water').length, ringList(2).length);
  const calls = b.THREE.callsOf('call', 'Mesh', 'updateMatrix');
  assert.ok(calls.length >= meshes.length, 'updateMatrix() called once the position is set');
});

test('geometry layout: attributes, item sizes, Uint16 index by default and Uint32 above 65535 vertices', () => {
  const b = boot({ R: 2, budget: 1e9 });
  b.R.update(8, 8, 0.016);
  const m = meshesOf(b)[0], g = m.geometry;
  assert.deepEqual(Object.keys(g.attributes).sort(), ['color', 'position', 'uv']);
  assert.equal(g.attributes.position.itemSize, 3);
  assert.equal(g.attributes.uv.itemSize, 2);
  assert.equal(g.attributes.color.itemSize, 3);
  assert.equal(g.attributes.position.count, 4);
  assert.equal(g.index.itemSize, 1);
  assert.equal(g.index.array.constructor.name, 'Uint16Array');
  assert.equal(g.index.count, 6);
  assert.ok(b.THREE.count('new', 'BufferAttribute') >= 4);

  const big = boot({ R: 2, budget: 1e9, mesherCfg: { big: true } });
  big.R.update(8, 8, 0.016);
  const gb = meshesOf(big)[0].geometry;
  assert.equal(gb.index.array.constructor.name, 'Uint32Array');
  assert.equal(gb.index.count, 70000);
  assert.equal(gb.attributes.position.count, 70000);
  assert.equal(big.R.stats().triangles, ringList(2).length * Math.floor(70000 / 3));
});

test('bounding box and sphere come from the position array and are exact', () => {
  const b = boot({ R: 1, budget: 1e9 });
  b.R.update(8, 8, 0.016);
  for (const m of meshesOf(b)) {
    const g = m.geometry, p = g.attributes.position.array;
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[i + a]); hi[a] = Math.max(hi[a], p[i + a]); }
    assert.deepEqual([g.boundingBox.min.x, g.boundingBox.min.y, g.boundingBox.min.z], lo);
    assert.deepEqual([g.boundingBox.max.x, g.boundingBox.max.y, g.boundingBox.max.z], hi);
    const c = g.boundingSphere.center;
    assert.deepEqual([c.x, c.y, c.z], [0, 1, 2].map((a) => (lo[a] + hi[a]) / 2));
    for (let i = 0; i < p.length; i += 3) {
      const d = Math.hypot(p[i] - c.x, p[i + 1] - c.y, p[i + 2] - c.z);
      assert.ok(d <= g.boundingSphere.radius + 1e-6, 'vertex inside sphere');
    }
    assert.ok(g.boundingSphere.radius > 0);
  }
});

test('empty meshes create no Mesh objects but the chunk still counts as meshed', () => {
  const b = boot({ R: 2, budget: 1e9, mesherCfg: { empty: true } });
  b.R.update(8, 8, 0.016);
  assert.equal(meshesOf(b).length, 0);
  const st = b.R.stats();
  assert.equal(st.pendingChunks, 0);
  assert.equal(st.meshedChunks, ringList(2).length);
  assert.equal(st.drawCalls, 0); assert.equal(st.triangles, 0);
});

// ------------------------------------------------------------------------------------------------------------------ dirty remesh
test('dirty chunks are re-meshed first, in place, disposing the old geometry', () => {
  const b = boot({ R: 3, budget: 1e9 });
  settle(b, 8, 8);
  const before = meshesOf(b).find((m) => chunkOf(m).cx === 1 && chunkOf(m).cz === 0);
  const oldGeo = before.geometry;
  const n = b.mesher.log.length;
  b.THREE.reset();
  b.world.touch(1, 0);
  b.R.update(8, 8, 0.016);
  assert.equal(b.mesher.log.length, n + 1);
  assert.deepEqual(b.mesher.log[n], [1, 0]);
  assert.equal(before.geometry === oldGeo, false, 'geometry replaced');
  assert.equal(meshesOf(b).includes(before), true, 'Mesh object reused');
  assert.equal(b.THREE.count('call', 'BufferGeometry', 'dispose'), 1, 'old geometry disposed');
  assert.equal(meshesOf(b).length, ringList(3).length);
  assert.equal(b.world.peek(1, 0).meshVersion, b.world.peek(1, 0).version);
});

test('dirty remesh runs before the ring scan and nearest chunk first', () => {
  const b = boot({ R: 3, gen: 1, mesh: 1, budget: 0 });
  settle(b, 8, 8);
  b.world.touch(0, 0); b.world.touch(1, 0);
  const n0 = b.mesher.log.length;
  // the focus moves to chunk (3,0): new ring chunks are pending, but the two edited chunks go first, nearest first
  b.R.update(8 + 16 * 3, 8, 0.016);
  b.R.update(8 + 16 * 3, 8, 0.016);
  assert.deepEqual(b.mesher.log.slice(n0, n0 + 2), [[1, 0], [0, 0]]);
  assert.ok(b.R.stats().pendingChunks > 0, 'ring chunks still pending');
});

test('chunks dirtied only by a neighbour outside the ring do not cascade generation', () => {
  const b = boot({ R: 3, budget: 1e9 });
  settle(b, 8, 8);
  const gens = b.world.genLog.length, meshes = b.mesher.log.length;
  for (let i = 0; i < 5; i++) b.R.update(8, 8, 0.016);
  assert.equal(b.world.genLog.length, gens);
  assert.equal(b.mesher.log.length, meshes);
});

// ------------------------------------------------------------------------------------------------------------------ disposal / unload
test('chunks leaving renderDistance+1 are disposed, data beyond renderDistance+3 is unloaded', () => {
  const b = boot({ R: 3, budget: 1e9 });
  settle(b, 8, 8);
  const R = 3, keys = Array.from(b.world.chunks.keys());
  const kept = meshesOf(b).filter((m) => { const { cx, cz } = chunkOf(m); return (cx - 2) ** 2 + cz ** 2 <= (R + 1) ** 2; });
  const dropped = meshesOf(b).length - kept.length;
  assert.ok(dropped > 0);
  b.THREE.reset();
  b.R.update(8 + 32, 8, 0.016); // focus chunk (2,0)
  assert.equal(b.THREE.count('call', 'BufferGeometry', 'dispose') >= dropped, true, 'dropped geometries disposed');
  for (const m of meshesOf(b)) {
    const { cx, cz } = chunkOf(m);
    assert.ok((cx - 2) ** 2 + cz ** 2 <= (R + 1) ** 2, `mesh ${cx},${cz} within retention radius`);
  }
  for (const m of kept) assert.equal(meshesOf(b).includes(m), true, 'chunk still inside keeps its Mesh object');
  // data: everything beyond (R+3)^2 is unloaded, everything inside is still there
  for (const k of keys) {
    const [cx, cz] = k.split(',').map(Number);
    const far = (cx - 2) ** 2 + cz ** 2 > (R + 3) ** 2;
    if (far) assert.equal(b.world.chunks.has(k), false, 'unloaded ' + k);
  }
  assert.ok(b.world.unloadLog.length > 0);
  // a dropped chunk that is still loaded gets re-meshed when it comes back
  settle(b, 8, 8);
  const back = new Set(meshesOf(b).map((m) => m.userData.mcChunk.cx + ',' + m.userData.mcChunk.cz));
  for (const [dx, dz] of ringList(3)) assert.ok(back.has(`${dx},${dz}`), `ring chunk ${dx},${dz} meshed again`);
});

test('moving far away disposes every old mesh geometry exactly once', () => {
  const b = boot({ R: 3, budget: 1e9 });
  settle(b, 8, 8);
  const n = meshesOf(b).length;
  b.THREE.reset();
  b.R.update(8 + 16 * 40, 8, 0.016);
  assert.equal(b.THREE.count('call', 'BufferGeometry', 'dispose'), n);
  assert.equal(b.THREE.count('call', 'Group', 'remove'), n);
  assert.ok(b.world.unloadLog.length > 0);
});

test('unloadOutside is preferred when the world has it', () => {
  const b = boot({ R: 2, budget: 1e9 });
  const calls = [];
  b.world.unloadOutside = (cx, cz, r) => { calls.push([cx, cz, r]); return 0; };
  b.R.update(8, 8, 0.016);
  assert.deepEqual(calls, [[0, 0, 5]]);
});

test('setRenderDistance shrinks and grows the loaded area', () => {
  const b = boot({ R: 4, budget: 1e9 });
  settle(b, 8, 8);
  assert.equal(meshesOf(b).length, ringList(4).length);
  b.R.setRenderDistance(2);
  assert.equal(b.R.renderDistance, 2);
  b.R.update(8, 8, 0.016);
  assert.equal(meshesOf(b).length, ringList(3).length, 'retention is renderDistance + 1');
  b.R.setRenderDistance(5);
  settle(b, 8, 8);
  assert.equal(meshesOf(b).length, ringList(5).length);
  b.R.setRenderDistance(1000);
  assert.equal(b.R.renderDistance, 16, 'clamped');
  b.R.setRenderDistance(0);
  assert.equal(b.R.renderDistance, 2, 'clamped');
});

test('rebuildAll re-meshes progressively and keeps old meshes until replaced', () => {
  const b = boot({ R: 2, budget: 1e9 });
  settle(b, 8, 8);
  const old = meshesOf(b).map((m) => m.geometry);
  const meshObjs = meshesOf(b);
  b.R.rebuildAll();
  assert.equal(meshesOf(b).length, ringList(2).length, 'nothing dropped yet');
  assert.ok(b.R.stats().pendingChunks > 0);
  settle(b, 8, 8);
  assert.equal(b.R.stats().pendingChunks, 0);
  meshObjs.forEach((m, i) => assert.notEqual(m.geometry, old[i], 'geometry rebuilt'));
});

test('reset(world) drops all meshes and adopts the new world', () => {
  const b = boot({ R: 2, budget: 1e9 });
  settle(b, 8, 8);
  const n = meshesOf(b).length;
  b.THREE.reset();
  const w2 = new FakeWorld(b.clock, 1);
  b.R.reset(w2);
  assert.equal(meshesOf(b).length, 0);
  assert.equal(b.THREE.count('call', 'BufferGeometry', 'dispose'), n);
  assert.equal(b.R.world, w2);
  assert.equal(b.R.stats().meshedChunks, 0);
  settle(b, 8, 8);
  assert.equal(meshesOf(b).length, ringList(2).length);
  assert.ok(w2.chunks.size > 0);
  assert.ok(Array.from(b.world.chunks.values()).every((c) => c.version >= 0));
});

test('dispose removes the group and disposes geometries and materials but not a supplied atlas texture', () => {
  const b = boot({ R: 2, budget: 1e9 });
  settle(b, 8, 8);
  const n = meshesOf(b).length;
  b.THREE.reset();
  b.R.dispose();
  assert.equal(b.scene.children.includes(b.R.group), false);
  assert.equal(b.THREE.count('call', 'BufferGeometry', 'dispose'), n);
  assert.equal(b.THREE.count('call', 'MeshBasicMaterial', 'dispose'), 2);
  assert.equal(b.THREE.count('call', 'CanvasTexture', 'dispose'), 0);
  assert.equal(b.R.update(8, 8, 0.016), undefined, 'update after dispose is a no-op');
  assert.equal(b.R.stats().drawCalls, 0);
});

// ------------------------------------------------------------------------------------------------------------------ daylight
test('setDaylight: white by day, blue-dark by night, monotonic, clamped, idempotent', () => {
  const b = boot();
  const { solidMaterial: s, waterMaterial: w } = b.R;
  assert.deepEqual([s.color.r, s.color.g, s.color.b], [1, 1, 1], 'init = full day');
  b.R.setDaylight(0);
  const night = [s.color.r, s.color.g, s.color.b];
  assert.ok(night[2] > night[0] && night[2] > night[1], 'blue-dark');
  assert.ok(night.every((v) => v >= 0.2 && v <= 0.45), 'never black');
  assert.deepEqual([w.color.r, w.color.g, w.color.b], night, 'water multiplied the same way');
  let prev = night;
  for (let f = 0.1; f <= 1.0001; f += 0.1) {
    b.R.setDaylight(f);
    const c = [s.color.r, s.color.g, s.color.b];
    c.forEach((v, i) => assert.ok(v >= prev[i] - 1e-12, 'monotonic'));
    prev = c;
  }
  b.R.setDaylight(5); assert.deepEqual([s.color.r, s.color.g, s.color.b], [1, 1, 1]);
  b.R.setDaylight(-3); assert.deepEqual([s.color.r, s.color.g, s.color.b], night);
  b.R.setDaylight(NaN); assert.deepEqual([s.color.r, s.color.g, s.color.b], [1, 1, 1]);
  // idempotent: the colour is not touched again for the same value
  b.R.setDaylight(0.5);
  let n = 0;
  const orig = s.color.setRGB.bind(s.color);
  s.color.setRGB = (...a) => { n++; return orig(...a); };
  b.R.setDaylight(0.5); b.R.setDaylight(0.5);
  assert.equal(n, 0);
  b.R.setDaylight(0.6);
  assert.equal(n, 1);
});

// ------------------------------------------------------------------------------------------------------------------ steady state
test('steady-state update allocates nothing (no THREE objects, no dirty polling)', () => {
  const b = boot({ R: 3, budget: 1e9 });
  settle(b, 8, 8);
  b.world.takeDirtyCalls = 0;
  const calls = b.THREE.calls.length;
  for (let i = 0; i < 1000; i++) b.R.update(8 + (i % 5), 8, 0.016);
  assert.equal(b.THREE.calls.length, calls, 'no THREE object created, no property set');
  assert.equal(b.world.takeDirtyCalls, 0, 'dirtyCount === 0 short-circuits takeDirty');
  assert.equal(b.mesher.log.length, ringList(3).length);
  // heap sanity: 20000 idle frames must not grow the heap noticeably
  if (global.gc) {
    global.gc(); const h0 = process.memoryUsage().heapUsed;
    for (let i = 0; i < 20000; i++) b.R.update(8, 8, 0.016);
    global.gc(); assert.ok(process.memoryUsage().heapUsed - h0 < 1e6);
  }
});

test('a mesher that throws is reported once per chunk and does not wedge streaming', () => {
  const b = boot({ R: 2, budget: 1e9 });
  const orig = b.mesher.meshChunk;
  let bad = 0;
  b.mesher.meshChunk = function () { if (bad++ === 0) throw new Error('boom'); return orig.call(this); };
  b.R.update(8, 8, 0.016);
  assert.equal(b.R.stats().pendingChunks, 0);
  assert.ok(b.MC.errors.some((e) => /renderer:mesh/.test(e.tag) && /boom/.test(e.message)));
});

// ------------------------------------------------------------------------------------------------------------------ real engine
const REAL_FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '10-mc-noise.js', '11-mc-worldgen.js', '20-mc-mesher.js', '30-mc-world.js', '31-mc-chunks.js'];

test('real World + real mesher: geometry equals the mesher output, edits re-mesh both bordering chunks', () => {
  const THREE = makeSpyTHREE();
  const MC = loadMC(REAL_FILES, { THREE });
  const world = new MC.World({ seed: 424242, genConfig: GENCFG });
  const scene = new THREE.Scene();
  MC.renderer.init({ scene, world, atlasTexture: new THREE.CanvasTexture({}), renderDistance: 3, THREE });
  const t0 = process.hrtime.bigint();
  MC.renderer.syncLoad(2, 20, 20);
  assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 60000);
  const st = MC.renderer.stats();
  assert.equal(st.meshedChunks, ringList(2).length);
  assert.ok(st.triangles > 1000 && st.drawCalls >= st.meshedChunks);
  assert.equal(MC.errors.length, 0, JSON.stringify(MC.errors));

  // compare against a direct mesher run for every chunk of the ring
  const padded = MC.mesher.makePadded();
  const children = MC.renderer.group.children;
  let compared = 0, tris = 0;
  for (const m of children) {
    const { cx, cz } = m.userData.mcChunk;
    world.fillPaddedFor(cx, cz, padded);
    const out = MC.mesher.meshChunk(padded)[m.userData.mcLayer];
    const g = m.geometry;
    assert.equal(g.attributes.position.count, out.vertexCount);
    assert.equal(g.attributes.uv.count, out.vertexCount);
    assert.equal(g.attributes.color.count, out.vertexCount);
    assert.equal(g.index.count, out.indexCount);
    assert.equal(g.index.array.constructor.name, out.index.constructor.name);
    assert.equal(Buffer.compare(Buffer.from(g.attributes.position.array.buffer), Buffer.from(out.position.buffer)), 0);
    // water must be the transparent layer, solid the opaque one
    assert.equal(m.material, m.userData.mcLayer === 'water' ? MC.renderer.waterMaterial : MC.renderer.solidMaterial);
    // positions are chunk-local: x,z within [0,16], and the box matches
    const bb = g.boundingBox;
    assert.ok(bb.min.x >= 0 && bb.max.x <= 16 && bb.min.z >= 0 && bb.max.z <= 16);
    tris += out.indexCount / 3;
    compared++;
  }
  assert.ok(compared >= ringList(2).length);
  assert.equal(tris, st.triangles);

  // edit at a chunk border: both chunks are re-meshed by the next update, nothing else
  const before = new Map(children.filter((m) => m.userData.mcLayer === 'solid').map((m) => [m.userData.mcChunk.cx + ',' + m.userData.mcChunk.cz, m.geometry]));
  const bx = 16, bz = 20; // border between chunk (0,1) and (1,1)
  let by = world.surfaceY(bx, bz);
  assert.equal(world.setBlock(bx, by, bz, 0), true);
  MC.renderer.budgetMs = 0; // one unit per call: the dirty chunks must come before the 16 still-pending ring(3) chunks
  MC.renderer.update(20, 20, 0.016);
  MC.renderer.update(20, 20, 0.016);
  const changed = [];
  for (const m of MC.renderer.group.children) {
    if (m.userData.mcLayer !== 'solid') continue;
    const k = m.userData.mcChunk.cx + ',' + m.userData.mcChunk.cz;
    if (before.has(k) && before.get(k) !== m.geometry) changed.push(k);
  }
  assert.deepEqual(changed.sort(), ['0,1', '1,1']);
  MC.renderer.budgetMs = 4;

  // streaming away and back keeps the edit (World keeps edits) and re-meshes
  MC.renderer.update(20 + 16 * 60, 20, 0.016);
  for (let i = 0; i < 2000 && MC.renderer.stats().pendingChunks; i++) MC.renderer.update(20 + 16 * 60, 20, 0.016);
  assert.equal(world.peek(1, 1), null, 'far data unloaded');
  assert.ok(MC.renderer.group.children.every((m) => Math.abs(m.userData.mcChunk.cx - 61) <= 4));
  assert.equal(world.getBlock(bx, by, bz), 0, 'edit survived the unload');
  MC.renderer.dispose();
  assert.equal(MC.renderer.group, null);

  // every THREE name the adapter touched exists in r128 (the strict spy would have thrown otherwise)
  for (const name of THREE.__used) assert.ok(THREE.__implemented.includes(name), name);
  assert.equal(THREE.warnings.length, 0);
});

test('real engine: update() budget keeps the per-frame time near the budget and finishes the ring', () => {
  const THREE = makeSpyTHREE();
  const MC = loadMC(REAL_FILES, { THREE });
  const world = new MC.World({ seed: 7, genConfig: GENCFG });
  MC.renderer.init({ scene: new THREE.Scene(), world, atlasTexture: new THREE.CanvasTexture({}), renderDistance: 3, THREE });
  let frames = 0, worst = 0;
  while (MC.renderer.stats().pendingChunks > 0 && frames < 1000) {
    const t = performance.now();
    MC.renderer.update(20, 20, 0.016);
    worst = Math.max(worst, performance.now() - t);
    frames++;
  }
  assert.equal(MC.renderer.stats().pendingChunks, 0);
  assert.ok(frames > 3, 'work was spread over several frames (' + frames + ')');
  assert.ok(worst < 250, 'no frame does the whole job (worst ' + worst.toFixed(1) + ' ms)');
  assert.equal(MC.errors.length, 0);
});
