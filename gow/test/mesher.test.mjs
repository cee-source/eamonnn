// Tests for 20-mc-mesher.js (MC.mesher).  Run: node --test gow/test/*.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '10-mc-noise.js', '11-mc-worldgen.js', '20-mc-mesher.js'];
const MC = loadMC(FILES);
const B = MC.B, M = MC.mesher;
const YMIN = -32, YOFF = -0.6, HT = 128, MISSING = 255;
const FACE_N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

const RAW_MAP = [[4,0,0,0,0,0,3,3,0,0,0,0,0,0],[0,1,0,2,2,0,0,0,2,2,0,1,0,0],[0,0,0,2,2,2,3,3,2,2,2,0,0,0],[0,2,0,0,1,0,0,1,0,0,3,0,2,0],[3,0,0,1,0,2,2,2,2,1,0,0,0,3],[3,0,2,0,1,0,0,0,0,1,0,2,0,3],[0,0,0,1,0,0,0,0,0,0,1,0,0,0],[0,1,0,0,0,2,0,0,2,0,0,0,1,0],[0,0,0,0,0,0,2,2,0,0,0,0,0,0],[0,0,0,0,0,0,3,3,0,0,0,0,0,0]];
const GENCFG = { seed: 1337, arenas: [{ x0: -20, x1: 60, z0: -20, z1: 50 }, { x0: 60, x1: 115, z0: -10, z1: 50 }],
  home: { originX: 0, originZ: 0, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T: { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 } }, blend: 24 };

// ---- helpers ------------------------------------------------------------------------------------------------------------
function pidx(px, py, pz) { return ((px * 18) + pz) * HT + py; }
function emptyPadded(fillId = 0) {
  const p = M.makePadded();
  p.blocks.fill(fillId);
  p.heights.fill(YMIN);   // everything is above its column => skylight 1
  return p;
}
function put(p, lx, ly, lz, id) { p.blocks[pidx(lx + 1, ly, lz + 1)] = id; }
function get(p, lx, ly, lz) { return p.blocks[pidx(lx + 1, ly, lz + 1)]; }
function mesh(p, opts) { return M.meshChunk(p, opts); }
function worldY(ly) { return ly + YMIN + YOFF; }

/** decode quads: [{f, cell:[x,ly,z], verts:[[x,y,z]*4], n:[nx,ny,nz], q}] ; f = 0..5 for axis aligned, -1 for diagonal */
function decode(g) {
  const out = [];
  const P = g.position;
  for (let q = 0; q < g.vertexCount / 4; q++) {
    const v = [];
    for (let k = 0; k < 4; k++) v.push([P[(q * 4 + k) * 3], P[(q * 4 + k) * 3 + 1], P[(q * 4 + k) * 3 + 2]]);
    const a = sub(v[1], v[0]), b = sub(v[2], v[0]);
    const n = cross(a, b), l = Math.hypot(n[0], n[1], n[2]);
    const nn = [n[0] / l, n[1] / l, n[2] / l];
    let f = -1;
    for (let i = 0; i < 6; i++) if (Math.abs(nn[0] - FACE_N[i][0]) + Math.abs(nn[1] - FACE_N[i][1]) + Math.abs(nn[2] - FACE_N[i][2]) < 1e-4) f = i;
    let cell = null;
    if (f >= 0) {
      const cx = (v[0][0] + v[1][0] + v[2][0] + v[3][0]) / 4, cy = (v[0][1] + v[1][1] + v[2][1] + v[3][1]) / 4 - YOFF, cz = (v[0][2] + v[1][2] + v[2][2] + v[3][2]) / 4;
      const c = [cx, cy, cz];
      cell = [0, 0, 0];
      for (let ax = 0; ax < 3; ax++) {
        const nv = FACE_N[f][ax];
        cell[ax] = nv > 0 ? Math.floor(c[ax] - 1e-3) : (nv < 0 ? Math.floor(c[ax] + 1e-3) : Math.floor(c[ax]));
      }
      cell[1] -= YMIN;
    }
    out.push({ f, cell, verts: v, n: nn, q });
  }
  return out;
}
function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function sameArr(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function counts(m) { return { sq: m.solid.vertexCount / 4, wq: m.water.vertexCount / 4 }; }
function faceDirCounts(g) { const c = [0, 0, 0, 0, 0, 0, 0]; for (const q of decode(g)) c[q.f < 0 ? 6 : q.f]++; return c; }
function colorsOf(g, qi) { const r = []; for (let k = 0; k < 4; k++) r.push(g.color[(qi * 4 + k) * 3]); return r; }
function near(a, b, e = 1e-6) { return Math.abs(a - b) <= e; }

// world used by several tests (generated terrain)
MC.gen.configure(GENCFG);
const gcache = new Map();
function chunkAt(cx, cz) {
  const k = cx + ',' + cz;
  let c = gcache.get(k);
  if (!c) { const blocks = new Uint8Array(16 * 16 * HT); const r = MC.gen.generateChunk(cx, cz, blocks); c = { blocks, heights: r.heights }; gcache.set(k, c); }
  return c;
}

// ---- basics -----------------------------------------------------------------------------------------------------------
test('empty padded gives empty meshes with zero-length arrays', () => {
  const m = mesh(emptyPadded());
  for (const g of [m.solid, m.water]) {
    assert.equal(g.vertexCount, 0); assert.equal(g.indexCount, 0);
    assert.equal(g.position.length, 0); assert.equal(g.uv.length, 0); assert.equal(g.color.length, 0); assert.equal(g.index.length, 0);
  }
});

test('single block = 6 faces / 24 vertices / 36 indices, one per direction, exact array lengths', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE);
  const m = mesh(p);
  assert.equal(m.solid.vertexCount, 24); assert.equal(m.solid.indexCount, 36);
  assert.equal(m.solid.position.length, 72); assert.equal(m.solid.uv.length, 48); assert.equal(m.solid.color.length, 72); assert.equal(m.solid.index.length, 36);
  assert.equal(m.water.vertexCount, 0);
  assert.deepEqual(faceDirCounts(m.solid), [1, 1, 1, 1, 1, 1, 0]);
  assert.equal(m.solid.index.constructor.name, 'Uint16Array');
  for (const q of decode(m.solid)) assert.deepEqual(q.cell, [5, 40, 7]);
});

test('positions: chunk-local x/z, world y = by + Y_OFF, top of layer 0 block is the legacy ground height', () => {
  const p = emptyPadded();
  put(p, 2, 32, 3, B.STONE);    // by = 0 -> top face at 0.4
  const m = mesh(p);
  let ymin = 1e9, ymax = -1e9;
  for (let i = 0; i < m.solid.vertexCount; i++) { ymin = Math.min(ymin, m.solid.position[i * 3 + 1]); ymax = Math.max(ymax, m.solid.position[i * 3 + 1]); }
  assert.ok(near(ymin, -0.6, 1e-5)); assert.ok(near(ymax, 0.4, 1e-5));
  const xs = [], zs = [];
  for (let i = 0; i < m.solid.vertexCount; i++) { xs.push(m.solid.position[i * 3]); zs.push(m.solid.position[i * 3 + 2]); }
  assert.equal(Math.min(...xs), 2); assert.equal(Math.max(...xs), 3); assert.equal(Math.min(...zs), 3); assert.equal(Math.max(...zs), 4);
});

test('two adjacent blocks hide the shared faces (10 faces), non-adjacent diagonal keeps all 12', () => {
  let p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 40, 7, B.DIRT);
  assert.equal(counts(mesh(p)).sq, 10);
  p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 8, B.DIRT);
  assert.equal(counts(mesh(p)).sq, 12);
  p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 5, 41, 7, B.STONE); put(p, 5, 42, 7, B.STONE);
  const d = faceDirCounts(mesh(p).solid);
  assert.deepEqual(d, [3, 3, 1, 1, 3, 3, 0]);
});

test('opaque block next to a cutout/cross/liquid neighbour still draws that face', () => {
  for (const other of [B.GLASS, B.OAK_LEAVES, B.TALL_GRASS, B.WATER, B.ICE, B.CACTUS]) {
    const p = emptyPadded();
    put(p, 5, 40, 7, B.STONE); put(p, 6, 40, 7, other);
    const m = mesh(p);
    const stoneFaces = decode(m.solid).filter((q) => q.cell && q.cell[0] === 5);
    assert.equal(stoneFaces.length, 6, 'stone must show all faces next to block ' + other);
  }
});

test('chunk border culling against padded neighbours via fillPadded', () => {
  const chunks = new Map();
  const mk = () => ({ blocks: new Uint8Array(16 * 16 * HT), heights: new Int16Array(256).fill(YMIN) });
  const set = (c, lx, ly, lz, id) => { c.blocks[((lx << 4) + lz) * HT + ly] = id; };
  const A = mk(), E = mk();
  set(A, 15, 50, 7, B.STONE);
  chunks.set('0,0', A); chunks.set('1,0', E);
  const at = (cx, cz) => chunks.get(cx + ',' + cz) || null;
  const p = M.makePadded();
  M.fillPadded(p, at, 0, 0);
  // neighbour air at the other side: face drawn (and the 8 other chunks missing but irrelevant)
  assert.equal(counts(mesh(p)).sq, 6 - 0);
  // neighbour block directly across the border: +X face hidden
  set(E, 0, 50, 7, B.STONE);
  M.fillPadded(p, at, 0, 0);
  let m = mesh(p);
  assert.deepEqual(faceDirCounts(m.solid), [0, 1, 1, 1, 1, 1, 0]);
  // meshing the neighbour chunk: its block hides -X, and it never emits A's block
  M.fillPadded(p, at, 1, 0);
  m = mesh(p);
  assert.deepEqual(faceDirCounts(m.solid), [1, 0, 1, 1, 1, 1, 0]);
  for (const q of decode(m.solid)) assert.deepEqual(q.cell, [0, 50, 7]);
  // a block on the far side of the border in a diagonal chunk
  const D = mk(); set(D, 0, 50, 0, B.STONE); chunks.set('1,1', D);
  const A2 = mk(); set(A2, 15, 50, 15, B.STONE); chunks.set('0,0', A2);
  M.fillPadded(p, at, 0, 0);
  assert.equal(p.blocks[pidx(17, 50, 17)], B.STONE);
  assert.equal(p.blocks[pidx(16, 50, 16)], B.STONE);
  assert.equal(p.blocks[pidx(1, 50, 1)], 0);
});

test('fillPadded maps all 9 chunks to the right padded cells (blocks and heights)', () => {
  const chunks = new Map();
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const blocks = new Uint8Array(16 * 16 * HT), heights = new Int16Array(256);
    for (let lx = 0; lx < 16; lx++) for (let lz = 0; lz < 16; lz++) {
      blocks[((lx << 4) + lz) * HT + 10] = 1 + ((dx + 1) * 3 + (dz + 1));       // 1..9 by chunk
      blocks[((lx << 4) + lz) * HT + 11] = 20 + lx;                              // marks lx
      blocks[((lx << 4) + lz) * HT + 12] = 40 + lz;                              // marks lz
      heights[(lx << 4) + lz] = lx * 10 + lz;
    }
    chunks.set((3 + dx) + ',' + (-4 + dz), { blocks, heights });
  }
  const p = M.makePadded();
  M.fillPadded(p, (cx, cz) => chunks.get(cx + ',' + cz) || null, 3, -4);
  for (let px = 0; px < 18; px++) for (let pz = 0; pz < 18; pz++) {
    const gx = px - 1, gz = pz - 1;       // chunk-local coordinates relative to centre chunk origin
    const dx = gx < 0 ? -1 : (gx > 15 ? 1 : 0), dz = gz < 0 ? -1 : (gz > 15 ? 1 : 0);
    const lx = gx & 15, lz = gz & 15;
    assert.equal(p.blocks[pidx(px, 10, pz)], 1 + ((dx + 1) * 3 + (dz + 1)));
    assert.equal(p.blocks[pidx(px, 11, pz)], 20 + lx);
    assert.equal(p.blocks[pidx(px, 12, pz)], 40 + lz);
    assert.equal(p.heights[px * 18 + pz], lx * 10 + lz);
  }
  assert.equal(p.missing, 0);
});

test('missing neighbour chunk = opaque: a full-stone chunk with no neighbours shows only its top (and no bottom)', () => {
  const blocks = new Uint8Array(16 * 16 * HT).fill(B.STONE);
  const c = { blocks, heights: new Int16Array(256).fill(95) };
  const p = M.makePadded();
  M.fillPadded(p, (cx, cz) => (cx === 0 && cz === 0 ? c : null), 0, 0);
  assert.equal(p.missing, 8);
  const m = mesh(p);
  assert.deepEqual(faceDirCounts(m.solid), [0, 0, 256, 0, 0, 0, 0]);
  // the same chunk with all 8 neighbours present and solid: still only the top
  const p2 = M.makePadded();
  M.fillPadded(p2, () => c, 0, 0);
  assert.deepEqual(faceDirCounts(mesh(p2).solid), [0, 0, 256, 0, 0, 0, 0]);
  // an edge block next to a missing chunk is not darkened by AO (255 is not an occluder)
  const p3 = emptyPadded();
  for (let pz = 0; pz < 18; pz++) p3.blocks.fill(MISSING, pidx(17, 0, pz), pidx(17, 0, pz) + HT);
  put(p3, 15, 40, 8, B.STONE);
  const m3 = mesh(p3);
  const top = decode(m3.solid).find((q) => q.f === 2);
  for (const v of colorsOf(m3.solid, top.q)) assert.ok(near(v, 1, 1e-6), 'edge top face next to missing chunk must be fully bright, got ' + v);
});

test('vertical world limits: top face of layer 127 is drawn, bottom face of layer 0 is not', () => {
  const p = emptyPadded();
  put(p, 4, 127, 4, B.STONE); put(p, 9, 0, 9, B.STONE);
  const m = mesh(p);
  const q = decode(m.solid);
  assert.equal(q.filter((x) => x.cell[1] === 127).length, 6);
  const low = q.filter((x) => x.cell[1] === 0);
  assert.equal(low.length, 5);
  assert.ok(!low.some((x) => x.f === 3));
  // no NaNs and nothing outside the legal y range
  for (let i = 0; i < m.solid.vertexCount; i++) {
    const y = m.solid.position[i * 3 + 1];
    assert.ok(y >= YMIN + YOFF - 1e-5 && y <= 95 + 1 + YOFF + 1e-5, 'y out of range ' + y);
  }
});

// ---- cull rules -------------------------------------------------------------------------------------------------------
test('leaves: cullSame hides faces between same leaves, different leaves and stone still draw', () => {
  let p = emptyPadded();
  put(p, 5, 40, 7, B.OAK_LEAVES); put(p, 6, 40, 7, B.OAK_LEAVES);
  assert.equal(counts(mesh(p)).sq, 10);
  p = emptyPadded();
  put(p, 5, 40, 7, B.OAK_LEAVES); put(p, 6, 40, 7, B.BIRCH_LEAVES);
  assert.equal(counts(mesh(p)).sq, 12);
  // leaves next to stone: leaf face toward stone culled, stone face toward leaf drawn
  p = emptyPadded();
  put(p, 5, 40, 7, B.OAK_LEAVES); put(p, 6, 40, 7, B.STONE);
  const q = decode(mesh(p).solid);
  assert.equal(q.filter((x) => x.cell[0] === 5).length, 5);
  assert.equal(q.filter((x) => x.cell[0] === 6).length, 6);
  // a 3x3x3 block of leaves has only its surface: 6*9 faces
  p = emptyPadded();
  for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) for (let z = 0; z < 3; z++) put(p, 4 + x, 40 + y, 4 + z, B.OAK_LEAVES);
  assert.equal(counts(mesh(p)).sq, 54);
});

test('glass and ice: same-id faces culled, drawn against air and other blocks; opaque blocks cull glass faces', () => {
  let p = emptyPadded();
  put(p, 5, 40, 7, B.GLASS); put(p, 6, 40, 7, B.GLASS); put(p, 7, 40, 7, B.GLASS);
  assert.equal(counts(mesh(p)).sq, 14);
  p = emptyPadded();
  put(p, 5, 40, 7, B.GLASS); put(p, 6, 40, 7, B.ICE);
  assert.equal(counts(mesh(p)).sq, 12);
  p = emptyPadded();
  put(p, 5, 40, 7, B.GLASS); put(p, 6, 40, 7, B.STONE);
  const q = decode(mesh(p).solid);
  assert.equal(q.filter((x) => x.cell[0] === 5).length, 5);
  assert.equal(q.filter((x) => x.cell[0] === 6).length, 6);
  p = emptyPadded();
  put(p, 5, 40, 7, B.ICE); put(p, 5, 41, 7, B.ICE);
  assert.equal(counts(mesh(p)).sq, 10);
});

test('cactus stack: inner faces hidden (cullSame)', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.CACTUS); put(p, 5, 41, 7, B.CACTUS); put(p, 5, 42, 7, B.CACTUS);
  assert.equal(counts(mesh(p)).sq, 14);
});

test('cross plants: 4 quads each into the solid geometry, vertical, two crossing planes, both sides', () => {
  for (const id of [B.TALL_GRASS, B.DANDELION, B.POPPY, B.DEAD_BUSH, B.TORCH]) {
    const p = emptyPadded();
    put(p, 5, 40, 7, id);
    const m = mesh(p);
    assert.equal(m.solid.vertexCount, 16); assert.equal(m.solid.indexCount, 24); assert.equal(m.water.vertexCount, 0);
    const qs = decode(m.solid);
    const dirs = qs.map((q) => q.n.map((v) => Math.round(v * 1000) / 1000).join(','));
    for (const q of qs) assert.ok(Math.abs(q.n[1]) < 1e-6, 'plant quads are vertical');
    const set = new Set(dirs);
    assert.equal(set.size, 4, 'four distinct facings: ' + dirs.join(' | '));
    // opposite pairs
    for (const a of qs) assert.ok(qs.some((b) => near(a.n[0], -b.n[0], 1e-4) && near(a.n[2], -b.n[2], 1e-4)));
    // inside the cell
    for (let i = 0; i < 16; i++) {
      const x = m.solid.position[i * 3], y = m.solid.position[i * 3 + 1], z = m.solid.position[i * 3 + 2];
      assert.ok(x >= 5 && x <= 6 && z >= 7 && z <= 8 && y >= worldY(40) - 1e-5 && y <= worldY(41) + 1e-5);
    }
  }
});

test('cross plant does not hide neighbours and is not hidden by them', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 5, 41, 7, B.TALL_GRASS); put(p, 6, 41, 7, B.STONE);
  const m = mesh(p);
  assert.equal(m.solid.vertexCount / 4, 16, 'stone 6 + stone 6 + plant 4');
});

test('water: top lowered by 0.125, side height 0.875, no bottom face, goes to the water geometry', () => {
  const p = emptyPadded();
  put(p, 5, 31, 7, B.WATER);       // by = -1
  const m = mesh(p);
  assert.equal(m.solid.vertexCount, 0);
  assert.equal(m.water.vertexCount, 20);
  assert.deepEqual(faceDirCounts(m.water), [1, 1, 1, 0, 1, 1, 0]);
  const base = worldY(31);
  for (const q of decode(m.water)) {
    if (q.f === 2) for (const v of q.verts) assert.ok(near(v[1], base + 0.875, 1e-4), 'top at 7/8, got ' + (v[1] - base));
    else { const ys = q.verts.map((v) => v[1]); assert.ok(near(Math.min(...ys), base, 1e-4) && near(Math.max(...ys), base + 0.875, 1e-4)); }
  }
});

test('water: water-water faces culled, water under water is full height, opaque neighbours cull, stacked column', () => {
  let p = emptyPadded();
  put(p, 5, 31, 7, B.WATER); put(p, 6, 31, 7, B.WATER);
  assert.equal(counts(mesh(p)).wq, 8);
  p = emptyPadded();
  put(p, 5, 30, 7, B.WATER); put(p, 5, 31, 7, B.WATER); put(p, 5, 32, 7, B.WATER);
  const m = mesh(p);
  assert.deepEqual(faceDirCounts(m.water), [3, 3, 1, 0, 3, 3, 0]);
  const lower = decode(m.water).filter((q) => q.f === 0 && q.cell[1] === 30)[0];
  assert.ok(near(Math.max(...lower.verts.map((v) => v[1])), worldY(31), 1e-4), 'water with water above is full height');
  const topq = decode(m.water).filter((q) => q.f === 2)[0];
  assert.ok(near(topq.verts[0][1], worldY(32) + 0.875, 1e-4));
  // water in a stone pit: only the top face remains, stone faces toward water are drawn
  p = emptyPadded();
  for (let x = 4; x <= 6; x++) for (let z = 6; z <= 8; z++) for (let y = 29; y <= 31; y++) put(p, x, y, z, B.STONE);
  put(p, 5, 31, 7, B.WATER);
  const mm = mesh(p);
  assert.deepEqual(faceDirCounts(mm.water), [0, 0, 1, 0, 0, 0, 0]);
  const sd = decode(mm.solid).filter((q) => q.cell[0] === 4 && q.cell[1] === 31 && q.cell[2] === 7);
  assert.ok(sd.some((q) => q.f === 0), 'pit wall faces the water');
  // water next to a missing chunk: culled at the border
  p = emptyPadded();
  for (let pz = 0; pz < 18; pz++) p.blocks.fill(MISSING, pidx(17, 0, pz), pidx(17, 0, pz) + HT);
  put(p, 15, 31, 7, B.WATER);
  assert.equal(faceDirCounts(mesh(p).water)[0], 0);
});

test('water never draws toward solid cutouts (no z-fight with leaves/glass/ice)', () => {
  for (const other of [B.OAK_LEAVES, B.GLASS, B.ICE, B.STONE]) {
    const p = emptyPadded();
    put(p, 5, 31, 7, B.WATER); put(p, 6, 31, 7, other);
    const wd = faceDirCounts(mesh(p).water);
    assert.equal(wd[0], 0);
    assert.equal(wd[1], 1);
  }
  const p = emptyPadded();
  put(p, 5, 31, 7, B.WATER); put(p, 6, 31, 7, B.TALL_GRASS);
  assert.equal(faceDirCounts(mesh(p).water)[0], 1);
});

test('water faces use the water tile and the lowered side only maps the matching part of the tile', () => {
  const p = emptyPadded();
  put(p, 5, 31, 7, B.WATER);
  const m = mesh(p);
  const r = MC.atlas.uvRect(MC.TILE.water);
  const qs = decode(m.water);
  for (const q of qs) {
    for (let k = 0; k < 4; k++) {
      const u = m.water.uv[(q.q * 4 + k) * 2], v = m.water.uv[(q.q * 4 + k) * 2 + 1];
      assert.ok(u >= r[0] - 1e-6 && u <= r[2] + 1e-6 && v >= r[1] - 1e-6 && v <= r[3] + 1e-6);
    }
  }
  const side = qs.find((q) => q.f === 0);
  const vs = []; for (let k = 0; k < 4; k++) vs.push(m.water.uv[(side.q * 4 + k) * 2 + 1]);
  assert.ok(near(Math.max(...vs) - Math.min(...vs), (r[3] - r[1]) * 0.875, 1e-5));
});

// ---- texture orientation ----------------------------------------------------------------------------------------------
test('uv orientation: sides upright, top texture up = -Z (u = +X), bottom up = +Z', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.GRASS_BLOCK);
  const m = mesh(p), g = m.solid;
  for (const q of decode(g)) {
    const uv = []; for (let k = 0; k < 4; k++) uv.push([g.uv[(q.q * 4 + k) * 2], g.uv[(q.q * 4 + k) * 2 + 1]]);
    const tile = q.f === 2 ? MC.TILE.grass_top : (q.f === 3 ? MC.TILE.dirt : MC.TILE.grass_side);
    const r = MC.atlas.uvRect(tile);
    for (const [u, v] of uv) { assert.ok(u === r[0] || u === r[2]); assert.ok(v === r[1] || v === r[3]); }
    // gradient of u and v over the face (in world axes)
    const grad = (comp) => { // axis index of the world direction in which texture coordinate `comp` increases
      const a = [0, 0, 0];
      for (let k = 0; k < 4; k++) for (let ax = 0; ax < 3; ax++) a[ax] += (comp === 0 ? uv[k][0] - (r[0] + r[2]) / 2 : uv[k][1] - (r[1] + r[3]) / 2) * (q.verts[k][ax] - (q.verts[0][ax] + q.verts[2][ax]) / 2);
      return a.map((x) => Math.round(x * 1e3) / 1e3);
    };
    const gu = grad(0), gv = grad(1);
    const dirOf = (a) => { let b = 0; for (let i = 1; i < 3; i++) if (Math.abs(a[i]) > Math.abs(a[b])) b = i; return (a[b] > 0 ? '+' : '-') + 'XYZ'[b]; };
    const exp = [['-Z', '+Y'], ['+Z', '+Y'], ['+X', '-Z'], ['+X', '+Z'], ['+X', '+Y'], ['-X', '+Y']][q.f];
    assert.equal(dirOf(gu), exp[0], 'u direction of face ' + M.FACES[q.f]);
    assert.equal(dirOf(gv), exp[1], 'v direction of face ' + M.FACES[q.f]);
  }
});

test('every quad uses its own block face tile and stays inside that tile rect (real terrain)', () => {
  const p = M.makePadded();
  for (const [cx, cz] of [[0, 0], [7, -5], [-9, 4]]) {
    M.fillPadded(p, chunkAt, cx, cz);
    const m = mesh(p);
    const blocks = chunkAt(cx, cz).blocks;
    for (const [g, isWater] of [[m.solid, false], [m.water, true]]) {
      for (const q of decode(g)) {
        const tiles = new Set();
        const ids = [];
        if (q.f >= 0) {
          const id = blocks[((q.cell[0] << 4) + q.cell[2]) * HT + q.cell[1]];
          const t = MC.BLOCKS[id].tiles;
          tiles.add(q.f === 2 ? t.top : (q.f === 3 ? t.bottom : t.side));
          ids.push(id);
        } else {
          // cross plant: locate by centre
          const cxm = Math.floor((q.verts[0][0] + q.verts[2][0]) / 2), czm = Math.floor((q.verts[0][2] + q.verts[2][2]) / 2);
          const lyc = Math.floor(q.verts[0][1] - YOFF - YMIN + 1e-3);
          const id = blocks[((cxm << 4) + czm) * HT + lyc];
          assert.equal(MC.SHAPE[id], 2);
          tiles.add(MC.BLOCKS[id].tiles.side);
        }
        const r = MC.atlas.uvRect([...tiles][0]);
        for (let k = 0; k < 4; k++) {
          const u = g.uv[(q.q * 4 + k) * 2], v = g.uv[(q.q * 4 + k) * 2 + 1];
          assert.ok(u >= r[0] - 1e-6 && u <= r[2] + 1e-6 && v >= r[1] - 1e-6 && v <= r[3] + 1e-6, 'uv inside tile rect');
        }
        assert.ok(!isWater || ids.every((id) => id === B.WATER));
      }
    }
  }
});

// ---- AO ---------------------------------------------------------------------------------------------------------------
const AOF = [0.45, 0.65, 0.82, 1.0];
function topFaceColors(p, cellX, cellY, cellZ, opts) {
  const m = mesh(p, opts);
  const q = decode(m.solid).find((x) => x.f === 2 && x.cell[0] === cellX && x.cell[1] === cellY && x.cell[2] === cellZ);
  assert.ok(q, 'top face present');
  return { col: colorsOf(m.solid, q.q), idx: Array.from(m.solid.index.slice(q.q * 6, q.q * 6 + 6)).map((i) => i - q.q * 4), verts: q.verts };
}
function vertexAt(res, x, z) { return res.verts.findIndex((v) => Math.abs(v[0] - x) < 1e-6 && Math.abs(v[2] - z) < 1e-6); }

test('AO: unoccluded top face is fully bright, one side occluder darkens exactly the two touching vertices', () => {
  let p = emptyPadded();
  put(p, 5, 40, 7, B.STONE);
  let r = topFaceColors(p, 5, 40, 7, { sky: false });
  r.col.forEach((c) => assert.ok(near(c, 1.0)));
  p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 7, B.STONE);         // occluder on the +X side above the top face
  r = topFaceColors(p, 5, 40, 7, { sky: false });
  const e = [vertexAt(r, 6, 7), vertexAt(r, 6, 8)], w = [vertexAt(r, 5, 7), vertexAt(r, 5, 8)];
  e.forEach((k) => assert.ok(near(r.col[k], AOF[2]), 'side occluder: ao 2 -> 0.82, got ' + r.col[k]));
  w.forEach((k) => assert.ok(near(r.col[k], 1.0)));
});

test('AO: corner-only occluder darkens one vertex to ao 2, two sides at one vertex gives ao 0 (0.45)', () => {
  let p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 6, B.STONE);         // diagonal (+X,-Z)
  let r = topFaceColors(p, 5, 40, 7, { sky: false });
  const k = vertexAt(r, 6, 7);
  r.col.forEach((c, i) => assert.ok(near(c, i === k ? AOF[2] : 1.0), 'vertex ' + i + ' = ' + c));
  p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 7, B.STONE); put(p, 5, 41, 6, B.STONE);   // both sides of corner (6,7)
  r = topFaceColors(p, 5, 40, 7, { sky: false });
  const kk = vertexAt(r, 6, 7);
  assert.ok(near(r.col[kk], AOF[0]), 'both sides -> ao 0, got ' + r.col[kk]);
  // the two vertices touching one occluder only are ao 2
  assert.ok(near(r.col[vertexAt(r, 6, 8)], AOF[2]) && near(r.col[vertexAt(r, 5, 7)], AOF[2]));
  assert.ok(near(r.col[vertexAt(r, 5, 8)], 1.0));
  // ... and a fully walled in vertex with the corner too is still ao 0
  put(p, 6, 41, 6, B.STONE);
  r = topFaceColors(p, 5, 40, 7, { sky: false });
  assert.ok(near(r.col[vertexAt(r, 6, 7)], AOF[0]));
  // three occluders around a vertex in a row: side+side+corner = 3 count -> clamps to 0 via the both-sides rule; side only twice (diagonal sides) etc.
  p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 7, B.STONE); put(p, 6, 41, 6, B.STONE);   // side1 + corner
  r = topFaceColors(p, 5, 40, 7, { sky: false });
  assert.ok(near(r.col[vertexAt(r, 6, 7)], AOF[1]), 'one side + corner = 2 occluders -> ao 1 (0.65)');
});

test('AO: diagonal flip follows the 0fps rule (flip iff ao[1]+ao[3] > ao[0]+ao[2]) for many configurations', () => {
  const rng = MC.rng(99);
  let flipped = 0, plain = 0;
  for (let t = 0; t < 120; t++) {
    const p = emptyPadded();
    put(p, 5, 40, 7, B.STONE);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if ((dx || dz) && rng() < 0.4) put(p, 5 + dx, 41, 7 + dz, B.DIRT);
    const m = mesh(p, { sky: false });
    const q = decode(m.solid).find((x) => x.f === 2 && x.cell[0] === 5 && x.cell[1] === 40);
    const ao = [0, 1, 2, 3].map((k) => {
      const v = q.verts[k], sx = v[0] > 5.5 ? 1 : -1, sz = v[2] > 7.5 ? 1 : -1;
      const s1 = get(p, 5 + sx, 41, 7) !== 0, s2 = get(p, 5, 41, 7 + sz) !== 0, c = get(p, 5 + sx, 41, 7 + sz) !== 0;
      return s1 && s2 ? 0 : 3 - (s1 ? 1 : 0) - (s2 ? 1 : 0) - (c ? 1 : 0);
    });
    const col = colorsOf(m.solid, q.q);
    col.forEach((c, k) => assert.ok(near(c, AOF[ao[k]], 1e-6), 'AO colour of vertex ' + k));
    const idx = Array.from(m.solid.index.slice(q.q * 6, q.q * 6 + 6)).map((i) => i - q.q * 4);
    const flip = ao[1] + ao[3] > ao[0] + ao[2];
    assert.deepEqual(idx, flip ? [1, 2, 3, 1, 3, 0] : [0, 1, 2, 0, 2, 3]);
    if (flip) flipped++; else plain++;
  }
  assert.ok(flipped > 5 && plain > 5, `both triangulations exercised (${flipped}/${plain})`);
});

test('AO: a lone dark corner keeps the dark vertex in one triangle only (diagonal avoids it)', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 6, B.STONE);
  const r = topFaceColors(p, 5, 40, 7, { sky: false });
  const dark = vertexAt(r, 6, 7);
  // triangles of the quad: the diagonal used must not touch the dark vertex
  const t1 = r.idx.slice(0, 3), t2 = r.idx.slice(3, 6);
  const shared = t1.filter((i) => t2.includes(i));
  assert.equal(shared.length, 2);
  assert.ok(!shared.includes(dark), 'diagonal must not go through the single dark vertex');
});

test('AO ignores non-opaque blocks (leaves, glass, plants, water) and can be disabled', () => {
  for (const id of [B.OAK_LEAVES, B.GLASS, B.TALL_GRASS, B.WATER, B.ICE]) {
    const p = emptyPadded();
    put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 7, id);
    const r = topFaceColors(p, 5, 40, 7, { sky: false });
    r.col.forEach((c) => assert.ok(near(c, 1.0)));
  }
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE); put(p, 6, 41, 7, B.STONE);
  const r = topFaceColors(p, 5, 40, 7, { sky: false, ao: false });
  r.col.forEach((c) => assert.ok(near(c, 1.0)));
});

test('face shade: top 1.0, +-Z 0.8, +-X 0.6, bottom 0.5 (no AO, full sky)', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE);
  const m = mesh(p);
  const exp = [0.6, 0.6, 1.0, 0.5, 0.8, 0.8];
  for (const q of decode(m.solid)) for (const c of colorsOf(m.solid, q.q)) assert.ok(near(c, exp[q.f], 1e-6), `face ${q.f}: ${c}`);
});

test('light emitters (glowstone) are full bright regardless of face and sky', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.GLOWSTONE);
  for (let px = 0; px < 18; px++) for (let pz = 0; pz < 18; pz++) p.heights[px * 18 + pz] = 90;
  const m = mesh(p);
  for (let i = 0; i < m.solid.color.length; i++) assert.equal(m.solid.color[i], 1);
});

// ---- skylight ---------------------------------------------------------------------------------------------------------
test('skylight: 1.0 above the column height, linear -0.11 per block below it, floor 0.18; uses the neighbour column for side faces', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.STONE);
  const set = (lx, lz, h) => { p.heights[(lx + 1) * 18 + (lz + 1)] = h; };
  const topColor = () => topFaceColors(p, 5, 40, 7, { ao: false }).col[0];
  const yb = 40 + YMIN;      // by of the block = 8; top face outside cell = by+1 = 9
  set(5, 7, yb);             // block itself is the top: outside cell above -> 1.0
  assert.ok(near(topColor(), 1.0));
  set(5, 7, yb + 4);         // overhang 3 blocks above the outside cell (h=12, y=9 -> d=3)
  assert.ok(near(topColor(), 1 - 0.11 * 3, 1e-6), 'got ' + topColor());
  set(5, 7, yb + 40);
  assert.ok(near(topColor(), 0.18, 1e-6));
  // side face: +X face reads the (6,7) column
  set(5, 7, yb); set(6, 7, yb + 2);      // outside cell by=8, h=10 -> d=2
  const m = mesh(p, { ao: false });
  const side = decode(m.solid).find((q) => q.f === 0);
  assert.ok(near(colorsOf(m.solid, side.q)[0], 0.6 * (1 - 0.22), 1e-6));
  const west = decode(m.solid).find((q) => q.f === 1);
  assert.ok(near(colorsOf(m.solid, west.q)[0], 0.6, 1e-6));
  const noSky = mesh(p, { ao: false, sky: false });
  assert.ok(near(colorsOf(noSky.solid, decode(noSky.solid).find((q) => q.f === 0).q)[0], 0.6, 1e-6));
});

test('skylight darkens cave floors under a real overhang built from blocks', () => {
  const p = emptyPadded();
  for (let x = 2; x <= 8; x++) for (let z = 2; z <= 8; z++) { put(p, x, 30, z, B.STONE); put(p, x, 36, z, B.STONE); p.heights[(x + 1) * 18 + z + 1] = 36 + YMIN; }
  const m = mesh(p, { ao: false });
  const qs = decode(m.solid);
  const floor = qs.find((q) => q.f === 2 && q.cell[1] === 30 && q.cell[0] === 5 && q.cell[2] === 5);
  const roof = qs.find((q) => q.f === 2 && q.cell[1] === 36 && q.cell[0] === 5 && q.cell[2] === 5);
  const fc = colorsOf(m.solid, floor.q)[0], rc = colorsOf(m.solid, roof.q)[0];
  assert.ok(near(rc, 1.0));
  assert.ok(near(fc, 1 - 0.11 * 5, 1e-6), 'floor under a roof 6 above: ' + fc);
  assert.ok(fc < rc);
});

test('plants are lit by their own cell column', () => {
  const p = emptyPadded();
  put(p, 5, 40, 7, B.POPPY);
  p.heights[6 * 18 + 8] = 40 + YMIN + 3;
  const m = mesh(p);
  assert.ok(near(m.solid.color[0], 1 - 0.33, 1e-6));
  const q = emptyPadded(); put(q, 5, 40, 7, B.TORCH); q.heights[6 * 18 + 8] = 95;
  assert.equal(mesh(q).solid.color[0], 1);
});

// ---- geometry invariants ----------------------------------------------------------------------------------------------
function checkInvariants(m, label) {
  for (const [name, g] of [['solid', m.solid], ['water', m.water]]) {
    const L = label + ' ' + name;
    assert.equal(g.position.length, g.vertexCount * 3, L); assert.equal(g.uv.length, g.vertexCount * 2, L);
    assert.equal(g.color.length, g.vertexCount * 3, L); assert.equal(g.index.length, g.indexCount, L);
    assert.equal(g.vertexCount % 4, 0, L); assert.equal(g.indexCount, g.vertexCount / 4 * 6, L);
    assert.equal(g.index.constructor.name, g.vertexCount <= 65535 ? 'Uint16Array' : 'Uint32Array', L);
    assert.equal(g.position.constructor.name, 'Float32Array');
    for (let i = 0; i < g.indexCount; i++) assert.ok(g.index[i] < g.vertexCount, L + ' index range');
    for (let i = 0; i < g.position.length; i++) assert.ok(Number.isFinite(g.position[i]), L + ' finite');
    for (let i = 0; i < g.vertexCount; i++) {
      const x = g.position[i * 3], y = g.position[i * 3 + 1], z = g.position[i * 3 + 2];
      assert.ok(x >= 0 && x <= 16 && z >= 0 && z <= 16, L + ' xz in chunk');
      assert.ok(y >= YMIN + YOFF - 1e-4 && y <= 95 + 1 + YOFF + 1e-4, L + ' y in world');
      assert.ok(g.color[i * 3] >= 0.5 * 0.18 * 0.45 - 1e-6 && g.color[i * 3] <= 1 + 1e-6, L + ' color range ' + g.color[i * 3]);
      assert.equal(g.color[i * 3], g.color[i * 3 + 1]); assert.equal(g.color[i * 3], g.color[i * 3 + 2]);
    }
    // quad structure: every quad's indices are within its own 4 vertices
    for (let q = 0; q < g.vertexCount / 4; q++) for (let k = 0; k < 6; k++) { const v = g.index[q * 6 + k]; assert.ok(v >= q * 4 && v < q * 4 + 4); }
  }
}

test('invariants on generated terrain: counts, index range, bounds, colours, index types, exact lengths', () => {
  const p = M.makePadded();
  for (const [cx, cz] of [[0, 0], [3, 2], [-7, 5], [12, -9], [25, 25]]) {
    M.fillPadded(p, chunkAt, cx, cz);
    const m = mesh(p);
    checkInvariants(m, `chunk ${cx},${cz}`);
    assert.ok(m.solid.vertexCount > 0);
  }
});

test('winding: every quad (and both of its triangles, flipped or not) faces outward; cross quads face their diagonal', () => {
  const p = M.makePadded();
  let flips = 0, water = 0, crossQuads = 0, total = 0;
  for (const [cx, cz] of [[0, 0], [3, 2], [-7, 5], [12, -9], [-3, -4]]) {
    M.fillPadded(p, chunkAt, cx, cz);
    const m = mesh(p);
    for (const g of [m.solid, m.water]) {
      const P = g.position;
      for (const q of decode(g)) {
        total++;
        // per-triangle geometric normals as actually indexed
        const tri = (a, b, c) => { const A = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]]; return cross(sub([P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], A), sub([P[c * 3], P[c * 3 + 1], P[c * 3 + 2]], A)); };
        const i = q.q * 6;
        const n1 = tri(g.index[i], g.index[i + 1], g.index[i + 2]), n2 = tri(g.index[i + 3], g.index[i + 4], g.index[i + 5]);
        if (g.index[i] !== q.q * 4) flips++;
        let ex;
        if (q.f >= 0) ex = FACE_N[q.f]; else ex = q.n;
        for (const n of [n1, n2]) {
          const l = Math.hypot(n[0], n[1], n[2]);
          assert.ok(l > 1e-6, 'non-degenerate triangle');
          assert.ok((n[0] * ex[0] + n[1] * ex[1] + n[2] * ex[2]) / l > 0.999, 'triangle normal equals face direction');
        }
        if (q.f < 0) { crossQuads++; assert.ok(Math.abs(q.n[1]) < 1e-6); assert.ok(Math.abs(Math.abs(q.n[0]) - Math.SQRT1_2) < 1e-4 && Math.abs(Math.abs(q.n[2]) - Math.SQRT1_2) < 1e-4); }
        // planarity of the quad
        const d = sub(q.verts[3], q.verts[0]); const nn = q.n;
        assert.ok(Math.abs(d[0] * nn[0] + d[1] * nn[1] + d[2] * nn[2]) < 1e-4, 'planar');
      }
      if (g === m.water) water += g.vertexCount;
    }
  }
  assert.ok(flips > 10, 'AO flips occur on real terrain: ' + flips);
  assert.ok(crossQuads > 4, 'cross plants present in sample: ' + crossQuads);
  assert.ok(water > 0, 'water present in sample');
  assert.ok(total > 3000);
});

test('no duplicate or degenerate quads on terrain', () => {
  const p = M.makePadded();
  for (const [cx, cz] of [[0, 0], [-7, 5], [12, -9]]) {
    M.fillPadded(p, chunkAt, cx, cz);
    const m = mesh(p);
    for (const g of [m.solid, m.water]) {
      const seen = new Set();
      for (const q of decode(g)) {
        const key = q.verts.map((v) => v.map((x) => Math.round(x * 1000)).join(',')).sort().join('|') + '#' + q.n.map((x) => Math.round(x * 100)).join(',');
        assert.ok(!seen.has(key), 'duplicate quad ' + key);
        seen.add(key);
      }
    }
  }
});

test('determinism: same input gives identical output, also after meshing something else in between (scratch reuse)', () => {
  const p = M.makePadded();
  M.fillPadded(p, chunkAt, 3, 2);
  const a = mesh(p);
  const keep = { s: [a.solid.position.slice(), a.solid.uv.slice(), a.solid.color.slice(), a.solid.index.slice()], w: [a.water.position.slice(), a.water.uv.slice(), a.water.color.slice(), a.water.index.slice()] };
  M.fillPadded(p, chunkAt, -7, 5); mesh(p);
  M.fillPadded(p, chunkAt, 3, 2);
  const b = mesh(p);
  const names = ['position', 'uv', 'color', 'index'];
  names.forEach((n, i) => { assert.ok(sameArr(keep.s[i], b.solid[n]), 'solid ' + n); assert.ok(sameArr(keep.w[i], b.water[n]), 'water ' + n); });
  // results of an earlier call are not clobbered by later calls (exact-size copies, not scratch views)
  names.forEach((n, i) => { assert.ok(sameArr(keep.s[i], a.solid[n]), 'earlier result intact: ' + n); });
  assert.notEqual(a.solid.position.buffer, b.solid.position.buffer);
});

test('large meshes switch to Uint32 indices (checkerboard chunk) and stay valid', () => {
  const p = emptyPadded();
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < 128; y++) if (((x + y + z) & 1) === 0) put(p, x, y, z, B.STONE);
  const m = mesh(p);
  assert.ok(m.solid.vertexCount > 65535);
  assert.equal(m.solid.index.constructor.name, 'Uint32Array');
  checkInvariants(m, 'checker');
  // scratch growth worked: the exact expected face count
  // every stone block of the checkerboard shows all 6 faces except the ones against the world floor / padded borders (air in padded)
  assert.equal(m.solid.vertexCount / 4, 16384 * 6 - 128);   // 128 bottom faces of layer 0 culled (floor); borders are air in this test
  // a following small mesh must not inherit the big buffers
  const small = mesh(emptyPadded());
  assert.equal(small.solid.vertexCount, 0);
  const p2 = emptyPadded(); put(p2, 1, 1, 1, B.STONE);
  assert.equal(mesh(p2).solid.index.constructor.name, 'Uint16Array');
});

// ---- brute-force cross-check --------------------------------------------------------------------------------------------
function reference(p) {
  const faces = new Set();
  const D = FACE_N;
  const idAt = (x, y, z) => { // x,z in -1..16 (padded), y any
    if (y < 0) return MISSING;
    if (y > 127) return 0;
    return p.blocks[pidx(x + 1, y, z + 1)];
  };
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < 128; y++) {
    const id = idAt(x, y, z);
    if (id === 0) continue;
    const shape = MC.SHAPE[id];
    if (shape === 2) { faces.add(`${x},${y},${z},cross`); continue; }
    for (let f = 0; f < 6; f++) {
      const nb = idAt(x + D[f][0], y + D[f][1], z + D[f][2]);
      const nbOpaque = nb === MISSING || MC.OPAQUE[nb];
      if (shape === 1) {
        if (nbOpaque) continue;
        if (MC.CULLSAME[id] && nb === id) continue;
        faces.add(`${x},${y},${z},${f},s`);
      } else if (shape === 3) {
        if (f === 3) continue;
        if (nb === MISSING || MC.LIQUID[nb] || MC.SOLID[nb] || MC.OPAQUE[nb]) continue;
        faces.add(`${x},${y},${z},${f},w`);
      }
    }
  }
  return faces;
}
function meshFaces(m) {
  const set = new Set(); let dup = 0;
  for (const [g, tag] of [[m.solid, 's'], [m.water, 'w']]) {
    const crossCount = new Map();
    for (const q of decode(g)) {
      if (q.f >= 0) {
        const key = `${q.cell[0]},${q.cell[1]},${q.cell[2]},${q.f},${tag}`;
        if (set.has(key)) dup++;
        set.add(key);
      } else {
        const cx = Math.floor((q.verts[0][0] + q.verts[2][0]) / 2), cz = Math.floor((q.verts[0][2] + q.verts[2][2]) / 2);
        const cy = Math.floor(q.verts[0][1] - YOFF - YMIN + 1e-3);
        const k = `${cx},${cy},${cz},cross`;
        crossCount.set(k, (crossCount.get(k) || 0) + 1);
      }
    }
    for (const [k, n] of crossCount) { assert.equal(n, 4, 'cross cell emits exactly 4 quads ' + k); set.add(k); }
  }
  assert.equal(dup, 0, 'duplicate faces');
  return set;
}

test('randomised cross-check against a brute-force reference mesher (30 random chunks incl. borders and missing chunks)', () => {
  const palette = [0, 0, 0, B.STONE, B.STONE, B.DIRT, B.GLASS, B.OAK_LEAVES, B.BIRCH_LEAVES, B.WATER, B.WATER, B.TALL_GRASS, B.CACTUS, B.ICE, B.GLOWSTONE, B.TORCH, B.SAND, B.OAK_LOG];
  for (let seed = 1; seed <= 30; seed++) {
    const rng = MC.rng(seed * 7919);
    const p = emptyPadded();
    const yLo = Math.floor(rng() * 100) + 1, span = 3 + Math.floor(rng() * 5);
    const density = 0.25 + rng() * 0.6;
    for (let px = 0; px < 18; px++) for (let pz = 0; pz < 18; pz++) for (let y = yLo; y < yLo + span; y++) {
      if (rng() < density) p.blocks[pidx(px, y, pz)] = palette[Math.floor(rng() * palette.length)];
    }
    if (seed % 5 === 0) for (let pz = 0; pz < 18; pz++) p.blocks.fill(MISSING, pidx(17, 0, pz), pidx(17, 0, pz) + HT);   // a missing east chunk
    if (seed % 6 === 0) { for (let y = 0; y < 3; y++) for (let px = 0; px < 18; px++) for (let pz = 0; pz < 18; pz++) p.blocks[pidx(px, y, pz)] = B.STONE; }  // touches the floor
    if (seed === 7) for (let px = 0; px < 18; px++) for (let pz = 0; pz < 18; pz++) p.blocks[pidx(px, 127, pz)] = palette[3 + (px + pz) % 5];  // world top
    const m = mesh(p, seed % 2 ? undefined : { ao: false, sky: false });
    checkInvariants(m, 'random ' + seed);
    const got = meshFaces(m), want = reference(p);
    const missing = [...want].filter((k) => !got.has(k)), extra = [...got].filter((k) => !want.has(k));
    assert.deepEqual([missing.slice(0, 5), extra.slice(0, 5)], [[], []], `seed ${seed}: missing/extra faces (${want.size} expected)`);
    assert.equal(got.size, want.size);
  }
});

// ---- performance ------------------------------------------------------------------------------------------------------
test('performance: <= 6 ms per chunk average (fill + mesh) on generated terrain', () => {
  const p = M.makePadded();
  const list = [];
  for (let cz = -10; cz < 14; cz += 3) for (let cx = -10; cx < 14; cx += 3) list.push([cx, cz]);
  for (const [cx, cz] of list) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) chunkAt(cx + dx, cz + dz); // warm generation cache (generation is not part of the budget)
  for (const [cx, cz] of list.slice(0, 6)) { M.fillPadded(p, chunkAt, cx, cz); mesh(p); }   // warm-up JIT
  let t0 = process.hrtime.bigint(), worst = 0, quads = 0;
  for (const [cx, cz] of list) {
    const a = process.hrtime.bigint();
    M.fillPadded(p, chunkAt, cx, cz);
    const m = mesh(p);
    const b = Number(process.hrtime.bigint() - a) / 1e6;
    worst = Math.max(worst, b); quads += m.solid.vertexCount / 4 + m.water.vertexCount / 4;
  }
  const avg = Number(process.hrtime.bigint() - t0) / 1e6 / list.length;
  console.log(`# mesher perf: avg ${avg.toFixed(2)} ms/chunk, worst ${worst.toFixed(2)} ms, avg quads ${(quads / list.length).toFixed(0)}`);
  assert.ok(avg <= 6, `average ${avg.toFixed(2)} ms`);
  assert.ok(worst <= 25, `worst ${worst.toFixed(2)} ms`);
});

test('steady state: repeated meshing keeps working with growth (no scratch size leak into results)', () => {
  const p = M.makePadded();
  M.fillPadded(p, chunkAt, 0, 0);
  const first = mesh(p);
  for (let i = 0; i < 5; i++) { const m = mesh(p); assert.equal(m.solid.vertexCount, first.solid.vertexCount); assert.equal(m.solid.position.length, first.solid.position.length); }
});
