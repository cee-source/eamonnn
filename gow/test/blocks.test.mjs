import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const MC = loadMC(['00-mc-core.js', '01-mc-blocks.js'], { console: { error() {}, log() {}, warn() {} } });

const RESERVED = ['AIR', 'GRASS_BLOCK', 'DIRT', 'STONE', 'COBBLESTONE', 'SAND', 'GRAVEL', 'BEDROCK', 'OAK_LOG', 'OAK_LEAVES', 'OAK_PLANKS', 'WATER',
  'SNOW_BLOCK', 'SNOWY_GRASS', 'SANDSTONE', 'COAL_ORE', 'IRON_ORE', 'GOLD_ORE', 'DIAMOND_ORE', 'GLASS', 'BRICKS', 'TNT', 'CRAFTING_TABLE', 'CACTUS',
  'TALL_GRASS', 'DANDELION', 'POPPY', 'DEAD_BUSH', 'BIRCH_LOG', 'BIRCH_LEAVES', 'SPRUCE_LOG', 'SPRUCE_LEAVES', 'ICE', 'STONE_BRICKS', 'MOSSY_COBBLESTONE',
  'FURNACE', 'TORCH', 'RED_WOOL', 'BLUE_WOOL', 'YELLOW_WOOL'];

test('reserved ids 0..39 are numbered exactly as the contract says', () => {
  RESERVED.forEach((n, i) => { assert.equal(MC.B[n], i, n); assert.equal(MC.BLOCKS[i].id, i); assert.equal(MC.BLOCKS[i].name, n.toLowerCase()); });
  assert.ok(MC.BLOCK_COUNT >= 40);
  assert.equal(MC.BLOCKS.length, MC.BLOCK_COUNT);
  assert.equal(Object.keys(MC.ITEMS).length, 0);
});

test('registry is dense, names unique, B maps back', () => {
  const names = new Set();
  for (let i = 0; i < MC.BLOCK_COUNT; i++) {
    const b = MC.BLOCKS[i];
    assert.ok(b, 'hole at ' + i); assert.equal(b.id, i);
    assert.ok(!names.has(b.name), 'dup name ' + b.name); names.add(b.name);
    assert.equal(MC.B[b.name.toUpperCase()], i);
  }
  assert.equal(Object.keys(MC.B).length, MC.BLOCK_COUNT);
  assert.equal(MC.blockDef(9999).id, 0); assert.equal(MC.blockDef(-1).id, 0); assert.equal(MC.blockDef(3.5).id, 0); assert.equal(MC.blockDef(3).name, 'stone');
  assert.equal(MC.blockByName('stone').id, 3); assert.equal(MC.blockByName('OAK_LOG').id, 8); assert.equal(MC.blockByName('nope'), undefined);
});

test('MC.TILE: unique indexes < 256, destroy tiles at 240..249, reserved UI tiles', () => {
  const seen = new Map();
  for (const [n, i] of Object.entries(MC.TILE)) {
    assert.ok(Number.isInteger(i) && i >= 0 && i < 256, n);
    assert.ok(!seen.has(i), `tile index ${i} used by ${n} and ${seen.get(i)}`); seen.set(i, n);
  }
  for (let i = 0; i < 10; i++) assert.equal(MC.TILE['destroy_' + i], 240 + i);
  for (const n of ['grass_top', 'grass_side', 'dirt', 'stone', 'cobblestone', 'sand', 'gravel', 'bedrock', 'oak_log_side', 'oak_log_top', 'oak_leaves', 'oak_planks', 'water',
    'snow', 'grass_snow_side', 'sandstone_side', 'sandstone_top', 'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore', 'glass', 'bricks', 'tnt_side', 'tnt_top', 'tnt_bottom',
    'crafting_top', 'crafting_side', 'crafting_front', 'cactus_side', 'cactus_top', 'tall_grass', 'dandelion', 'poppy', 'dead_bush', 'birch_log_side', 'birch_log_top',
    'birch_leaves', 'spruce_log_side', 'spruce_log_top', 'spruce_leaves', 'ice', 'stone_bricks', 'mossy_cobblestone', 'furnace_front', 'furnace_side', 'furnace_top', 'torch',
    'red_wool', 'blue_wool', 'yellow_wool']) assert.ok(n in MC.TILE, 'missing tile ' + n);
  assert.ok(Object.keys(MC.TILE).filter((n) => n.startsWith('particle_') || n.startsWith('ui_')).length >= 3);
  // no block tile lives in the reserved 240..255 range and every tile is used by some block (no orphans except reserved)
  const used = new Set();
  for (const b of MC.BLOCKS) for (const v of Object.values(b.tiles)) used.add(v);
  for (const [n, i] of Object.entries(MC.TILE)) if (i < 240) assert.ok(used.has(i), 'unused tile ' + n);
});

test('every block face tile is a valid MC.TILE index; entry fields have the right types', () => {
  const valid = new Set(Object.values(MC.TILE));
  const tools = [null, 'pickaxe', 'axe', 'shovel'];
  const sounds = ['stone', 'grass', 'wood', 'sand', 'gravel', 'snow', 'glass', 'cloth', 'water', 'none'];
  for (const b of MC.BLOCKS) {
    for (const k of ['top', 'bottom', 'side']) { assert.ok(valid.has(b.tiles[k]), `${b.name}.tiles.${k}=${b.tiles[k]}`); assert.ok(b.tiles[k] < 240, b.name + ' uses a reserved tile'); }
    if (b.tiles.front !== undefined) assert.ok(valid.has(b.tiles.front));
    assert.ok(['cube', 'cross', 'liquid', 'none'].includes(b.shape), b.name);
    for (const k of ['solid', 'opaque', 'cutout', 'cullSame', 'replaceable', 'placeable']) assert.equal(typeof b[k], 'boolean', b.name + '.' + k);
    assert.ok(tools.includes(b.tool), b.name); assert.ok(sounds.includes(b.sound), b.name);
    assert.ok(Number.isInteger(b.minTier) && b.minTier >= 0 && b.minTier <= 4, b.name);
    assert.ok(Number.isInteger(b.light) && b.light >= 0 && b.light <= 15, b.name);
    assert.equal(typeof b.hardness, 'number'); assert.equal(typeof b.drops, 'function');
    assert.ok(Array.isArray(b.color) && b.color.length === 3 && b.color.every((c) => Number.isInteger(c) && c >= 0 && c <= 255), b.name + ' colour');
  }
});

test('flags are consistent with shape', () => {
  for (const b of MC.BLOCKS) {
    if (b.opaque) { assert.equal(b.shape, 'cube', b.name); assert.ok(b.solid, b.name); assert.ok(!b.cutout, b.name + ' opaque cutout'); }
    if (b.shape === 'none') { assert.ok(!b.solid && !b.opaque && b.replaceable, b.name); }
    if (b.shape === 'cross') { assert.ok(!b.solid && !b.opaque && b.cutout, b.name); }
    if (b.shape === 'liquid') { assert.ok(!b.solid && !b.opaque && b.cullSame && b.replaceable, b.name); }
    if (b.cutout || b.cullSame) assert.ok(!b.opaque, b.name);
    if (b.solid) assert.equal(b.shape, 'cube', b.name);
    if (b.replaceable) assert.ok(!b.solid, b.name + ' replaceable but solid');
  }
  const B = MC.B;
  for (const n of ['OAK_LEAVES', 'BIRCH_LEAVES', 'SPRUCE_LEAVES', 'GLASS', 'ICE', 'WATER']) assert.ok(MC.BLOCKS[B[n]].cullSame, n);
  for (const n of ['OAK_LEAVES', 'BIRCH_LEAVES', 'SPRUCE_LEAVES', 'GLASS']) assert.ok(MC.BLOCKS[B[n]].cutout && MC.BLOCKS[B[n]].solid, n);
  for (const n of ['TALL_GRASS', 'DANDELION', 'POPPY', 'DEAD_BUSH', 'TORCH']) assert.equal(MC.BLOCKS[B[n]].shape, 'cross', n);
  for (const n of ['AIR', 'WATER', 'TALL_GRASS']) assert.ok(MC.BLOCKS[B[n]].replaceable, n);
  assert.ok(!MC.BLOCKS[B.STONE].replaceable && MC.BLOCKS[B.STONE].opaque && MC.BLOCKS[B.STONE].solid);
  assert.equal(MC.BLOCKS[B.TORCH].light > 0, true);
  assert.equal(MC.BLOCKS[B.BEDROCK].hardness, -1);
  assert.equal(MC.BLOCKS[B.AIR].placeable, false);
  assert.equal(MC.BLOCKS[B.STONE].placeable, true);
});

test('lookup tables match the registry', () => {
  const shapeCode = { none: 0, cube: 1, cross: 2, liquid: 3 };
  for (const t of ['SOLID', 'OPAQUE', 'CUTOUT', 'CULLSAME', 'SHAPE', 'LIQUID', 'REPLACEABLE', 'LIGHT']) { assert.equal(MC[t].length, 256, t); assert.equal(MC[t].constructor.name, 'Uint8Array'); }
  for (let i = 0; i < 256; i++) {
    const b = MC.BLOCKS[i];
    if (!b) { assert.equal(MC.SOLID[i] + MC.OPAQUE[i] + MC.CUTOUT[i] + MC.CULLSAME[i] + MC.SHAPE[i] + MC.LIQUID[i] + MC.REPLACEABLE[i] + MC.LIGHT[i], 0); continue; }
    assert.equal(MC.SOLID[i], +b.solid); assert.equal(MC.OPAQUE[i], +b.opaque); assert.equal(MC.CUTOUT[i], +b.cutout);
    assert.equal(MC.CULLSAME[i], +b.cullSame); assert.equal(MC.SHAPE[i], shapeCode[b.shape]);
    assert.equal(MC.LIQUID[i], +(b.shape === 'liquid')); assert.equal(MC.REPLACEABLE[i], +b.replaceable); assert.equal(MC.LIGHT[i], b.light);
    assert.equal(MC.HARDNESS[i], Math.fround(b.hardness));
  }
  assert.equal(MC.LIQUID[MC.B.WATER], 1);
  assert.equal(MC.LIQUID.reduce((a, b) => a + b, 0), 1);
});

test('drops return valid ids, follow Minecraft, and are deterministic', () => {
  const B = MC.B;
  const ids = (id, rng) => Array.from(MC.BLOCKS[id].drops(rng).map((d) => d.id)); // Array.from: cross-realm deepEqual
  for (const b of MC.BLOCKS) for (const seed of [1, 2, 3, 4, 5]) {
    const r = MC.rng(seed);
    for (const d of b.drops(r)) {
      assert.ok(Number.isInteger(d.count) && d.count >= 1, b.name);
      assert.ok(d.id >= 256 || MC.BLOCKS[d.id], `${b.name} drops invalid id ${d.id}`);
    }
    const d2 = b.drops(MC.rng(seed)), d3 = b.drops(MC.rng(seed));
    assert.deepEqual(JSON.parse(JSON.stringify(d2)), JSON.parse(JSON.stringify(d3)));
  }
  assert.deepEqual(ids(B.GRASS_BLOCK), [B.DIRT]); assert.deepEqual(ids(B.SNOWY_GRASS), [B.DIRT]);
  assert.deepEqual(ids(B.STONE), [B.COBBLESTONE]); assert.deepEqual(ids(B.COBBLESTONE), [B.COBBLESTONE]);
  assert.deepEqual(ids(B.DIRT), [B.DIRT]); assert.deepEqual(ids(B.COAL_ORE), [B.COAL_ORE]);
  for (const n of ['BEDROCK', 'WATER', 'AIR', 'TALL_GRASS', 'GLASS', 'ICE', 'DEAD_BUSH']) assert.deepEqual(ids(B[n]), [], n);
  for (const n of ['DANDELION', 'TORCH', 'OAK_LOG', 'SAND', 'TNT']) assert.deepEqual(ids(B[n]), [B[n]], n);
  // leaves: sometimes nothing, sometimes the block, and rng-driven
  let nothing = 0, some = 0;
  const r = MC.rng(7);
  for (let i = 0; i < 400; i++) { const d = MC.BLOCKS[B.OAK_LEAVES].drops(r); if (d.length === 0) nothing++; else { some++; assert.equal(d[0].id, B.OAK_LEAVES); } }
  assert.ok(nothing > 80 && some > 80, `${nothing}/${some}`);
  assert.equal(MC.BLOCKS[B.OAK_LEAVES].drops(() => 0.99).length, 0);
  assert.equal(MC.BLOCKS[B.OAK_LEAVES].drops(() => 0.01).length, 1);
  assert.equal(MC.BLOCKS[B.BIRCH_LEAVES].drops(() => 0.01)[0].id, B.BIRCH_LEAVES);
  assert.doesNotThrow(() => MC.BLOCKS[B.OAK_LEAVES].drops()); // default deterministic stream
});

test('tool / tier / hardness values are Minecraft-like', () => {
  const b = (n) => MC.BLOCKS[MC.B[n]];
  assert.equal(b('DIRT').hardness, 0.5); assert.equal(b('STONE').hardness, 1.5); assert.equal(b('OAK_LOG').hardness, 2); assert.equal(b('OAK_LEAVES').hardness, 0.2);
  assert.equal(b('STONE').tool, 'pickaxe'); assert.equal(b('OAK_LOG').tool, 'axe'); assert.equal(b('SAND').tool, 'shovel'); assert.equal(b('DIRT').tool, 'shovel');
  assert.equal(b('IRON_ORE').minTier, 2); assert.equal(b('DIAMOND_ORE').minTier, 3); assert.equal(b('GOLD_ORE').minTier, 3); assert.equal(b('COAL_ORE').minTier, 1);
  assert.equal(b('DIRT').minTier, 0); assert.equal(b('OBSIDIAN').minTier, 4);
  assert.equal(b('TORCH').light, 14); assert.equal(b('GLOWSTONE').light, 15);
  assert.equal(b('WATER').sound, 'water'); assert.equal(b('OAK_LOG').sound, 'wood'); assert.equal(b('RED_WOOL').sound, 'cloth'); assert.equal(b('SNOW_BLOCK').sound, 'snow');
  assert.ok(b('GRASS_BLOCK').tiles.top !== b('GRASS_BLOCK').tiles.side && b('GRASS_BLOCK').tiles.bottom === MC.TILE.dirt);
  assert.equal(b('OAK_LOG').tiles.top, MC.TILE.oak_log_top); assert.equal(b('OAK_LOG').tiles.side, MC.TILE.oak_log_side);
  assert.equal(b('CRAFTING_TABLE').tiles.front, MC.TILE.crafting_front); assert.equal(b('FURNACE').tiles.front, MC.TILE.furnace_front);
});

test('registry loads cleanly inside the full loader (strict mode)', () => {
  assert.doesNotThrow(() => loadMC(['00-mc-core.js', '01-mc-blocks.js']));
});
