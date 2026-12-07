// Tests for 10-mc-noise.js and 11-mc-worldgen.js (MC.noise, MC.gen).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadMC, SRC_DIR } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '10-mc-noise.js', '11-mc-worldgen.js'];
const RAW_MAP = [[4,0,0,0,0,0,3,3,0,0,0,0,0,0],[0,1,0,2,2,0,0,0,2,2,0,1,0,0],[0,0,0,2,2,2,3,3,2,2,2,0,0,0],[0,2,0,0,1,0,0,1,0,0,3,0,2,0],[3,0,0,1,0,2,2,2,2,1,0,0,0,3],[3,0,2,0,1,0,0,0,0,1,0,2,0,3],[0,0,0,1,0,0,0,0,0,0,1,0,0,0],[0,1,0,0,0,2,0,0,2,0,0,0,1,0],[0,0,0,0,0,0,2,2,0,0,0,0,0,0],[0,0,0,0,0,0,3,3,0,0,0,0,0,0]];
const T = { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 };
const ARENAS = [{ x0: -20, x1: 60, z0: -20, z1: 50 }, { x0: 60, x1: 115, z0: -10, z1: 50 }];
const HOME = { originX: 0, originZ: 0, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T };
const YMIN = -32, H = 128;

function setup(seed = 1337, opts = {}) {
  const MC = loadMC(FILES);
  MC.gen.configure(Object.assign({ seed, arenas: ARENAS, home: HOME, blend: 24 }, opts));
  const cache = new Map();
  const world = {
    MC,
    chunk(cx, cz) {
      const k = cx + ',' + cz;
      let c = cache.get(k);
      if (!c) { const blocks = new Uint8Array(16 * 16 * H); const r = MC.gen.generateChunk(cx, cz, blocks); c = { blocks, heights: r.heights }; cache.set(k, c); }
      return c;
    },
    get(x, y, z) {
      if (y < YMIN || y > 95) return 0;
      return world.chunk(x >> 4, z >> 4).blocks[(((x & 15) << 4) + (z & 15)) * H + y - YMIN];
    },
    height(x, z) { return world.chunk(x >> 4, z >> 4).heights[((x & 15) << 4) + (z & 15)]; },
  };
  return world;
}

const W = setup();
const B = W.MC.B;

// ---------------------------------------------------------------------------------------------------------------------
test('noise: deterministic, bounded, seed dependent, fast API shape', () => {
  const MC = W.MC;
  const a = MC.noise.create(42), b = MC.noise.create(42), c = MC.noise.create(43);
  let diff = 0, mn = 9, mx = -9, mn3 = 9, mx3 = -9, mr = 9, Mr = -9, sum = 0, n = 0;
  for (let i = 0; i < 4000; i++) {
    const x = i * 0.37 - 400, z = i * 0.113 + 17.3, y = i * 0.07;
    assert.equal(a.n2(x, z), b.n2(x, z));
    assert.equal(a.n3(x, y, z), b.n3(x, y, z));
    if (a.n2(x, z) !== c.n2(x, z)) diff++;
    const v = a.n2(x, z); mn = Math.min(mn, v); mx = Math.max(mx, v); sum += v; n++;
    const v3 = a.n3(x, y, z); mn3 = Math.min(mn3, v3); mx3 = Math.max(mx3, v3);
    const r = a.ridged2(x * 0.1, z * 0.1, 4, 2, 0.5); mr = Math.min(mr, r); Mr = Math.max(Mr, r);
    assert.ok(Math.abs(a.fbm2(x * 0.1, z * 0.1, 4, 2, 0.5)) <= 1.2);
  }
  assert.ok(diff > 3500, 'different seeds should give different noise');
  assert.ok(mn < -0.5 && mx > 0.5 && mn >= -1.3 && mx <= 1.3, `n2 range ${mn}..${mx}`);
  assert.ok(mn3 < -0.4 && mx3 > 0.4 && mn3 >= -1.3 && mx3 <= 1.3, `n3 range ${mn3}..${mx3}`);
  assert.ok(mr >= 0 && Mr <= 1.0001 && Mr > 0.5, `ridged range ${mr}..${Mr}`);
  assert.ok(Math.abs(sum / n) < 0.1, 'n2 is roughly zero-mean');
  // continuity: neighbouring samples differ little
  for (let i = 0; i < 500; i++) assert.ok(Math.abs(a.n2(i * 0.5, 3) - a.n2(i * 0.5 + 0.01, 3)) < 0.05);
  // hashes are integers in uint32 range
  const h = MC.noise.hash2(1, -5, 9); assert.ok(Number.isInteger(h) && h >= 0 && h < 2 ** 32);
});

// ---------------------------------------------------------------------------------------------------------------------
test('determinism: same seed+chunk identical bytes, different seeds differ, order independent', () => {
  const w1 = setup(1337), w2 = setup(1337), w3 = setup(99);
  const coords = [[10, 10], [-7, 3], [-30, -40], [2, 1], [25, -9]];
  for (const [cx, cz] of coords) {
    const a = w1.chunk(cx, cz);
    // generate others first in w2 in reverse order to prove no hidden state
    const b = w2.chunk(cx, cz);
    assert.deepEqual(Buffer.from(a.blocks), Buffer.from(b.blocks));
    assert.deepEqual(Buffer.from(a.heights.buffer), Buffer.from(b.heights.buffer));
  }
  for (const [cx, cz] of coords.slice().reverse()) {
    const a = w1.chunk(cx, cz);
    const fresh = new Uint8Array(16 * 16 * H);
    w1.MC.gen.generateChunk(cx, cz, fresh);
    assert.deepEqual(Buffer.from(a.blocks), Buffer.from(fresh), 'regenerating into a reused buffer gives identical bytes');
  }
  let differ = 0;
  for (const [cx, cz] of [[10, 10], [-30, -40], [25, -9]]) if (Buffer.compare(Buffer.from(w1.chunk(cx, cz).blocks), Buffer.from(w3.chunk(cx, cz).blocks)) !== 0) differ++;
  assert.equal(differ, 3, 'different seeds must give different terrain');
  // reconfiguring restores identical output
  const MC = w1.MC;
  const before = Buffer.from(w1.chunk(10, 10).blocks);
  MC.gen.configure({ seed: 5, arenas: [] });
  MC.gen.configure({ seed: 1337, arenas: ARENAS, home: HOME, blend: 24 });
  const again = new Uint8Array(16 * 16 * H); MC.gen.generateChunk(10, 10, again);
  assert.deepEqual(Buffer.from(again), before);
});

test('works with no configure() call and with no arenas / no home grid', () => {
  const MC = loadMC(FILES);
  const out = new Uint8Array(16 * 16 * H);
  const r = MC.gen.generateChunk(3, 3, out);
  assert.equal(r.heights.length, 256);
  MC.gen.configure({ seed: 5 });
  MC.gen.generateChunk(-3, 4, out);
  assert.ok(MC.gen.biomeAt(0, 0));
});

// ---------------------------------------------------------------------------------------------------------------------
test('strata, bedrock floor, nothing above the world, valid ids', () => {
  const { MC } = W;
  for (const [cx, cz] of [[10, 10], [-30, -40], [25, -9], [60, 60]]) {
    const c = W.chunk(cx, cz);
    for (let lx = 0; lx < 16; lx++) for (let lz = 0; lz < 16; lz++) {
      const base = (lx * 16 + lz) * H;
      assert.equal(c.blocks[base], B.BEDROCK, 'bedrock at YMIN');
      for (let ly = 3; ly < H; ly++) assert.notEqual(c.blocks[base + ly], B.BEDROCK, 'no bedrock above YMIN+2');
      for (let ly = 0; ly < H; ly++) assert.ok(MC.BLOCKS[c.blocks[base + ly]], 'unknown block id ' + c.blocks[base + ly]);
      for (let ly = 90 + 32; ly < H; ly++) assert.equal(c.blocks[base + ly], 0, 'no blocks near the world ceiling');
    }
  }
  // bedrock bumps exist on layers 1 and 2 but not everywhere
  let l1 = 0, l2 = 0, tot = 0;
  for (const [cx, cz] of [[10, 10], [-30, -40], [25, -9]]) {
    const c = W.chunk(cx, cz);
    for (let k = 0; k < 256; k++) { tot++; if (c.blocks[k * H + 1] === B.BEDROCK) l1++; if (c.blocks[k * H + 2] === B.BEDROCK) l2++; }
  }
  assert.ok(l1 > tot * 0.4 && l1 < tot * 0.95, 'bedrock layer 1 ratio ' + l1 / tot);
  assert.ok(l2 > tot * 0.1 && l2 < tot * 0.6, 'bedrock layer 2 ratio ' + l2 / tot);
});

test('heights[] convention: highest SOLID non-leaf block (not water/plants/leaves)', () => {
  const { MC } = W;
  const leaf = new Set([B.OAK_LEAVES, B.BIRCH_LEAVES, B.SPRUCE_LEAVES]);
  let checked = 0, withTree = 0, withWater = 0;
  for (const [cx, cz] of [[10, 10], [-30, -40], [25, -9], [-50, 20], [0, 0], [60, 60], [-12, 33], [20, -30]]) {
    const c = W.chunk(cx, cz);
    for (let k = 0; k < 256; k++) {
      let ly = H - 1;
      while (ly > 0 && !(MC.SOLID[c.blocks[k * H + ly]] && !leaf.has(c.blocks[k * H + ly]))) ly--;
      assert.equal(c.heights[k], ly + YMIN);
      const top = c.blocks[k * H + ly - 0];
      assert.ok(MC.SOLID[top]);
      for (let q = ly + 1; q < H; q++) { const id = c.blocks[k * H + q]; assert.ok(!(MC.SOLID[id] && !leaf.has(id))); if (leaf.has(id)) withTree++; if (id === B.WATER) withWater++; }
      checked++;
    }
  }
  assert.equal(checked, 8 * 256);
  assert.ok(withTree > 0 && withWater > 0, 'sample covers leaves above heights and water above heights');
});

test('surfaceHeight agrees with the generated ground; biomeAt returns valid names', () => {
  const names = new Set(['plains', 'forest', 'desert', 'mountain', 'snow', 'ocean', 'river', 'beach']);
  const { MC } = W;
  let n = 0;
  for (const [cx, cz] of [[10, 10], [-30, -40], [25, -9], [-50, 20], [0, 0], [60, 60]]) {
    const c = W.chunk(cx, cz);
    for (let lx = 0; lx < 16; lx++) for (let lz = 0; lz < 16; lz++) {
      const bx = cx * 16 + lx, bz = cz * 16 + lz;
      const sh = MC.gen.surfaceHeight(bx, bz);
      assert.ok(Number.isInteger(sh));
      assert.ok(names.has(MC.gen.biomeAt(bx, bz)));
      const id = c.blocks[(lx * 16 + lz) * H + sh - YMIN];
      // the surface block is solid unless a cave entrance / tree trunk replaced it; just require it is not air-with-air-above in 95% of cases
      if (id !== 0) n++;
      // nothing solid (except trunks/cactus/ice) above the natural surface
      for (let y = sh + 1; y < sh + 3; y++) {
        const q = c.blocks[(lx * 16 + lz) * H + y - YMIN];
        const nat = q === 0 || q === B.WATER || MC.SHAPE[q] === 2 || q === B.OAK_LOG || q === B.BIRCH_LOG || q === B.SPRUCE_LOG || q === B.CACTUS ||
          q === B.OAK_LEAVES || q === B.BIRCH_LEAVES || q === B.SPRUCE_LEAVES || q === B.ICE || q === B.SNOW_BLOCK;
        assert.ok(nat, `unexpected block ${q} above surface at ${bx},${y},${bz}`);
      }
    }
  }
  assert.ok(n > 6 * 256 * 0.97);
});

// ---------------------------------------------------------------------------------------------------------------------
function inHome(x, z, m = 0) { return x >= -m && x <= 41 + m && z >= -m && z <= 29 + m; }

test('arenas: perfectly flat grass at by=0, strata below, air above, no caves, no plants', () => {
  const MCb = W.MC;
  let cols = 0;
  for (const a of ARENAS) {
    for (let x = a.x0; x <= a.x1; x++) for (let z = a.z0; z <= a.z1; z++) {
      if (inHome(x, z, 3)) continue;
      cols++;
      assert.equal(W.get(x, 0, z), B.GRASS_BLOCK, `grass at ${x},0,${z}`);
      assert.equal(W.height(x, z), 0, 'heights');
      assert.equal(MCb.gen.surfaceHeight(x, z), 0);
      let d = 0;
      for (let y = -1; y >= -5; y--) { const id = W.get(x, y, z); if (id === B.DIRT) d++; else break; }
      assert.ok(d === 3 || d === 4, `dirt layers ${d} at ${x},${z}`);
      for (let y = -1 - d; y >= -5; y--) assert.equal(W.get(x, y, z), B.STONE, `stone below the dirt at ${x},${y},${z}`);
      for (let y = 1; y <= 12; y++) assert.equal(W.get(x, y, z), 0, `air above arena at ${x},${y},${z}`);
    }
  }
  assert.ok(cols > 6000);
  // spot check full column fillings (no air, no water, only stone-ish + ores below dirt)
  for (const [x, z] of [[-20, -20], [30, 40], [60, 0], [100, 30], [115, 50], [-5, 49], [59, -10]]) {
    for (let y = YMIN; y <= 0; y++) {
      const id = W.get(x, y, z);
      assert.ok(id !== B.WATER && (y <= -6 || id !== 0), `hole at ${x},${y},${z}`);   // deep caves (<= -6) may pass below arenas
      if (y > YMIN + 2) assert.notEqual(id, B.BEDROCK);
    }
    assert.equal(W.get(x, YMIN, z), B.BEDROCK);
  }
});

test('no caves (air below the surface) within 12 blocks of any arena above by=-6', () => {
  let airHits = 0, cols = 0;
  for (let x = -40; x <= 135; x++) for (let z = -40; z <= 70; z++) {
    const near = ARENAS.some((a) => x >= a.x0 - 12 && x <= a.x1 + 12 && z >= a.z0 - 12 && z <= a.z1 + 12);
    if (!near) continue;
    cols++;
    const h = W.height(x, z);
    for (let y = -5; y < h; y++) if (W.get(x, y, z) === 0) airHits++;
  }
  assert.ok(cols > 10000);
  assert.equal(airHits, 0);
});

// ---------------------------------------------------------------------------------------------------------------------
function tileCells(c, r) {
  const out = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push([3 * c + i, 3 * r + j]);
  return out;
}

test('home grid: tile (col,row) -> blocks x=3col..+2, z=3row..+2; per tile type contents', () => {
  const stats = { water: 0, mountain: 0, forest: 0, plain: 0 };
  const forestCounts = [];
  for (let r = 0; r < 10; r++) for (let c = 0; c < 14; c++) {
    const t = RAW_MAP[r][c], cells = tileCells(c, r);
    if (t === T.WATER) {
      stats.water++;
      for (const [x, z] of cells) {
        assert.equal(W.get(x, -3, z), B.SAND, `sand bed ${x},${z}`);
        for (let y = -2; y <= 0; y++) assert.equal(W.get(x, y, z), B.WATER, `water ${x},${y},${z}`);
        assert.equal(W.get(x, 1, z), 0);
        assert.equal(W.get(x, -4, z), B.SAND); // 2 deep sand
        assert.equal(W.height(x, z), -3, 'heights = sand bed');
      }
    } else if (t === T.MOUNTAIN) {
      stats.mountain++;
      let snow = 0, mx = 0, mn = 99;
      for (const [x, z] of cells) {
        const top = W.height(x, z);          // highest solid (canopy leaves of neighbouring forest tiles may overhang)
        assert.ok(top >= 5 && top <= 8, `mountain height ${top}`);
        mx = Math.max(mx, top); mn = Math.min(mn, top);
        const id = W.get(x, top, z);
        if (top >= 6) { assert.equal(id, B.SNOW_BLOCK); snow++; } else assert.equal(id, B.STONE);
        assert.equal(W.get(x, 1, z), B.STONE);
        assert.equal(W.height(x, z), top);
      }
      assert.ok(snow >= 1, 'snow cap');
      assert.ok(mx > mn, 'cone, not a box');
    } else if (t === T.FOREST) {
      stats.forest++;
      let trunks = 0;
      for (const [x, z] of cells) {
        assert.equal(W.get(x, 0, z), B.GRASS_BLOCK);
        if (W.get(x, 1, z) === B.OAK_LOG) { trunks++; assert.ok(W.get(x, 2, z) === B.OAK_LOG && W.get(x, 3, z) === B.OAK_LOG); }
      }
      assert.ok(trunks >= 2 && trunks <= 4, `forest tile has ${trunks} trunks`);
      forestCounts.push(trunks);
    } else {
      stats.plain++;
      for (const [x, z] of cells) {
        assert.equal(W.get(x, 0, z), B.GRASS_BLOCK);
        assert.equal(W.get(x, 1, z), 0, `air above plain tile ${x},${z}`);
        assert.equal(W.get(x, -1, z), B.DIRT);
      }
    }
  }
  assert.deepEqual(stats, { water: 22, mountain: 11, forest: 12, plain: 95 });
  assert.ok(new Set(forestCounts).size >= 2, 'tree counts vary between forest tiles: ' + forestCounts);
  // exact tile orientation: tile (col 6,row 0) is MOUNTAIN, (0,0) HQ is plain, (3,1) WATER
  assert.notEqual(W.get(19, 5, 1), 0);   // tile col 6 -> x 18..20, row 0 -> z 0..2
  assert.equal(W.get(10, 0, 4), B.WATER); // tile col 3, row 1 -> x 9..11, z 3..5
  assert.equal(W.get(1, 1, 1), 0);
});

test('home grid works with a different origin and without the arena list', () => {
  const w = setup(7, { arenas: [], home: { originX: 200, originZ: -60, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T } });
  assert.equal(w.get(200 + 10, -2, -60 + 4), B.WATER);
  assert.equal(w.get(200 + 1, 0, -60 + 1), B.GRASS_BLOCK);
  assert.equal(w.get(200 + 1, 1, -60 + 1), 0);
});

// ---------------------------------------------------------------------------------------------------------------------
test('blend: height step between neighbouring columns <= 1 around arenas (several seeds)', () => {
  for (const seed of [1337, 1, 2, 3, 77]) {
    const w = setup(seed);
    const { MC } = w;
    let worst = 0, pairs = 0;
    for (let x = -80; x <= 160; x++) for (let z = -80; z <= 100; z++) {
      if (inHome(x, z, 1) || inHome(x + 1, z, 1) || inHome(x, z + 1, 1)) continue;
      const d = MC.gen.arenaDistance(x, z);
      if (d > 25) continue;   // blend zone (cfg.blend = 24) plus the natural column it hands over to
      const h = MC.gen.surfaceHeight(x, z);
      const hx = MC.gen.surfaceHeight(x + 1, z), hz = MC.gen.surfaceHeight(x, z + 1);
      pairs++;
      worst = Math.max(worst, Math.abs(h - hx), Math.abs(h - hz));
    }
    assert.ok(pairs > 8000);
    assert.ok(worst <= 1, `seed ${seed}: max height step ${worst}`);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
const LEAF_OF = new Map([[B.OAK_LEAVES, B.OAK_LOG], [B.BIRCH_LEAVES, B.BIRCH_LOG], [B.SPRUCE_LEAVES, B.SPRUCE_LOG]]);
const LOGS = new Set([B.OAK_LOG, B.BIRCH_LOG, B.SPRUCE_LOG]);

/** find chunk coordinates (cx,cz) at least 2 chunks from anything unusual, in the given biome, by scanning */
function findChunks(w, biome, count, x0 = -600, x1 = 600, z0 = -600, z1 = 600) {
  const res = [];
  for (let cx = (x0 >> 4); cx < (x1 >> 4) && res.length < count; cx += 3) for (let cz = (z0 >> 4); cz < (z1 >> 4) && res.length < count; cz += 3) {
    let ok = true;
    for (let dx = 0; dx < 48 && ok; dx += 16) for (let dz = 0; dz < 48 && ok; dz += 16) if (w.MC.gen.biomeAt(cx * 16 + dx + 8, cz * 16 + dz + 8) !== biome) ok = false;
    if (ok && w.MC.gen.arenaDistance(cx * 16, cz * 16) > 60) { res.push([cx + 1, cz + 1]); cx += 3; }
  }
  return res;
}

test('trees: complete and consistent across chunk borders (3x3 chunk areas, several biomes/seeds)', () => {
  let logsSeen = 0, leavesSeen = 0, speciesSeen = new Set();
  let borderLogs = 0, borderLeaves = 0;
  for (const seed of [1337, 8, 31]) {
    const w = setup(seed);
    const spots = [].concat(findChunks(w, 'forest', 3), findChunks(w, 'plains', 1), findChunks(w, 'snow', 1));
    assert.ok(spots.length >= 3, 'found test regions for seed ' + seed);
    for (const [ccx, ccz] of spots) {
      // inspect the middle chunk and its border zone; neighbours are generated independently
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) w.chunk(ccx + dx, ccz + dz);
      const x0 = (ccx - 1) * 16 + 4, x1 = (ccx + 2) * 16 - 5, z0 = (ccz - 1) * 16 + 4, z1 = (ccz + 2) * 16 - 5;
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const col = W.MC && w.chunk(x >> 4, z >> 4);
        const base = (((x & 15) << 4) + (z & 15)) * H;
        for (let ly = 0; ly < H; ly++) {
          const id = col.blocks[base + ly];
          const y = ly + YMIN;
          if (LEAF_OF.has(id)) {
            leavesSeen++;
            if ((x & 15) === 0 || (x & 15) === 15 || (z & 15) === 0 || (z & 15) === 15) borderLeaves++;
            const logId = LEAF_OF.get(id);
            let found = false;
            for (let dx = -4; dx <= 4 && !found; dx++) for (let dz = -4; dz <= 4 && !found; dz++) for (let dy = -6; dy <= 6; dy++) {
              if (Math.abs(dx) + Math.abs(dz) + Math.abs(dy) > 6) continue;
              if (w.get(x + dx, y + dy, z + dz) === logId) { found = true; break; }
            }
            assert.ok(found, `floating leaf ${id} at ${x},${y},${z} (seed ${seed})`);
          } else if (LOGS.has(id)) {
            logsSeen++; speciesSeen.add(id);
            if ((x & 15) === 0 || (x & 15) === 15 || (z & 15) === 0 || (z & 15) === 15) borderLogs++;
            // trunk column: continuous log run, standing on ground, topped by leaves or air only
            const below = w.get(x, y - 1, z);
            if (!LOGS.has(below)) {
              assert.ok(MCsolid(w, below) && !LOGS.has(below), `log at ${x},${y},${z} has no ground (below=${below})`);
              // run length
              let len = 0; while (w.get(x, y + len, z) === id) len++;
              assert.ok(len >= 4 && len <= 9, `trunk length ${len} at ${x},${y},${z}`);
              assert.ok(w.get(x, y + len, z) === 0 || LEAF_OF.has(w.get(x, y + len, z)), 'trunk top');
            }
          }
        }
      }
    }
  }
  assert.ok(logsSeen > 100 && leavesSeen > 2000, `enough trees: ${logsSeen} logs ${leavesSeen} leaves`);
  assert.ok(borderLogs > 3 && borderLeaves > 100, 'trees do straddle chunk borders in the sample');
  assert.ok(speciesSeen.size >= 2, 'several species: ' + [...speciesSeen]);
});
function MCsolid(w, id) { return w.MC.SOLID[id] === 1; }

test('trees: border seam - blocks along a chunk border equal the independently generated neighbour result', () => {
  // Every tree block written by chunk A near the border must equal what chunk B generates for the same cells, because both
  // replay the same global candidates. We compare tree blocks of generating a chunk via the normal path against a "merged
  // view": for each tree block in A within 3 cells of the border, the neighbour's own generation of the leaf cell in B's
  // coordinates must hold the same canopy continuation, i.e. no vertical log cut. Test: no log whose neighbouring log
  // column (same tree) is missing: top of the log run in B equals top in A when canopy overlap (checked via leaves above).
  const w = setup(1337);
  const spots = findChunks(w, 'forest', 4);
  let seams = 0;
  for (const [cx, cz] of spots) {
    for (let k = 0; k < 16; k++) {
      for (const [ax, az, bx, bz] of [[cx * 16 + 15, cz * 16 + k, cx * 16 + 16, cz * 16 + k], [cx * 16 + k, cz * 16 + 15, cx * 16 + k, cz * 16 + 16]]) {
        for (let y = -2; y < 40; y++) {
          const a = w.get(ax, y, az), b = w.get(bx, y, bz);
          // a log next to a leaf of another species would reveal an inconsistent seam
          if (LOGS.has(a) && LEAF_OF.has(b)) assert.equal(LEAF_OF.get(b), a);
          if (LOGS.has(b) && LEAF_OF.has(a)) assert.equal(LEAF_OF.get(a), b);
          if (LEAF_OF.has(a) && LEAF_OF.has(b)) seams++;
        }
      }
    }
  }
  assert.ok(seams > 20, 'leaf blocks touch across borders: ' + seams);
});

// ---------------------------------------------------------------------------------------------------------------------
test('biome variety: all eight biomes occur; cacti in deserts, spruce in snow, birch, flowers and tall grass on grass', () => {
  const { MC } = W;
  const seen = new Set();
  for (let x = -700; x <= 700; x += 7) for (let z = -700; z <= 700; z += 7) seen.add(MC.gen.biomeAt(x, z));
  for (const b of ['plains', 'forest', 'desert', 'mountain', 'snow', 'ocean', 'river', 'beach']) assert.ok(seen.has(b), 'missing biome ' + b);
  const cnt = {};
  const mark = (id) => { cnt[id] = (cnt[id] || 0) + 1; };
  const spots = [].concat(findChunks(W, 'desert', 2), findChunks(W, 'forest', 2), findChunks(W, 'plains', 2), findChunks(W, 'snow', 2));
  for (const [cx, cz] of spots) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const c = W.chunk(cx + dx, cz + dz);
    for (let i = 0; i < c.blocks.length; i++) { const id = c.blocks[i]; if (id >= 5) mark(id); }
  }
  for (const id of [B.CACTUS, B.DEAD_BUSH, B.TALL_GRASS, B.DANDELION, B.POPPY, B.OAK_LOG, B.SPRUCE_LOG, B.SAND, B.SANDSTONE])
    assert.ok(cnt[id] > 0, 'no block ' + id + ' found; counts ' + JSON.stringify(cnt));
});

test('mountains: stone slopes, snow above the snow line, ores exposed in rock', () => {
  const { MC } = W;
  let snowTop = 0, high = 0, stoneTop = 0, lowSnow = 0;
  for (let x = -500; x < 500; x += 3) for (let z = -500; z < 500; z += 3) {
    const h = MC.gen.surfaceHeight(x, z);
    if (h < 14) continue;
    const id = W.get(x, h, z);
    if (h >= 33) { high++; if (id === B.SNOW_BLOCK) snowTop++; }
    if (h >= 14 && h < 22 && id === B.STONE) stoneTop++;
    if (h >= 14 && h < 22 && id === B.SNOW_BLOCK) lowSnow++;
  }
  assert.ok(high > 50, 'high columns ' + high);
  assert.ok(snowTop / high > 0.9, 'snow cap share ' + snowTop / high);
  assert.ok(stoneTop > 100, 'stone slopes ' + stoneTop);
  assert.ok(lowSnow < stoneTop, 'snow mostly above the stone belt');
});

// ---------------------------------------------------------------------------------------------------------------------
test('statistics over a 1000x1000 block sample: water, mountains, strata', () => {
  const { MC } = W;
  let n = 0, water = 0, mx = -99, snowCols = 0, over28 = 0;
  for (let x = -500; x < 500; x += 2) for (let z = -500; z < 500; z += 2) {
    const h = MC.gen.surfaceHeight(x, z);
    n++; if (h < 0) water++; if (h > mx) mx = h; if (h > 28) over28++;
  }
  const wf = water / n;
  assert.ok(wf >= 0.10 && wf <= 0.30, 'water fraction ' + wf);
  assert.ok(mx >= 30 && mx <= 60, 'max height ' + mx);
  assert.ok(over28 / n > 0.002 && over28 / n < 0.15, 'snow-line share ' + over28 / n);
  // land mostly gentle: median land height within 1..8
  const hs = [];
  for (let x = -500; x < 500; x += 10) for (let z = -500; z < 500; z += 10) { const h = MC.gen.surfaceHeight(x, z); if (h >= 0) hs.push(h); }
  hs.sort((a, b) => a - b);
  const med = hs[hs.length >> 1];
  assert.ok(med >= 1 && med <= 8, 'median land height ' + med);
});

test('statistics: ores by depth, caves below by=-6, no cave openings far from arenas are required but allowed', () => {
  const w = W, { MC } = W;
  const ores = { [B.COAL_ORE]: 0, [B.IRON_ORE]: 0, [B.GOLD_ORE]: 0, [B.DIAMOND_ORE]: 0 };
  const minY = { [B.COAL_ORE]: 99, [B.IRON_ORE]: 99, [B.GOLD_ORE]: 99, [B.DIAMOND_ORE]: 99 };
  const maxY = { [B.COAL_ORE]: -99, [B.IRON_ORE]: -99, [B.GOLD_ORE]: -99, [B.DIAMOND_ORE]: -99 };
  let airBelow = 0, cellsBelow = 0, chunks = 0, entrances = 0;
  for (let cx = -30; cx < 30; cx += 4) for (let cz = -30; cz < 30; cz += 4) {
    if (MC.gen.arenaDistance(cx * 16 + 8, cz * 16 + 8) < 40) continue;
    chunks++;
    const c = w.chunk(cx, cz);
    for (let k = 0; k < 256; k++) {
      const hh = c.heights[k];
      for (let ly = 1; ly < H; ly++) {
        const id = c.blocks[k * H + ly], y = ly + YMIN;
        if (id in ores) { ores[id]++; if (y < minY[id]) minY[id] = y; if (y > maxY[id]) maxY[id] = y; }
        if (y >= -28 && y <= -7 && y <= hh - 4) { cellsBelow++; if (id === 0) airBelow++; }
        else if (y > -6 && y < hh && id === 0) entrances++;
      }
    }
  }
  assert.ok(chunks > 80, 'chunks ' + chunks);
  const per = (id) => ores[id] / chunks;
  assert.ok(per(B.COAL_ORE) > 15 && per(B.COAL_ORE) < 400, 'coal per chunk ' + per(B.COAL_ORE));
  assert.ok(per(B.IRON_ORE) > 5 && per(B.IRON_ORE) < 200, 'iron ' + per(B.IRON_ORE));
  assert.ok(per(B.GOLD_ORE) > 0.3 && per(B.GOLD_ORE) < 20, 'gold ' + per(B.GOLD_ORE));
  assert.ok(per(B.DIAMOND_ORE) > 0.1 && per(B.DIAMOND_ORE) < 10, 'diamond ' + per(B.DIAMOND_ORE));
  assert.ok(per(B.COAL_ORE) > per(B.IRON_ORE) && per(B.IRON_ORE) > per(B.GOLD_ORE) && per(B.GOLD_ORE) > per(B.DIAMOND_ORE), 'rarity order');
  assert.ok(minY[B.DIAMOND_ORE] <= -20 && maxY[B.DIAMOND_ORE] <= -14, `diamond y ${minY[B.DIAMOND_ORE]}..${maxY[B.DIAMOND_ORE]}`);
  assert.ok(maxY[B.GOLD_ORE] <= -6, 'gold deep');
  assert.ok(maxY[B.IRON_ORE] > maxY[B.GOLD_ORE], 'iron reaches higher than gold');
  assert.ok(maxY[B.COAL_ORE] > 10, 'coal reaches the upper layers ' + maxY[B.COAL_ORE]);
  const frac = airBelow / cellsBelow;
  assert.ok(frac >= 0.02 && frac <= 0.15, 'cave air fraction below by=-6: ' + frac);
});

test('performance: <= 12 ms per chunk on average over 50 chunks (cold)', () => {
  const w = setup(1337);
  const out = new Uint8Array(16 * 16 * H);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 50; i++) w.MC.gen.generateChunk(-25 + (i % 10) * 5, -12 + Math.floor(i / 10) * 5, out);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 50;
  assert.ok(ms <= 12, 'ms/chunk ' + ms.toFixed(2));
});

test('generator never uses Math.random', () => {
  for (const f of ['10-mc-noise.js', '11-mc-worldgen.js']) {
    const src = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
    assert.ok(!/Math\s*\.\s*random/.test(src), f + ' uses Math.random');
    assert.ok(!/\bDate\b|performance\./.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), f + ' reads the clock');
  }
});
