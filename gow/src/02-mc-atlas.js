/* 02-mc-atlas.js  (owner: ATLAS)  Procedural 16x16 pixel-art texture atlas + software block icons.  Depends on 00-mc-core.js, 01-mc-blocks.js.
 *
 * MC.atlas.generatePixels() -> {width:256, height:256, data:Uint8ClampedArray(256*256*4)}   (RGBA, row 0 = TOP of the image, pure, deterministic)
 * MC.atlas.TILE                alias of MC.TILE (tile name -> index; tile i occupies column i&15, row i>>4 of the 16x16 grid)
 * MC.atlas.tileOf(id, face)    atlas index for a block face ('top'|'bottom'|'side'; anything else -> side; 'front' -> front or side)
 * MC.atlas.uvRect(tile)        [u0,v0,u1,v1], v increasing UPWARD (THREE flipY CanvasTexture), inset by half a texel on every side
 * MC.atlas.build()             browser only: {canvas, tilesPerRow:16}; draws once and caches (never runs at load)
 * MC.atlas.iconPixels(id,size) Uint8ClampedArray(size*size*4): isometric cube (top 1.0, left/south 0.8, right/east 0.6; 2x2 supersampled)
 *                              or a flat sprite for cross blocks.  Left face uses tiles.front when the block has one (crafting table, furnace).
 * MC.atlas.drawIcon(ctx,id,x,y,size), MC.atlas.blockIcon(ctx,id,size) (= drawIcon at 0,0), MC.atlas.drawTile(ctx,tile,x,y,scale)  browser helpers.
 *
 * Decisions where the contract is silent:
 *  - Every tile is painted into its own 16x16 scratch buffer and only then copied into the atlas, so no painter can bleed into a neighbour.
 *  - All noise is wrapped with period 16 (hash of x&15,y&15) so every tile is seamless when repeated, and uses MC.hash2 only (no Math.random).
 *  - Texels are non-premultiplied RGBA. Opaque tiles are alpha 255. Cutout tiles (leaves, glass, plants, torch, cactus is opaque) use only
 *    alpha 0 / 255 so alpha-testing works.  Water is alpha 178 (~0.7).  Ice is opaque (it is a cutout block: an alpha-test would discard
 *    a translucent ice texture, so its glassy look comes from colour streaks instead).
 *  - destroy_0..9 are black cracks (alpha 190) grown by 8 deterministic random walkers from the centre; stage k is always a superset of stage k-1.
 *  - Reserved tiles 250..255 (particle_dust, particle_smoke, ui_slot, ui_slot_selected, ui_heart, ui_food) are drawn too (never blank).
 *  - Hotbar icon of a block with a `front` tile shows the front on the left (south) face.
 */
(function () {
  'use strict';

  const N = 16, ATLAS = 256, TILES_PER_ROW = 16;
  const TILE = MC.TILE;

  // ---- tiny drawing kit (operates on a 16x16 RGBA scratch buffer) ----------------------------------------------------
  function put(b, x, y, c, a) {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4;
    b[i] = c[0]; b[i + 1] = c[1]; b[i + 2] = c[2]; b[i + 3] = a === undefined ? 255 : a;
  }
  function get(b, x, y) { const i = (y * N + x) * 4; return [b[i], b[i + 1], b[i + 2], b[i + 3]]; }
  function clamp8(v) { return v < 0 ? 0 : (v > 255 ? 255 : v | 0); }
  function mul(c, f) { return [clamp8(c[0] * f), clamp8(c[1] * f), clamp8(c[2] * f)]; }
  function add(c, d) { return [clamp8(c[0] + d), clamp8(c[1] + d), clamp8(c[2] + d)]; }
  function mix(c, d, t) { return [clamp8(c[0] + (d[0] - c[0]) * t), clamp8(c[1] + (d[1] - c[1]) * t), clamp8(c[2] + (d[2] - c[2]) * t)]; }
  /** uniform [0,1) noise, wrapped to the 16px tile */
  function rnd(x, y, s) { return MC.hash2(x & 15, y & 15, s) / 4294967296; }
  /** smooth value noise in [0,1], lattice every `cell` px (cell divides 16), wrapped => tiles seamlessly */
  function vn(x, y, cell, s) {
    const n = N / cell;
    const fx = x / cell, fy = y / cell;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    let tx = fx - x0, ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const xa = ((x0 % n) + n) % n, xb = (xa + 1) % n, ya = ((y0 % n) + n) % n, yb = (ya + 1) % n;
    const a = MC.hash2(xa, ya, s) / 4294967296, bb = MC.hash2(xb, ya, s) / 4294967296;
    const c = MC.hash2(xa, yb, s) / 4294967296, d = MC.hash2(xb, yb, s) / 4294967296;
    return (a + (bb - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
  }
  function pick(pal, v) { let i = (v * pal.length) | 0; if (i >= pal.length) i = pal.length - 1; if (i < 0) i = 0; return pal[i]; }
  /** clumpy speckle fill: mixes white noise with 2px/4px value noise so colours form small blotches like MC textures */
  function speckle(b, pal, s, wNoise, cell) {
    wNoise = wNoise === undefined ? 0.55 : wNoise; cell = cell || 4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = wNoise * rnd(x, y, s) + (1 - wNoise) * vn(x, y, cell, s + 7);
      put(b, x, y, pick(pal, Math.min(0.999, Math.max(0, (v - 0.12) / 0.76))));
    }
  }
  function rect(b, x0, y0, w, h, c, a) { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) put(b, x, y, c, a); }
  function line(b, x0, y0, x1, y1, c, a) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy, x = x0, y = y0;
    for (let k = 0; k < 64; k++) {
      put(b, x, y, c, a);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  /** blit a string-art sprite: rows of chars, key maps char -> [r,g,b] (or [r,g,b,a]); '.' is skipped */
  function sprite(b, rows, key, ox, oy) {
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x];
      if (ch === '.' || ch === ' ') continue;
      const c = key[ch];
      if (c) put(b, x + (ox || 0), y + (oy || 0), c, c.length > 3 ? c[3] : 255);
    }
  }

  // ---- shared palettes ---------------------------------------------------------------------------------------------------
  const STONE_PAL = [[104, 104, 104], [113, 113, 113], [122, 122, 122], [127, 127, 127], [133, 133, 133], [141, 141, 141], [151, 151, 151]];
  const DIRT_PAL = [[96, 66, 44], [112, 78, 52], [121, 85, 58], [134, 96, 67], [134, 96, 67], [146, 105, 74], [158, 116, 82]];
  const GRASS_PAL = [[62, 118, 36], [76, 134, 44], [89, 148, 50], [95, 159, 53], [103, 166, 58], [113, 178, 64], [125, 188, 72]];
  const SNOW_PAL = [[214, 224, 236], [232, 240, 247], [244, 249, 252], [250, 252, 253], [250, 252, 253], [255, 255, 255]];
  const WOOD_BARK = [[58, 44, 26], [74, 57, 33], [88, 69, 41], [102, 81, 50], [114, 91, 57]];

  // ---- painters: paint(b, seed) fills the 16x16 buffer ---------------------------------------------------------------------
  const P = {};

  function paintDirt(b, s) { speckle(b, DIRT_PAL, s, 0.6, 2); }
  function paintStone(b, s) { speckle(b, STONE_PAL, s, 0.6, 4); }

  P.dirt = function (b, s) {
    paintDirt(b, s);
    for (let i = 0; i < 6; i++) { // a few dark pebbles
      const x = (rnd(i, 1, s) * 16) | 0, y = (rnd(i, 2, s) * 16) | 0;
      put(b, x, y, [78, 54, 36]);
    }
  };
  P.grass_top = function (b, s) {
    speckle(b, GRASS_PAL, s, 0.65, 2);
    for (let i = 0; i < 10; i++) { // lighter blade tips
      const x = (rnd(i, 3, s) * 16) | 0, y = (rnd(i, 4, s) * 16) | 0;
      put(b, x, y, [138, 200, 82]);
    }
  };
  function fringe(b, s, pal, deep, dripPal) {
    P.dirt(b, 31);
    for (let x = 0; x < N; x++) {
      const d = 2 + ((rnd(x, 0, s + 5) * 3) | 0) + (rnd(x, 1, s) > 0.8 ? 1 : 0); // 2..5 ragged
      for (let y = 0; y < d; y++) put(b, x, y, pick(pal, rnd(x, y, s + 9) * 0.999));
      put(b, x, d, mix(get(b, x, d), deep, 0.55)); // soft shadow under the fringe
    }
  }
  P.grass_side = function (b, s) { fringe(b, s, GRASS_PAL.slice(1), [70, 105, 40]); };
  P.grass_snow_side = function (b, s) {
    fringe(b, s, SNOW_PAL, [190, 200, 215]);
    for (let x = 0; x < N; x++) put(b, x, 0, SNOW_PAL[5]);
  };
  P.stone = paintStone;
  P.sand = function (b, s) {
    speckle(b, [[196, 183, 135], [205, 192, 145], [214, 201, 154], [219, 207, 163], [219, 207, 163], [227, 216, 173], [233, 223, 184]], s, 0.65, 2);
  };
  P.snow = function (b, s) {
    speckle(b, SNOW_PAL, s, 0.55, 4);
    for (let i = 0; i < 4; i++) put(b, (rnd(i, 5, s) * 16) | 0, (rnd(i, 6, s) * 16) | 0, [205, 220, 238]);
  };
  P.clay = function (b, s) {
    speckle(b, [[146, 152, 166], [153, 159, 173], [160, 166, 179], [160, 166, 179], [167, 173, 186], [174, 180, 192]], s, 0.5, 4);
  };
  P.gravel = function (b, s) {
    const GN = 5, cs = N / GN;
    const shades = [[96, 92, 90], [112, 108, 106], [124, 120, 118], [138, 134, 132], [150, 146, 143], [128, 122, 116], [160, 156, 152]];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let d1 = 1e9, d2 = 1e9, id = 0;
      const ci = Math.floor((x + 0.5) / cs), cj = Math.floor((y + 0.5) / cs);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = ci + di, jj = cj + dj;
        const h = MC.hash2(((ii % GN) + GN) % GN, ((jj % GN) + GN) % GN, s);
        const px = (ii + 0.15 + 0.7 * ((h & 255) / 256)) * cs, py = (jj + 0.15 + 0.7 * (((h >>> 8) & 255) / 256)) * cs;
        const d = (x + 0.5 - px) * (x + 0.5 - px) + (y + 0.5 - py) * (y + 0.5 - py);
        if (d < d1) { d2 = d1; d1 = d; id = h; } else if (d < d2) d2 = d;
      }
      let c = shades[((id >>> 16) % shades.length)];
      const edge = Math.sqrt(d2) - Math.sqrt(d1);
      if (edge < 0.9) c = mul(c, 0.66);
      else c = add(c, ((rnd(x, y, s + 3) * 14) | 0) - 7);
      put(b, x, y, c);
    }
  };
  P.bedrock = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = 0.45 * rnd(x, y, s) + 0.55 * vn(x, y, 2, s + 1);
      let c;
      if (v < 0.32) c = [30, 30, 30]; else if (v < 0.42) c = [46, 46, 46]; else if (v < 0.52) c = [62, 62, 62];
      else if (v < 0.62) c = [80, 80, 80]; else if (v < 0.72) c = [100, 100, 100]; else c = [124, 124, 124];
      put(b, x, y, c);
    }
  };

  // vorocells: returns arrays for cobblestone-like cell patterns. cell id, edge distance
  function voronoi(GN, s, jit, fn) {
    const cs = N / GN;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let d1 = 1e9, d2 = 1e9, id = 0, qx = 0, qy = 0;
      const ci = Math.floor((x + 0.5) / cs), cj = Math.floor((y + 0.5) / cs);
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const ii = ci + di, jj = cj + dj;
        const h = MC.hash2(((ii % GN) + GN) % GN, ((jj % GN) + GN) % GN, s);
        const px = (ii + 0.5 - jit / 2 + jit * ((h & 255) / 256)) * cs, py = (jj + 0.5 - jit / 2 + jit * (((h >>> 8) & 255) / 256)) * cs;
        const d = (x + 0.5 - px) * (x + 0.5 - px) + (y + 0.5 - py) * (y + 0.5 - py);
        if (d < d1) { d2 = d1; d1 = d; id = h; qx = px; qy = py; } else if (d < d2) d2 = d;
      }
      fn(x, y, id, Math.sqrt(d2) - Math.sqrt(d1), Math.sqrt(d1), x + 0.5 - qx, y + 0.5 - qy);
    }
  }
  function paintCobble(b, s, mossy) {
    voronoi(3, s, 0.75, function (x, y, id, edge, d1, ox, oy) {
      let base = 110 + (((id >>> 16) & 63)); // per-stone brightness 110..173
      let c;
      if (edge < 1.05) { c = [76, 76, 76]; if (edge < 0.4) c = [58, 58, 58]; }
      else {
        const n = ((rnd(x, y, s + 2) * 18) | 0) - 9;
        const bevel = (ox + oy < -1.5 ? 14 : 0) - (ox + oy > 2.0 ? 14 : 0) - (edge < 2.0 ? 6 : 0);
        const v = base + n + bevel;
        c = [v, v, v];
      }
      if (mossy && edge >= 0.7) {
        const m = vn(x, y, 4, s + 11) * 0.7 + rnd(x, y, s + 12) * 0.3;
        if (m > 0.52) c = mix(c, m > 0.68 ? [64, 124, 50] : [78, 108, 60], m > 0.68 ? 0.85 : 0.65);
      }
      put(b, x, y, c);
    });
  }
  P.cobblestone = function (b, s) { paintCobble(b, s, false); };
  P.mossy_cobblestone = function (b, s) { paintCobble(b, 5 /* same stones as cobblestone */, true); };

  // ---- wood ----------------------------------------------------------------------------------------------------------------
  function logSide(b, s, pal, dark, light) {
    const col = [];
    for (let x = 0; x < N; x++) col[x] = rnd(x, 0, s);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = col[x] * 0.7 + rnd(x, y >> 2, s + 4) * 0.3; // runs of ~4px vertically
      if (rnd(x, y, s + 8) > 0.9) v = Math.min(0.999, v + 0.25);
      put(b, x, y, pick(pal, v));
    }
    for (let x = 0; x < N; x++) if (rnd(x, 3, s + 5) > 0.72) for (let y = 0; y < N; y++) if (rnd(x, y, s + 6) > 0.35) put(b, x, y, dark); // crack lines
    for (let i = 0; i < 6; i++) put(b, (rnd(i, 7, s) * 16) | 0, (rnd(i, 8, s) * 16) | 0, light);
  }
  function logTop(b, s, bark, wood, ring, core) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = x - 7.5, dy = y - 7.5;
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      const w = Math.sqrt(dx * dx + dy * dy) * 0.35 + Math.max(Math.abs(dx), Math.abs(dy)) * 0.65;
      let c;
      if (d >= 6.5) c = pick(bark, rnd(x, y, s));
      else {
        const k = Math.floor(w + 0.5 * vn(x, y, 4, s));
        c = (k % 3 === 2) ? ring : (k === 0 ? core : wood);
        c = add(c, ((rnd(x, y, s + 1) * 10) | 0) - 5);
      }
      put(b, x, y, c);
    }
  }
  P.oak_log_side = function (b, s) { logSide(b, s, WOOD_BARK, [46, 35, 20], [128, 104, 66]); };
  P.oak_log_top = function (b, s) { logTop(b, s, WOOD_BARK, [180, 144, 90], [150, 116, 68], [165, 128, 76]); };
  P.birch_log_side = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = rnd(x, y, s) * 0.5 + vn(x, y, 4, s + 1) * 0.5;
      put(b, x, y, pick([[214, 214, 204], [222, 222, 212], [228, 228, 219], [233, 233, 225], [240, 240, 233]], v));
    }
    for (let i = 0; i < 9; i++) { // dark horizontal bark marks
      const x = (rnd(i, 1, s + 3) * 14) | 0, y = (rnd(i, 2, s + 3) * 15) | 0, w = 1 + ((rnd(i, 3, s + 3) * 4) | 0);
      for (let k = 0; k < w; k++) put(b, x + k, y, [58, 58, 56]);
      if (rnd(i, 4, s + 3) > 0.5) put(b, x, y + 1, [96, 96, 90]);
    }
  };
  P.birch_log_top = function (b, s) { logTop(b, s, [[200, 200, 190], [216, 216, 206], [188, 188, 178], [226, 226, 216]], [212, 190, 134], [184, 160, 104], [196, 172, 116]); };
  P.spruce_log_side = function (b, s) { logSide(b, s, [[34, 24, 14], [46, 33, 19], [58, 42, 25], [68, 50, 30], [80, 60, 36]], [22, 15, 8], [92, 70, 44]); };
  P.spruce_log_top = function (b, s) { logTop(b, s, [[44, 32, 19], [56, 41, 24], [66, 49, 29], [50, 36, 21]], [130, 98, 58], [104, 76, 42], [116, 86, 50]); };

  function planks(b, s, base, hi, lo, seam) {
    for (let y = 0; y < N; y++) {
      const row = y >> 2;
      const off = ((rnd(row, 0, s) * 12) | 0) + 2;
      for (let x = 0; x < N; x++) {
        const bseg = (x + 16 - off) % 16 < 8 ? 0 : 1; // two boards per row, staggered
        const sh = rnd(row, bseg + 3, s + 1);
        let c = sh < 0.34 ? lo : (sh < 0.67 ? base : hi);
        c = add(c, ((rnd(x, y, s + 2) * 9) | 0) - 4);
        if (rnd(x >> 1, y, s + 4) > 0.88 && (y & 3) !== 3) c = mul(c, 0.9); // grain flecks
        put(b, x, y, c);
      }
      for (let x = 0; x < N; x++) if ((y & 3) === 3) put(b, x, y, seam);
      put(b, (off) & 15, y, (y & 3) === 3 ? seam : mix(seam, base, 0.3)); // butt joints
      put(b, (off + 8) & 15, y, (y & 3) === 3 ? seam : mix(seam, base, 0.3));
    }
  }
  P.oak_planks = function (b, s) { planks(b, s, [157, 128, 79], [172, 142, 90], [144, 116, 70], [104, 82, 48]); };
  P.spruce_planks = function (b, s) { planks(b, s, [114, 84, 48], [126, 94, 55], [102, 74, 41], [66, 46, 24]); };
  P.birch_planks = function (b, s) { planks(b, s, [196, 179, 123], [208, 192, 136], [184, 167, 112], [136, 120, 76]); };

  // ---- leaves (alpha 0 holes) ---------------------------------------------------------------------------------------------
  function leaves(b, s, pal, holes) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = rnd(x, y, s) * 0.5 + vn(x, y, 4, s + 1) * 0.5;
      const hole = rnd(x, y, s + 9) * 0.55 + vn(x, y, 2, s + 10) * 0.45 > holes;
      if (hole) { put(b, x, y, [0, 0, 0], 0); continue; }
      let c = pick(pal, Math.min(0.999, Math.max(0, (v - 0.1) / 0.8)));
      // pixels with a transparent neighbour to the lower-right get a darker shadow edge, upper-left a light edge
      put(b, x, y, c);
    }
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { // second pass: edge shading from the holes
      const i = (y * N + x) * 4; if (b[i + 3] === 0) continue;
      const ul = b[(((y + 15) & 15) * N + ((x + 15) & 15)) * 4 + 3] === 0;
      const lr = b[(((y + 1) & 15) * N + ((x + 1) & 15)) * 4 + 3] === 0;
      if (ul) { b[i] = clamp8(b[i] * 1.18); b[i + 1] = clamp8(b[i + 1] * 1.18); b[i + 2] = clamp8(b[i + 2] * 1.18); }
      else if (lr) { b[i] = clamp8(b[i] * 0.78); b[i + 1] = clamp8(b[i + 1] * 0.78); b[i + 2] = clamp8(b[i + 2] * 0.78); }
    }
  }
  P.oak_leaves = function (b, s) { leaves(b, s, [[28, 70, 18], [37, 88, 24], [48, 106, 30], [60, 122, 38], [72, 140, 46], [88, 158, 56]], 0.69); };
  P.birch_leaves = function (b, s) { leaves(b, s, [[56, 100, 30], [70, 118, 38], [86, 136, 46], [102, 154, 54], [120, 172, 66], [138, 188, 80]], 0.69); };
  P.spruce_leaves = function (b, s) { leaves(b, s, [[22, 52, 32], [29, 66, 40], [36, 80, 48], [44, 94, 56], [54, 108, 64], [66, 124, 74]], 0.70); };

  // ---- liquids & glass -----------------------------------------------------------------------------------------------------
  P.water = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = 0.6 * vn(x, y, 8, s) + 0.4 * vn(x + 3, y, 4, s + 1);
      let c, a = 178;
      if (v > 0.62) { c = [112, 160, 238]; a = 196; } else if (v > 0.54) { c = [70, 120, 224]; }
      else if (v < 0.30) { c = [26, 62, 168]; a = 172; } else c = [42, 90, 200];
      put(b, x, y, c, a);
    }
    for (let i = 0; i < 6; i++) { // short bright wave dashes
      const x = (rnd(i, 1, s + 4) * 13) | 0, y = (rnd(i, 2, s + 4) * 16) | 0;
      put(b, x, y, [150, 190, 250], 205); put(b, x + 1, y, [150, 190, 250], 205);
    }
  };
  P.glass = function (b, s) {
    rect(b, 0, 0, 16, 16, [0, 0, 0], 0);
    for (let i = 0; i < N; i++) { // frame: pale blue-white, light top/left, slightly darker bottom/right
      put(b, i, 0, [205, 232, 242]); put(b, 0, i, [205, 232, 242]);
      put(b, i, 15, [168, 204, 218]); put(b, 15, i, [168, 204, 218]);
    }
    for (let i = 2; i <= 5; i++) put(b, i, i, [236, 248, 252]); // glint
    for (let i = 3; i <= 5; i++) put(b, i + 1, i - 1 + 0, [236, 248, 252]);
    put(b, 9, 12, [236, 248, 252]); put(b, 10, 11, [236, 248, 252]); put(b, 11, 10, [236, 248, 252]);
  };
  P.ice = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = vn(x, y, 8, s) * 0.5 + rnd(x, y, s + 1) * 0.2 + vn(x, y, 4, s + 2) * 0.3;
      put(b, x, y, pick([[118, 164, 240], [132, 176, 246], [146, 188, 250], [162, 200, 252], [182, 214, 254]], v));
    }
    for (let i = 0; i < 12; i++) { put(b, i + 2, 13 - i, [212, 232, 255]); if (i % 3 === 0) put(b, i + 3, 13 - i, [236, 246, 255]); } // diagonal streak
    for (let i = 0; i < 5; i++) put(b, 9 + i, 15 - i, [196, 222, 254]);
  };

  // ---- sandstone ------------------------------------------------------------------------------------------------------------
  function sandy(b, s, f) {
    speckle(b, [[206, 192, 142], [213, 199, 150], [219, 206, 158], [224, 212, 165], [229, 218, 174]].map(function (c) { return mul(c, f); }), s, 0.65, 2);
  }
  P.sandstone_side = function (b, s) {
    sandy(b, s, 1);
    for (let x = 0; x < N; x++) {
      put(b, x, 0, [233, 222, 178]); put(b, x, 1, [226, 214, 168]);
      put(b, x, 4, [188, 172, 124]); put(b, x, 5, [200, 185, 136]);
      put(b, x, 11, [190, 174, 126]); put(b, x, 12, [202, 187, 138]);
      put(b, x, 15, [194, 178, 130]);
    }
  };
  P.sandstone_top = function (b, s) {
    sandy(b, s, 1.03);
    for (let i = 0; i < N; i++) { put(b, i, 0, [188, 172, 124]); put(b, i, 15, [188, 172, 124]); put(b, 0, i, [188, 172, 124]); put(b, 15, i, [188, 172, 124]); }
  };
  P.sandstone_bottom = function (b, s) {
    sandy(b, s, 0.92);
    for (let i = 0; i < N; i++) { put(b, i, 0, [170, 155, 110]); put(b, i, 15, [170, 155, 110]); put(b, 0, i, [170, 155, 110]); put(b, 15, i, [170, 155, 110]); }
  };

  // ---- ores -----------------------------------------------------------------------------------------------------------------
  const SHAPES = [
    [[0, 0], [1, 0], [0, 1], [1, 1]],
    [[0, 0], [1, 0], [2, 0], [1, 1]],
    [[0, 0], [0, 1], [1, 1], [1, 2]],
    [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]],
    [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]],
    [[0, 0], [1, 0], [0, 1]],
    [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1]]
  ];
  function ore(b, s, pal /* [dark, mid, light, highlight] */, clusters) {
    paintStone(b, 3 * 131 + 5); // same stone as the plain stone tile so ores blend in
    const taken = [];
    for (let k = 0; k < clusters; k++) {
      let cx = 1 + ((rnd(k, 1, s) * 12) | 0), cy = 1 + ((rnd(k, 2, s) * 12) | 0);
      for (let t = 0; t < taken.length; t++) { // keep clusters apart
        if (Math.abs(taken[t][0] - cx) < 4 && Math.abs(taken[t][1] - cy) < 4) { cx = (cx + 5) % 13 + 1; cy = (cy + 3) % 13 + 1; }
      }
      taken.push([cx, cy]);
      const sh = SHAPES[(rnd(k, 3, s) * SHAPES.length) | 0];
      for (let i = 0; i < sh.length; i++) {
        const px = cx + sh[i][0], py = cy + sh[i][1];
        const r = rnd(px, py, s + 6);
        let c = r < 0.28 ? pal[0] : (r < 0.78 ? pal[1] : pal[2]);
        const up = sh.some(function (q) { return q[0] === sh[i][0] && q[1] === sh[i][1] - 1; });
        const lf = sh.some(function (q) { return q[0] === sh[i][0] - 1 && q[1] === sh[i][1]; });
        if (!up && !lf && r > 0.35) c = pal[3]; // lit upper-left rim
        put(b, px, py, c);
      }
    }
  }
  P.coal_ore = function (b, s) { ore(b, s, [[14, 14, 14], [32, 32, 32], [54, 54, 54], [78, 78, 78]], 6); };
  P.iron_ore = function (b, s) { ore(b, s, [[170, 128, 100], [206, 160, 128], [224, 186, 156], [244, 214, 188]], 6); };
  P.gold_ore = function (b, s) { ore(b, s, [[198, 150, 22], [240, 196, 40], [252, 228, 72], [255, 250, 168]], 5); };
  P.diamond_ore = function (b, s) { ore(b, s, [[36, 168, 178], [66, 208, 212], [118, 238, 236], [210, 255, 252]], 5); };

  // ---- masonry --------------------------------------------------------------------------------------------------------------
  P.bricks = function (b, s) {
    const brick = [[150, 78, 62], [164, 90, 70], [138, 70, 56], [156, 84, 66]];
    for (let y = 0; y < N; y++) {
      const row = y >> 2, off = (row & 1) ? 4 : 0;
      for (let x = 0; x < N; x++) {
        if ((y & 3) === 3 || ((x + 16 - off) & 7) === 7) { put(b, x, y, add([186, 180, 168], ((rnd(x, y, s) * 14) | 0) - 7)); continue; }
        const bi = ((x + 16 - off) >> 3) + row * 2;
        let c = brick[(MC.hash2(bi, 7, s) >>> 4) & 3];
        c = add(c, ((rnd(x, y, s + 1) * 16) | 0) - 8);
        if ((y & 3) === 0) c = add(c, 10);
        put(b, x, y, c);
      }
    }
  };
  P.stone_bricks = function (b, s) {
    for (let y = 0; y < N; y++) {
      const row = y >> 3, off = row ? 4 : 0;
      for (let x = 0; x < N; x++) {
        const lx = (x + 16 - off) & 7, ly = y & 7;
        const bi = ((x + 16 - off) >> 3) + row * 2;
        const base = 116 + ((MC.hash2(bi, 3, s) >>> 3) & 15);
        let v = base + ((rnd(x, y, s + 1) * 12) | 0) - 6;
        if (ly === 7 || lx === 7) v = 74;
        else if (ly === 0 || lx === 0) v += 12;
        put(b, x, y, [v, v, v]);
      }
    }
  };

  // ---- TNT -------------------------------------------------------------------------------------------------------------------
  P.tnt_side = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let c = (x % 4 === 3) ? [168, 36, 30] : [204, 52, 40];
      c = add(c, ((rnd(x, y, s) * 12) | 0) - 6);
      if (y === 0 || y === 15) c = [150, 30, 26];
      put(b, x, y, c);
    }
    rect(b, 0, 4, 16, 8, [226, 220, 204]);
    for (let x = 0; x < N; x++) { put(b, x, 4, [196, 188, 170]); put(b, x, 11, [196, 188, 170]); }
    const T = ['###', '.#.', '.#.', '.#.', '.#.'], Nn = ['#.#', '###', '###', '#.#', '#.#'];
    const blk = [40, 38, 36];
    sprite(b, T, { '#': blk }, 2, 5); sprite(b, Nn, { '#': blk }, 6, 5); sprite(b, T, { '#': blk }, 10, 5);
  };
  P.tnt_top = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      let c = d > 6 ? [150, 36, 30] : (d > 4.5 ? [188, 188, 188] : [160, 160, 160]);
      if (d < 1.6) c = [56, 50, 46];
      else if (d < 2.6) c = [126, 126, 126];
      put(b, x, y, add(c, ((rnd(x, y, s) * 10) | 0) - 5));
    }
    put(b, 7, 7, [30, 26, 22]); put(b, 8, 8, [30, 26, 22]); put(b, 8, 7, [220, 140, 40]);
  };
  P.tnt_bottom = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      put(b, x, y, add(d > 6 ? [120, 30, 26] : [138, 138, 138], ((rnd(x, y, s) * 10) | 0) - 5));
    }
  };

  // ---- crafting table / furnace ---------------------------------------------------------------------------------------------
  function planksTile(b, s) { planks(b, 10 * 131 + 5, [157, 128, 79], [172, 142, 90], [144, 116, 70], [104, 82, 48]); }
  P.crafting_top = function (b, s) {
    planksTile(b, s);
    const frame = [82, 56, 30];
    for (let i = 0; i < N; i++) { put(b, i, 0, frame); put(b, i, 15, frame); put(b, 0, i, frame); put(b, 15, i, frame); }
    for (let i = 1; i < 15; i++) { put(b, i, 1, [118, 84, 46]); put(b, 1, i, [118, 84, 46]); }
    for (let i = 2; i < 14; i++) { // 3x3 crafting grid
      put(b, 5, i, [90, 62, 34]); put(b, 10, i, [90, 62, 34]); put(b, i, 5, [90, 62, 34]); put(b, i, 10, [90, 62, 34]);
    }
    put(b, 2, 2, [164, 164, 170]); put(b, 3, 3, [164, 164, 170]); put(b, 12, 7, [150, 40, 36]); put(b, 12, 8, [150, 40, 36]); put(b, 7, 12, [60, 110, 150]);
  };
  function tableSide(b, s, front) {
    planksTile(b, s);
    for (let x = 0; x < N; x++) { // table top lip
      put(b, x, 0, [86, 58, 32]); put(b, x, 1, [112, 80, 44]); put(b, x, 2, [112, 80, 44]); put(b, x, 3, [92, 64, 36]);
    }
    for (let y = 0; y < N; y++) { put(b, 0, y, y < 4 ? [86, 58, 32] : [96, 70, 40]); put(b, 15, y, y < 4 ? [86, 58, 32] : [96, 70, 40]); }
    const steel = [180, 182, 190], dark = [96, 98, 108], handle = [96, 62, 32];
    if (front) { // saw on the left, hammer on the right
      for (let i = 0; i < 6; i++) put(b, 3 + i, 7 + (i >> 1), steel);
      for (let i = 0; i < 6; i++) put(b, 3 + i, 8 + (i >> 1), dark);
      put(b, 2, 7, handle); put(b, 2, 8, handle);
      rect(b, 11, 6, 3, 2, dark); put(b, 12, 8, handle); put(b, 12, 9, handle); put(b, 12, 10, handle); put(b, 12, 11, handle);
    } else { // pliers + square
      line(b, 3, 6, 3, 12, steel); line(b, 4, 6, 4, 12, dark); line(b, 3, 12, 8, 12, steel); line(b, 3, 13, 8, 13, dark);
      rect(b, 10, 7, 3, 3, [150, 40, 36]); put(b, 11, 10, handle); put(b, 11, 11, handle); put(b, 11, 12, handle);
    }
  }
  P.crafting_side = function (b, s) { tableSide(b, s, false); };
  P.crafting_front = function (b, s) { tableSide(b, s, true); };

  function furnaceBase(b, s) { // cobble-like stone body
    voronoi(3, 9, 0.7, function (x, y, id, edge) {
      const v = 106 + ((id >>> 16) & 31) + ((rnd(x, y, s) * 14) | 0) - 7;
      put(b, x, y, edge < 1.1 ? [66, 66, 66] : [v, v, v]);
    });
  }
  P.furnace_side = function (b, s) { furnaceBase(b, s); };
  P.furnace_top = function (b, s) {
    furnaceBase(b, s);
    for (let i = 0; i < N; i++) { put(b, i, 0, [78, 78, 78]); put(b, i, 15, [78, 78, 78]); put(b, 0, i, [78, 78, 78]); put(b, 15, i, [78, 78, 78]); }
  };
  P.furnace_front = function (b, s) {
    furnaceBase(b, s);
    rect(b, 3, 2, 10, 6, [58, 58, 58]); // upper opening frame/door
    rect(b, 4, 3, 8, 4, [30, 28, 28]);
    for (let x = 4; x < 12; x++) put(b, x, 3, [46, 44, 44]);
    rect(b, 3, 10, 10, 4, [58, 58, 58]); // lower fire box
    rect(b, 4, 11, 8, 3, [26, 24, 24]);
    put(b, 6, 13, [150, 60, 20]); put(b, 9, 13, [150, 60, 20]); put(b, 7, 13, [110, 44, 16]);
    for (let x = 3; x < 13; x++) put(b, x, 8, [84, 84, 84]);
  };

  // ---- cactus -----------------------------------------------------------------------------------------------------------------
  P.cactus_side = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const ridge = (x === 0 || x === 15 || x === 5 || x === 10);
      let c = ridge ? [10, 84, 24] : [18, 112, 32];
      c = add(c, ((rnd(x, y, s) * 12) | 0) - 4);
      put(b, x, y, c);
    }
    for (let y = 1; y < N; y += 4) for (let x = 2; x < N; x += 5) { // spines
      put(b, x + (y & 4 ? 1 : 0), y, [236, 238, 170]); put(b, x + (y & 4 ? 1 : 0), y + 1, [150, 176, 80]);
    }
  };
  P.cactus_top = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      let c = d > 6.5 ? [10, 80, 22] : (d > 4.5 ? [36, 140, 50] : [26, 118, 40]);
      if (d < 1.6) c = [60, 170, 70];
      put(b, x, y, add(c, ((rnd(x, y, s) * 10) | 0) - 5));
    }
    for (let i = 3; i < 14; i += 3) { put(b, i, 2, [236, 238, 170]); put(b, 2, i, [236, 238, 170]); put(b, i, 13, [236, 238, 170]); put(b, 13, i, [236, 238, 170]); }
  };
  P.cactus_bottom = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      put(b, x, y, add(d > 6.5 ? [8, 66, 18] : [16, 96, 28], ((rnd(x, y, s) * 10) | 0) - 5));
    }
  };

  // ---- plants (transparent background) ------------------------------------------------------------------------------------------
  function blank(b) { for (let i = 0; i < b.length; i += 4) { b[i] = 0; b[i + 1] = 0; b[i + 2] = 0; b[i + 3] = 0; } }
  P.tall_grass = function (b, s) {
    blank(b);
    const xs = [1, 3, 4, 6, 7, 9, 10, 12, 14];
    for (let i = 0; i < xs.length; i++) {
      const h = 5 + ((rnd(i, 1, s) * 8) | 0) + (xs[i] > 5 && xs[i] < 11 ? 2 : 0);
      const lean = rnd(i, 2, s) < 0.5 ? -1 : 1;
      for (let k = 0; k < h; k++) {
        const y = 15 - k;
        const x = xs[i] + (k > h * 0.55 ? lean : 0) + (k > h * 0.85 && rnd(i, 3, s) > 0.5 ? lean : 0);
        const t = k / h;
        put(b, x, y, t < 0.3 ? [52, 100, 30] : (t < 0.7 ? [76, 132, 42] : (t < 0.95 ? [98, 158, 54] : [126, 184, 74])));
      }
    }
  };
  function stemLeaves(b) {
    const g = [52, 104, 32], g2 = [78, 138, 44];
    for (let y = 8; y <= 15; y++) { put(b, 7, y, g); put(b, 8, y, y < 12 ? g2 : g); }
    put(b, 5, 12, g2); put(b, 6, 12, g); put(b, 4, 11, g2); put(b, 9, 10, g); put(b, 10, 9, g2); put(b, 10, 10, g2);
  }
  P.dandelion = function (b, s) {
    blank(b); stemLeaves(b);
    const Y1 = [252, 224, 40], Y2 = [255, 244, 110], Y3 = [212, 164, 16];
    rect(b, 6, 4, 4, 4, Y1); rect(b, 7, 3, 2, 1, Y1); rect(b, 7, 8, 2, 1, Y3);
    put(b, 5, 5, Y3); put(b, 5, 6, Y1); put(b, 10, 5, Y1); put(b, 10, 6, Y3); put(b, 6, 3, Y3); put(b, 9, 3, Y3);
    put(b, 7, 4, Y2); put(b, 8, 5, Y2); put(b, 6, 5, Y2); put(b, 8, 6, Y3); put(b, 7, 6, [236, 196, 24]);
  };
  P.poppy = function (b, s) {
    blank(b); stemLeaves(b);
    const R1 = [214, 28, 28], R2 = [244, 66, 56], R3 = [150, 14, 18];
    rect(b, 5, 3, 6, 5, R1); rect(b, 6, 2, 4, 1, R1); rect(b, 6, 8, 4, 1, R3);
    put(b, 4, 4, R3); put(b, 4, 5, R1); put(b, 11, 4, R1); put(b, 11, 5, R3); put(b, 5, 3, R2); put(b, 6, 3, R2); put(b, 6, 4, R2); put(b, 10, 7, R3); put(b, 5, 7, R3);
    put(b, 7, 5, [34, 20, 22]); put(b, 8, 5, [34, 20, 22]); put(b, 7, 6, [60, 36, 30]); put(b, 8, 4, [60, 36, 30]);
  };
  P.dead_bush = function (b, s) {
    blank(b);
    const A = [112, 76, 36], B = [140, 98, 50], C = [88, 58, 26];
    line(b, 8, 15, 8, 10, A); line(b, 7, 15, 7, 12, C);
    line(b, 8, 10, 3, 5, A); line(b, 8, 11, 13, 5, B); line(b, 8, 9, 6, 2, A);
    line(b, 8, 12, 2, 9, B); line(b, 8, 12, 14, 10, A); line(b, 5, 7, 2, 6, C);
    line(b, 11, 8, 13, 3, C); line(b, 3, 5, 1, 4, B); line(b, 6, 4, 4, 2, B);
    put(b, 9, 13, C); put(b, 6, 13, C);
  };
  P.torch = function (b, s) {
    blank(b);
    for (let y = 6; y <= 15; y++) { put(b, 7, y, [138, 98, 48]); put(b, 8, y, [104, 72, 34]); }
    put(b, 7, 6, [60, 44, 28]); put(b, 8, 6, [48, 34, 22]); // charred head
    put(b, 7, 5, [255, 244, 140]); put(b, 8, 5, [255, 214, 70]); // flame
    put(b, 7, 4, [255, 236, 100]); put(b, 8, 4, [255, 186, 40]);
    put(b, 6, 4, [236, 130, 30]); put(b, 9, 4, [236, 130, 30]); put(b, 6, 5, [236, 130, 30]); put(b, 9, 5, [236, 130, 30]);
    put(b, 7, 3, [255, 196, 60]); put(b, 8, 3, [240, 140, 36]);
  };

  // ---- wool / misc blocks ------------------------------------------------------------------------------------------------------
  function wool(b, s, c) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = rnd(x, y, s) * 0.55 + vn(x, y, 2, s + 1) * 0.45;
      put(b, x, y, mul(c, 0.86 + v * 0.28));
    }
    for (let i = 0; i < 14; i++) put(b, (rnd(i, 1, s + 5) * 16) | 0, (rnd(i, 2, s + 5) * 16) | 0, mul(c, 1.22));
  }
  P.red_wool = function (b, s) { wool(b, s, [160, 40, 36]); };
  P.blue_wool = function (b, s) { wool(b, s, [52, 66, 164]); };
  P.yellow_wool = function (b, s) { wool(b, s, [236, 196, 44]); };
  P.white_wool = function (b, s) { wool(b, s, [226, 230, 230]); };
  P.green_wool = function (b, s) { wool(b, s, [84, 118, 34]); };
  P.black_wool = function (b, s) { wool(b, s, [32, 30, 36]); };
  P.glowstone = function (b, s) {
    voronoi(4, s, 0.8, function (x, y, id, edge) {
      let v = 0.35 + (((id >>> 8) & 255) / 255) * 0.65;
      let c = mix([158, 108, 52], [255, 238, 168], v);
      if (edge < 1.0) c = mix(c, [122, 80, 36], 0.55);
      put(b, x, y, add(c, ((rnd(x, y, s) * 18) | 0) - 9));
    });
  };
  P.obsidian = function (b, s) {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = rnd(x, y, s) * 0.5 + vn(x, y, 4, s + 1) * 0.5;
      let c = pick([[12, 10, 20], [18, 14, 30], [24, 18, 40], [34, 24, 58], [46, 32, 78], [66, 46, 108]], v);
      if (rnd(x, y, s + 3) > 0.94) c = [92, 62, 140];
      put(b, x, y, c);
    }
  };
  P.bookshelf = function (b, s) {
    planks(b, 12 * 131 + 5, [157, 128, 79], [172, 142, 90], [144, 116, 70], [104, 82, 48]);
    const cols = [[148, 40, 36], [64, 92, 150], [60, 120, 56], [196, 164, 80], [112, 70, 40], [150, 150, 156], [96, 56, 120], [180, 110, 50]];
    for (let r = 0; r < 2; r++) {
      const y0 = r ? 9 : 2, h = 5;
      rect(b, 0, y0, 16, h, [34, 24, 16]); // dark shelf cavity
      let x = 0, k = 0;
      while (x < 16) {
        const w = 2 + (MC.hash2(r, k, s) % 2), c = cols[MC.hash2(k, r, s + 1) % cols.length];
        const top = (MC.hash2(k, r, s + 2) & 1);
        for (let xx = x; xx < Math.min(16, x + w); xx++) for (let yy = y0 + top; yy < y0 + h; yy++) put(b, xx, yy, xx === x ? mul(c, 0.7) : (yy === y0 + top ? add(c, 28) : c));
        x += w; k++;
      }
    }
    rect(b, 0, 7, 16, 2, [118, 90, 52]); rect(b, 0, 14, 16, 2, [118, 90, 52]); rect(b, 0, 0, 16, 2, [118, 90, 52]);
    for (let x = 0; x < N; x++) { put(b, x, 7, [172, 142, 90]); put(b, x, 14, [172, 142, 90]); put(b, x, 0, [172, 142, 90]); put(b, x, 8, [86, 64, 36]); put(b, x, 15, [86, 64, 36]); put(b, x, 1, [104, 80, 46]); }
  };

  // ---- destroy stages ----------------------------------------------------------------------------------------------------------------
  const DESTROY_COUNTS = [6, 14, 24, 36, 48, 60, 72, 84, 98, 112];
  let crackOrder = null;
  function buildCrackOrder() {
    const seen = new Uint8Array(N * N), order = [];
    const W = 8, walk = [];
    for (let w = 0; w < W; w++) {
      const ang = (w / W) * Math.PI * 2 + (MC.hash2(w, 1, 4242) / 4294967296 - 0.5) * 0.6;
      walk.push({ x: 7.5, y: 7.5, ang: ang, id: w, alive: true });
    }
    const rng = MC.rng(0xc0ffee);
    for (let step = 0; step < 400 && order.length < 150; step++) {
      for (let w = 0; w < walk.length; w++) {
        const k = walk[w];
        if (!k.alive) continue;
        k.ang += (rng() - 0.5) * 1.1;
        k.x += Math.cos(k.ang) * 0.9; k.y += Math.sin(k.ang) * 0.9;
        const px = Math.floor(k.x), py = Math.floor(k.y);
        if (px < 0 || py < 0 || px > 15 || py > 15) { k.alive = false; continue; }
        if (!seen[py * N + px]) { seen[py * N + px] = 1; order.push(py * N + px); }
        if (step > 5 && rng() < 0.07 && walk.length < 26) walk.push({ x: k.x, y: k.y, ang: k.ang + (rng() < 0.5 ? 1 : -1) * (0.7 + rng() * 0.6), id: walk.length, alive: true });
      }
    }
    return order;
  }
  function destroy(b, stage) {
    blank(b);
    if (!crackOrder) crackOrder = buildCrackOrder();
    const n = Math.min(crackOrder.length, DESTROY_COUNTS[stage]);
    for (let i = 0; i < n; i++) {
      const p = crackOrder[i];
      put(b, p % N, (p / N) | 0, [0, 0, 0], 120 + Math.min(100, stage * 12 + (i < 20 ? 40 : 0)));
    }
  }
  for (let st = 0; st < 10; st++) P['destroy_' + st] = (function (k) { return function (b) { destroy(b, k); }; })(st);

  // ---- reserved particle / ui tiles ---------------------------------------------------------------------------------------------------
  P.particle_dust = function (b, s) {
    blank(b);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d < 6.2) put(b, x, y, [236, 234, 228], clamp8(255 * Math.min(1, (6.2 - d) / 3)));
    }
  };
  P.particle_smoke = function (b, s) {
    blank(b);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5) + (rnd(x, y, s) - 0.5) * 2.2;
      if (d < 7) { const g = 70 + ((rnd(x, y, s + 1) * 50) | 0); put(b, x, y, [g, g, g], clamp8(210 * Math.min(1, (7 - d) / 3.5))); }
    }
  };
  P.ui_slot = function (b) {
    rect(b, 0, 0, 16, 16, [24, 24, 28], 150);
    for (let i = 0; i < N; i++) { put(b, i, 0, [60, 60, 66], 230); put(b, 0, i, [60, 60, 66], 230); put(b, i, 15, [170, 170, 178], 230); put(b, 15, i, [170, 170, 178], 230); }
    put(b, 0, 15, [115, 115, 122], 230); put(b, 15, 0, [115, 115, 122], 230);
  };
  P.ui_slot_selected = function (b) {
    rect(b, 0, 0, 16, 16, [255, 255, 255], 40);
    for (let i = 0; i < N; i++) for (let k = 0; k < 2; k++) { put(b, i, k, [255, 255, 255]); put(b, k, i, [255, 255, 255]); put(b, i, 15 - k, [255, 255, 255]); put(b, 15 - k, i, [255, 255, 255]); }
    for (let i = 2; i < 14; i++) { put(b, i, 2, [40, 40, 40], 220); put(b, 2, i, [40, 40, 40], 220); put(b, i, 13, [40, 40, 40], 220); put(b, 13, i, [40, 40, 40], 220); }
  };
  P.ui_heart = function (b) {
    blank(b);
    sprite(b, [
      '..kk...kk..',
      '.krrk.krrk.',
      'krwwrkrrrrk',
      'krwrrrrrrrk',
      'krrrrrrrrrk',
      '.krrrrrrrk.',
      '..krrrrrk..',
      '...krrrk...',
      '....krk....',
      '.....k.....'
    ], { k: [40, 8, 10], r: [226, 32, 40], w: [255, 170, 170] }, 2, 3);
  };
  P.ui_food = function (b) {
    blank(b);
    sprite(b, [
      '.......kkkk.....',
      '......koooook..',
      '.....kooooooook.',
      '.....koohooooook',
      '....kooooooooook',
      '....kooooooooook',
      '.....kooooooook.',
      '......kooooook..',
      '.....kkkooook...',
      '....kwwkkkkk....',
      '...kwwwk........',
      '...kwwk.........',
      '....kk..........'
    ], { k: [60, 28, 12], o: [192, 100, 44], h: [236, 170, 96], w: [236, 230, 214] }, 0, 1);
  };

  // ---- atlas assembly ------------------------------------------------------------------------------------------------------------------
  function generatePixels() {
    const data = new Uint8ClampedArray(ATLAS * ATLAS * 4);
    const buf = new Uint8ClampedArray(N * N * 4);
    const names = Object.keys(TILE);
    for (let n = 0; n < names.length; n++) {
      const name = names[n], idx = TILE[name], paint = P[name];
      if (!paint) continue;
      buf.fill(0);
      paint(buf, idx * 131 + 5);
      const ox = (idx & 15) * N, oy = (idx >> 4) * N;
      for (let y = 0; y < N; y++) {
        const si = y * N * 4, di = ((oy + y) * ATLAS + ox) * 4;
        for (let k = 0; k < N * 4; k++) data[di + k] = buf[si + k];
      }
    }
    return { width: ATLAS, height: ATLAS, data: data };
  }

  // ---- public API ------------------------------------------------------------------------------------------------------------------------
  const atlas = MC.atlas = { TILE: TILE, tilesPerRow: TILES_PER_ROW, size: ATLAS };
  let cachedPixels = null, cachedCanvas = null;
  function pixels() { return cachedPixels || (cachedPixels = generatePixels()); }

  atlas.generatePixels = generatePixels;

  atlas.tileOf = function (blockId, face) {
    const t = MC.blockDef(blockId).tiles;
    if (face === 'top') return t.top;
    if (face === 'bottom') return t.bottom;
    if (face === 'front') return t.front !== undefined ? t.front : t.side;
    return t.side;
  };

  atlas.uvRect = function (tile) {
    const col = tile & 15, row = tile >> 4, e = 0.5 / ATLAS, s = 1 / TILES_PER_ROW;
    return [col * s + e, 1 - (row + 1) * s + e, (col + 1) * s - e, 1 - row * s - e];
  };

  atlas.build = function () {
    if (cachedCanvas) return { canvas: cachedCanvas, tilesPerRow: TILES_PER_ROW };
    const px = pixels();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = ATLAS;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(ATLAS, ATLAS);
    img.data.set(px.data);
    ctx.putImageData(img, 0, 0);
    cachedCanvas = canvas;
    return { canvas: canvas, tilesPerRow: TILES_PER_ROW };
  };

  // sample atlas texel (premultiplied accumulation is done by the caller)
  function texel(data, tile, u, v) { // u,v in [0,1)
    let tx = (u * N) | 0, ty = (v * N) | 0;
    if (tx < 0) tx = 0; else if (tx > 15) tx = 15;
    if (ty < 0) ty = 0; else if (ty > 15) ty = 15;
    return (((tile >> 4) * N + ty) * ATLAS + (tile & 15) * N + tx) * 4;
  }

  const SS = 2; // supersampling per axis for icons
  /** RGBA icon pixels for a block, row 0 = top. Cubes/liquids -> isometric cube; cross shapes -> flat sprite. */
  atlas.iconPixels = function (blockId, size) {
    size = size | 0;
    const out = new Uint8ClampedArray(size * size * 4);
    if (size < 1) return out;
    const def = MC.blockDef(blockId);
    if (def.shape === 'none') return out;
    const data = pixels().data;
    const t = def.tiles;
    if (def.shape === 'cross') {
      const tile = t.side;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = texel(data, tile, (x + 0.5) / size, (y + 0.5) / size), o = (y * size + x) * 4;
        out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2]; out[o + 3] = data[i + 3];
      }
      return out;
    }
    const S = size;
    const topTile = t.top, leftTile = t.front !== undefined ? t.front : t.side, rightTile = t.side;
    // faces: origin (ox,oy), tex-x edge (ax,ay), tex-y edge (bx,by) in unit-square coordinates [0,1]^2 of the icon
    const faces = [
      { tile: topTile, shade: 1.0, ox: 0.5, oy: 0.0, ax: 0.5, ay: 0.25, bx: -0.5, by: 0.25 },
      { tile: leftTile, shade: 0.8, ox: 0.0, oy: 0.25, ax: 0.5, ay: 0.25, bx: 0.0, by: 0.5 },
      { tile: rightTile, shade: 0.6, ox: 0.5, oy: 0.5, ax: 0.5, ay: -0.25, bx: 0.0, by: 0.5 }
    ];
    for (let f = 0; f < 3; f++) { const q = faces[f]; q.det = q.ax * q.by - q.ay * q.bx; }
    const inv = 1 / (SS * SS);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      let r = 0, g = 0, bl = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const X = (x + (sx + 0.5) / SS) / S, Y = (y + (sy + 0.5) / SS) / S;
        for (let f = 0; f < 3; f++) {
          const q = faces[f], dx = X - q.ox, dy = Y - q.oy;
          const u = (dx * q.by - dy * q.bx) / q.det, v = (q.ax * dy - q.ay * dx) / q.det;
          if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
          const i = texel(data, q.tile, u, v), al = data[i + 3] / 255;
          r += data[i] * q.shade * al; g += data[i + 1] * q.shade * al; bl += data[i + 2] * q.shade * al; a += al;
          break;
        }
      }
      const o = (y * S + x) * 4;
      if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = bl / a; out[o + 3] = 255 * a * inv; }
    }
    return out;
  };

  const iconCache = Object.create(null);
  atlas.drawIcon = function (ctx, blockId, x, y, size) {
    const key = blockId + ':' + size;
    let c = iconCache[key];
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = size;
      const cc = c.getContext('2d'), img = cc.createImageData(size, size);
      img.data.set(atlas.iconPixels(blockId, size));
      cc.putImageData(img, 0, 0);
      iconCache[key] = c;
    }
    ctx.drawImage(c, x, y);
  };
  atlas.blockIcon = function (ctx, blockId, size) { atlas.drawIcon(ctx, blockId, 0, 0, size); };
  atlas.drawTile = function (ctx, tile, x, y, scale) {
    const cv = atlas.build().canvas, s = scale || 1, was = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cv, (tile & 15) * N, (tile >> 4) * N, N, N, x, y, N * s, N * s);
    ctx.imageSmoothingEnabled = was;
  };
})();
