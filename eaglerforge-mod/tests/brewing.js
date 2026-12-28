// Brewing+ (brewing.js): glowstone dust raises a potion one level per brewing round. The server part is run against a small stand-in for the game's own objects (real method names:
// getStackInSlot, getMetadata, setItemDamage, getTagCompound, setByte, getTagList ...) and the game's own brewing (canBrew / brewPotions) is emulated and hooked the way the mod finds it.
const assert = require('assert'), path = require('path'), vm = require('vm');
const FILE = path.join(__dirname, '..', 'brewing.js');
delete global.ModAPI;
const M = require(FILE);                                            // no ModAPI yet: exports the pure parts and the server function

// ---------------------------------------------------------------- the stand-in for the game's objects
class NBT {
  constructor() { this.m = new Map(); }
  setByte(k, v) { this.m.set(k, { t: 'b', v }); } getByte(k) { const e = this.m.get(k); return e ? e.v : 0; }
  setInteger(k, v) { this.m.set(k, { t: 'i', v }); } getInteger(k) { const e = this.m.get(k); return e ? e.v : 0; }
  setTag(k, v) { this.m.set(k, { t: v instanceof NList ? 'l' : 'c', v }); }
  hasKey(k, type) { const e = this.m.get(k); return !!e && (type === 9 ? e.t === 'l' : type === 10 ? e.t === 'c' : true); }
  getTagList(k, type) { const e = this.m.get(k); return e && e.t === 'l' ? e.v : new NList(); }
  getCompoundTag(k) { const e = this.m.get(k); return e && e.t === 'c' ? e.v : new NBT(); }
}
class NList { constructor() { this.a = []; } appendTag(t) { this.a.push(t); } tagCount() { return this.a.length; } getCompoundTagAt(i) { return this.a[i]; } }
class NStr { constructor(s) { this.s = s; } }
class Stack {
  constructor(item, n, meta) { this.item = item; this.stackSize = n; this.meta = meta || 0; this.tag = null; }
  getItem() { return this.item; } getMetadata() { return this.meta; } setItemDamage(d) { this.meta = d; }
  hasTagCompound() { return !!this.tag; } getTagCompound() { return this.tag; } setTagCompound(t) { this.tag = t; }
  splitStack(n) { this.stackSize -= n; return new Stack(this.item, n, this.meta); }
}
class Stand { constructor() { this.slots = [null, null, null, null]; } getStackInSlot(i) { return this.slots[i]; } setInventorySlotContents(i, s) { this.slots[i] = s; } }
const ITEMS = {}; ['potion', 'glowstone_dust', 'redstone', 'sugar', 'nether_wart', 'gunpowder', 'glass_bottle', 'apple'].forEach(n => { ITEMS[n] = { name: n }; });
// potions of the base game: meta -> effects (id, amplifier, duration in ticks); anything else has none (water 0, mundane 8192, awkward 16, thick 32)
const EFFECTS = { 8193: [[10, 0, 900]], 8225: [[10, 1, 450]], 8257: [[10, 0, 2400]], 8194: [[1, 0, 3600]], 16385: [[10, 0, 675]], 8197: [[6, 0, 1]], 8229: [[6, 1, 1]] };
const effOf = (meta) => EFFECTS[meta] ? EFFECTS[meta].map(([id, a, d]) => ({ getPotionID: () => id, getAmplifier: () => a, getDuration: () => d })) : null;
const jlist = (a) => ({ size: () => a.length, get: (i) => a[i] });
/** what the game's own brewing does with an ingredient (the parts that matter here): new metadata of a potion */
function vanilla(meta, name) {
  if (name === 'nether_wart' && meta === 0) return 16;
  if (name === 'glowstone_dust') { if (meta === 16) return 32; if ((meta & 15) && !(meta & 32) && !(meta & 64)) return meta | 32; return meta; }
  if (name === 'redstone') { if ((meta & 15) && !(meta & 32) && !(meta & 64)) return meta | 64; return meta; }
  if (name === 'gunpowder') { if (meta !== 0 && !(meta & 16384)) return meta | 16384; return meta; }
  return meta;
}
const INGREDIENTS = new Set(['glowstone_dust', 'redstone', 'sugar', 'nether_wart', 'gunpowder']);
const CAN = 'nmt_TileEntityBrewingStand_canBrew', BREW = 'nmt_TileEntityBrewingStand_brewPotions';

/** a server world: the hook table (with the game's own methods in it) and the mock ModAPI */
function server(o) {
  o = o || {}; const chat = [], listeners = {}, H = {}, bools = o.numbers ? [0, 1] : [false, true];
  H[CAN] = function (stand) {
    const ing = stand.getStackInSlot(3); if (!ing || ing.stackSize <= 0 || !INGREDIENTS.has(ing.item.name)) return bools[0];
    for (let i = 0; i < 3; i++) { const s = stand.getStackInSlot(i); if (s && s.item === ITEMS.potion && vanilla(s.getMetadata(), ing.item.name) !== s.getMetadata()) return bools[1]; }
    return bools[0];
  };
  H[BREW] = function (stand) {
    if (!H[CAN](stand)) return;                                          // the game's brewPotions asks canBrew() first: through the hook table, so it meets the mod's version
    const ing = stand.getStackInSlot(3);
    for (let i = 0; i < 3; i++) { const s = stand.getStackInSlot(i); if (s && s.item === ITEMS.potion) { const k = vanilla(s.getMetadata(), ing.item.name); if (k !== s.getMetadata()) s.setItemDamage(k); } }
    ing.stackSize--; if (ing.stackSize <= 0) stand.setInventorySlotContents(3, null);
  };
  if (o.noHooks) { delete H[CAN]; delete H[BREW]; }
  Object.keys(o.extraKeys || {}).forEach(k => { H[k] = o.extraKeys[k]; });
  const classes = {
    'net.minecraft.nbt.NBTTagCompound': { constructors: [function () { return new NBT(); }] },
    'net.minecraft.nbt.NBTTagList': { constructors: [function () { return new NList(); }] },
    'net.minecraft.nbt.NBTTagString': o.noString ? { constructors: [] } : { constructors: [function (s) { return new NStr(s); }] },
    'net.minecraft.potion.PotionHelper': o.noHelper ? null : { staticMethods: { getPotionEffects: { method: (meta, flag) => { const l = effOf(meta); return l ? jlist(l) : null; } } } },
    'net.minecraft.util.ChatComponentText': { constructors: [function (t) { return { text: t }; }] },
  };
  const api = { flavour: 'injector', util: { wrap: x => x, str: s => s, unstr: s => s }, items: o.noItems ? {} : ITEMS, hooks: o.noTable ? undefined : { methods: H },
    reflect: { getClassById: id => classes[id] || null }, addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); } };
  return { H, api, chat, listeners, fire: (n, ev) => (listeners[n] || []).forEach(f => f(ev)) };
}
/** run the server function in a world (fresh guard each time) */
function start(o) { const w = server(o); delete globalThis.__brewPlus1; global.ModAPI = w.api; M.brewServerMain({ maxAmp: M.MAX_AMP }); w.state = () => globalThis.__brewPlus1; return w; }
const potion = (meta, n) => new Stack(ITEMS.potion, n || 1, meta);
const customPotion = (meta, effects, lore) => { const p = potion(meta); const t = new NBT(), l = new NList(); effects.forEach(([id, a, d]) => { const c = new NBT(); c.setByte('Id', id); c.setByte('Amplifier', a); c.setInteger('Duration', d); l.appendTag(c); }); t.setTag('CustomPotionEffects', l); p.setTagCompound(t); return p; };
const standOf = (slots, ing) => { const s = new Stand(); slots.forEach((p, i) => { s.slots[i] = p; }); s.slots[3] = ing ? new Stack(ITEMS[ing[0]], ing[1], 0) : null; return s; };
const effects = (p) => { const l = p.getTagCompound().getTagList('CustomPotionEffects', 10), o = []; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o.push([c.getByte('Id'), c.getByte('Amplifier'), c.getInteger('Duration')]); } return o; };
const loreOf = (p) => { const d = p.getTagCompound().getCompoundTag('display'), l = d.getTagList('Lore', 8); return l.a.map(x => x.s); };
/** one brewing round the way the game's update() does it: canBrew, then brewPotions */
const round = (w, stand) => { if (!w.H[CAN](stand)) return false; w.H[BREW](stand); return true; };

// ---------------------------------------------------------------- 1. the text that goes into the worker, and the numerals
{
  ['', 'x', 'I'].forEach(() => 0);
  assert.deepStrictEqual([1, 2, 3, 4, 5, 9, 10, 14, 40, 49, 90, 128, 400, 3999].map(M.roman), ['I', 'II', 'III', 'IV', 'V', 'IX', 'X', 'XIV', 'XL', 'XLIX', 'XC', 'CXXVIII', 'CD', 'MMMCMXCIX']); ['x', 0, -1, 4000, NaN].forEach(v => assert.strictEqual(M.roman(v), String(v)));
  const src = M.serverSource(); assert.ok(!/[\\`]/.test(src) && src.indexOf('//') < 0 && src.indexOf('\u00a7') < 0, 'no backslash, backtick, two slashes or section sign in the text that goes into the worker');
  // it runs on its own, outside everything else in the file (a variable from outside would be a ReferenceError that the function swallows: nothing would be hooked)
  const w = server(); const ctx = vm.createContext({ ModAPI: w.api, console }); vm.runInContext(src, ctx);
  assert.ok(w.H[CAN].__brewPlus1 && w.H[BREW].__brewPlus1, 'the standalone text hooks the game'); assert.strictEqual(vm.runInContext('globalThis.__brewPlus1.state', ctx), 'done');
  console.log('1. the numerals (I ... CXXVIII ... MMMCMXCIX, anything else stays as it is); the worker text has no backslash, backtick, // or section sign and works standing alone: ok');
}
// ---------------------------------------------------------------- 2. canBrew: yes when glowstone can raise a potion, otherwise exactly the game's answer
{
  [false, true].forEach(numbers => {
    const w = start({ numbers }), yes = numbers ? 1 : true, no = numbers ? 0 : false, can = (stand) => w.H[CAN](stand);
    assert.strictEqual(can(standOf([potion(8193)], ['glowstone_dust', 1])), yes, 'regeneration + glowstone');
    assert.strictEqual(can(standOf([potion(8225)], ['glowstone_dust', 1])), yes, 'a level II potion: the game says no, the mod says yes');
    assert.strictEqual(can(standOf([potion(8257)], ['glowstone_dust', 1])), yes, 'an extended potion too'); assert.strictEqual(can(standOf([potion(16385)], ['glowstone_dust', 1])), yes, 'and a splash potion');
    assert.strictEqual(can(standOf([customPotion(8193, [[10, 5, 100]])], ['glowstone_dust', 1])), yes, 'a custom level VI potion');
    assert.strictEqual(can(standOf([customPotion(8225, [[10, 126, 100]])], ['glowstone_dust', 1])), yes, 'level 127 can still go to 128'); assert.strictEqual(can(standOf([customPotion(8225, [[10, 127, 100]])], ['glowstone_dust', 1])), no, 'level 128 is the top');
    assert.strictEqual(can(standOf([customPotion(8225, [[10, 127, 100]]), potion(8193)], ['glowstone_dust', 1])), yes, 'one potion at the top does not stop the other');
    assert.strictEqual(can(standOf([potion(0)], ['glowstone_dust', 1])), no, 'water: the game\'s answer'); assert.strictEqual(can(standOf([potion(8192)], ['glowstone_dust', 1])), no, 'mundane'); assert.strictEqual(can(standOf([potion(16)], ['glowstone_dust', 1])), yes, 'awkward + glowstone = thick: the game\'s own yes');
    assert.strictEqual(can(standOf([potion(8193)], ['redstone', 1])), yes, 'redstone: the game\'s yes'); assert.strictEqual(can(standOf([potion(8193)], ['apple', 1])), no, 'an apple: the game\'s no'); assert.strictEqual(can(standOf([potion(8193)], null)), no, 'no ingredient'); assert.strictEqual(can(standOf([potion(8193)], ['glowstone_dust', 0])), no, 'an empty stack');
    assert.strictEqual(can(standOf([null, null, null], ['glowstone_dust', 1])), no, 'no potion'); assert.strictEqual(can(standOf([new Stack(ITEMS.glass_bottle, 1, 0)], ['glowstone_dust', 1])), no, 'a bottle that is not a potion');
    assert.strictEqual(typeof can(standOf([potion(8225)], ['glowstone_dust', 1])), numbers ? 'number' : 'boolean', 'the answer has the same kind as the game\'s own (' + (numbers ? 'numbers' : 'booleans') + ')');
  });
  console.log('2. canBrew: yes for glowstone + any potion with an effect (level I, II, extended, splash, custom up to 127), the game\'s own answer for everything else, the same kind of value as the game gives: ok');
}
// ---------------------------------------------------------------- 3. one round, two rounds, three
{
  const w = start(); let stand = standOf([potion(8193)], ['glowstone_dust', 1]);
  assert.ok(round(w, stand)); const p = stand.slots[0];
  assert.deepStrictEqual(effects(p), [[10, 1, 900]], 'regeneration I -> II (amplifier 1), the same duration'); assert.strictEqual(p.getMetadata(), 8225, 'the game\'s own level-II marker is set, so the game never raises it again by its own rules'); assert.strictEqual(vanilla(p.getMetadata(), 'glowstone_dust'), p.getMetadata(), 'the game sees nothing left to change'); assert.deepStrictEqual(loreOf(p), ['Level 2']);
  assert.strictEqual(stand.slots[3], null, 'the dust is used'); assert.ok(!round(w, stand), 'nothing more to do'); assert.strictEqual(w.state().upgrades, 1); assert.strictEqual(w.state().brewed, 1);
  // two dust in the slot: two rounds, level III
  stand = standOf([potion(8193)], ['glowstone_dust', 2]); assert.ok(round(w, stand)); assert.strictEqual(stand.slots[3].stackSize, 1, 'one dust a round'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 900]]);
  assert.ok(round(w, stand)); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 900]], 'the second dust: level III'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 3']); assert.strictEqual(stand.slots[3], null); assert.strictEqual(effects(stand.slots[0]).length, 1, 'still one effect');
  // five dust: level VI
  stand = standOf([potion(8194)], ['glowstone_dust', 5]); let n = 0; while (round(w, stand) && n++ < 20); assert.strictEqual(n, 5); assert.deepStrictEqual(effects(stand.slots[0]), [[1, 5, 3600]], 'swiftness VI'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 6']);
  // a level II potion of the game: the next dust makes III with the duration it has; extended and splash keep their colour/kind
  stand = standOf([potion(8225)], ['glowstone_dust', 1]); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 450]]); assert.strictEqual(stand.slots[0].getMetadata(), 8225);
  stand = standOf([potion(8257)], ['glowstone_dust', 1]); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 2400]], 'an extended potion keeps its long time'); assert.strictEqual(stand.slots[0].getMetadata(), 8257);
  stand = standOf([potion(16385)], ['glowstone_dust', 2]); round(w, stand); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 675]]); assert.strictEqual(stand.slots[0].getMetadata(), 16385 + 32, 'still a splash potion (bit 16384), with the level marker');
  stand = standOf([potion(8197)], ['glowstone_dust', 1]); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[6, 1, 1]], 'an instant potion (healing)'); assert.strictEqual(stand.slots[0].getMetadata(), 8229);
  // custom effects: every effect of the potion is raised, other tags stay, an existing display tag is kept and its lore replaced
  const cp = customPotion(8193, [[10, 3, 200], [1, 0, 600]]); const disp = new NBT(); disp.setByte('x', 1); cp.getTagCompound().setTag('display', disp); stand = standOf([cp], ['glowstone_dust', 1]); round(w, stand);
  assert.deepStrictEqual(effects(cp), [[10, 4, 200], [1, 1, 600]], 'both effects'); assert.deepStrictEqual(loreOf(cp), ['Level 5']); assert.strictEqual(cp.getTagCompound().getCompoundTag('display').getByte('x'), 1, 'the display tag is kept');
  // to the top
  stand = standOf([customPotion(8193, [[10, 125, 100]])], ['glowstone_dust', 5]); n = 0; while (round(w, stand) && n++ < 20); assert.strictEqual(n, 2, '126, 127, then the top'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 127, 100]]); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 128']); assert.strictEqual(stand.slots[3].stackSize, 3, 'the dust that is left is not used');
  stand = standOf([customPotion(0, [[10, 0, 100]])], ['glowstone_dust', 1]); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 100]]); assert.strictEqual(stand.slots[0].getMetadata(), 0, 'a damage value without a game effect is left alone');
  console.log('3. rounds: level I -> II -> III ... one dust a round (2 dust = III, 5 dust = VI), the duration kept, the colour/splash/extended kept, the game\'s own level II undone, instant potions, every effect of a custom potion, the top at 128 stops (the dust left is kept): ok');
}
// ---------------------------------------------------------------- 4. several bottles, the game's own work in the same round, and what is left alone
{
  const w = start();
  // three bottles: a level I, a level IV custom one, a water bottle: ONE dust raises both effect potions
  let stand = standOf([potion(8193), customPotion(8194, [[1, 3, 100]]), potion(0)], ['glowstone_dust', 3]); round(w, stand);
  assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 900]]); assert.deepStrictEqual(effects(stand.slots[1]), [[1, 4, 100]]); assert.strictEqual(stand.slots[2].getMetadata(), 0); assert.ok(!stand.slots[2].hasTagCompound(), 'the water bottle is untouched'); assert.strictEqual(stand.slots[3].stackSize, 2, 'one dust for the whole round');
  // awkward potion + glowstone: the game's own thick potion, nothing of the mod's
  stand = standOf([potion(16)], ['glowstone_dust', 1]); const u0 = w.state().upgrades; assert.ok(round(w, stand)); assert.strictEqual(stand.slots[0].getMetadata(), 32); assert.ok(!stand.slots[0].hasTagCompound()); assert.strictEqual(w.state().upgrades, u0); assert.strictEqual(stand.slots[3], null);
  // an awkward potion next to a regeneration potion: both happen in one round, one dust
  stand = standOf([potion(16), potion(8193)], ['glowstone_dust', 2]); round(w, stand); assert.strictEqual(stand.slots[0].getMetadata(), 32); assert.deepStrictEqual(effects(stand.slots[1]), [[10, 1, 900]]); assert.strictEqual(stand.slots[3].stackSize, 1);
  // water + glowstone: nothing; the dust is kept (the game would not even start a round)
  stand = standOf([potion(0)], ['glowstone_dust', 1]); assert.ok(!round(w, stand)); w.H[BREW](stand); assert.strictEqual(stand.slots[3].stackSize, 1); assert.strictEqual(stand.slots[0].getMetadata(), 0);
  // other ingredients are the game's: redstone makes the vanilla extended potion (and a custom potion keeps its effects)
  stand = standOf([potion(8193), customPotion(8193, [[10, 3, 100]])], ['redstone', 2]); round(w, stand); assert.strictEqual(stand.slots[0].getMetadata(), 8193 | 64); assert.ok(!stand.slots[0].hasTagCompound(), 'no mod in it'); assert.deepStrictEqual(effects(stand.slots[1]), [[10, 3, 100]], 'the custom effects stay'); assert.strictEqual(stand.slots[1].getMetadata(), 8193 | 64, 'the game\'s own change');
  stand = standOf([potion(8193)], ['gunpowder', 1]); round(w, stand); assert.strictEqual(stand.slots[0].getMetadata(), 8193 | 16384, 'gunpowder: the game\'s own splash potion');
  // a potion that is already a custom potion is raised even when the game would also change it (glowstone on a custom level-I potion): once
  stand = standOf([customPotion(8193, [[10, 0, 100]])], ['glowstone_dust', 1]); round(w, stand); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 100]], 'once, not twice'); assert.strictEqual(stand.slots[0].getMetadata(), 8225);
  // a stack of 64 dust is a stack of 64 rounds: here 3
  stand = standOf([potion(8193)], ['glowstone_dust', 64]); round(w, stand); assert.strictEqual(stand.slots[3].stackSize, 63);
  console.log('4. several bottles in one round (one dust for all), the game\'s own work in the same round (awkward -> thick), water/mundane untouched, other ingredients are the game\'s (redstone, gunpowder) and custom effects survive them, a custom level-I potion goes up once: ok');
}
// ---------------------------------------------------------------- 5. when something goes wrong the game's own brewing runs
{
  // the mod's own reading fails (an item lookup that throws): the game's own answers and rounds, and the problem is written down
  let w = server(); Object.defineProperty(w.api.items = Object.assign({}, ITEMS), 'glowstone_dust', { get() { throw new Error('boom'); }, enumerable: true }); delete globalThis.__brewPlus1; global.ModAPI = w.api; M.brewServerMain({ maxAmp: 127 });
  let stand = standOf([potion(16)], ['glowstone_dust', 1]); assert.ok(round(w, stand), 'the game\'s own thick potion'); assert.strictEqual(stand.slots[0].getMetadata(), 32); assert.ok(/boom/.test(globalThis.__brewPlus1.err), 'said: ' + globalThis.__brewPlus1.err);
  stand = standOf([potion(8225)], ['glowstone_dust', 1]); assert.ok(!round(w, stand), 'a level II potion: the game says no and the mod cannot read: no');
  // PotionHelper is missing: potions with vanilla effects cannot be read: vanilla runs, custom potions still work
  w = start({ noHelper: true }); stand = standOf([potion(8193)], ['glowstone_dust', 1]); assert.ok(round(w, stand), 'the game\'s own level II'); assert.strictEqual(stand.slots[0].getMetadata(), 8225, 'vanilla did it'); assert.ok(!stand.slots[0].hasTagCompound()); assert.ok(w.state().err);
  stand = standOf([customPotion(8193, [[10, 1, 100]])], ['glowstone_dust', 1]); assert.ok(round(w, stand)); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 100]], 'custom potions need no PotionHelper');
  // the tooltip line cannot be made: the potion is still raised
  w = start({ noString: true }); stand = standOf([potion(8193)], ['glowstone_dust', 1]); assert.ok(round(w, stand)); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 900]]); assert.ok(w.state().loreErr, 'said: ' + w.state().loreErr);
  // the item list is not ready (no items): the game's own answers
  w = start({ noItems: true }); stand = standOf([potion(8193)], ['redstone', 1]); assert.ok(round(w, stand)); assert.strictEqual(stand.slots[0].getMetadata(), 8193 | 64);
  console.log('5. trouble: an unreadable stand, a missing PotionHelper (vanilla potions then get the game\'s own level II, custom ones still go up), a tooltip line that cannot be written (the potion is still raised), no item list: the game\'s own brewing carries on: ok');
}
// ---------------------------------------------------------------- 6. hooking: found by name, once, said honestly, retried
{
  let w = start(); assert.deepStrictEqual(w.state().hooked.sort(), [BREW, CAN].sort()); assert.strictEqual(w.state().state, 'done'); assert.ok(w.H[CAN].__brewPlus1 && w.H[BREW].__brewPlus1);
  // the same server function a second time (a second copy of the code): not wrapped twice
  const before = w.H[CAN]; delete globalThis.__brewPlus1; global.ModAPI = w.api; M.brewServerMain({ maxAmp: 127 }); assert.strictEqual(w.H[CAN], before, 'no second wrapper');
  // another package prefix is fine: found by the end of the name
  const hk = {}; hk['abc_TileEntityBrewingStand_canBrew'] = function () { return false; }; hk['abc_TileEntityBrewingStand_brewPotions'] = function () {}; w = start({ noHooks: true, extraKeys: hk }); assert.strictEqual(w.state().state, 'done');
  // not there: said, with the keys that do mention a brewing stand; later (when the world starts) it tries again
  const w2 = server({ noHooks: true, extraKeys: { nmt_TileEntityBrewingStand_update: function () {}, nmt_TileEntityBrewingStand_getPotionResult: function () {} } }); delete globalThis.__brewPlus1; global.ModAPI = w2.api; M.brewServerMain({ maxAmp: 127 });
  assert.strictEqual(globalThis.__brewPlus1.state, 'failed'); assert.ok(/not found: canBrew brewPotions/.test(globalThis.__brewPlus1.err) && /nmt_TileEntityBrewingStand_update/.test(globalThis.__brewPlus1.keys));
  const reply = (w) => { const ev = { command: '/brewcheck', sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, text: w.chat[w.chat.length - 1] }; };
  let r = reply(w2); assert.ok(r.ev.preventDefault && /^Brewing\+ server check: NOT hooked \(not found: canBrew brewPotions; brewing stand keys: nmt_TileEntityBrewingStand_update, nmt_TileEntityBrewingStand_getPotionResult\)/.test(r.text), r.text);
  w2.H[CAN] = function () { return false; }; w2.H[BREW] = function () {}; w2.fire('serverstart', {}); assert.strictEqual(globalThis.__brewPlus1.state, 'done', 'found on the next start'); assert.ok(w2.H[CAN].__brewPlus1);
  // no hook table at all
  const w3 = server({ noTable: true }); delete globalThis.__brewPlus1; global.ModAPI = w3.api; M.brewServerMain({ maxAmp: 127 }); assert.ok(/no hook table/.test(globalThis.__brewPlus1.err));
  // the reply after real work
  w = start(); const stand = standOf([potion(8193)], ['glowstone_dust', 1]); round(w, stand); r = reply(w); assert.ok(/^Brewing\+ server check: hooked nmt_TileEntityBrewingStand_canBrew, nmt_TileEntityBrewingStand_brewPotions; rounds with glowstone 1, potions raised 1, already at the top 0; last: slot 0 -> level 2$/.test(r.text), r.text);
  const ev2 = { command: '/give @p apple', preventDefault: false }; w.fire('processcommand', ev2); assert.strictEqual(ev2.preventDefault, false, 'other commands are left alone'); const ev3 = { command: 'BREWCHECK', sender: { addChatMessage() {} }, preventDefault: false }; w.fire('processcommand', ev3); assert.strictEqual(ev3.preventDefault, true, 'with or without the slash, any case');
  console.log('6. hooking: both game methods found by the end of their names, wrapped once, a second copy of the code does nothing, "not found" says what exists instead, tried again at the next server start, /brewcheck answers with the real counts and leaves other commands alone: ok');
}
// ---------------------------------------------------------------- 7. the client part: the box, the queued server code, /brewing, the numerals
function client(o) {
  o = o || {}; delete require.cache[FILE]; delete globalThis.__brewPlus1;
  const R = { chat: [], sent: [], banners: [], appended: [], listeners: {}, hooks: o.hooks || {}, timers: [] };
  const ds = o.noDs ? undefined : { _wasUsed: !!o.late, _data: [], appendCode(c) { this.appended.push(c); this._data.push(c); }, appended: R.appended };
  R.ds = ds;
  global.setTimeout = (f, ms) => { R.timers.push({ f, ms }); return 1; };
  global.document = { body: { appendChild(e) { R.banners.push({ text: e.textContent, css: e.style.cssText }); } }, createElement: () => ({ style: {}, textContent: '' }) };
  global.window = o.noWindow ? undefined : {}; if (o.noWindow) delete global.window; else if (o.window) global.window = o.window;
  global.ModAPI = { flavour: 'injector', util: { str: s => s, unstr: s => s, wrap: x => x }, meta: { title() {}, description() {}, credits() {} }, require() {}, hooks: { methods: R.hooks }, dedicatedServer: ds,
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); }, player: o.out ? undefined : { sendChatMessage: s => R.sent.push(s) }, world: o.out ? undefined : {} };
  require(FILE);
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d)); R.type = (s) => { const ev = { message: s, preventDefault: false }; R.fire('sendchatmessage', ev); return ev; }; R.plain = () => R.chat.map(t => t.replace(/\u00a7./g, ''));
  return R;
}
{
  let c = client(); assert.ok(c.banners.some(b => /Brewing\+ v1 loaded\. Glowstone dust raises a potion one level in a brewing stand\./.test(b.text) && /#2e7d32/.test(b.css)));
  assert.strictEqual(c.appended.length, 1, 'the server code is queued once'); assert.strictEqual(c.appended[0], M.serverSource()); assert.ok(!c.appended[0].includes('require('), 'no outside references');
  let ev = c.type('/brewing'); assert.strictEqual(ev.preventDefault, true); assert.ok(c.plain().some(t => /Server part: queued \(\d+ chars\) for the server worker\./.test(t)), c.plain().join('|')); assert.ok(c.plain().some(t => /Level numerals: not found/.test(t)));
  assert.deepStrictEqual(c.sent, ['/brewcheck'], 'the server is asked what it hooked'); assert.ok(c.plain().some(t => /Asking the server what it hooked/.test(t)));
  assert.strictEqual(c.type('/forge').preventDefault, false); assert.strictEqual(c.type('say hi').preventDefault, false); assert.strictEqual(c.type('/brewingx').preventDefault, false);
  // the server already started: too late, said
  c = client({ late: true }); c.type('/brewing'); assert.ok(c.plain().some(t => /TOO LATE: the singleplayer server already started before this mod loaded/.test(t))); assert.strictEqual(c.appended.length, 0);
  c = client({ noDs: true }); c.type('/brewing'); assert.ok(c.plain().some(t => /unavailable: ModAPI\.dedicatedServer\.appendCode is missing/.test(t)));
  // a new world: the code is queued again once the old world is left
  c = client({ late: true }); c.ds._data.length = 0; c.fire('update'); global.ModAPI.player = undefined; c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'queued again after leaving the world'); c.fire('update'); c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'but only once'); global.ModAPI.player = {}; c.fire('update'); global.ModAPI.player = undefined; c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'a second visit to a world with the code still queued does not queue it a second time'); c.type('/brewing'); assert.ok(c.plain().some(t => /\(queued again 1x\)/.test(t)));
  // loaded twice
  c = client({ window: { __brewPlusRunning: 'v0' } }); assert.ok(c.banners.some(b => /Brewing\+ is loaded TWICE \(v0 is already running, and this is v1\)/.test(b.text) && /#b71c1c/.test(b.css))); assert.deepStrictEqual(Object.keys(c.listeners), [], 'the second copy listens to nothing'); assert.strictEqual(c.appended.length, 0);
  // not the Injector
  delete require.cache[FILE]; global.document = { body: { appendChild(e) { c.banners.push({ text: e.textContent }); } }, createElement: () => ({ style: {}, textContent: '' }) }; c.banners.length = 0; global.ModAPI = { flavour: 'other' }; require(FILE); assert.ok(c.banners.some(b => /Brewing\+ cannot run here/.test(b.text)));
  console.log('7. the client: a green box, the server code queued once (and again for the next world, once), "too late" and "no appendCode" said, /brewing says it and asks the server, other commands untouched, a second copy does not start, not the Injector = a red box: ok');
}
// ---------------------------------------------------------------- 8. levels above IV get numerals (the game has words up to IV)
{
  const words = { 'potion.potency.1': 'II', 'potion.potency.2': 'III', 'potion.potency.3': 'IV' };
  const table = {}, calls = []; table.nmu_StatCollector_translateToLocal = function (key) { calls.push(key); const w = words[key.text]; return w !== undefined ? { text: w } : key; };      // the game: the words it has, or the very key back
  const c = client({ hooks: table }); const T = table.nmu_StatCollector_translateToLocal; global.ModAPI.util.unstr = (x) => (x && x.text !== undefined ? x.text : x); global.ModAPI.util.str = (t) => ({ text: t });       // the game's strings are not JavaScript strings assert.ok(T.__brewPotency, 'hooked'); c.type('/brewing'); assert.ok(c.plain().some(t => /Level numerals: hooked nmu_StatCollector_translateToLocal/.test(t)));
  const ask = (s) => { const k = { text: s }; const r = T(k); return r.text; };
  assert.strictEqual(ask('potion.potency.1'), 'II', 'the game\'s own words are kept'); assert.strictEqual(ask('potion.potency.3'), 'IV'); assert.strictEqual(ask('potion.potency.4'), 'V', 'amplifier 4 = level V'); assert.strictEqual(ask('potion.potency.9'), 'X'); assert.strictEqual(ask('potion.potency.127'), 'CXXVIII', 'the top');
  assert.strictEqual(ask('gui.done'), 'gui.done', 'any other missing key stays as it is'); assert.strictEqual(ask('potion.potency.x'), 'potion.potency.x'); assert.strictEqual(ask('potion.potency.'), 'potion.potency.'); assert.strictEqual(ask('potion.potency.4x'), 'potion.potency.4x');
  c.chat.length = 0; c.type('/brewing'); assert.ok(c.plain().some(t => /Level numerals: hooked nmu_StatCollector_translateToLocal \(used 3x\)/.test(t)), c.plain().join('|'));
  // a game that has no such method: said
  const d = client({ hooks: { other_Thing_method() {} } }); d.type('/brewing'); assert.ok(d.plain().some(t => /Level numerals: not found \(no StatCollector\.translateToLocal in the hook table\): levels above IV show as potion\.potency\.N/.test(t)));
  // the hook never breaks the game: a result that cannot be read as text
  const t2 = { nmu_StatCollector_translateToLocal: function () { return { weird: true }; } }; client({ hooks: t2 }); assert.deepStrictEqual(t2.nmu_StatCollector_translateToLocal({ text: 'potion.potency.5' }), { weird: true });
  // the cost: a key that the game translated is passed through without being looked at
  let looked = 0; const t3 = { nmu_StatCollector_translateToLocal: function (k) { return { text: 'translated' }; } }; client({ hooks: t3 }); const orig = global.ModAPI.util.unstr; global.ModAPI.util.unstr = (x) => { looked++; return orig(x); }; for (let i = 0; i < 1000; i++) t3.nmu_StatCollector_translateToLocal({ text: 'x' + i }); assert.strictEqual(looked, 0, 'a translated key is not even read');
  console.log('8. levels above IV: a key the game gives back untouched (potion.potency.N) becomes the numeral (V ... CXXVIII), the game\'s own words and every other key stay, nothing is looked at for a key that was translated, a result that cannot be read is passed on: ok');
}
console.log('BREWING+ TESTS: PASSED');
