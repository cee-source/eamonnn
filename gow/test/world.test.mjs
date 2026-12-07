// Tests for 30-mc-world.js (MC.World).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '10-mc-noise.js', '11-mc-worldgen.js', '30-mc-world.js'];
const RAW_MAP = [[4,0,0,0,0,0,3,3,0,0,0,0,0,0],[0,1,0,2,2,0,0,0,2,2,0,1,0,0],[0,0,0,2,2,2,3,3,2,2,2,0,0,0],[0,2,0,0,1,0,0,1,0,0,3,0,2,0],[3,0,0,1,0,2,2,2,2,1,0,0,0,3],[3,0,2,0,1,0,0,0,0,1,0,2,0,3],[0,0,0,1,0,0,0,0,0,0,1,0,0,0],[0,1,0,0,0,2,0,0,2,0,0,0,1,0],[0,0,0,0,0,0,2,2,0,0,0,0,0,0],[0,0,0,0,0,0,6,6,0,0,0,0,0,0]];
const GENCFG = { arenas: [{ x0: -20, x1: 60, z0: -20, z1: 50 }], home: { originX: 0, originZ: 0, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T: { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 } }, blend: 24 };

function mk(seed = 99) {
  const MC = loadMC(FILES);
  const w = new MC.World({ seed, genConfig: GENCFG });
  return { MC, w, B: MC.B };
}
// brute-force top scan
function topScan(w, MC, bx, bz) {
  for (let y = 95; y >= -32; y--) { const id = w.getBlock(bx, y, bz); if (MC.SOLID[id] && id !== MC.B.OAK_LEAVES && id !== MC.B.BIRCH_LEAVES && id !== MC.B.SPRUCE_LEAVES) return y; }
  return -33;
}

test('get/set round trip incl. negatives and chunk borders', () => {
  const { w, B } = mk();
  const pts = [[0, 5, 0], [-1, 5, -1], [15, 5, 15], [16, 5, 16], [-16, 5, -17], [-17, 5, 31], [-100, 20, 100]];
  for (const [x, y, z] of pts) {
    assert.equal(w.setBlock(x, y, z, B.TNT), true);
    assert.equal(w.getBlock(x, y, z), B.TNT);
    assert.equal(w.setBlock(x, y, z, B.TNT), false, 'no-op when same');
  }
  assert.ok(w.peek(-1, -1) && w.peek(-1, -2) && w.peek(-2, 1));
  assert.equal(w.peek(5, 5), null);
  assert.equal(w.getBlock(3, 96, 3), 0);
  assert.equal(w.getBlock(3, 1000, 3), 0);
  assert.equal(w.getBlock(3, -33, 3), B.BEDROCK);
  assert.equal(w.setBlock(3, 96, 3, B.STONE), false);
  assert.equal(w.setBlock(3, 5, 3, 300), false);
  assert.equal(w.setBlock(3, 5, 3, -1), false);
  assert.equal(w.getChunk(40, 40, false), null);
  const c = w.getChunk(40, 40);
  assert.equal(c.blocks.length, 32768); assert.equal(c.heights.length, 256); assert.equal(c.generated, true);
  assert.equal(c.meshVersion, -1);
});

test('heights stay correct after setBlock up/down (and match brute force)', () => {
  const { MC, w, B } = mk();
  for (const [x, z] of [[5, 5], [-3, 40], [200, -77], [16, 0]]) {
    const h0 = w.surfaceY(x, z);
    assert.equal(h0, topScan(w, MC, x, z));
    w.setBlock(x, h0 + 5, z, B.STONE);
    assert.equal(w.surfaceY(x, z), h0 + 5);
    w.setBlock(x, h0 + 7, z, B.OAK_LEAVES);          // leaves do not count
    assert.equal(w.surfaceY(x, z), h0 + 5);
    assert.equal(w.columnTop(x, z), h0 + 7);
    w.setBlock(x, h0 + 5, z, 0);                       // remove top: drops back
    assert.equal(w.surfaceY(x, z), h0);
    w.setBlock(x, h0, z, 0);
    assert.equal(w.surfaceY(x, z), topScan(w, MC, x, z));
    assert.ok(w.surfaceY(x, z) < h0);
    w.setBlock(x, h0, z, B.WATER);                     // liquid is not solid
    assert.equal(w.surfaceY(x, z), topScan(w, MC, x, z));
    assert.equal(w.columnTop(x, z), h0 + 7);
    assert.equal(w.groundWorldY(x + 0.5, z + 0.5), MC.wy(w.surfaceY(x, z) + 1));
  }
  // flat arena: ground at 0.4
  assert.ok(Math.abs(w.groundWorldY(30.5, 20.5) - 0.4) < 1e-9);
  // whole column removed
  for (let y = -32; y <= 95; y++) w.setBlock(8, y, 8, 0);
  assert.equal(w.surfaceY(8, 8), -33);
  assert.equal(w.columnTop(8, 8), -33);
});

test('dirty propagation: interior, border, corner; takeDirty clears', () => {
  const { w, B } = mk();
  for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) w.getChunk(dx, dz);
  w.takeDirty();
  assert.equal(w.takeDirty().length, 0);
  const keys = (l) => l.map((c) => c.cx + ',' + c.cz).sort().join(' ');
  w.setBlock(8, 3, 8, B.STONE);
  assert.equal(keys(w.takeDirty()), '0,0');
  w.setBlock(0, 3, 8, B.TNT);
  assert.equal(keys(w.takeDirty()), '-1,0 0,0');
  w.setBlock(15, 3, 8, B.TNT);
  assert.equal(keys(w.takeDirty()), '0,0 1,0');
  w.setBlock(8, 3, 15, B.TNT);
  assert.equal(keys(w.takeDirty()), '0,0 0,1');
  w.setBlock(0, 3, 0, B.TNT);
  assert.equal(keys(w.takeDirty()), '-1,-1 -1,0 0,-1 0,0');
  w.setBlock(15, 3, 15, B.TNT);
  assert.equal(keys(w.takeDirty()), '0,0 0,1 1,0 1,1');
  w.setBlock(15, 3, 0, B.TNT);
  assert.equal(keys(w.takeDirty()), '0,-1 0,0 1,-1 1,0');
  w.setBlock(-1, 3, 15, B.TNT);
  assert.equal(keys(w.takeDirty()), '-1,0 -1,1 0,0 0,1');
  // versions bump
  const c = w.peek(0, 0), v = c.version;
  w.setBlock(4, 4, 4, B.STONE);
  assert.equal(c.version, v + 1);
  w.takeDirty();
  // missing neighbours are skipped, no throw
  const e = mk().w; e.setBlock(0, 3, 0, B.TNT);
  assert.equal(e.takeDirty().length, 1);
  // generating a chunk dirties its loaded neighbours
  w.takeDirty();
  w.getChunk(3, 0);
  assert.equal(keys(w.takeDirty()), '2,-1 2,0 2,1 3,0');
});

test('takeDirty ordering nearest-first with focus, and max', () => {
  const { w } = mk();
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) w.getChunk(dx, dz);
  w.focus = { cx: 2, cz: -3 };
  const first = w.takeDirty(5);
  assert.equal(first.length, 5);
  assert.equal(first[0].cx + ',' + first[0].cz, '2,-3');
  const rest = w.takeDirty();
  assert.equal(rest.length, 44);
  const d = (c) => (c.cx - 2) ** 2 + (c.cz + 3) ** 2;
  for (let i = 1; i < rest.length; i++) assert.ok(d(rest[i]) >= d(rest[i - 1]));
  assert.ok(d(rest[0]) >= d(first[4]));
  assert.equal(w.dirtyCount, 0);
});

test('events: payloads, noEvent, unsubscribe, listener errors contained', () => {
  const { MC, w, B } = mk();
  const got = [];
  const off = w.on('block', (e) => got.push(e));
  w.on('block', () => { throw new Error('boom'); });
  const old = w.getBlock(1, 2, 3);
  w.setBlock(1, 2, 3, B.GLASS);
  assert.deepEqual(got.map((e) => ({ ...e })), [{ bx: 1, by: 2, bz: 3, old, new: B.GLASS }]);
  w.setBlock(1, 2, 3, B.GLASS);           // no change => no event
  w.setBlock(2, 2, 3, B.GLASS, { noEvent: true });
  assert.equal(got.length, 1);
  off();
  w.setBlock(4, 2, 3, B.GLASS);
  assert.equal(got.length, 1);
  assert.ok(MC.errors.some((e) => /boom/.test(e.message)));
  const loads = [];
  w.on('chunkload', (e) => loads.push(e.cx + ',' + e.cz));
  w.getChunk(9, 9);
  w.unload(9, 9);
  assert.deepEqual(loads, ['9,9']);
});

test('edits survive unload/reload with regeneration; heights re-derived', () => {
  const { MC, w, B } = mk();
  const x = -5, z = 7, h = w.surfaceY(x, z);
  const orig = w.getBlock(x, h, z);
  w.setBlock(x, h, z, 0);
  w.setBlock(x, h + 3, z, B.BRICKS);
  w.setBlock(-1, 10, 30, B.TNT);
  const hAfter = w.surfaceY(x, z);
  assert.ok(w.unload(-1, 0));
  assert.equal(w.peek(-1, 0), null);
  assert.ok(w.editStore.get('-1,0').size >= 2);
  assert.equal(w.getBlock(x, h, z), 0);
  assert.equal(w.getBlock(x, h + 3, z), B.BRICKS);
  assert.equal(w.surfaceY(x, z), Math.max(hAfter, h + 3));
  assert.equal(w.surfaceY(x, z), topScan(w, MC, x, z));
  assert.notEqual(orig, 0);
  assert.equal(w.editStore.has('-1,0'), false);
  w.unload(-1, 0); w.unload(-1, 1);
  assert.equal(w.getBlock(-1, 10, 30), B.TNT);
  // unedited chunk reload is identical to fresh generation
  const a = Uint8Array.from(w.getChunk(7, 7).blocks);
  w.unload(7, 7);
  assert.deepEqual(Array.from(w.getChunk(7, 7).blocks), Array.from(a));
  assert.equal(w.unloadOutside(0, 0, 3) > 0, true);
});

test('export/import round trip, versions, malformed input', () => {
  const { MC, w, B } = mk(5);
  w.setBlock(3, 4, 5, B.GLASS); w.setBlock(-40, 7, 200, B.BRICKS); w.setBlock(-1, -32, -1, B.TNT); w.setBlock(300, 90, -300, B.STONE);
  w.unload(-3, 12);
  const j = w.exportEdits();
  assert.equal(j.version, 1); assert.equal(j.seed, 5); assert.equal(j.edits.length, 4);
  const j2 = JSON.parse(JSON.stringify(j));
  const w2 = new MC.World({ seed: 5, genConfig: GENCFG });
  assert.equal(JSON.stringify(w2.importEdits(j2)), JSON.stringify({ applied: 4, skipped: 0 }));
  for (const [x, y, z, id] of j.edits) assert.equal(w2.getBlock(x, y, z), id);
  assert.equal(JSON.stringify(w2.exportEdits()), JSON.stringify(j));
  // import into loaded chunk
  const w3 = new MC.World({ seed: 5, genConfig: GENCFG });
  w3.getChunk(0, 0);
  w3.importEdits(j);
  assert.equal(w3.getBlock(3, 4, 5), B.GLASS);
  assert.equal(JSON.stringify(w3.exportEdits()), JSON.stringify(j));
  // errors
  assert.throws(() => w2.importEdits(null));
  assert.throws(() => w2.importEdits('x'));
  assert.throws(() => w2.importEdits({ version: 2, edits: [] }));
  assert.throws(() => w2.importEdits({ version: 1, edits: 'no' }));
  assert.throws(() => w2.importEdits({ version: 1, seed: 6, edits: [] }));
  const r = w2.importEdits({ version: 1, seed: 5, edits: [[0, 0, 0, 250], [0, 0, 0, 255], [1.5, 0, 0, 1], [0, 500, 0, 1], 'x', [1, 2], [0, 70, 0, B.DIRT], [0, 1, 0, null]] });
  assert.equal(JSON.stringify(r), JSON.stringify({ applied: 1, skipped: 7 }));
  assert.equal(w2.getBlock(0, 70, 0), B.DIRT);
  assert.equal(w2.importEdits({ version: 1, edits: [] }).applied, 0);
});

test('explode: sphere statistics, bedrock immunity, liquids kept, determinism, events', () => {
  const { MC, w, B } = mk();
  // solid cube of stone around the centre in an otherwise arbitrary area
  const cx = 20, cy = 10, cz = 20;
  for (let x = cx - 8; x <= cx + 8; x++) for (let y = cy - 8; y <= cy + 8; y++) for (let z = cz - 8; z <= cz + 8; z++) w.setBlock(x, y, z, B.STONE);
  w.setBlock(cx + 1, cy, cz, B.BEDROCK);
  w.setBlock(cx, cy + 1, cz, B.WATER);
  const R = 4, wy = MC.wy(cy) + 0.5;
  const ev = [];
  w.on('explode', (e) => ev.push(e));
  const removed = w.explode(cx + 0.5, wy, cz + 0.5, R, { rng: MC.rng(7) });
  assert.equal(ev.length, 1);
  assert.equal(ev[0].removed, removed);
  const vol = (4 / 3) * Math.PI * R ** 3;
  assert.ok(removed.length > vol * 0.55 && removed.length < vol * 1.45, `${removed.length} vs ${vol}`);
  for (const r of removed) {
    assert.equal(r.id, B.STONE);
    assert.equal(w.getBlock(r.bx, r.by, r.bz), 0);
    const d = Math.hypot(r.bx - cx, r.by - cy, r.bz - cz);
    assert.ok(d <= R * 1.26);
  }
  assert.equal(w.getBlock(cx + 1, cy, cz), B.BEDROCK);
  assert.equal(w.getBlock(cx, cy + 1, cz), B.WATER);
  assert.equal(w.getBlock(cx - 7, cy, cz), B.STONE);
  assert.equal(w.getBlock(cx, cy - 1, cz), 0);
  // determinism: same rng seed, same area
  const run = (opts) => { const a = mk(); for (let x = cx - 8; x <= cx + 8; x++) for (let y = cy - 8; y <= cy + 8; y++) for (let z = cz - 8; z <= cz + 8; z++) a.w.setBlock(x, y, z, a.B.STONE); return a.w.explode(cx + 0.5, wy, cz + 0.5, R, opts); };
  const r1 = run({ rng: MC.rng(7) }), r2 = run({ rng: MC.rng(7) }), r3 = run({ rng: MC.rng(8) });
  assert.ok(r1.length > 100);
  assert.equal(JSON.stringify(r1), JSON.stringify(r2));
  assert.notEqual(JSON.stringify(r1), JSON.stringify(r3));
  assert.equal(JSON.stringify(run(undefined)), JSON.stringify(run({})));
  // bedrock floor immune
  const f = mk();
  const rem = f.w.explode(5.5, MC.wy(-32) + 0.5, 5.5, 5, { drop: true });
  for (let x = 0; x < 12; x++) for (let z = 0; z < 12; z++) assert.equal(f.w.getBlock(x, -32, z) === 0 && f.B.BEDROCK === 7 && rem.some((r) => r.by === -32), false);
  assert.ok(rem.every((r) => r.id !== f.B.BEDROCK && r.by >= -32 && Array.isArray(r.drops)));
  assert.equal(f.w.explode(0, 0, 0, 0).length, 0);
});

test('ring: nearest-first, complete, deterministic', () => {
  const { MC } = mk();
  assert.deepEqual([...MC.World.ring(3, 4, 0)].map((c) => ({ ...c })), [{ cx: 3, cz: 4 }]);
  const l = [...MC.World.ring(-2, 5, 6)];
  const d = (c) => (c.cx + 2) ** 2 + (c.cz - 5) ** 2;
  assert.equal(l.length, [].concat(...Array.from({ length: 13 }, (_, i) => Array.from({ length: 13 }, (_, j) => [i - 6, j - 6]))).filter(([a, b]) => a * a + b * b <= 36).length);
  for (let i = 1; i < l.length; i++) assert.ok(d(l[i]) >= d(l[i - 1]));
  assert.equal(l[0].cx, -2); assert.equal(new Set(l.map((c) => c.cx + ',' + c.cz)).size, l.length);
  assert.ok(l.every((c) => d(c) <= 36));
});

// ---- raycast ------------------------------------------------------------------------------------------------------
function flatWorld() {
  const { MC, w, B } = mk();
  // clear a test box to air and put some blocks in it
  for (let x = -8; x < 24; x++) for (let z = -8; z < 24; z++) for (let y = 1; y < 30; y++) w.setBlock(x, y, z, 0);
  return { MC, w, B };
}

test('raycast edge cases', () => {
  const { MC, w, B } = flatWorld();
  const o = MC.CFG.Y_OFF;
  w.setBlock(5, 10, 5, B.STONE);
  // straight along -x towards the block, centred in the cell
  let h = w.raycast(10.5, 10.5 + o, 5.5, -1, 0, 0, 10);
  assert.ok(h && h.bx === 5 && h.by === 10 && h.bz === 5 && h.nx === 1 && h.ny === 0 && h.nz === 0);
  assert.ok(Math.abs(h.dist - 4.5) < 1e-9 && Math.abs(h.x - 6) < 1e-9 && Math.abs(h.y - (10.5 + o)) < 1e-9 && h.id === B.STONE);
  // maxDist cuts
  assert.equal(w.raycast(10.5, 10.5 + o, 5.5, -1, 0, 0, 4.49), null);
  assert.ok(w.raycast(10.5, 10.5 + o, 5.5, -1, 0, 0, 4.5));
  // unnormalised direction gives same distance
  h = w.raycast(10.5, 10.5 + o, 5.5, -7, 0, 0, 10);
  assert.ok(Math.abs(h.dist - 4.5) < 1e-9);
  // other axes + signs
  h = w.raycast(5.5, 10.5 + o, 0.5, 0, 0, 1, 10); assert.ok(h && h.nz === -1 && h.bz === 5 && Math.abs(h.dist - 4.5) < 1e-9);
  h = w.raycast(5.5, 10.5 + o, 12.5, 0, 0, -1, 10); assert.ok(h && h.nz === 1);
  h = w.raycast(5.5, 20.5 + o, 5.5, 0, -1, 0, 20); assert.ok(h && h.ny === 1 && h.by === 10);
  h = w.raycast(5.5, 2.5 + o, 5.5, 0, 1, 0, 20); assert.ok(h && h.ny === -1 && h.by === 10);
  // zero-length / NaN / negative maxDist
  assert.equal(w.raycast(0, 0, 0, 0, 0, 0, 5), null);
  assert.equal(w.raycast(NaN, 0, 0, 1, 0, 0, 5), null);
  assert.equal(w.raycast(0, 0, 0, 1, 0, 0, -1), null);
  // start inside a block
  h = w.raycast(5.5, 10.5 + o, 5.5, 1, 0, 0, 5);
  assert.ok(h && h.dist === 0 && h.bx === 5 && h.nx === -1);
  // exactly on boundary, moving away vs into
  h = w.raycast(6, 10.5 + o, 5.5, 1, 0, 0, 5); assert.equal(h, null);
  h = w.raycast(6, 10.5 + o, 5.5, -1, 0, 0, 5); assert.ok(h && h.bx === 5 && h.dist === 0);
  h = w.raycast(8, 10.5 + o, 5.5, -1, 0, 0, 5); assert.ok(h && h.bx === 5 && h.nx === 1 && Math.abs(h.dist - 2) < 1e-9);
  h = w.raycast(5, 10 + o, 5, 0, 0, -1, 5); assert.equal(h && h.bz, 5); // corner start sits in cell (5,10,5)
  // negative coords
  w.setBlock(-3, 12, -9, B.BRICKS);
  h = w.raycast(-0.5, 12.5 + o, -8.5, -1, 0, 0, 5); assert.ok(h && h.bx === -3 && h.nx === 1 && Math.abs(h.dist - 1.5) < 1e-9);
  // exact diagonal through an edge does not hang / misbehave
  h = w.raycast(0.5, 10.5 + o, 0.5, 1, 0, 1, 20); assert.ok(h && h.bx === 5 && h.bz === 5);
  // plants and liquids
  w.setBlock(7, 10, 5, B.POPPY); w.setBlock(8, 10, 5, B.WATER);
  h = w.raycast(12.5, 10.5 + o, 5.5, -1, 0, 0, 10, { liquids: true }); assert.equal(h.id, B.WATER);
  h = w.raycast(12.5, 10.5 + o, 5.5, -1, 0, 0, 10); assert.equal(h.id, B.POPPY);
  h = w.raycast(12.5, 10.5 + o, 5.5, -1, 0, 0, 10, { plants: false }); assert.equal(h.id, B.STONE);
  // out of the height range
  assert.equal(w.raycast(5.5, 200, 5.5, 0, 1, 0, 100), null);
  assert.equal(w.raycast(5.5, 200, 5.5, 0, 0, 1, 100), null);
  h = w.raycast(5.5, 200, 5.5, 0, -1, 0, 400); assert.ok(h);   // down onto terrain/ our block
  assert.equal(w.raycast(5.5, -100, 5.5, 0, -1, 0, 100), null);
  // huge maxDist terminates quickly through terrain
  const t0 = Date.now();
  w.raycast(0.1, 5, 0.1, 0.3, 0.2, 0.9, 40); // may hit
  assert.ok(Date.now() - t0 < 500);
});

// independent reference: slab test against every targetable cell in the ray's bounding box
function refCast(w, MC, o, d, maxDist) {
  const len = Math.hypot(...d); const dd = d.map((v) => v / len);
  const oo = [o[0], o[1] - MC.CFG.Y_OFF, o[2]];
  const e = [oo[0] + dd[0] * maxDist, oo[1] + dd[1] * maxDist, oo[2] + dd[2] * maxDist];
  const lo = oo.map((v, i) => Math.floor(Math.min(v, e[i])) - 1), hi = oo.map((v, i) => Math.floor(Math.max(v, e[i])) + 1);
  let best = null;
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = Math.max(lo[1], -32); y <= Math.min(hi[1], 95); y++) for (let z = lo[2]; z <= hi[2]; z++) {
    const id = w.getBlock(x, y, z);
    if (MC.SHAPE[id] !== 1 && MC.SHAPE[id] !== 2) continue;
    const c = [x, y, z]; let tmin = -Infinity, tmax = Infinity, axis = -1, sgn = 0;
    for (let a = 0; a < 3; a++) {
      if (dd[a] === 0) { if (oo[a] < c[a] || oo[a] > c[a] + 1) { tmax = -1; } continue; }
      let t1 = (c[a] - oo[a]) / dd[a], t2 = (c[a] + 1 - oo[a]) / dd[a], s = -Math.sign(dd[a]);
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
      if (t1 > tmin) { tmin = t1; axis = a; sgn = s; }
      if (t2 < tmax) tmax = t2;
    }
    if (tmin > tmax || tmax < 0) continue;
    const t = Math.max(tmin, 0);
    if (t > maxDist) continue;
    if (!best || t < best.t) best = { t, x, y, z, axis, sgn, id, inside: tmin < 0 };
  }
  return best;
}

test('raycast matches slab-test reference on 500 random rays through terrain', () => {
  const { MC, w } = mk(1234);
  const rng = MC.rng(42);
  let hits = 0, mism = 0;
  for (let n = 0; n < 500; n++) {
    const o = [(rng() - 0.5) * 120 + 70, rng() * 20 - 4, (rng() - 0.5) * 120 + 60];
    let d = [rng() - 0.5, (rng() - 0.5) * 0.9, rng() - 0.5];
    if (n % 7 === 0) d[1] = 0; if (n % 11 === 0) d[0] = 0; if (n % 13 === 0) { d[0] = 0; d[2] = 0; d[1] = 1; }
    if (!d[0] && !d[1] && !d[2]) continue;
    const md = 4 + rng() * 40;
    const got = w.raycast(o[0], o[1], o[2], d[0], d[1], d[2], md);
    const ref = refCast(w, MC, o, d, md);
    if (!ref) { assert.equal(got, null, `ray ${n} expected miss`); continue; }
    hits++;
    assert.ok(got, `ray ${n} expected hit at ${ref.x},${ref.y},${ref.z}`);
    if (got.bx !== ref.x || got.by !== ref.y || got.bz !== ref.z) { mism++; assert.fail(`ray ${n}: ${got.bx},${got.by},${got.bz} vs ${ref.x},${ref.y},${ref.z}`); }
    assert.ok(Math.abs(got.dist - ref.t) < 1e-6);
    if (!ref.inside) {
      const nrm = [0, 0, 0]; nrm[ref.axis] = ref.sgn;
      assert.deepEqual([got.nx, got.ny, got.nz], nrm, `ray ${n} normal`);
    }
  }
  assert.ok(hits > 150, 'enough hits: ' + hits);
});

test('performance sanity', () => {
  const { MC, w, B } = mk(77);
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) w.getChunk(dx, dz);
  const rng = MC.rng(3);
  const run = () => { let s = 0; const t0 = performance.now(); for (let i = 0; i < 10000; i++) {
    const h = w.raycast(rng() * 40 - 20 + 10, rng() * 20, rng() * 40 - 20 + 10, rng() - 0.5, rng() - 0.5, rng() - 0.5, 5);
    if (h) s++; } return performance.now() - t0; };
  run();
  const t = run();
  assert.ok(t < 200, '10k raycasts took ' + t + ' ms');
  const t1 = performance.now();
  for (let i = 0; i < 20000; i++) w.setBlock((i * 7) % 40 - 20, 20 + (i % 5), (i * 13) % 40 - 20, (i & 1) ? B.STONE : 0);
  const per = (performance.now() - t1) / 20000;
  assert.ok(per < 0.05, 'setBlock ' + per + ' ms');
  const t2 = performance.now(); let s = 0;
  for (let i = 0; i < 200000; i++) s += w.getBlock((i % 90) - 45, i % 100 - 20, (i * 3) % 90 - 45);
  assert.ok(performance.now() - t2 < 300);
});

test('fillPaddedFor wires MC.mesher at call time', () => {
  const { MC, w } = mk();
  assert.equal(w.fillPaddedFor(0, 0, new Uint8Array(1)), false);
  const calls = [];
  MC.mesher = { fillPadded(p, fn, cx, cz) { calls.push([p, fn(0, 0), fn(9, 9), cx, cz]); return 'ok'; } };
  w.getChunk(0, 0);
  const pad = {};
  assert.equal(w.fillPaddedFor(0, 0, pad), 'ok');
  assert.equal(calls[0][0], pad); assert.equal(calls[0][1], w.peek(0, 0)); assert.equal(calls[0][2], null);
  assert.equal(calls[0][3], 0);
});

test('no Math.random in the world fragment', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/30-mc-world.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random/.test(src.replace(/\/\*[\s\S]*?\*\//, '')));
});
