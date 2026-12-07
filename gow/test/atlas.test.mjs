import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const MC = loadMC();
const A = MC.atlas;
const px = A.generatePixels();

function tilePixels(tile) {
  const out = [];
  const ox = (tile & 15) * 16, oy = (tile >> 4) * 16;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = ((oy + y) * 256 + ox + x) * 4;
    out.push([px.data[i], px.data[i + 1], px.data[i + 2], px.data[i + 3]]);
  }
  return out;
}
const alphaCount = (t, pred) => tilePixels(MC.TILE[t]).filter((p) => pred(p[3])).length;

test('shape and aliasing', () => {
  assert.equal(px.width, 256);
  assert.equal(px.height, 256);
  assert.equal(px.data.length, 256 * 256 * 4);
  assert.equal(px.data.constructor.name, 'Uint8ClampedArray');
  assert.equal(A.TILE, MC.TILE);
});

test('every MC.TILE name is drawn (non-blank, varied)', () => {
  for (const [name, idx] of Object.entries(MC.TILE)) {
    const t = tilePixels(idx);
    assert.ok(t.some((p) => p[3] > 0), `${name} is blank`);
    const colours = new Set(t.filter((p) => p[3] > 0).map((p) => p.join(',')));
    if (!name.startsWith('destroy_')) assert.ok(colours.size >= 2, `${name} is a single flat colour`);
  }
});

test('opaque block tiles are fully opaque', () => {
  const cutoutish = new Set(['oak_leaves', 'birch_leaves', 'spruce_leaves', 'glass', 'water', 'tall_grass', 'dandelion', 'poppy', 'dead_bush', 'torch']);
  for (let id = 1; id < MC.BLOCK_COUNT; id++) {
    const d = MC.BLOCKS[id];
    if (d.shape !== 'cube' || !d.opaque) continue;
    for (const face of ['top', 'bottom', 'side']) {
      const tile = A.tileOf(id, face);
      const name = Object.keys(MC.TILE).find((k) => MC.TILE[k] === tile);
      assert.ok(!cutoutish.has(name));
      assert.equal(alphaCount(name, (a) => a !== 255), 0, `${d.name}.${face} (${name}) not fully opaque`);
    }
    if (d.tiles.front !== undefined) {
      const name = Object.keys(MC.TILE).find((k) => MC.TILE[k] === d.tiles.front);
      assert.equal(alphaCount(name, (a) => a !== 255), 0, name);
    }
  }
});

test('cutout tiles contain transparent texels and only alpha 0/255', () => {
  for (const n of ['oak_leaves', 'birch_leaves', 'spruce_leaves', 'glass', 'tall_grass', 'dandelion', 'poppy', 'dead_bush', 'torch']) {
    assert.ok(alphaCount(n, (a) => a === 0) > 0, `${n} has no transparent texels`);
    assert.ok(alphaCount(n, (a) => a === 255) > 0, `${n} has no opaque texels`);
    assert.equal(alphaCount(n, (a) => a !== 0 && a !== 255), 0, `${n} has partial alpha (alpha test)`);
  }
  // leaves: some holes but mostly foliage; glass: transparent middle
  for (const n of ['oak_leaves', 'birch_leaves', 'spruce_leaves']) {
    const holes = alphaCount(n, (a) => a === 0);
    assert.ok(holes >= 12 && holes <= 90, `${n} holes=${holes}`);
  }
  assert.ok(alphaCount('glass', (a) => a === 0) >= 150);
  assert.equal(tilePixels(MC.TILE.glass)[8 * 16 + 8][3], 0);
});

test('water is translucent (~0.7) and bluish', () => {
  const t = tilePixels(MC.TILE.water);
  for (const p of t) {
    assert.ok(p[3] >= 150 && p[3] <= 215, 'alpha ' + p[3]);
    assert.ok(p[2] > p[0] && p[2] > p[1] - 20, 'not blue: ' + p);
  }
  const avg = t.reduce((s, p) => s + p[3], 0) / t.length / 255;
  assert.ok(avg > 0.65 && avg < 0.78, 'avg alpha ' + avg);
  assert.ok(new Set(t.map((p) => p.join(','))).size >= 3);
});

test('characteristic colours (sanity of art direction)', () => {
  const avg = (name) => {
    const t = tilePixels(MC.TILE[name]).filter((p) => p[3] > 0);
    return [0, 1, 2].map((c) => t.reduce((s, p) => s + p[c], 0) / t.length);
  };
  let c = avg('grass_top'); assert.ok(c[1] > c[0] + 30 && c[1] > c[2] + 50, 'grass green');
  c = avg('dirt'); assert.ok(c[0] > c[1] && c[1] > c[2], 'dirt brown');
  c = avg('stone'); assert.ok(Math.abs(c[0] - c[1]) < 4 && Math.abs(c[1] - c[2]) < 4 && c[0] > 100 && c[0] < 150, 'stone grey');
  c = avg('sand'); assert.ok(c[0] > 190 && c[2] < c[0] - 30, 'sand');
  c = avg('snow'); assert.ok(c[0] > 225 && c[2] > 225, 'snow');
  c = avg('tnt_side'); assert.ok(c[0] > c[1] + 40, 'tnt red');
  // grass_side: top rows green, lower rows brown
  const gs = tilePixels(MC.TILE.grass_side);
  assert.ok(gs[0 * 16 + 4][1] > gs[0 * 16 + 4][0], 'fringe green at top');
  assert.ok(gs[12 * 16 + 4][0] > gs[12 * 16 + 4][1], 'dirt below');
  // ores: stone base plus coloured specks
  const hasColour = (name, f) => tilePixels(MC.TILE[name]).filter(f).length;
  assert.ok(hasColour('coal_ore', (p) => p[0] < 45) >= 6, 'coal black');
  assert.ok(hasColour('iron_ore', (p) => p[0] > 180 && p[0] > p[2] + 25) >= 6, 'iron tan');
  assert.ok(hasColour('gold_ore', (p) => p[0] > 200 && p[1] > 170 && p[2] < 120) >= 6, 'gold yellow');
  assert.ok(hasColour('diamond_ore', (p) => p[2] > 170 && p[0] < 140) >= 6, 'diamond cyan');
});

test('destroy stages grow monotonically (each stage superset of the previous)', () => {
  let prev = null;
  for (let s = 0; s < 10; s++) {
    const t = tilePixels(MC.TILE['destroy_' + s]);
    const set = new Set(); t.forEach((p, i) => { if (p[3] > 0) set.add(i); });
    assert.ok(set.size > 0);
    assert.ok(t.every((p) => p[3] === 0 || (p[0] < 30 && p[3] < 255)), 'cracks are dark and translucent');
    if (prev) { assert.ok(set.size > prev.size, `stage ${s} not larger`); for (const i of prev) assert.ok(set.has(i)); }
    prev = set;
  }
});

test('deterministic across runs and fresh contexts', () => {
  const again = A.generatePixels();
  assert.deepEqual(Buffer.from(again.data.buffer), Buffer.from(px.data.buffer));
  const px2 = loadMC().atlas.generatePixels();
  assert.deepEqual(Buffer.from(px2.data.buffer), Buffer.from(px.data.buffer));
});

test('adjacent-tile independence: unassigned cells stay empty, tile contents do not depend on neighbours', () => {
  const used = new Set(Object.values(MC.TILE));
  for (let t = 0; t < 256; t++) {
    if (used.has(t)) continue;
    assert.ok(tilePixels(t).every((p) => p[3] === 0 && p[0] === 0 && p[1] === 0 && p[2] === 0), `unassigned tile ${t} not empty`);
  }
  // drawing is independent per tile: re-render with only one tile name present in TILE and compare that cell
  const names = ['grass_top', 'oak_leaves', 'cobblestone', 'destroy_5', 'water'];
  for (const n of names) {
    const lone = loadMC();
    const idx = lone.TILE[n];
    for (const k of Object.keys(lone.TILE)) if (k !== n) delete lone.TILE[k];
    const q = lone.atlas.generatePixels();
    const ox = (idx & 15) * 16, oy = (idx >> 4) * 16;
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4, inside = x >= ox && x < ox + 16 && y >= oy && y < oy + 16;
      for (let c = 0; c < 4; c++) assert.equal(q.data[i + c], inside ? px.data[i + c] : 0, `${n} leaks/differs at ${x},${y}`);
    }
  }
});

test('tiles repeat seamlessly (wrapped noise): opposite edges are similar in brightness for noise tiles', () => {
  for (const n of ['stone', 'dirt', 'sand', 'gravel', 'snow', 'bedrock']) {
    const t = tilePixels(MC.TILE[n]);
    const lum = (p) => (p[0] + p[1] + p[2]) / 3;
    let d = 0, cnt = 0;
    for (let i = 0; i < 16; i++) { d += Math.abs(lum(t[i * 16]) - lum(t[i * 16 + 15])); cnt++; }
    // neighbours inside the tile differ by roughly the same amount as across the wrap
    let inner = 0;
    for (let i = 0; i < 16; i++) inner += Math.abs(lum(t[i * 16 + 7]) - lum(t[i * 16 + 8]));
    assert.ok(d / cnt < inner / cnt * 2.5 + 20, `${n} edge discontinuity`);
  }
});

test('tileOf', () => {
  assert.equal(A.tileOf(MC.B.GRASS_BLOCK, 'top'), MC.TILE.grass_top);
  assert.equal(A.tileOf(MC.B.GRASS_BLOCK, 'bottom'), MC.TILE.dirt);
  assert.equal(A.tileOf(MC.B.GRASS_BLOCK, 'side'), MC.TILE.grass_side);
  assert.equal(A.tileOf(MC.B.OAK_LOG, 'top'), MC.TILE.oak_log_top);
  assert.equal(A.tileOf(MC.B.FURNACE, 'front'), MC.TILE.furnace_front);
  assert.equal(A.tileOf(MC.B.STONE, 'front'), MC.TILE.stone);
  for (let id = 0; id < MC.BLOCK_COUNT; id++) for (const f of ['top', 'bottom', 'side']) {
    const t = A.tileOf(id, f);
    assert.ok(Number.isInteger(t) && t >= 0 && t < 256);
  }
});

test('uvRect: within bounds, half-texel inset, v upward', () => {
  const e = 0.5 / 256;
  for (const t of [0, 1, 15, 16, 47, 240, 255]) {
    const [u0, v0, u1, v1] = A.uvRect(t);
    const col = t & 15, row = t >> 4;
    assert.ok(Math.abs(u0 - (col / 16 + e)) < 1e-9);
    assert.ok(Math.abs(u1 - ((col + 1) / 16 - e)) < 1e-9);
    assert.ok(Math.abs(v1 - (1 - row / 16 - e)) < 1e-9);
    assert.ok(Math.abs(v0 - (1 - (row + 1) / 16 + e)) < 1e-9);
    assert.ok(u0 >= 0 && v0 >= 0 && u1 <= 1 && v1 <= 1 && u1 > u0 && v1 > v0);
    assert.ok(Math.abs((u1 - u0) - (1 / 16 - 2 * e)) < 1e-9);
  }
  // row 0 (top of the image) must have the largest v
  assert.ok(A.uvRect(0)[3] > A.uvRect(16)[3]);
});

test('iconPixels: non-empty for every placeable block, right size, shading order', () => {
  for (let id = 1; id < MC.BLOCK_COUNT; id++) {
    const d = MC.BLOCKS[id];
    if (!d.placeable) continue;
    for (const size of [16, 32, 48]) {
      const ic = A.iconPixels(id, size);
      assert.equal(ic.length, size * size * 4);
      let n = 0, sum = 0;
      for (let i = 3; i < ic.length; i += 4) if (ic[i] > 0) { n++; sum += ic[i]; }
      assert.ok(n > size * size * 0.05, `${d.name} icon@${size} nearly empty (${n})`);
    }
  }
  // cube corners transparent, centre opaque
  const ic = A.iconPixels(MC.B.STONE, 48);
  assert.equal(ic[3], 0);
  assert.equal(ic[(24 * 48 + 24) * 4 + 3], 255);
  // top brighter than left brighter than right (stone is grey so channel compare is direct)
  const at = (x, y) => ic[(y * 48 + x) * 4];
  const top = at(24, 6), left = at(12, 30), right = at(36, 30);
  assert.ok(top > left && left > right, `shading ${top} ${left} ${right}`);
  // cross block icon is flat sprite, AIR icon is empty
  const dande = A.iconPixels(MC.B.DANDELION, 32);
  assert.ok(dande.some((v, i) => i % 4 === 3 && v === 0) && dande.some((v, i) => i % 4 === 3 && v === 255));
  assert.ok(A.iconPixels(0, 16).every((v) => v === 0));
  assert.equal(A.iconPixels(1, 0).length, 0);
});

test('browser-only functions do not touch document at load', () => {
  // loadMC ran above in a context with no `document`; build must be a function that only fails when called
  assert.equal(typeof A.build, 'function');
  assert.equal(typeof A.drawIcon, 'function');
  assert.throws(() => A.build());
});
