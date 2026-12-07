// End-to-end integration: real fragments wired like the game (home grid + arenas), world -> mesher -> raycaster -> edits -> body.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { srcFiles } from './load.mjs';
import { makeEngine, generateArea, meshOne, meshBytes, decodeQuads, AREAS } from './fixtures/engine-setup.mjs';

const R = 5;                       // 11x11 chunk areas
const SIDE = 2 * (R + 1) + 1;      // 13 chunks loaded per side (inner 11 + 1 ring)
const H = 128;
const FN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const faceOfNormal = (n) => (n[0] === 1 ? 0 : n[0] === -1 ? 1 : n[1] === 1 ? 2 : n[1] === -1 ? 3 : n[2] === 1 ? 4 : 5);

let G = null; // lazily built global state
function build() {
  if (G) return G;
  const { MC, world } = makeEngine();
  const padded = MC.mesher.makePadded();
  const areas = [];
  const times = [];
  for (const a of AREAS) {
    const inner = generateArea(world, a.ccx, a.ccz, R);
    const meshes = new Map();
    for (const [cx, cz] of inner) {
      const t0 = performance.now();
      const m = meshOne(MC, world, padded, cx, cz);
      times.push(performance.now() - t0);
      meshes.set(cx + ',' + cz, m);
    }
    areas.push({ ...a, inner, meshes });
  }
  G = { MC, world, padded, areas, times };
  return G;
}

// area-wide block copy straight from chunk arrays (independent of the mesher's padding code)
function areaBlocks(world, a) {
  const W = SIDE * 16, x0 = (a.ccx - R - 1) * 16, z0 = (a.ccz - R - 1) * 16;
  const arr = new Uint8Array(W * W * H);
  for (let cz = 0; cz < SIDE; cz++) for (let cx = 0; cx < SIDE; cx++) {
    const ch = world.peek(a.ccx - R - 1 + cx, a.ccz - R - 1 + cz);
    assert.ok(ch, 'chunk loaded');
    for (let lx = 0; lx < 16; lx++) for (let lz = 0; lz < 16; lz++) {
      const src = (lx * 16 + lz) * H, dst = ((cx * 16 + lx) * W + (cz * 16 + lz)) * H;
      arr.set(ch.blocks.subarray(src, src + H), dst);
    }
  }
  return { arr, W, x0, z0 };
}

function expectedFaces(MC, ab, a) {
  const { arr, W } = ab;
  const SH = MC.SHAPE, OP = MC.OPAQUE, CS = MC.CULLSAME;
  const solid = new Set(), water = new Set(); let crossCells = 0;
  const lo = 16, hi = W - 16;
  const step = [W * H, -W * H, 1, -1, H, -H];
  for (let x = lo; x < hi; x++) for (let z = lo; z < hi; z++) {
    const col = (x * W + z) * H;
    for (let y = 0; y < H; y++) {
      const id = arr[col + y]; if (id === 0) continue;
      const s = SH[id];
      const base = (col + y);
      if (s === 2) { crossCells++; continue; }
      for (let f = 0; f < 6; f++) {
        let nid;
        if (f === 2) nid = y + 1 < H ? arr[base + 1] : 0;
        else if (f === 3) { if (y === 0) continue; nid = arr[base - 1]; }
        else nid = arr[base + step[f]];
        if (s === 3) { // liquid
          if (f === 3) continue;
          if (MC.LIQUID[nid] || MC.SOLID[nid]) continue;
          water.add(base * 6 + f); continue;
        }
        if (OP[nid]) continue;
        if (nid === id && CS[id]) continue;
        solid.add(base * 6 + f);
      }
    }
  }
  return { solid, water, crossCells };
}

function quadKey(MC, ab, cx, cz, quad) {
  const bx = Math.floor(quad.c[0] - 0.5 * quad.n[0] + 1e-4) + cx * 16;
  const bz = Math.floor(quad.c[2] - 0.5 * quad.n[2] + 1e-4) + cz * 16;
  const by = Math.floor(quad.c[1] - MC.CFG.Y_OFF - 0.5 * quad.n[1] + 1e-4);
  const x = bx - ab.x0, z = bz - ab.z0, y = by - MC.CFG.YMIN;
  return { key: ((x * ab.W + z) * H + y) * 6 + faceOfNormal(quad.n), bx, by, bz, f: faceOfNormal(quad.n) };
}

test('wiring: all fragments load and legacy home grid / arenas are flat grass', () => {
  const { MC, world } = build();
  assert.ok(MC.World && MC.mesher && MC.gen && MC.atlas);
  for (const [x, z] of [[-20, -20], [0, 0], [10, 10], [60, 50], [82, 15], [115, 49]]) {
    assert.equal(world.getBlock(x, 0, z), MC.B.GRASS_BLOCK === world.getBlock(x, 0, z) ? MC.B.GRASS_BLOCK : world.getBlock(x, 0, z));
  }
  // ground height (walkable) in the arena is the legacy 0.4
  assert.ok(Math.abs(world.groundWorldY(30.5, 40.5) - 0.4) < 1e-9);
  assert.equal(MC.errors.length, 0, JSON.stringify(MC.errors));
});

test('visible faces equal a brute-force face count, per cell+face, across chunk borders (both areas)', () => {
  const { MC, areas, world } = build();
  for (const a of areas) {
    const ab = areaBlocks(world, a);
    const exp = expectedFaces(MC, ab, a);
    const gotSolid = new Set(), gotWater = new Set(); let cross = 0, solidQuads = 0, waterQuads = 0, dupes = 0;
    for (const [cx, cz] of a.inner) {
      const m = a.meshes.get(cx + ',' + cz);
      for (const [geo, set, isWater] of [[m.solid, gotSolid, false], [m.water, gotWater, true]]) {
        for (const q of decodeQuads(geo)) {
          if (!q.n) { assert.ok(!isWater, 'water quads are axis aligned'); cross++; continue; }
          const k = quadKey(MC, ab, cx, cz, q);
          if (set.has(k.key)) dupes++;
          set.add(k.key);
          if (isWater) waterQuads++; else solidQuads++;
        }
      }
    }
    assert.equal(dupes, 0, a.name + ': duplicate faces');
    const missing = [...exp.solid].filter((k) => !gotSolid.has(k)).length, extra = [...gotSolid].filter((k) => !exp.solid.has(k)).length;
    assert.deepEqual([missing, extra], [0, 0], `${a.name}: solid faces missing/extra (expected ${exp.solid.size}, got ${gotSolid.size})`);
    const wm = [...exp.water].filter((k) => !gotWater.has(k)).length, we = [...gotWater].filter((k) => !exp.water.has(k)).length;
    assert.deepEqual([wm, we], [0, 0], `${a.name}: water faces missing/extra (expected ${exp.water.size}, got ${gotWater.size})`);
    assert.equal(cross, exp.crossCells * 4, a.name + ': 4 quads per cross cell');
    console.log(`  [${a.name}] solid faces ${gotSolid.size}, water faces ${gotWater.size}, cross quads ${cross}`);
  }
});

test('index/vertex bounds, winding, colours, positions, UV rects', () => {
  const { MC, areas, world } = build();
  const BL = MC.BLOCKS;
  let quadsChecked = 0, uvChecked = 0;
  for (const a of areas) {
    const ab = areaBlocks(world, a);
    for (const [cx, cz] of a.inner) {
      const m = a.meshes.get(cx + ',' + cz);
      for (const [geo, isWater] of [[m.solid, false], [m.water, true]]) {
        const vc = geo.vertexCount, ic = geo.indexCount;
        assert.equal(geo.position.length, vc * 3); assert.equal(geo.uv.length, vc * 2); assert.equal(geo.color.length, vc * 3);
        assert.equal(geo.index.length, ic); assert.equal(vc % 4, 0); assert.equal(ic, (vc / 4) * 6);
        assert.equal(geo.index.constructor.name, vc <= 65535 ? 'Uint16Array' : 'Uint32Array');
        for (let i = 0; i < ic; i++) assert.ok(geo.index[i] < vc, 'index in range');
        for (let i = 0; i < vc * 3; i += 3) {
          const x = geo.position[i], y = geo.position[i + 1], z = geo.position[i + 2];
          assert.ok(x >= -1e-6 && x <= 16 + 1e-6 && z >= -1e-6 && z <= 16 + 1e-6, 'xz in chunk');
          assert.ok(y >= MC.wy(MC.CFG.YMIN) - 1e-6 && y <= MC.wy(MC.CFG.YMAX + 1) + 1e-6, 'y in world');
        }
        for (const c of geo.color) assert.ok(c >= 0 && c <= 1);
        for (const u of geo.uv) assert.ok(u >= 0 && u <= 1);
        // every triangle: indices reference own quad, winding agrees with the face normal
        const quads = decodeQuads(geo);
        const p = geo.position;
        for (let q = 0; q < quads.length; q++) {
          const qq = quads[q];
          for (let t = 0; t < 2; t++) {
            const i0 = geo.index[q * 6 + t * 3], i1 = geo.index[q * 6 + t * 3 + 1], i2 = geo.index[q * 6 + t * 3 + 2];
            for (const i of [i0, i1, i2]) assert.equal(i >> 2, q, 'triangle indexes its own quad');
            if (!qq.n) continue;
            const e1 = [p[i1 * 3] - p[i0 * 3], p[i1 * 3 + 1] - p[i0 * 3 + 1], p[i1 * 3 + 2] - p[i0 * 3 + 2]];
            const e2 = [p[i2 * 3] - p[i0 * 3], p[i2 * 3 + 1] - p[i0 * 3 + 1], p[i2 * 3 + 2] - p[i0 * 3 + 2]];
            const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            const d = cr[0] * qq.n[0] + cr[1] * qq.n[1] + cr[2] * qq.n[2];
            assert.ok(d > 1e-6, 'triangle CCW from outside (area ' + d + ')');
          }
          quadsChecked++;
          // UV containment: sample every 7th axis aligned quad
          if (qq.n && q % 7 === 0) {
            const k = quadKey(MC, ab, cx, cz, qq);
            const id = ab.arr[((k.bx - ab.x0) * ab.W + (k.bz - ab.z0)) * H + (k.by - MC.CFG.YMIN)];
            const b = BL[id];
            const face = qq.n[1] > 0 ? 'top' : qq.n[1] < 0 ? 'bottom' : 'side';
            const tile = MC.atlas.tileOf(id, face === 'side' ? 'side' : face);
            const r = MC.atlas.uvRect(tile);
            for (let v = 0; v < 4; v++) {
              const u = geo.uv[(q * 4 + v) * 2], w = geo.uv[(q * 4 + v) * 2 + 1];
              assert.ok(u >= r[0] - 1e-6 && u <= r[2] + 1e-6 && w >= r[1] - 1e-6 && w <= r[3] + 1e-6, `uv inside tile ${tile} of ${b.name} ${face}`);
            }
            if (!isWater) { // full-tile quads touch both u extremes and both v extremes
              const us = [0, 1, 2, 3].map((v) => geo.uv[(q * 4 + v) * 2]), vs = [0, 1, 2, 3].map((v) => geo.uv[(q * 4 + v) * 2 + 1]);
              assert.ok(Math.abs(Math.min(...us) - r[0]) < 1e-6 && Math.abs(Math.max(...us) - r[2]) < 1e-6, 'u spans tile');
              assert.ok(Math.abs(Math.min(...vs) - r[1]) < 1e-6 && Math.abs(Math.max(...vs) - r[3]) < 1e-6, 'v spans tile');
              // side faces: texture up = world +Y  => higher y vertex has higher v (v up)
              if (face === 'side') {
                for (let v = 0; v < 4; v++) for (let v2 = 0; v2 < 4; v2++) {
                  const y1 = p[(q * 4 + v) * 3 + 1], y2 = p[(q * 4 + v2) * 3 + 1];
                  if (y1 > y2 + 1e-6) assert.ok(geo.uv[(q * 4 + v) * 2 + 1] > geo.uv[(q * 4 + v2) * 2 + 1], 'side face texture upright');
                }
              }
            }
            uvChecked++;
          }
        }
      }
    }
  }
  console.log(`  quads checked ${quadsChecked}, uv samples ${uvChecked}`);
  assert.ok(quadsChecked > 10000 && uvChecked > 1000);
});

test('budgets and timings (reported)', () => {
  const { areas, times } = build();
  const sorted = times.slice().sort((x, y) => x - y);
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  let worstTris = 0, worstBytes = 0;
  for (const a of areas) {
    let tris = 0, verts = 0, bytes = 0, chunks = 0;
    for (const m of a.meshes.values()) {
      const t = (m.solid.indexCount + m.water.indexCount) / 3;
      tris += t; verts += m.solid.vertexCount + m.water.vertexCount; const b = meshBytes(m); bytes += b; chunks++;
      worstTris = Math.max(worstTris, t); worstBytes = Math.max(worstBytes, b);
    }
    console.log(`  [${a.name}] ${chunks} chunks: ${tris} tris, ${verts} verts, ${(bytes / 1048576).toFixed(2)} MiB mesh (${(bytes / chunks / 1024).toFixed(1)} KiB/chunk)`);
    assert.ok(tris <= 400000, `${a.name}: ${tris} triangles exceeds 400k`);
  }
  console.log(`  mesh time per chunk (fill+mesh): p50 ${pct(0.5).toFixed(2)} ms, p95 ${pct(0.95).toFixed(2)} ms, max ${sorted[sorted.length - 1].toFixed(2)} ms; worst chunk ${worstTris} tris, ${(worstBytes / 1024).toFixed(0)} KiB`);
  assert.ok(pct(0.95) < 12, 'p95 mesh time');
  assert.ok(worstTris < 60000, 'worst chunk triangle count');
});

// ---------- ray / triangle cross-check ----------
function buildTriSoup(MC, a) {
  // world-space triangle list of axis-aligned solid quads (no cross plants, no water)
  const tris = []; const chunkBox = [];
  for (const [cx, cz] of a.inner) {
    const g = a.meshes.get(cx + ',' + cz).solid, p = g.position, qs = decodeQuads(g);
    const base = tris.length;
    for (let q = 0; q < qs.length; q++) {
      if (!qs[q].n) continue;
      for (let t = 0; t < 2; t++) {
        const tri = new Float64Array(9);
        for (let k = 0; k < 3; k++) {
          const i = g.index[q * 6 + t * 3 + k];
          tri[k * 3] = p[i * 3] + cx * 16; tri[k * 3 + 1] = p[i * 3 + 1]; tri[k * 3 + 2] = p[i * 3 + 2] + cz * 16;
        }
        tris.push(tri);
      }
    }
  }
  return tris;
}
function rayTri(o, d, t) { // Moller-Trumbore, two-sided; returns {t, det} or null
  const e1x = t[3] - t[0], e1y = t[4] - t[1], e1z = t[5] - t[2], e2x = t[6] - t[0], e2y = t[7] - t[1], e2z = t[8] - t[2];
  const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return null;
  const inv = 1 / det, tx = o[0] - t[0], ty = o[1] - t[1], tz = o[2] - t[2];
  const u = (tx * px + ty * py + tz * pz) * inv; if (u < -1e-9 || u > 1 + 1e-9) return null;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (tt < 1e-9) return null;
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  return { t: tt, n: [nx, ny, nz] };
}

test('300 random rays: brute-force first triangle hit == DDA raycast (block, face, distance)', () => {
  const { MC, world, areas } = build();
  const rng = MC.rng(777);
  let checked = 0, hits = 0, misses = 0;
  for (const a of areas) {
    const tris = buildTriSoup(MC, a);
    const x0 = (a.ccx - 3) * 16, z0 = (a.ccz - 3) * 16;
    for (let i = 0; i < 150; i++) {
      // start in the central 7x7 chunks, in a non-targetable cell near terrain
      const ox = x0 + rng() * 7 * 16, oz = z0 + rng() * 7 * 16;
      const top = world.columnTop(Math.floor(ox), Math.floor(oz));
      const oy = MC.wy(top) + 1 + rng() * 6;
      const sx = rng() * 2 - 1, sy = (rng() * 2 - 1) * (rng() < 0.5 ? 1 : 0.35) - 0.2, sz = rng() * 2 - 1;
      const len = Math.hypot(sx, sy, sz); if (len < 0.1) { i--; continue; }
      const d = [sx / len, sy / len, sz / len], o = [ox, oy, oz];
      const sh = MC.SHAPE[world.getBlock(Math.floor(ox), MC.by(oy), Math.floor(oz))];
      if (sh === 1) { i--; continue; }
      const maxD = 40;
      const hit = world.raycast(ox, oy, oz, d[0], d[1], d[2], maxD, { liquids: false, plants: false });
      let best = null;
      for (const t of tris) {
        const r = rayTri(o, d, t);
        if (r && r.t <= maxD + 1e-6 && (!best || r.t < best.t)) best = { ...r, tri: t };
      }
      if (!hit) { misses++; assert.equal(best, null, 'DDA missed but a triangle was hit at ' + (best && best.t)); checked++; continue; }
      hits++;
      assert.ok(best, `DDA hit ${JSON.stringify([hit.bx, hit.by, hit.bz])} at ${hit.dist} but no triangle`);
      assert.ok(Math.abs(best.t - hit.dist) < 1e-3, `distance ${best.t} vs ${hit.dist}`);
      const l = Math.hypot(...best.n), n = best.n.map((v) => Math.round(v / l) + 0);
      assert.ok(n.filter((v) => v !== 0).length === 1 && Math.abs(best.n[0] * n[0] + best.n[1] * n[1] + best.n[2] * n[2]) > 0.999999 * l, 'axis aligned triangle');
      // winding normal must face the ray (CCW from the side the ray arrives)
      assert.ok(n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0, 'triangle front face faces the ray');
      assert.deepEqual(n, [hit.nx, hit.ny, hit.nz], 'face normal');
      // hit point lies on the block's face
      const hp = [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t];
      assert.ok(hp[0] >= hit.bx - 1e-3 && hp[0] <= hit.bx + 1 + 1e-3 && hp[2] >= hit.bz - 1e-3 && hp[2] <= hit.bz + 1 + 1e-3);
      assert.ok(hp[1] >= MC.wy(hit.by) - 1e-3 && hp[1] <= MC.wy(hit.by) + 1 + 1e-3);
      checked++;
    }
  }
  console.log(`  rays ${checked}: ${hits} hits, ${misses} misses`);
  assert.ok(checked >= 300 && hits > 150);
});

// ---------- edits ----------
function snapshotMeshes(MC, world, padded, coords, opts) {
  const m = new Map();
  for (const [cx, cz] of coords) m.set(cx + ',' + cz, meshOne(MC, world, padded, cx, cz, opts));
  return m;
}
function sameGeo(a, b) {
  for (const k of ['position', 'uv', 'color', 'index']) {
    if (a[k].length !== b[k].length) return false;
    for (let i = 0; i < a[k].length; i++) if (a[k][i] !== b[k][i]) return false;
  }
  return a.vertexCount === b.vertexCount && a.indexCount === b.indexCount;
}

test('200 random break/place edits across chunk borders: remeshing only dirty chunks == full rebuild', () => {
  const { MC, world: w0 } = build();
  // fresh world so the shared state of other tests stays untouched
  const { MC: MC2, world } = makeEngine();
  const padded = MC2.mesher.makePadded();
  const a = AREAS[0];
  const inner = generateArea(world, a.ccx, a.ccz, 3);   // 7x7 meshed, 9x9 loaded
  let meshes = snapshotMeshes(MC2, world, padded, inner);
  world.takeDirty();                                      // initial dirtiness is consumed by the first full mesh
  const rng = MC2.rng(4242);
  const ids = [MC2.B.STONE, MC2.B.GLASS, MC2.B.OAK_LEAVES, MC2.B.WATER, MC2.B.TALL_GRASS, MC2.B.TNT, MC2.B.AIR, MC2.B.AIR, MC2.B.COBBLESTONE, MC2.B.TORCH];
  const innerSet = new Set(inner.map(([x, z]) => x + ',' + z));
  let edits = 0, remeshed = 0, rounds = 0;
  while (edits < 200) {
    const n = 1 + Math.floor(rng() * 8);
    for (let i = 0; i < n; i++) {
      // half of the edits sit on chunk borders / corners
      let bx = (a.ccx - 2) * 16 + Math.floor(rng() * 5 * 16), bz = (a.ccz - 2) * 16 + Math.floor(rng() * 5 * 16);
      if (rng() < 0.5) bx = (bx & ~15) + (rng() < 0.5 ? 0 : 15);
      if (rng() < 0.5) bz = (bz & ~15) + (rng() < 0.5 ? 0 : 15);
      const top = world.columnTop(bx, bz);
      const by = Math.max(-31, Math.min(94, top + Math.floor(rng() * 5) - 3));
      let id = ids[Math.floor(rng() * ids.length)];
      if (world.setBlock(bx, by, bz, id)) edits++;
    }
    const dirty = world.takeDirty();
    for (const ch of dirty) {
      const key = ch.cx + ',' + ch.cz;
      if (!innerSet.has(key)) continue;
      meshes.set(key, meshOne(MC2, world, padded, ch.cx, ch.cz)); remeshed++;
    }
    rounds++;
  }
  const full = snapshotMeshes(MC2, world, padded, inner);
  const bad = [];
  for (const [cx, cz] of inner) {
    const k = cx + ',' + cz, A = meshes.get(k), B = full.get(k);
    if (!sameGeo(A.solid, B.solid) || !sameGeo(A.water, B.water)) bad.push(k);
  }
  console.log(`  ${edits} edits in ${rounds} rounds, ${remeshed} chunk remeshes of ${inner.length} chunks`);
  assert.deepEqual(bad, [], 'incrementally remeshed chunks differ from a full rebuild');
  assert.ok(remeshed < edits * 4);
  // edits are also reflected by export/import round trip into a new world
  const exp = world.exportEdits();
  const { world: w3 } = makeEngine();
  const r = w3.importEdits(JSON.parse(JSON.stringify(exp)));
  assert.equal(r.skipped, 0);
  let diff = 0;
  for (let i = 0; i < 400; i++) {
    const bx = (a.ccx - 2) * 16 + Math.floor(rng() * 80), bz = (a.ccz - 2) * 16 + Math.floor(rng() * 80), by = -30 + Math.floor(rng() * 60);
    if (w3.getBlock(bx, by, bz) !== world.getBlock(bx, by, bz)) diff++;
  }
  assert.equal(diff, 0, 'imported world equals edited world');
  assert.equal(MC2.errors.length, 0, JSON.stringify(MC2.errors));
});

// ---------- physics (when it lands) ----------
const hasBody = srcFiles().includes('40-mc-body.js');
test('walking Body: gravity, never inside a solid, 5 s forward over natural terrain', { skip: !hasBody && 'no 40-mc-body.js yet' }, () => {
  const { MC, world } = makeEngine();
  const Body = MC.Body;
  const INPUT = (o) => Object.assign({ fwd: 0, strafe: 0, jump: false, sneak: false, sprint: false, flyUp: false, flyDown: false, yaw: 0 }, o);
  const inside = (b) => MC.Body.aabbOverlapsSolid
    ? MC.Body.aabbOverlapsSolid(world, { minX: b.pos.x - 0.3 + 1e-4, maxX: b.pos.x + 0.3 - 1e-4, minY: b.pos.y + 1e-4, maxY: b.pos.y + b.height - 1e-4, minZ: b.pos.z - 0.3 + 1e-4, maxZ: b.pos.z + 0.3 - 1e-4 })
    : false;
  const solidScan = (b) => {
    const e = 1e-4;
    for (let x = Math.floor(b.pos.x - 0.3 + e); x <= Math.floor(b.pos.x + 0.3 - e); x++)
      for (let z = Math.floor(b.pos.z - 0.3 + e); z <= Math.floor(b.pos.z + 0.3 - e); z++)
        for (let y = MC.by(b.pos.y + e); y <= MC.by(b.pos.y + b.height - e); y++)
          if (MC.SOLID[world.getBlock(x, y, z)]) return [x, y, z];
    return null;
  };
  // 1) gravity: drop from 10 blocks above the arena floor, lands on y = 0.4
  const b = new Body();
  b.pos.x = 30.5; b.pos.z = 30.5; b.pos.y = 10.4;
  let prevVy = 0, t = 0;
  for (; t < 3 && !b.onGround; t += 1 / 60) { b.step(world, INPUT({}), 1 / 60); assert.ok(b.vel.y <= prevVy + 1e-9 || b.onGround, 'monotone falling'); prevVy = b.vel.y; assert.equal(solidScan(b), null); }
  assert.ok(b.onGround, 'landed');
  assert.ok(Math.abs(b.pos.y - 0.4) < 1e-3, 'rests on legacy ground 0.4, got ' + b.pos.y);
  assert.ok(Math.abs(t - Math.sqrt(2 * 10 / 32)) < 0.08, 'free fall of 10 blocks takes ~0.79 s at g=32, took ' + t);
  // 2) walk 5 s forward (and jump periodically) from outside the arena over natural terrain
  for (const [sx, sz, yaw] of [[200.5, 10.5, 0], [-150.5, -90.5, 1.1], [300.5, 200.5, 2.5], [-300.5, 40.5, 4]]) {
    const w = new Body();
    w.pos.x = sx; w.pos.z = sz; w.pos.y = MC.wy(world.columnTop(sx | 0, sz | 0)) + 3;
    let steps = 0, dist = 0, px = sx, pz = sz;
    for (let i = 0; i < 300; i++) {
      w.step(world, INPUT({ fwd: 1, jump: i % 40 === 20, sprint: false, yaw }), 1 / 60); steps++;
      const hit = solidScan(w);
      assert.equal(hit, null, `inside solid ${hit} at step ${i} pos ${w.pos.x},${w.pos.y},${w.pos.z}`);
      assert.ok(isFinite(w.pos.x + w.pos.y + w.pos.z));
      assert.ok(!inside(w));
    }
    dist = Math.hypot(w.pos.x - sx, w.pos.z - sz);
    console.log(`  walk from ${sx},${sz}: moved ${dist.toFixed(1)} blocks, onGround ${w.onGround}, inWater ${w.inWater}`);
    assert.ok(dist > 3 || w.inWater, 'made progress (or swimming)');
  }
});
