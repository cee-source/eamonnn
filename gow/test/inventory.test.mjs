import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '60-mc-inventory.js'];
const quiet = { console: { error() {}, log() {}, warn() {} } };
const MC = loadMC(FILES, quiet);
const D = (...a) => JSON.parse(JSON.stringify(MC.items.drops(...a))); // cross-realm safe
const B = MC.B, I = MC.I;
const fresh = () => MC.makeInventory();
const slotsOf = (inv) => Array.from(inv.slots, (s) => (s ? { id: s.id, count: s.count, ...(s.dur ? { dur: s.dur } : {}) } : null));

// ------------------------------------------------------------------------------------------------ items
test('item ids start at 256, defs are well formed, stacks are 64/16/1', () => {
  const ids = Object.keys(MC.ITEMS).map(Number);
  assert.ok(ids.length >= 30);
  for (const id of ids) {
    const d = MC.ITEMS[id];
    assert.ok(id >= 256 && id < 512, 'id ' + id);
    assert.equal(d.id, id);
    assert.ok([1, 16, 64].includes(d.stack), d.key);
    assert.ok(['tool', 'food', 'material', 'wand', 'misc'].includes(d.kind), d.key);
    assert.equal(MC.I[d.key], id);
    assert.ok(d.name.length > 2);
    if (d.kind === 'tool') { assert.equal(d.stack, 1); assert.ok(d.tool.durability > 0); assert.ok(d.tool.tier >= 1 && d.tool.tier <= 4); }
    if (d.kind === 'food') assert.ok(d.food.hunger > 0);
  }
  assert.equal(MC.ITEMS[I.MAGIC_WAND].kind, 'wand');
  for (const k of ['STICK', 'COAL', 'IRON_INGOT', 'GOLD_INGOT', 'DIAMOND', 'APPLE', 'BREAD', 'RAW_PORKCHOP', 'COOKED_PORKCHOP', 'RAW_BEEF', 'STEAK',
    'WOODEN_PICKAXE', 'STONE_AXE', 'IRON_SHOVEL', 'DIAMOND_SWORD', 'ROTTEN_FLESH', 'BONE']) assert.ok(I[k] >= 256, k);
});

test('items.get unifies blocks and items', () => {
  const g = MC.items.get(B.STONE);
  assert.equal(g.isBlock, true); assert.equal(g.stack, 64); assert.equal(g.name, 'Stone'); assert.equal(g.placeable, true);
  assert.equal(MC.items.get(B.TNT).name, 'TNT');
  assert.equal(MC.items.get(B.OAK_LOG).name, 'Oak Log');
  assert.equal(MC.items.get(0), null);
  assert.equal(MC.items.get(9999), null);
  assert.equal(MC.items.get(B.BEDROCK).placeable, false);
  assert.equal(MC.items.isPlaceable(B.DIRT), true);
  assert.equal(MC.items.isPlaceable(B.WATER), false);
  assert.equal(MC.items.isPlaceable(I.STICK), false);
  assert.equal(MC.items.get(I.WOODEN_PICKAXE).isBlock, false);
  assert.equal(MC.items.stackSize(I.WOODEN_PICKAXE), 1);
});

test('food values and melee damage table (legacy 0..100 HP scale)', () => {
  assert.deepEqual({ ...MC.items.food(I.APPLE) }, { hunger: 4, saturation: 2.4 });
  assert.equal(MC.items.food(I.COOKED_PORKCHOP).hunger, 8);
  assert.equal(MC.items.food(I.STEAK).hunger, 8);
  assert.equal(MC.items.food(I.BREAD).hunger, 5);
  assert.equal(MC.items.food(B.STONE), null);
  assert.equal(MC.items.damageHP(0), 5);
  assert.equal(MC.items.damageHP(B.DIRT), 5);
  assert.equal(MC.items.damageHP(I.WOODEN_SWORD), 20);
  assert.equal(MC.items.damageHP(I.STONE_SWORD), 25);
  assert.equal(MC.items.damageHP(I.IRON_SWORD), 30);
  assert.equal(MC.items.damageHP(I.DIAMOND_SWORD), 35);
  assert.equal(MC.items.toolOf(I.DIAMOND_SWORD).damage, 7);
  assert.ok(MC.items.damageHP(I.IRON_AXE) > MC.items.damageHP(I.IRON_PICKAXE));
});

// ------------------------------------------------------------------------------------------------ tools / break rules
test('break speed table: wood 2, stone 4, iron 6, diamond 8 on the matching tool', () => {
  const hand = MC.items.breakTime(B.DIRT, 0, false);
  assert.ok(Math.abs(hand - 0.75) < 1e-9, 'dirt by hand');
  const logHand = MC.items.breakTime(B.OAK_LOG, 0, false);
  assert.ok(Math.abs(logHand - 3) < 1e-9);
  [[I.WOODEN_AXE, 2], [I.STONE_AXE, 4], [I.IRON_AXE, 6], [I.DIAMOND_AXE, 8]].forEach(([id, sp]) => {
    assert.ok(Math.abs(MC.items.breakTime(B.OAK_LOG, id, false) - 3 / sp) < 1e-9, MC.items.name(id));
  });
  [[I.WOODEN_SHOVEL, 2], [I.DIAMOND_SHOVEL, 8]].forEach(([id, sp]) => {
    assert.ok(Math.abs(MC.items.breakTime(B.DIRT, id, false) - 0.75 / sp) < 1e-9);
  });
  [[I.WOODEN_PICKAXE, 2], [I.STONE_PICKAXE, 4], [I.IRON_PICKAXE, 6], [I.DIAMOND_PICKAXE, 8]].forEach(([id, sp]) => {
    assert.ok(Math.abs(MC.items.breakTime(B.STONE, id, false) - 2.25 / sp) < 1e-9);
  });
});

test('wrong tool is 5x slower than hand-harvest rule when a tier is required; irrelevant tool gives no speedup', () => {
  // stone by hand (needs a pickaxe tier): hardness * 5
  assert.ok(Math.abs(MC.items.breakTime(B.STONE, 0, false) - 7.5) < 1e-9);
  // shovel on stone: wrong tool -> same as hand
  assert.equal(MC.items.breakTime(B.STONE, I.IRON_SHOVEL, false), MC.items.breakTime(B.STONE, 0, false));
  // axe on dirt: no speedup
  assert.equal(MC.items.breakTime(B.DIRT, I.DIAMOND_AXE, false), MC.items.breakTime(B.DIRT, 0, false));
  // 5x vs 1.5x factor ratio for the required-tier case
  assert.ok(MC.items.breakTime(B.STONE, 0, false) / MC.BLOCKS[B.STONE].hardness > 4.9);
});

test('every ore tier requirement', () => {
  const P = [0, I.WOODEN_PICKAXE, I.STONE_PICKAXE, I.IRON_PICKAXE, I.DIAMOND_PICKAXE];
  const need = { [B.COAL_ORE]: 1, [B.IRON_ORE]: 2, [B.GOLD_ORE]: 3, [B.DIAMOND_ORE]: 3, [B.STONE]: 1, [B.COBBLESTONE]: 1, [B.OBSIDIAN]: 4 };
  for (const [bid, tier] of Object.entries(need)) {
    for (let t = 0; t <= 4; t++) {
      assert.equal(MC.items.canHarvest(+bid, P[t]), t >= tier, `${MC.BLOCKS[bid].name} with tier ${t}`);
    }
    // not harvestable -> slow (x5) and drops nothing
    const bad = MC.items.breakTime(+bid, P[tier - 1], false);
    const good = MC.items.breakTime(+bid, P[tier], false);
    assert.ok(bad > good);
    assert.deepEqual(D(+bid, P[tier - 1], MC.rng(1)), []);
    assert.ok(MC.items.drops(+bid, P[tier], MC.rng(1)).length > 0, MC.BLOCKS[bid].name + ' must drop with the right tier');
  }
  // an iron axe can never harvest ore even though its tier is high
  assert.equal(MC.items.canHarvest(B.IRON_ORE, I.DIAMOND_AXE), false);
  assert.equal(MC.items.canHarvest(B.IRON_ORE, I.DIAMOND_SHOVEL), false);
  assert.equal(MC.items.canHarvest(B.DIRT, 0), true);
  assert.equal(MC.items.canHarvest(B.OAK_LOG, 0), true);
});

test('creative is instant; bedrock and water are infinite even in creative', () => {
  for (const b of [B.STONE, B.DIAMOND_ORE, B.OBSIDIAN, B.OAK_LOG, B.DIRT]) assert.equal(MC.items.breakTime(b, 0, true), 0);
  assert.equal(MC.items.breakTime(B.BEDROCK, 0, false), Infinity);
  assert.equal(MC.items.breakTime(B.BEDROCK, I.DIAMOND_PICKAXE, false), Infinity);
  assert.equal(MC.items.breakTime(B.BEDROCK, 0, true), Infinity);
  assert.equal(MC.items.breakTime(B.WATER, 0, false), Infinity);
  // creative flag read from MC.inv when the argument is omitted
  MC.inv.creative = true;
  assert.equal(MC.items.breakTime(B.STONE, 0), 0);
  MC.inv.creative = false;
  assert.ok(MC.items.breakTime(B.STONE, 0) > 1);
  assert.equal(MC.items.breakTime(B.TALL_GRASS, 0, false), 0); // hardness 0 = instant
  assert.equal(MC.items.breakTime(0, 0, false), 0);
});

// ------------------------------------------------------------------------------------------------ drops
test('drops: cobblestone needs a pickaxe; stone -> cobblestone; grass -> dirt; ores', () => {
  const r = () => MC.rng(7);
  assert.deepEqual(D(B.STONE, 0, r()), []);
  assert.deepEqual(D(B.COBBLESTONE, I.IRON_AXE, r()), []);
  assert.deepEqual(D(B.STONE, I.WOODEN_PICKAXE, r()), [{ id: B.COBBLESTONE, count: 1 }]);
  assert.deepEqual(D(B.COBBLESTONE, I.WOODEN_PICKAXE, r()), [{ id: B.COBBLESTONE, count: 1 }]);
  assert.deepEqual(D(B.GRASS_BLOCK, 0, r()), [{ id: B.DIRT, count: 1 }]);
  assert.deepEqual(D(B.DIRT, 0, r()), [{ id: B.DIRT, count: 1 }]);
  assert.deepEqual(D(B.COAL_ORE, I.WOODEN_PICKAXE, r()), [{ id: I.COAL, count: 1 }]);
  assert.deepEqual(D(B.DIAMOND_ORE, I.IRON_PICKAXE, r()), [{ id: I.DIAMOND, count: 1 }]);
  assert.deepEqual(D(B.IRON_ORE, I.STONE_PICKAXE, r()), [{ id: B.IRON_ORE, count: 1 }]);
  assert.deepEqual(D(B.GOLD_ORE, I.IRON_PICKAXE, r()), [{ id: B.GOLD_ORE, count: 1 }]);
  assert.deepEqual(D(B.OAK_LOG, 0, r()), [{ id: B.OAK_LOG, count: 1 }]);
  assert.deepEqual(D(B.GLASS, 0, r()), []);
  assert.deepEqual(D(B.BEDROCK, I.DIAMOND_PICKAXE, r()), []);
  assert.deepEqual(D(B.AIR, 0, r()), []);
  assert.deepEqual(D(B.TORCH, 0, r()), [{ id: B.TORCH, count: 1 }]);
  assert.deepEqual(D(B.TALL_GRASS, 0, r()), []);
});

test('drops are deterministic for a seeded rng; leaves odds are sane', () => {
  const run = (seed) => { const g = MC.rng(seed), out = []; for (let i = 0; i < 400; i++) out.push(JSON.stringify(MC.items.drops(B.OAK_LEAVES, 0, g))); return out.join('|'); };
  assert.equal(run(42), run(42));
  assert.notEqual(run(42), run(43));
  const g = MC.rng(99);
  let sap = 0, app = 0, stick = 0, none = 0;
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const d = MC.items.drops(B.OAK_LEAVES, 0, g);
    if (!d.length) none++; else if (d[0].id === I.OAK_SAPLING) sap++; else if (d[0].id === I.APPLE) app++; else if (d[0].id === I.STICK) stick++;
    else assert.fail('unexpected leaf drop');
  }
  assert.ok(sap / N > 0.04 && sap / N < 0.09, 'sapling ' + sap / N);
  assert.ok(app / N > 0.008 && app / N < 0.035, 'apple ' + app / N);
  assert.ok(none / N > 0.85, 'most leaves drop nothing');
  // spruce never drops apples
  const g2 = MC.rng(5);
  for (let i = 0; i < 3000; i++) for (const d of MC.items.drops(B.SPRUCE_LEAVES, 0, g2)) assert.notEqual(d.id, I.APPLE);
  // without an rng argument it still works and never uses Math.random
  const saved = Math.random; Math.random = () => { throw new Error('Math.random used'); };
  try { for (let i = 0; i < 50; i++) MC.items.drops(B.OAK_LEAVES, 0); } finally { Math.random = saved; }
  // dead bush: 0..2 sticks
  const g3 = MC.rng(3); let seen = new Set();
  for (let i = 0; i < 300; i++) { const d = MC.items.drops(B.DEAD_BUSH, 0, g3); seen.add(d.length ? d[0].count : 0); }
  assert.deepEqual([...seen].sort(), [0, 1, 2]);
});

// ------------------------------------------------------------------------------------------------ inventory
test('add stacks into existing stacks first, hotbar first, and respects 64 / 16 / 1', () => {
  const inv = fresh();
  assert.equal(inv.add(B.DIRT, 10), 0);
  assert.equal(inv.add(B.DIRT, 60), 0);
  assert.deepEqual(slotsOf(inv).slice(0, 3), [{ id: B.DIRT, count: 64 }, { id: B.DIRT, count: 6 }, null]);
  assert.equal(inv.count(B.DIRT), 70);
  inv.add(I.GUNPOWDER, 40); // stack 16
  assert.deepEqual(slotsOf(inv).slice(2, 5), [{ id: I.GUNPOWDER, count: 16 }, { id: I.GUNPOWDER, count: 16 }, { id: I.GUNPOWDER, count: 8 }]);
  inv.add(I.WOODEN_PICKAXE, 2); // stack 1
  assert.equal(inv.slots[5].count, 1); assert.equal(inv.slots[6].count, 1);
  assert.equal(inv.add(B.STONE, 0), 0);
});

test('overflow returns the leftover and fills everything', () => {
  const inv = fresh();
  const left = inv.add(B.COBBLESTONE, 36 * 64 + 5);
  assert.equal(left, 5);
  assert.equal(inv.count(B.COBBLESTONE), 36 * 64);
  assert.equal(inv.add(B.DIRT, 1), 1);
  assert.equal(inv.canAdd(B.DIRT, 1), false);
  assert.equal(inv.canAdd(B.COBBLESTONE, 1), false);
  assert.equal(inv.add(99999, 1), 1, 'unknown id cannot be added');
  assert.equal(inv.add(0, 1), 1, 'air cannot be added');
});

test('remove spans stacks, is all-or-nothing, has/count agree', () => {
  const inv = fresh();
  inv.add(B.COBBLESTONE, 150); // 64+64+22
  assert.equal(inv.has(B.COBBLESTONE, 150), true);
  assert.equal(inv.has(B.COBBLESTONE, 151), false);
  assert.equal(inv.remove(B.COBBLESTONE, 151), false);
  assert.equal(inv.count(B.COBBLESTONE), 150);
  assert.equal(inv.remove(B.COBBLESTONE, 100), true);
  assert.equal(inv.count(B.COBBLESTONE), 50);
  assert.equal(inv.remove(B.COBBLESTONE, 50), true);
  assert.ok(inv.slots.every((s) => s === null));
  assert.equal(inv.remove(B.DIRT, 0), true);
});

test('selection wraps, selected()/consumeSelected, creative never decreases', () => {
  const inv = fresh();
  inv.setSlot(0, { id: B.DIRT, count: 2 });
  assert.equal(inv.selected().id, B.DIRT);
  assert.equal(inv.consumeSelected(), true);
  assert.equal(inv.selected().count, 1);
  assert.equal(inv.consumeSelected(), true);
  assert.equal(inv.selected(), null);
  assert.equal(inv.consumeSelected(), false);
  inv.scroll(-1); assert.equal(inv.sel, 8);
  inv.scroll(1); assert.equal(inv.sel, 0);
  inv.scroll(1); assert.equal(inv.sel, 1);
  for (let i = 0; i < 8; i++) inv.scroll(1);
  assert.equal(inv.sel, 0);
  inv.select(4); assert.equal(inv.sel, 4); inv.select(9); assert.equal(inv.sel, 4); inv.select(-1); assert.equal(inv.sel, 4);
  inv.creative = true; inv.sel = 0;
  inv.setSlot(0, { id: B.STONE, count: 64 });
  for (let i = 0; i < 200; i++) assert.equal(inv.consumeSelected(), true);
  assert.equal(inv.selected().count, 64);
  inv.sel = 7; assert.equal(inv.consumeSelected(), false, 'empty slot still false in creative');
});

test('tool durability: damageSelected breaks the tool; creative never damages', () => {
  const inv = fresh();
  inv.setSlot(0, { id: I.WOODEN_PICKAXE, count: 1 });
  for (let i = 0; i < 58; i++) assert.equal(inv.damageSelected(), false);
  assert.equal(inv.selected().dur, 58);
  assert.equal(inv.damageSelected(), true);
  assert.equal(inv.selected(), null);
  inv.creative = true; inv.setSlot(0, { id: I.WOODEN_PICKAXE, count: 1 });
  assert.equal(inv.damageSelected(5), false); assert.equal(inv.selected().dur, undefined);
  inv.creative = false; inv.setSlot(1, { id: B.DIRT, count: 1 }); inv.sel = 1;
  assert.equal(inv.damageSelected(), false, 'blocks have no durability');
});

test('onChange fires, unsubscribes, version increments', () => {
  const inv = fresh();
  let n = 0;
  const off = inv.onChange(() => n++);
  const v0 = inv.version;
  inv.add(B.DIRT, 1); inv.swap(0, 1); inv.setSlot(2, { id: B.STONE, count: 1 }); inv.clear();
  assert.ok(n >= 4); assert.ok(inv.version > v0);
  off(); const before = n; inv.add(B.DIRT, 1); assert.equal(n, before);
});

test('cursor mechanics: pick up, place, split, merge, swap, quick move', () => {
  const inv = fresh();
  inv.setSlot(0, { id: B.DIRT, count: 10 });
  inv.clickSlot(0, true); // right = half (ceil)
  assert.deepEqual({ ...inv.cursor }, { id: B.DIRT, count: 5 }); assert.equal(inv.slots[0].count, 5);
  inv.clickSlot(1, true); // right on empty = place one
  assert.equal(inv.slots[1].count, 1); assert.equal(inv.cursor.count, 4);
  inv.clickSlot(0, false); // merge all into slot 0
  assert.equal(inv.slots[0].count, 9); assert.equal(inv.cursor, null);
  inv.clickSlot(0, false); assert.equal(inv.cursor.count, 9); assert.equal(inv.slots[0], null);
  inv.setSlot(2, { id: B.STONE, count: 3 });
  inv.clickSlot(2, false); // swap
  assert.equal(inv.slots[2].id, B.DIRT); assert.equal(inv.cursor.id, B.STONE);
  const rest = inv.returnCursor();
  assert.equal(rest, null); assert.equal(inv.cursor, null); assert.equal(inv.count(B.STONE), 3);
  // quick move main <-> hotbar
  inv.clear(); inv.setSlot(10, { id: B.COBBLESTONE, count: 30 });
  assert.equal(inv.quickMove(10), true);
  assert.equal(inv.slots[10], null); assert.equal(inv.slots[0].count, 30);
  inv.setSlot(10, { id: B.COBBLESTONE, count: 50 });
  inv.quickMove(10); // merge 34 into slot 0, 16 remain... slot0 30 -> 64 takes 34
  assert.equal(inv.slots[0].count, 64); assert.equal(inv.slots[1].count, 16);
  inv.quickMove(0); assert.equal(inv.slots[9].count, 64);
  // merge never exceeds max
  inv.clear(); inv.setSlot(0, { id: B.DIRT, count: 60 }); inv.setSlot(1, { id: B.DIRT, count: 60 });
  inv.clickSlot(1, false); inv.clickSlot(0, false);
  assert.equal(inv.slots[0].count, 64); assert.equal(inv.cursor.count, 56);
});

test('serialize round-trips (incl. durability) and tolerates unknown ids / garbage', () => {
  const a = fresh();
  a.starterKit('survival'); a.sel = 3; a.add(B.DIRT, 100);
  a.slots[0].dur = 12;
  const json = JSON.parse(JSON.stringify(a.serialize()));
  const b = fresh();
  assert.equal(b.deserialize(json), true);
  assert.deepEqual(slotsOf(b), slotsOf(a));
  assert.equal(b.sel, 3);
  assert.equal(b.creative, false);
  // unknown ids and bad counts dropped
  const bad = { v: 1, sel: 99, creative: true, slots: [[9999, 5], [B.DIRT, 500], [B.STONE, 0], 'x', null, [I.WOODEN_PICKAXE, 1, 99999], [I.APPLE, 3]] };
  const c = fresh();
  assert.equal(c.deserialize(bad), true);
  assert.equal(c.slots[0], null);
  assert.equal(c.slots[1].count, 64);
  assert.equal(c.slots[2], null); assert.equal(c.slots[3], null); assert.equal(c.slots[4], null);
  assert.equal(c.slots[5].dur, undefined, 'impossible durability dropped');
  assert.equal(c.slots[6].id, I.APPLE);
  assert.equal(c.sel, 0); assert.equal(c.creative, true);
  assert.equal(c.slots.length, 36);
  for (const junk of [null, undefined, 5, 'not json', '{"a":1}', { slots: 3 }]) { assert.equal(fresh().deserialize(junk), false); }
  assert.equal(fresh().deserialize(JSON.stringify(json)), true);
  // serialized form is plain JSON
  assert.equal(JSON.stringify(json), JSON.stringify(JSON.parse(JSON.stringify(json))));
});

test('starter kits', () => {
  const s = fresh().starterKit('survival');
  assert.equal(s.creative, false);
  assert.equal(s.slots[0].id, I.WOODEN_PICKAXE);
  assert.equal(s.slots[8].id, I.MAGIC_WAND);
  assert.ok(s.count(B.OAK_PLANKS) >= 8);
  assert.ok(s.slots.slice(9).every((x) => x === null));
  const c = fresh().starterKit('creative');
  assert.equal(c.creative, true);
  assert.equal(c.slots[8].id, I.MAGIC_WAND);
  const ids = new Set(c.slots.slice(0, 8).map((x) => x.id));
  assert.ok(ids.size >= 6, 'varied palette');
  assert.ok(c.slots.slice(0, 8).every((x) => MC.items.isPlaceable(x.id)));
  assert.equal(c.sel, 0);
});

// ------------------------------------------------------------------------------------------------ recipes
test('every recipe has valid ids and sane counts', () => {
  const stations = new Set(['hand', 'table', 'furnace']);
  const names = new Set();
  assert.ok(MC.recipes.length >= 30);
  for (const r of MC.recipes) {
    assert.ok(!names.has(r.id), 'unique id ' + r.id); names.add(r.id);
    assert.ok(stations.has(r.station), r.id);
    assert.ok(MC.items.get(r.out.id), r.id + ' output'); assert.ok(r.out.count >= 1 && r.out.count <= 64);
    assert.ok(r.ingredients.length >= 1);
    for (const g of r.ingredients) {
      assert.ok(MC.items.get(g.id), r.id + ' ingredient ' + g.id); assert.ok(g.count >= 1);
      for (const a of g.alt || []) assert.ok(MC.items.get(a), r.id + ' alt');
    }
  }
  // required coverage from the contract
  const outs = new Set(MC.recipes.map((r) => r.out.id));
  for (const id of [B.OAK_PLANKS, I.STICK, B.CRAFTING_TABLE, B.FURNACE, I.WOODEN_PICKAXE, I.STONE_PICKAXE, I.IRON_PICKAXE, I.DIAMOND_PICKAXE,
    I.WOODEN_SWORD, I.DIAMOND_AXE, I.IRON_SHOVEL, B.TORCH, B.BRICKS, B.GLASS, I.COOKED_PORKCHOP, I.STEAK, I.IRON_INGOT, I.GOLD_INGOT, B.TNT, B.STONE_BRICKS, B.SANDSTONE])
    assert.ok(outs.has(id), 'recipe for ' + MC.items.name(id));
  // every tool is craftable from the tiers' own material
  const need = (id) => MC.recipes.find((r) => r.out.id === id);
  assert.equal(need(I.IRON_PICKAXE).ingredients[0].id, I.IRON_INGOT);
  assert.equal(need(I.STONE_PICKAXE).ingredients[0].id, B.COBBLESTONE);
});

test('no infinite-duplication loops: item dependency graph is acyclic and no recipe returns more value than it takes', () => {
  const edges = new Map();
  const add = (a, b) => { if (!edges.has(a)) edges.set(a, new Set()); edges.get(a).add(b); };
  for (const r of MC.recipes) for (const g of r.ingredients) for (const id of [g.id, ...(g.alt || [])]) add(id, r.out.id);
  const state = new Map();
  const visit = (n, path) => {
    if (state.get(n) === 1) assert.fail('cycle through ' + path.concat(n).join('>'));
    if (state.get(n) === 2) return;
    state.set(n, 1);
    for (const m of edges.get(n) || []) visit(m, path.concat(n));
    state.set(n, 2);
  };
  for (const n of edges.keys()) visit(n, []);
  // a recipe never outputs its own ingredient
  for (const r of MC.recipes) for (const g of r.ingredients) assert.notEqual(g.id, r.out.id);
  // wood economy: 1 log -> 4 planks -> 8 sticks max; planks can never make logs
  assert.ok(!MC.recipes.some((r) => r.out.id === B.OAK_LOG));
  const inv = fresh(); inv.add(B.OAK_LOG, 1);
  assert.ok(MC.craft.make('oak_planks', inv));
  assert.equal(inv.count(B.OAK_PLANKS), 4);
  assert.ok(MC.craft.make('sticks', inv) && MC.craft.make('sticks', inv));
  assert.equal(inv.count(I.STICK), 8); assert.equal(inv.count(B.OAK_PLANKS), 0);
  assert.equal(MC.craft.make('sticks', inv), false);
});

test('craft.list station filtering and craftable detection', () => {
  const inv = fresh();
  const hand = MC.craft.list('hand', inv), table = MC.craft.list('table', inv), furn = MC.craft.list('furnace', inv);
  assert.ok(hand.length > 4 && hand.every((e) => e.recipe.station === 'hand'));
  assert.ok(table.length > hand.length && table.every((e) => e.recipe.station !== 'furnace'));
  assert.ok(furn.length >= 5 && furn.every((e) => e.recipe.station === 'furnace'));
  assert.ok(hand.concat(table, furn).every((e) => e.craftable === false), 'empty inventory crafts nothing');
  inv.add(B.OAK_LOG, 1);
  assert.deepEqual(Array.from(MC.craft.list('hand', inv).filter((e) => e.craftable), (e) => e.recipe.id), ['oak_planks']);
  inv.add(B.COBBLESTONE, 8);
  assert.ok(MC.craft.list('table', inv).find((e) => e.recipe.id === 'furnace').craftable);
  assert.ok(!MC.craft.list('hand', inv).some((e) => e.recipe.id === 'furnace'));
  assert.equal(MC.craft.canMake('furnace', inv), true);
  assert.equal(MC.craft.canMake('nonexistent', inv), false);
  assert.equal(MC.craft.make('nonexistent', inv), false);
});

test('make consumes exactly and produces exactly (incl. alt planks)', () => {
  const inv = fresh();
  inv.add(B.OAK_PLANKS, 1); inv.add(B.BIRCH_PLANKS, 2); inv.add(I.STICK, 5); inv.add(B.OAK_LOG, 3);
  assert.equal(MC.craft.make('wooden_pickaxe', inv), true);
  assert.equal(inv.count(B.OAK_PLANKS), 0); assert.equal(inv.count(B.BIRCH_PLANKS), 0);
  assert.equal(inv.count(I.STICK), 3); assert.equal(inv.count(I.WOODEN_PICKAXE), 1); assert.equal(inv.count(B.OAK_LOG), 3);
  assert.equal(MC.craft.make('wooden_pickaxe', inv), false);
  assert.equal(inv.count(I.STICK), 3, 'failed make changes nothing');
  inv.add(B.COBBLESTONE, 3);
  assert.equal(MC.craft.make('stone_pickaxe', inv), true);
  assert.equal(inv.count(I.STICK), 1);
  // furnace recipe burns coal and the input
  inv.add(B.IRON_ORE, 2); inv.add(I.COAL, 1);
  assert.equal(MC.craft.make('smelt_iron', inv), true);
  assert.equal(inv.count(B.IRON_ORE), 1); assert.equal(inv.count(I.COAL), 0); assert.equal(inv.count(I.IRON_INGOT), 1);
  assert.equal(MC.craft.make('smelt_iron', inv), false);
  // accepts a recipe object too
  inv.add(I.COAL, 1);
  assert.equal(MC.craft.make(MC.recipes.find((r) => r.id === 'smelt_iron'), inv), true);
  // recipe totals vs inventory item totals for a fuller scenario
  const inv2 = fresh(); inv2.add(B.OAK_LOG, 2);
  MC.craft.make('oak_planks', inv2); MC.craft.make('oak_planks', inv2);
  assert.equal(inv2.count(B.OAK_PLANKS), 8); assert.equal(inv2.count(B.OAK_LOG), 0);
});

test('make rolls back when the output does not fit', () => {
  const inv = fresh();
  // fill everything with unrelated full stacks except stacks of logs
  for (let i = 1; i < 36; i++) inv.setSlot(i, { id: B.DIRT, count: 64 });
  inv.setSlot(0, { id: B.OAK_LOG, count: 1 });
  // log (1) is consumed, freeing slot 0 -> output fits
  assert.equal(MC.craft.make('oak_planks', inv), true);
  assert.equal(inv.count(B.OAK_PLANKS), 4);
  const full = fresh();
  for (let i = 0; i < 36; i++) full.setSlot(i, { id: B.DIRT, count: 64 });
  full.setSlot(0, { id: B.OAK_LOG, count: 2 });
  full.setSlot(1, { id: B.OAK_PLANKS, count: 64 });
  const snap = JSON.stringify(slotsOf(full));
  assert.equal(MC.craft.make('oak_planks', full), false, '4 planks do not fit into a full stack');
  assert.equal(JSON.stringify(slotsOf(full)), snap, 'inventory restored');
});

// ------------------------------------------------------------------------------------------------ icons
test('every item and placeable block returns non-empty RGBA of the right size', () => {
  const ids = MC.items.paletteIds();
  assert.ok(ids.length > 60);
  for (const size of [16, 32, 20]) {
    for (const id of ids) {
      const px = MC.items.iconPixels(id, size);
      assert.equal(px.length, size * size * 4, id + '@' + size);
      let opaque = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 0) opaque++;
      assert.ok(opaque > size * size * 0.06, `${MC.items.name(id)} (${id}) @${size} has ${opaque} visible px`);
      assert.equal(Object.prototype.toString.call(px), '[object Uint8ClampedArray]');
    }
  }
  assert.equal(MC.items.iconPixels(0, 16).length, 16 * 16 * 4);
});

test('item sprites: distinct per item and nearest-neighbour scaling', () => {
  const seen = new Map();
  for (let id = 256; id <= 287; id++) {
    const p = MC.items.iconPixels(id, 16);
    const key = Buffer.from(p.buffer, p.byteOffset, p.length).toString('base64');
    assert.ok(!seen.has(key), `${MC.items.name(id)} identical to ${seen.get(key)}`);
    seen.set(key, MC.items.name(id));
    const p2 = MC.items.iconPixels(id, 32);
    for (const [x, y] of [[3, 7], [8, 8], [10, 20], [20, 10], [25, 25]]) {
      for (let c = 0; c < 4; c++) assert.equal(p2[(y * 32 + x) * 4 + c], p[((y >> 1) * 16 + (x >> 1)) * 4 + c]);
    }
  }
});

test('block icons fall back to a flat colour square when the atlas is missing', () => {
  const MC2 = loadMC(['00-mc-core.js', '01-mc-blocks.js', '60-mc-inventory.js'], quiet);
  const px = MC2.items.iconPixels(MC2.B.GRASS_BLOCK, 16);
  assert.equal(px.length, 16 * 16 * 4);
  const c = MC2.BLOCKS[MC2.B.GRASS_BLOCK].color;
  const mid = (8 * 16 + 8) * 4;
  assert.deepEqual([px[mid], px[mid + 1], px[mid + 2], px[mid + 3]], [c[0], c[1], c[2], 255]);
  assert.ok(MC2.items.iconPixels(MC2.I.STICK, 16).some((v, i) => i % 4 === 3 && v > 0));
});
