/* 11-mc-worldgen.js : deterministic Minecraft-like terrain generator (pure; no unseeded randomness).  Needs 00/01 + 10 (MC.noise).
 *
 * API (MC.gen):
 *   configure({seed, arenas:[{x0,x1,z0,z1}], home:{originX,originZ,cs,cols,rows,map,T}, blend})
 *   generateChunk(cx, cz, out /*Uint8Array(16*16*128)*\/) -> { heights: Int16Array(256) }
 *   surfaceHeight(bx, bz) -> int   natural terrain top solid y of the column (cheap, no decoration, no caves, no ice)
 *   biomeAt(bx, bz) -> 'plains'|'forest'|'desert'|'mountain'|'snow'|'ocean'|'river'|'beach'
 *   arenaDistance(bx, bz) -> float  (0 inside an arena or the home grid; Euclidean distance to the nearest one otherwise)
 *   config() -> copy of the active configuration
 *
 * heights[] convention: heights[lx*16+lz] = highest by whose block is SOLID (MC.SOLID[id]) and not a leaf block
 *   (oak/birch/spruce leaves).  Water, air and cross plants never count; logs, cactus, ice, glass DO count (they are
 *   solid).  Computed from the final chunk contents, so caves/entrances/trees are accounted for.  A column with no
 *   such block (cannot happen: bedrock) reports YMIN.
 *
 * Design decisions where the contract is silent / ambiguous:
 *  - Self-contained hashing through MC.noise.hash2/hash3 (own implementation, same quality as MC.hash*).
 *  - The home grid rectangle is treated as an implicit arena (flat, d=0) even if it lies outside cfg.arenas.
 *  - Home FOREST tiles get 2..4 small oaks whose trunks stand on distinct tile CORNER cells (the only way to fit 2..4
 *    trunks in a 3x3 tile; trunks of different trees are never adjacent).  Canopies spill over the tile edge (radius 2).
 *  - Home MOUNTAIN tile: column height = 5 or 6 (per tile hash) + 2 at the centre cell, +1 on the edge-middle cells, +0 at the
 *    corners  -> 5..8.  Snow block on every column of height >= 6 (2 deep on the centre cell), stone below / elsewhere.
 *  - Home WATER tile: sand bed by=-3, water by=-2..0 (3 deep).  PLAIN/HQ: flat grass.  Outside the grid inside an arena:
 *    flat grass, air above, no plants, no trees, no caves near the surface.
 *  - Natural terrain is blended from the arena by g = smoothstep(0, blend, distance); mountains/steep hills are faded in
 *    only from distance blend+4 to blend+44 so the slope inside the blend zone stays < 1 (height step per block <= 1).
 *  - Climate (temperature/humidity) is pulled to temperate near arenas (no desert/tundra at the spawn).
 *  - Trees are placed from a global 5x5 cell grid (one candidate per cell, jittered, hash-decided); each chunk replays
 *    every candidate whose canopy can reach it, in the same global order, writing only inside the chunk.  Logs replace
 *    air/leaves/plants; leaves only fill air.  Trunk columns never sit on a cave entrance, so trees never float.
 *  - Caves: two-noise tunnels + big caverns (noise sampled on a 4-block lattice and interpolated), only below by=-6 (never within 4 blocks of any surface or lateral exposure
 *    to a neighbouring column); on real hills (lowest neighbour >= 12 and >=30 from arenas) they may run up to 4 below the
 *    surface; sparse "entrance zones" (>= 30 from arenas, h >= 6) let tunnels reach the surface.
 *  - Ores are veins (random walks of small spheres) owned by chunks and replayed from the 3x3 neighbourhood, replacing
 *    STONE only.  Dirt and gravel pockets are made the same way.
 *  - Ore/dirt/gravel veins never touch arena columns above by=-8 (arena strata stay: grass, 3-4 dirt, plain stone).
 *  - Shore shaping (beach steepening, lake deepening, river carving) fades in beyond the blend zone so steps stay <= 1 inside it.
 *  - Bedrock: by=YMIN always, YMIN+1 with p=.7, YMIN+2 with p=.35 (never higher).
 *  - Ice: in cold (snow) biomes the top water layer (by=0) of lakes is ICE.
 */
(function () {
  'use strict';

  // Math.* looked up once: global lookups are slow inside node:vm contexts (test loader) and harmless elsewhere
  const M_floor = Math.floor, M_abs = Math.abs, M_sqrt = Math.sqrt, M_min = Math.min, M_max = Math.max, M_pow = Math.pow, M_ceil = Math.ceil, M_cos = Math.cos, M_sin = Math.sin;

  const CH = 16, HT = 128, YMIN = -32, SEA = 0, YTOP = 95;
  const hash2 = function (s, x, z) { return MC.noise.hash2(s, x, z); };
  const hash3 = function (s, x, y, z) { return MC.noise.hash3(s, x, y, z); };

  // ---- ids (resolved at configure time from MC.B, never at load time) -----------------------------------------------
  let AIR = 0, GRASS = 1, DIRT = 2, STONE = 3, SAND = 5, GRAVEL = 6, BEDROCK = 7, OAK_LOG = 8, OAK_LEAVES = 9, WATER = 11,
    SNOW = 12, SNOWY_GRASS = 13, SANDSTONE = 14, COAL = 15, IRON = 16, GOLD = 17, DIAMOND = 18, CACTUS = 23, TALL_GRASS = 24,
    DANDELION = 25, POPPY = 26, DEAD_BUSH = 27, BIRCH_LOG = 28, BIRCH_LEAVES = 29, SPRUCE_LOG = 30, SPRUCE_LEAVES = 31, ICE = 32;
  const COUNTS = new Uint8Array(256);   // 1 = counts for heights[]
  const LOGREPL = new Uint8Array(256);  // blocks a log may overwrite
  const NAMES = ['plains', 'forest', 'desert', 'mountain', 'snow', 'ocean', 'river', 'beach'];
  const BI_PLAINS = 0, BI_FOREST = 1, BI_DESERT = 2, BI_MOUNTAIN = 3, BI_SNOW = 4, BI_OCEAN = 5, BI_RIVER = 6, BI_BEACH = 7;

  // ---- configuration state --------------------------------------------------------------------------------------------
  let cfg = null, seed = 1337, blend = 24;
  let AR = new Float64Array(0), NAR = 0;
  let home = null;                // {ox,oz,cs,cols,rows,map:Uint8Array,T}
  let NT, NM, NR, NC, NK, NX;     // noise instances: terrain, mountains, rivers, climate, caves, misc
  let ready = false;

  function configure(opts) {
    opts = opts || {};
    const B = MC.B;
    if (B) {
      AIR = B.AIR; GRASS = B.GRASS_BLOCK; DIRT = B.DIRT; STONE = B.STONE; SAND = B.SAND; GRAVEL = B.GRAVEL; BEDROCK = B.BEDROCK;
      OAK_LOG = B.OAK_LOG; OAK_LEAVES = B.OAK_LEAVES; WATER = B.WATER; SNOW = B.SNOW_BLOCK; SNOWY_GRASS = B.SNOWY_GRASS;
      SANDSTONE = B.SANDSTONE; COAL = B.COAL_ORE; IRON = B.IRON_ORE; GOLD = B.GOLD_ORE; DIAMOND = B.DIAMOND_ORE;
      CACTUS = B.CACTUS; TALL_GRASS = B.TALL_GRASS; DANDELION = B.DANDELION; POPPY = B.POPPY; DEAD_BUSH = B.DEAD_BUSH;
      BIRCH_LOG = B.BIRCH_LOG; BIRCH_LEAVES = B.BIRCH_LEAVES; SPRUCE_LOG = B.SPRUCE_LOG; SPRUCE_LEAVES = B.SPRUCE_LEAVES; ICE = B.ICE;
    }
    COUNTS.fill(0); LOGREPL.fill(0);
    for (let i = 1; i < 256; i++) COUNTS[i] = MC.SOLID && MC.SOLID[i] ? 1 : 0;
    if (!MC.SOLID) for (let i = 1; i < 256; i++) COUNTS[i] = (i === WATER || (i >= 24 && i <= 27) || i === 36) ? 0 : 1;
    COUNTS[OAK_LEAVES] = 0; COUNTS[BIRCH_LEAVES] = 0; COUNTS[SPRUCE_LEAVES] = 0; COUNTS[WATER] = 0;
    LOGREPL[AIR] = 1; LOGREPL[OAK_LEAVES] = 1; LOGREPL[BIRCH_LEAVES] = 1; LOGREPL[SPRUCE_LEAVES] = 1;
    LOGREPL[TALL_GRASS] = 1; LOGREPL[DANDELION] = 1; LOGREPL[POPPY] = 1; LOGREPL[DEAD_BUSH] = 1;

    seed = (opts.seed === undefined ? 1337 : opts.seed) | 0;
    blend = opts.blend === undefined ? 24 : M_max(4, opts.blend | 0);
    const arenas = (opts.arenas || []).slice();
    home = null;
    if (opts.home && opts.home.map) {
      const h = opts.home, cs = h.cs || 3, cols = h.cols || h.map[0].length, rows = h.rows || h.map.length;
      const m = new Uint8Array(cols * rows);
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) m[r * cols + c] = h.map[r][c] | 0;
      const T = h.T || { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 };
      home = { ox: h.originX | 0, oz: h.originZ | 0, cs: cs, cols: cols, rows: rows, map: m, T: T,
        tPlain: T.PLAIN, tForest: T.FOREST, tWater: T.WATER, tMountain: T.MOUNTAIN, tHq: T.HQ };
      arenas.push({ x0: home.ox, x1: home.ox + cs * cols - 1, z0: home.oz, z1: home.oz + cs * rows - 1 });
    }
    NAR = arenas.length;
    AR = new Float64Array(NAR * 4);
    for (let i = 0; i < NAR; i++) {
      AR[i * 4] = arenas[i].x0; AR[i * 4 + 1] = arenas[i].x1; AR[i * 4 + 2] = arenas[i].z0; AR[i * 4 + 3] = arenas[i].z1;
    }
    NT = MC.noise.create(seed ^ 0x1111); NM = MC.noise.create(seed ^ 0x2222); NR = MC.noise.create(seed ^ 0x3333);
    NC = MC.noise.create(seed ^ 0x4444); NK = MC.noise.create(seed ^ 0x5555); NX = MC.noise.create(seed ^ 0x6666);
    cfg = { seed: seed, arenas: arenas.map(function (a) { return { x0: a.x0, x1: a.x1, z0: a.z0, z1: a.z1 }; }), blend: blend,
      home: opts.home ? { originX: home.ox, originZ: home.oz, cs: home.cs, cols: home.cols, rows: home.rows } : null };
    ready = true;
    return cfg;
  }

  function config() { return cfg ? JSON.parse(JSON.stringify(cfg)) : null; }

  function smooth(e0, e1, x) {
    let t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return t * t * (3 - 2 * t);
  }

  function arenaD2(x, z) {
    let best = 1e18;
    for (let i = 0; i < NAR; i++) {
      const o = i * 4;
      const dx = x < AR[o] ? AR[o] - x : (x > AR[o + 1] ? x - AR[o + 1] : 0);
      const dz = z < AR[o + 2] ? AR[o + 2] - z : (z > AR[o + 3] ? z - AR[o + 3] : 0);
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; if (d2 === 0) return 0; }
    }
    return best;
  }

  // ---- column model: results of col() live in these scratch variables (no allocation) -----------------------------
  let c_h = 0, c_surf = 1, c_sub = 2, c_nsub = 3, c_sub2 = 0, c_nsub2 = 0, c_bi = 0, c_d = 0, c_ent = 0,
    c_tp = 0, c_sp = 0, c_cold = 0, c_t = 0, c_hn = 0;
  const T_FOREST_SPECIES_OAK = 0, T_BIRCH = 1, T_SPRUCE = 2;

  function homeTileAt(x, z) {
    if (home === null) return -1;
    const c = M_floor((x - home.ox) / home.cs), r = M_floor((z - home.oz) / home.cs);
    if (c < 0 || r < 0 || c >= home.cols || r >= home.rows) return -1;
    return home.map[r * home.cols + c];
  }

  function tileHash(x, z) {
    return hash2(seed ^ 0x7777, M_floor((x - home.ox) / home.cs), M_floor((z - home.oz) / home.cs));
  }

  function arenaCol(x, z) {
    c_h = 0; c_surf = GRASS; c_sub = DIRT; c_nsub = 3 + (hash2(seed, x, z) & 1); c_sub2 = 0; c_nsub2 = 0;
    c_bi = BI_PLAINS; c_d = 0; c_ent = 0; c_tp = 0; c_sp = 0; c_cold = 0; c_hn = 0;
    const t = homeTileAt(x, z);
    if (t < 0) return;
    if (t === home.tWater) {
      c_h = -3; c_surf = SAND; c_sub = SAND; c_nsub = 2; c_bi = BI_OCEAN;
    } else if (t === home.tMountain) {
      const th = tileHash(x, z);
      const lx = (x - home.ox) - M_floor((x - home.ox) / home.cs) * home.cs;
      const lz = (z - home.oz) - M_floor((z - home.oz) / home.cs) * home.cs;
      const mid = (home.cs - 1) / 2;
      const ex = M_abs(lx - mid) < 0.6, ez = M_abs(lz - mid) < 0.6;
      const lvl = (ex && ez) ? 2 : ((ex || ez) ? 1 : 0);
      const hh = 5 + (th & 1) + lvl;
      c_h = hh; c_bi = BI_MOUNTAIN;
      if (hh >= 6) { c_surf = SNOW; c_sub = SNOW; c_nsub = lvl === 2 ? 1 : 0; } else { c_surf = STONE; c_sub = STONE; c_nsub = 0; }
    } else if (t === home.tForest) {
      c_bi = BI_FOREST;
    }
  }

  function naturalCol(x, z, d) {
    // climate -------------------------------------------------------------------------------------------------------
    const w = smooth(40, 200, d);
    let t = NC.fbm2(x * 0.0026, z * 0.0026, 3) * 1.9 * w;
    let m = NC.fbm2(x * 0.0031 + 500, z * 0.0031 - 300, 3) * 1.9 * w;
    const jit = NX.n2(x * 0.05, z * 0.05);
    t += jit * 0.05; m += NX.n2(x * 0.045 + 90, z * 0.045 - 40) * 0.05;
    // base land / lake field ----------------------------------------------------------------------------------------
    const cont = NT.fbm2(x * 0.0038, z * 0.0038, 4);
    const hills = NT.fbm2(x * 0.02 + 7, z * 0.02 - 3, 3);
    const hmask = smooth(0.0, 0.45, NT.fbm2(x * 0.0071 + 200, z * 0.0071 - 80, 2));
    let base = 2.0 + cont * 11 + hills * (1.6 + 8 * hmask);
    // shore shaping steepens slopes, so it fades in only beyond the blend zone (keeps neighbouring-column steps <= 1 there)
    const gb = d >= blend + 16 ? 1 : smooth(blend * 0.9, blend + 16, d);
    if (base < 0) { base *= 1 + 0.9 * gb; if (base < -13) base = -13; }
    else base += 3.2 * gb * smooth(0, 1.2, base);       // narrow beaches, land clearly above sea
    // mountains -----------------------------------------------------------------------------------------------------
    const mfac = smooth(blend + 4, blend + 44, d);
    let mt = 0;
    if (mfac > 0) {
      const mm = NM.fbm2(x * 0.0029, z * 0.0029, 3);
      const mmask = smooth(0.08, 0.4, mm);
      if (mmask > 0) {
        const rd = NM.ridged2(x * 0.0105 + 40, z * 0.0105 - 70, 4);
        mt = mmask * (6 + 30 * rd + 10 * smooth(0.15, 0.6, mm) + 3 * NX.n2(x * 0.09 + 13, z * 0.09 - 7)) * mfac * smooth(-5, 3, base);
      }
    }
    let hn = base + mt;
    // rivers --------------------------------------------------------------------------------------------------------
    const wx = x + 45 * NR.n2(x * 0.008, z * 0.008), wz = z + 45 * NR.n2(x * 0.008 + 77, z * 0.008 - 31);
    const rn = M_abs(NR.n2(wx * 0.0052, wz * 0.0052));
    let riv = 0;
    if (rn < 0.075) {
      riv = (1 - smooth(0.012, 0.075, rn)) * (1 - smooth(7, 16, hn)) * gb;
      if (riv > 0) {
        const bed = -2.6;
        if (hn > bed) hn = hn + (bed - hn) * riv;
      }
    }
    c_hn = hn;
    // final height (blend towards the flat arena) ---------------------------------------------------------------------
    const g = d >= blend ? 1 : smooth(0, blend, d);
    let hf = M_floor(hn * g + 0.5);
    if (hf > 70) hf = 70;
    c_h = hf; c_d = d; c_t = t;
    // entrance zone for caves
    c_ent = 0;
    if (hf >= 6 && d >= 30 && NX.n2(x * 0.03 + 11, z * 0.03 + 5) > 0.52) c_ent = 1;

    // materials / biome -----------------------------------------------------------------------------------------------
    c_sub2 = 0; c_nsub2 = 0; c_tp = 0; c_sp = 0; c_cold = 0;
    const cold = t < -0.34 + jit * 0.05, hot = t > 0.34 && m < 0.12;
    if (hf < 0) {
      // water column
      const gv = NX.n2(x * 0.06 - 13, z * 0.06 + 29);
      if (hf < -6 || gv > 0.3 || (riv > 0.5 && gv > 0.0)) { c_surf = GRAVEL; c_sub = DIRT; c_nsub = 3; } else { c_surf = SAND; c_sub = SAND; c_nsub = 2; }
      c_bi = riv > 0.35 ? BI_RIVER : BI_OCEAN;
      if (cold) c_cold = 1;
      return;
    }
    const sl = 27 + 4 * NX.n2(x * 0.05 + 3, z * 0.05 - 9);
    if (hf + 2.5 * jit >= sl) {
      c_surf = SNOW; c_sub = hf > sl + 4 ? SNOW : STONE; c_nsub = hf > sl + 4 ? 2 : 0; c_bi = BI_SNOW; return;
    }
    if (mt + 4.5 * NX.n2(x * 0.035 - 50, z * 0.035 + 8) > 10) {
      c_surf = STONE; c_sub = STONE; c_nsub = 0; c_bi = BI_MOUNTAIN;
      if (hf < 20) { c_tp = 0.012; c_sp = cold ? T_SPRUCE : T_FOREST_SPECIES_OAK; }
      return;
    }
    if (hn <= 1.3 && d > 0) {
      // beach (sand next to water); also desert shores
      c_surf = SAND; c_sub = SAND; c_nsub = 3; c_sub2 = SANDSTONE; c_nsub2 = 2; c_bi = hot ? BI_DESERT : BI_BEACH; return;
    }
    if (hot) {
      c_surf = SAND; c_sub = SAND; c_nsub = 3; c_sub2 = SANDSTONE; c_nsub2 = 3; c_bi = BI_DESERT; return;
    }
    if (cold) {
      c_surf = SNOWY_GRASS; c_sub = DIRT; c_nsub = 3; c_bi = BI_SNOW; c_cold = 1;
      c_tp = m > -0.05 ? 0.5 : 0.07; c_sp = T_SPRUCE; return;
    }
    c_surf = GRASS; c_sub = DIRT; c_nsub = 3 + (hash2(seed, x, z) & 1);
    if (m > 0.1) {
      c_bi = BI_FOREST; c_tp = 0.72;
      const sv = NX.n2(x * 0.013 + 200, z * 0.013 - 100);
      c_sp = t < -0.14 ? T_SPRUCE : (sv > 0.22 ? T_BIRCH : T_FOREST_SPECIES_OAK);
    } else {
      c_bi = BI_PLAINS; c_tp = m > -0.1 ? 0.045 : 0.012;
      c_sp = NX.n2(x * 0.02 + 5, z * 0.02) > 0.4 ? T_BIRCH : T_FOREST_SPECIES_OAK;
    }
    if (hf >= 16 && hf < 26) { c_tp *= 0.4; }
    if (hf >= 26) c_tp = 0;
  }

  function col(x, z) {
    const d2 = arenaD2(x, z);
    if (d2 === 0) arenaCol(x, z); else naturalCol(x, z, M_sqrt(d2));
  }

  // ---- trees ------------------------------------------------------------------------------------------------------------
  function putLeaf(out, x0, z0, x, y, z, id) {
    const lx = x - x0, lz = z - z0;
    if (lx < 0 || lx > 15 || lz < 0 || lz > 15) return;
    const ly = y - YMIN;
    if (ly < 0 || ly > 127) return;
    const i = ((lx << 4) + lz) * HT + ly;
    if (out[i] === 0) out[i] = id;
  }
  function putLog(out, x0, z0, x, y, z, id) {
    const lx = x - x0, lz = z - z0;
    if (lx < 0 || lx > 15 || lz < 0 || lz > 15) return;
    const ly = y - YMIN;
    if (ly < 0 || ly > 127) return;
    const i = ((lx << 4) + lz) * HT + ly;
    if (LOGREPL[out[i]] === 1) out[i] = id;
  }
  const SPRUCE_R = [0, 1, 2, 1, 2, 3, 2, 3, 3, 3];

  // ox,oz = trunk column, gy = ground block y (first log at gy+1)
  function placeTree(out, x0, z0, ox, oz, gy, species, hv) {
    let th, logId, leafId;
    if (species === T_SPRUCE) { th = 6 + (hv % 3); logId = SPRUCE_LOG; leafId = SPRUCE_LEAVES; }
    else if (species === T_BIRCH) { th = 5 + (hv % 3); logId = BIRCH_LOG; leafId = BIRCH_LEAVES; }
    else { th = 4 + (hv % 3); logId = OAK_LOG; leafId = OAK_LEAVES; }
    // quick reject: canopy radius <= 3, height <= th+1
    if (ox < x0 - 3 || ox > x0 + 18 || oz < z0 - 3 || oz > z0 + 18) return;
    const top = gy + th;
    for (let y = gy + 1; y <= top; y++) putLog(out, x0, z0, ox, y, oz, logId);
    if (species === T_SPRUCE) {
      const minY = gy + 3;
      for (let y = top + 1; y >= minY; y--) {
        const k = top + 1 - y;
        const r = SPRUCE_R[k > 9 ? 9 : k];
        const lim = r * r + (r > 1 ? (r > 2 ? 1 : 1) : 0);
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (dx * dx + dz * dz > lim) continue;
          putLeaf(out, x0, z0, ox + dx, y, oz + dz, leafId);
        }
      }
    } else {
      for (let dy = -2; dy <= 1; dy++) {
        const y = top + dy, r = dy <= 0 ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          const ax = dx < 0 ? -dx : dx, az = dz < 0 ? -dz : dz;
          if (dy === 1 && ax + az > 1) continue;
          if (ax === r && az === r) {
            if (r === 1) continue;
            if ((hash3(seed ^ 0x99, ox + dx, y, oz + dz) & 1) === 0) continue;
          }
          putLeaf(out, x0, z0, ox + dx, y, oz + dz, leafId);
        }
      }
    }
  }

  // ---- ore veins ----------------------------------------------------------------------------------------------------------
  // per owner chunk: [id, mean veins per chunk, minY, maxY, skew power, min steps, max steps, radius]
  let ORES = null;
  function oreTable() {
    ORES = [
      [COAL, 13, -30, 40, 1.6, 4, 9, 1.35],
      [IRON, 7, -28, 12, 1.2, 3, 7, 1.2],
      [GOLD, 1.3, -30, -8, 1.0, 2, 5, 1.0],
      [DIAMOND, 0.75, -30, -17, 1.0, 1, 3, 0.9],
      [GRAVEL, 2.5, -28, 25, 1.0, 4, 8, 1.6],
      [DIRT, 2.5, -28, 25, 1.0, 4, 8, 1.6]
    ];
  }

  function placeVeins(out, x0, z0, cx, cz) {
    if (ORES === null) oreTable();
    for (let ocx = cx - 1; ocx <= cx + 1; ocx++) {
      for (let ocz = cz - 1; ocz <= cz + 1; ocz++) {
        for (let k = 0; k < ORES.length; k++) {
          const o = ORES[k];
          const hs = hash3(seed ^ 0xC0DE, ocx, k, ocz);
          let n = M_floor(o[1]);
          if ((hs & 0xffff) / 65536 < o[1] - n) n++;
          for (let v = 0; v < n; v++) {
            const h1 = hash3(seed ^ 0xBEEF, ocx * 64 + v, k, ocz);
            const h2 = hash3(seed ^ 0xFEED, ocx * 64 + v, k, ocz);
            const h3 = hash3(seed ^ 0xD1CE, ocx * 64 + v, k, ocz);
            let px = (ocx << 4) + (h1 & 15), pz = (ocz << 4) + ((h1 >>> 4) & 15);
            const u = ((h1 >>> 8) & 0xffff) / 65536;
            let py = o[2] + (o[3] - o[2]) * M_pow(u, o[4]);
            // bounding reject: vein extends at most steps*0.8+radius
            const reach = o[6] * 0.8 + o[7] + 1;
            if (px < x0 - reach || px > x0 + 15 + reach || pz < z0 - reach || pz > z0 + 15 + reach) continue;
            const steps = o[5] + (h2 & 0xff) % (o[6] - o[5] + 1);
            const ang = ((h2 >>> 8) & 0xfff) / 4096 * 6.2831853;
            const elev = (((h2 >>> 20) & 0xfff) / 4096 - 0.5) * 1.2;
            const dx = M_cos(ang) * 0.8, dz = M_sin(ang) * 0.8, dy = elev * 0.8;
            for (let s = 0; s < steps; s++) {
              const r = o[7] * (0.75 + 0.5 * (((h3 >>> (s * 3)) & 7) / 7));
              const r2 = r * r;
              const ri = M_ceil(r);
              const bx = M_floor(px), by = M_floor(py), bz = M_floor(pz);
              for (let ix = -ri; ix <= ri; ix++) {
                const wx = bx + ix, lx = wx - x0;
                if (lx < 0 || lx > 15) continue;
                for (let iz = -ri; iz <= ri; iz++) {
                  const wz = bz + iz, lz = wz - z0;
                  if (lz < 0 || lz > 15) continue;
                  const base = ((lx << 4) + lz) * HT;
                  const keepTop = DIST[(lx << 4) + lz] === 0 ? -8 - YMIN : 1000;   // arena columns: nothing but dirt/stone near the top
                  for (let iy = -ri; iy <= ri; iy++) {
                    const ddx = wx + 0.5 - px, ddy = by + iy + 0.5 - py, ddz = wz + 0.5 - pz;
                    if (ddx * ddx + ddy * ddy + ddz * ddz > r2) continue;
                    const ly = by + iy - YMIN;
                    if (ly < 4 || ly > 127 || ly > keepTop) continue;
                    if (out[base + ly] === STONE) out[base + ly] = o[0];
                  }
                }
              }
              px += dx; py += dy; pz += dz;
            }
          }
        }
      }
    }
  }

  // ---- scratch arrays for chunk generation -----------------------------------------------------------------------------------
  const H18 = new Int16Array(18 * 18);
  const E18 = new Uint8Array(18 * 18);
  const SURF = new Uint8Array(256), SUB = new Uint8Array(256), NSUB = new Uint8Array(256), SUB2 = new Uint8Array(256),
    NSUB2 = new Uint8Array(256), BIO = new Uint8Array(256), COLD = new Uint8Array(256), DIST = new Float32Array(256),
    TPR = new Float32Array(256);
  const CCEIL = new Int16Array(256), CBIG = new Uint8Array(256);
  const FA = new Float64Array(25 * 34), FB = new Float64Array(25 * 34), FC = new Float64Array(25 * 34);

  function generateChunk(cx, cz, out) {
    if (!ready) configure({});
    out.fill(0);
    const x0 = cx << 4, z0 = cz << 4;
    // 1. column model for the 18x18 area (1 block margin: caves look at the 4 neighbours)
    for (let i = 0; i < 18; i++) {
      for (let j = 0; j < 18; j++) {
        col(x0 + i - 1, z0 + j - 1);
        const k18 = i * 18 + j;
        H18[k18] = c_h; E18[k18] = c_ent;
        if (i >= 1 && i <= 16 && j >= 1 && j <= 16) {
          const k = (i - 1) * 16 + (j - 1);
          SURF[k] = c_surf; SUB[k] = c_sub; NSUB[k] = c_nsub; SUB2[k] = c_sub2; NSUB2[k] = c_nsub2; BIO[k] = c_bi;
          COLD[k] = c_cold; DIST[k] = c_d; TPR[k] = c_tp;
        }
      }
    }
    // 2. strata, water, ice, bedrock
    for (let lx = 0; lx < 16; lx++) {
      for (let lz = 0; lz < 16; lz++) {
        const k = lx * 16 + lz, base = k * HT;
        const h = H18[(lx + 1) * 18 + lz + 1];
        const top = h - YMIN;
        const n1 = NSUB[k], n2 = NSUB2[k];
        let stoneTop = top - 1 - n1 - n2;      // last stone ly
        if (stoneTop >= 0) out.fill(STONE, base, base + stoneTop + 1);
        let y = stoneTop + 1;
        if (n2 > 0) { out.fill(SUB2[k], base + y, base + y + n2); y += n2; }
        if (n1 > 0) { out.fill(SUB[k], base + y, base + y + n1); y += n1; }
        out[base + top] = SURF[k];
        if (h < SEA) {
          out.fill(WATER, base + top + 1, base + (SEA - YMIN) + 1);
          if (COLD[k] === 1) out[base + (SEA - YMIN)] = ICE;
        }
        out[base] = BEDROCK;
        const hb = hash2(seed ^ 0xBED, x0 + lx, z0 + lz);
        if ((hb & 0xff) < 180) out[base + 1] = BEDROCK;
        if (((hb >>> 8) & 0xff) < 90) out[base + 2] = BEDROCK;
      }
    }
    // 3. caves: the three cave noise fields are sampled on a coarse 4-block lattice and trilinearly interpolated;
    //    lattice cells whose corner values rule out any cave are skipped without touching their blocks.
    let maxCeil = YMIN;
    for (let lx = 0; lx < 16; lx++) {
      for (let lz = 0; lz < 16; lz++) {
        const k = lx * 16 + lz;
        const i18 = (lx + 1) * 18 + lz + 1;
        const h = H18[i18];
        let hmin = h;
        const a = H18[i18 - 18], b = H18[i18 + 18], c = H18[i18 - 1], d = H18[i18 + 1];
        if (a < hmin) hmin = a; if (b < hmin) hmin = b; if (c < hmin) hmin = c; if (d < hmin) hmin = d;
        const dist = DIST[k];
        let ceil;
        CBIG[k] = 0;
        if (E18[i18] === 1) { ceil = h + 1; CBIG[k] = 1; }
        else if (hmin >= 12 && dist >= 30) ceil = hmin - 4;
        else { ceil = hmin - 4; if (ceil > -6) ceil = -6; }
        if (dist < 12 && ceil > -6) ceil = -6;
        if (ceil > YTOP) ceil = YTOP;
        CCEIL[k] = ceil;
        if (ceil > maxCeil) maxCeil = ceil;
      }
    }
    if (maxCeil >= YMIN + 4) {
      const ny = ((maxCeil - YMIN) >> 2) + 2;          // lattice levels needed (level j <-> ly = 4j)
      for (let gx = 0; gx < 5; gx++) {
        for (let gz = 0; gz < 5; gz++) {
          const wx = x0 + gx * 4, wz = z0 + gz * 4;
          const nx = wx * 0.03, nz = wz * 0.03, cxn = wx * 0.017 + 300, czn = wz * 0.017;
          const o = (gx * 5 + gz) * 34;
          for (let gy = 0; gy < ny; gy++) {
            const y = YMIN + gy * 4;
            FA[o + gy] = NK.n3(nx, y * 0.05, nz);
            FB[o + gy] = NK.n3(nx + 170, y * 0.05 + 40, nz - 90);
            FC[o + gy] = NK.n3(cxn, y * 0.03, czn);
          }
        }
      }
      for (let gx = 0; gx < 4; gx++) {
        for (let gz = 0; gz < 4; gz++) {
          for (let gy = 0; gy < ny - 1; gy++) {
            const ly0 = gy * 4;
            if (ly0 + YMIN > maxCeil) break;
            // corner indexes
            const o00 = (gx * 5 + gz) * 34 + gy, o10 = ((gx + 1) * 5 + gz) * 34 + gy;
            const o01 = o00 + 34, o11 = o10 + 34;
            // can a tunnel exist? (|a| < 0.12 somewhere) / can a cavern exist? (c > 0.42 somewhere)
            let amin = FA[o00], amax = amin, cmax = FC[o00], v;
            v = FA[o00 + 1]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o10]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o10 + 1]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o01]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o01 + 1]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o11]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FA[o11 + 1]; if (v < amin) amin = v; if (v > amax) amax = v;
            v = FC[o00 + 1]; if (v > cmax) cmax = v; v = FC[o10]; if (v > cmax) cmax = v; v = FC[o10 + 1]; if (v > cmax) cmax = v;
            v = FC[o01]; if (v > cmax) cmax = v; v = FC[o01 + 1]; if (v > cmax) cmax = v; v = FC[o11]; if (v > cmax) cmax = v;
            v = FC[o11 + 1]; if (v > cmax) cmax = v;
            const tun = amin < 0.12 && amax > -0.12, cav = cmax > 0.42;
            if (!tun && !cav) continue;
            for (let ix = 0; ix < 4; ix++) {
              const fx = ix * 0.25, gx1 = 1 - fx;
              for (let iz = 0; iz < 4; iz++) {
                const lx = gx * 4 + ix, lz = gz * 4 + iz, k = lx * 16 + lz;
                const ceil = CCEIL[k];
                const fz = iz * 0.25, gz1 = 1 - fz;
                const w00 = gx1 * gz1, w10 = fx * gz1, w01 = gx1 * fz, w11 = fx * fz;
                const base = k * HT;
                const R = CBIG[k] === 1 ? 0.12 : 0.085, R2 = R * R;
                for (let iy = 0; iy < 4; iy++) {
                  const ly = ly0 + iy, y = ly + YMIN;
                  if (y < YMIN + 4) continue;
                  if (y > ceil) break;
                  const fy = iy * 0.25, gy1 = 1 - fy;
                  const ia = (FA[o00] * gy1 + FA[o00 + 1] * fy) * w00 + (FA[o10] * gy1 + FA[o10 + 1] * fy) * w10 +
                    (FA[o01] * gy1 + FA[o01 + 1] * fy) * w01 + (FA[o11] * gy1 + FA[o11 + 1] * fy) * w11;
                  let hit = false;
                  if (ia > -R && ia < R) {
                    const ib = (FB[o00] * gy1 + FB[o00 + 1] * fy) * w00 + (FB[o10] * gy1 + FB[o10 + 1] * fy) * w10 +
                      (FB[o01] * gy1 + FB[o01 + 1] * fy) * w01 + (FB[o11] * gy1 + FB[o11 + 1] * fy) * w11;
                    hit = ia * ia + ib * ib < R2;
                  }
                  if (!hit && cav) {
                    const ic = (FC[o00] * gy1 + FC[o00 + 1] * fy) * w00 + (FC[o10] * gy1 + FC[o10 + 1] * fy) * w10 +
                      (FC[o01] * gy1 + FC[o01 + 1] * fy) * w01 + (FC[o11] * gy1 + FC[o11 + 1] * fy) * w11;
                    hit = ic > (y < -14 ? 0.42 : 0.5);
                  }
                  if (hit) {
                    const ii = base + ly, vv = out[ii];
                    if (vv !== BEDROCK && vv !== WATER && vv !== ICE) out[ii] = AIR;
                  }
                }
              }
            }
          }
        }
      }
    }
    // 4. ores / pockets
    placeVeins(out, x0, z0, cx, cz);
    // 5. surface plants
    for (let lx = 0; lx < 16; lx++) {
      for (let lz = 0; lz < 16; lz++) {
        const k = lx * 16 + lz, base = k * HT;
        if (DIST[k] === 0) continue;
        const h = H18[(lx + 1) * 18 + lz + 1];
        const ly = h - YMIN;
        if (ly + 2 >= HT) continue;
        const sb = out[base + ly];
        if (out[base + ly + 1] !== AIR) continue;
        const wx = x0 + lx, wz = z0 + lz;
        const hv = hash2(seed ^ 0x51A, wx, wz);
        const u = (hv & 0xffff) / 65536;
        if (sb === GRASS) {
          const bi = BIO[k];
          const pg = bi === BI_FOREST ? 0.07 : (bi === BI_PLAINS ? 0.15 : 0.04);
          if (u < pg) { out[base + ly + 1] = TALL_GRASS; continue; }
          if (bi === BI_PLAINS || bi === BI_FOREST) {
            const fl = NX.n2(wx * 0.06 + 33, wz * 0.06 - 71);
            if (fl > 0.28 && ((hv >>> 16) & 0xff) < 90) {
              out[base + ly + 1] = NX.n2(wx * 0.02 + 9, wz * 0.02 + 4) > 0 ? DANDELION : POPPY;
            }
          }
        } else if (sb === SAND && BIO[k] === BI_DESERT) {
          if (((wx | wz) & 1) === 0 && u < 0.022 && ly + 5 < HT) {
            const ch = 1 + ((hv >>> 16) % 3);
            for (let q = 1; q <= ch; q++) out[base + ly + q] = CACTUS;
          } else if (u > 0.9 && u < 0.925) {
            out[base + ly + 1] = DEAD_BUSH;
          }
        }
      }
    }
    // 6. natural trees (global 5x5 cell grid, replayed from every cell whose canopy reaches this chunk)
    const gx0 = M_floor((x0 - 6) / 5), gx1 = M_floor((x0 + 18) / 5);
    const gz0 = M_floor((z0 - 6) / 5), gz1 = M_floor((z0 + 18) / 5);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const hc = hash2(seed ^ 0x7EE, gx, gz);
        const ox = gx * 5 + 1 + (hc & 0xff) % 3, oz = gz * 5 + 1 + ((hc >>> 8) & 0xff) % 3;
        if (ox < x0 - 3 || ox > x0 + 18 || oz < z0 - 3 || oz > z0 + 18) continue;
        const u = ((hc >>> 16) & 0xffff) / 65536;
        if (u > 0.9) continue; // cheap early-out (max tree prob is <= 0.9)
        const d2 = arenaD2(ox, oz);
        if (d2 < 25) continue;
        naturalCol(ox, oz, M_sqrt(d2));
        if (u >= c_tp || c_ent === 1) continue;
        if (c_surf !== GRASS && c_surf !== SNOWY_GRASS) continue;
        if (c_h < 1) continue;
        placeTree(out, x0, z0, ox, oz, c_h, c_sp, (hc >>> 4) & 0xfff);
      }
    }
    // 7. home-grid forest tiles
    if (home !== null) placeHomeTrees(out, x0, z0);
    // 8. heights
    const heights = new Int16Array(256);
    for (let k = 0; k < 256; k++) {
      const base = k * HT;
      let ly = (H18[((k >> 4) + 1) * 18 + (k & 15) + 1] + 16) - YMIN;
      if (ly > 127) ly = 127;
      while (ly > 0 && COUNTS[out[base + ly]] === 0) ly--;
      heights[k] = ly + YMIN;
    }
    return { heights: heights };
  }

  function placeHomeTrees(out, x0, z0) {
    const cs = home.cs;
    const c0 = M_max(0, M_floor((x0 - 3 - home.ox) / cs)), c1 = M_min(home.cols - 1, M_floor((x0 + 18 - home.ox) / cs));
    const r0 = M_max(0, M_floor((z0 - 3 - home.oz) / cs)), r1 = M_min(home.rows - 1, M_floor((z0 + 18 - home.oz) / cs));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (home.map[r * home.cols + c] !== home.tForest) continue;
        const th = hash2(seed ^ 0x7777, c, r);
        const n = 2 + (th & 0xff) % 3;                 // 2..4 trees
        // choose n of the 4 corners; rotation + order by hash
        const rot = (th >>> 8) & 3;
        for (let q = 0; q < n; q++) {
          const corner = (q + rot) & 3;
          const tx = home.ox + c * cs + ((corner & 1) ? cs - 1 : 0), tz = home.oz + r * cs + ((corner & 2) ? cs - 1 : 0);
          placeTree(out, x0, z0, tx, tz, 0, T_FOREST_SPECIES_OAK, ((th >>> (10 + q * 3)) & 7) % 3 + ((q + 1) % 3));
        }
      }
    }
  }

  function surfaceHeight(bx, bz) {
    if (!ready) configure({});
    col(bx | 0, bz | 0);
    return c_h;
  }
  function biomeAt(bx, bz) {
    if (!ready) configure({});
    col(bx | 0, bz | 0);
    return NAMES[c_bi];
  }
  function arenaDistance(bx, bz) {
    if (!ready) configure({});
    return M_sqrt(arenaD2(bx, bz));
  }

  MC.gen = { configure: configure, config: config, generateChunk: generateChunk, surfaceHeight: surfaceHeight, biomeAt: biomeAt,
    arenaDistance: arenaDistance };
})();
