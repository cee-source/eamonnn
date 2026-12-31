// Brewing+ v13 (brewing.js): glowstone dust raises a potion one level per brewing round. The server part is run against a stand-in for the game's own objects (real method names: getStackInSlot, getMetadata,
// setItemDamage, getTagCompound, setByte, getTagList, getField, setField ...) AND for the game's own TileEntityBrewingStand.update (the private canBrew / brewPotions logic, with the game's own formulas),
// hooked the way the mod finds it (the hook table entry whose name ends in _TileEntityBrewingStand_update).
const assert = require('assert'), path = require('path'), vm = require('vm');
const FILE = path.join(__dirname, '..', 'brewing.js');
delete global.ModAPI;
const M = require(FILE);                                            // no ModAPI yet: exports the pure parts and the server function

// ---------------------------------------------------------------- the stand-in for the game's objects
// MEASURED in the real game (realgame/BREWING-REPORT.md): ModAPI.util.wrap(x) of something that is ALREADY wrapped (every method of a wrapped object hands out wrapped objects) returns an object WITHOUT methods;
// a wrapped object has getRef(), a raw one does not. Here: every game object below is a wrapped object, getRef() gives the raw token { __w: the wrapped object }, and wrap() behaves like the real one.
const unraw = (t) => (t && t.__w ? t.__w : t);
class NBT {
  constructor() { this.m = new Map(); }
  setByte(k, v) { this.m.set(k, { t: 'b', v }); } getByte(k) { const e = this.m.get(k); return e ? e.v : 0; }
  setInteger(k, v) { this.m.set(k, { t: 'i', v: v | 0 }); } getInteger(k) { const e = this.m.get(k); return e ? (e.t === 'd' ? e.v | 0 : e.v) : 0; }       // a Java int: what does not fit wraps; an int read of a double is a cast
  setShort(k, v) { this.m.set(k, { t: 's', v }); } getShort(k) { const e = this.m.get(k); return e ? e.v : 0; }
  setDouble(k, v) { this.m.set(k, { t: 'd', v }); } getDouble(k) { const e = this.m.get(k); return e ? e.v : 0; }
  setString(k, v) { this.m.set(k, { t: 'S', v }); } getString(k) { const e = this.m.get(k); return e && e.t === 'S' ? e.v : ''; }
  setTag(k, v) { v = unraw(v); this.m.set(k, { t: v instanceof NList ? 'l' : 'c', v }); }
  hasKey(k, type) { const e = this.m.get(k); const ID = { b: 1, s: 2, i: 3, d: 6, S: 8, l: 9, c: 10 }; return !!e && (type === undefined || type === 0 ? true : type === 99 ? (e.t === 'b' || e.t === 's' || e.t === 'i' || e.t === 'd') : ID[e.t] === type); }
  getTagList(k) { const e = this.m.get(k); return e && e.t === 'l' ? e.v : new NList(); }
  getCompoundTag(k) { const e = this.m.get(k); return e && e.t === 'c' ? e.v : new NBT(); }
}
class NList { constructor() { this.a = []; } appendTag(t) { this.a.push(unraw(t)); } tagCount() { return this.a.length; } getCompoundTagAt(i) { return this.a[i]; } }
class NStr { constructor(s) { this.s = s; } }
const REF = { getRef() { return this._raw || (this._raw = { __w: this }); } };
[NBT, NList, NStr].forEach(C => Object.assign(C.prototype, REF));
const UNLOC = { potion: 'item.potion', glowstone_dust: 'item.yellowDust', redstone: 'item.redstone', sugar: 'item.sugar', nether_wart: 'item.netherStalkSeeds', gunpowder: 'item.sulphur', glass_bottle: 'item.glassBottle', apple: 'item.apple', dye: 'item.dyePowder.blue', book: 'item.book', enchanted_book: 'item.enchantedBook', iron_sword: 'item.swordIron' };
const ITEMS = {}; Object.keys(UNLOC).forEach(n => { ITEMS[n] = Object.assign({ name: n, unloc: UNLOC[n] }, REF); });
class Stack {
  constructor(item, n, meta) { this.item = item; this.stackSize = n; this.meta = meta || 0; this.tag = null; }
  getItem() { return this.item; } getMetadata() { return this.meta; } getItemDamage() { return this.meta; } setItemDamage(d) { this.meta = d; } getUnlocalizedName() { return this.item.unloc; }
  hasTagCompound() { return !!this.tag; } getTagCompound() { return this.tag; } setTagCompound(t) { this.tag = unraw(t); }
  splitStack(n) { this.stackSize -= n; return new Stack(this.item, n, this.meta); }
}
Object.assign(Stack.prototype, REF);
class Stand {
  constructor() { this.slots = [null, null, null, null]; this.brewTime = 0; this.ingredientItem = null; this.dirty = 0; }
  getStackInSlot(i) { return this.slots[i]; } setInventorySlotContents(i, s) { this.slots[i] = s; }
  getField(id) { return id === 0 ? this.brewTime : 0; } setField(id, v) { if (id === 0) this.brewTime = v; } markDirty() { this.dirty++; }
}
Object.assign(Stand.prototype, REF);
// an enchanting table's container: slot 0 = the item, slot 1 = the lapis (wrapped objects, as in the real game)
class Slot { constructor(c, i) { this.c = c; this.i = i; } getStack() { return this.c.stacks[this.i]; } }
class Container { constructor(item, lapis) { this.stacks = [item || null, lapis || null]; } getSlot(i) { return new Slot(this, i); } }
Object.assign(Slot.prototype, REF); Object.assign(Container.prototype, REF);
// the base game's potions: damage value -> effects [id, amplifier, duration in ticks]. Fire resistance has no level II: the "II" potion (8227) has the very same effect.
const E = {
  8193: [[10, 0, 900]], 8225: [[10, 1, 450]], 8257: [[10, 0, 1800]], 16385: [[10, 0, 675]], 16417: [[10, 1, 338]],
  8194: [[1, 0, 3600]], 8226: [[1, 1, 1800]], 8195: [[12, 0, 3600]], 8227: [[12, 0, 3600]], 8197: [[6, 0, 1]], 8229: [[6, 1, 1]],
  8203: [[8, 0, 3600]], 8235: [[8, 1, 1800]], 8267: [[8, 0, 9600]], 8204: [[7, 0, 1]], 8236: [[7, 1, 1]], 8201: [[5, 0, 3600]], 8233: [[5, 1, 1800]],
};
const cache = {};
const effList = (meta) => { if (!(meta in cache)) cache[meta] = E[meta] ? E[meta].map(x => x.slice()) : null; return cache[meta]; };       // the game's effect cache: the same list for the same damage value
const jlist = (a) => ({ size: () => a.length, get: (i) => a[i] });
// MEASURED in the real game: a PotionEffect has the fields potionID, amplifier, duration and getAmplifier()/getDuration(), but NO getPotionID() (the compiler drops methods nothing calls). o.oldEffects = the other shape: methods only.
const effJava = (meta, o) => { const l = effList(meta); return l ? jlist(l.map(x => (o && o.oldEffects) ? { getPotionID: () => x[0], getAmplifier: () => x[1], getDuration: () => x[2], getRef() { return { __w: this }; } } : { potionID: x[0], amplifier: x[1], duration: x[2], getAmplifier: () => x[1], getDuration: () => x[2], getRef() { return { __w: this }; } })) : null; };
const sameList = (a, b) => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));
/** the game's own ingredient rules, as far as they matter here (the new damage value) */
function vanilla(meta, name) {
  const type = meta & 15, ext = meta & 64, two = meta & 32, splash = meta & 16384;
  if (name === 'nether_wart') return meta === 0 ? 16 : meta;
  if (name === 'sugar') return meta === 16 ? 8194 : meta;                // the game: sugar changes an AWKWARD potion into swiftness, nothing else
  if (name === 'glowstone_dust') { if (meta === 0) return 32; if (type && !ext && !two) return meta | 32; return meta; }
  if (name === 'redstone') { if (type && !ext && !two) return meta | 64; return meta; }
  if (name === 'gunpowder') { if (meta !== 0 && !splash) return meta | 16384; return meta; }
  return meta;
}
const INGREDIENTS = new Set(['glowstone_dust', 'redstone', 'sugar', 'nether_wart', 'gunpowder']);
/** TileEntityBrewingStand.canBrew() and brewPotions() with the game's own conditions, on the damage values (custom effects in the NBT are ignored, as in the game) */
function canBrewV(stand) {
  const ing = stand.slots[3]; if (!ing || ing.stackSize <= 0 || !INGREDIENTS.has(ing.item.name)) return false;
  for (let i = 0; i < 3; i++) {
    const s = stand.slots[i]; if (!s || s.item !== ITEMS.potion) continue;
    const j = s.meta, k = vanilla(j, ing.item.name);
    if (!(j & 16384) && (k & 16384)) return true;
    const l = effList(j), l1 = effList(k);
    if ((j <= 0 || l !== l1) && (l === null || (!sameList(l, l1) && l1 !== null)) && j !== k) return true;
  }
  return false;
}
function brewV(stand) {
  if (!canBrewV(stand)) return;
  const ing = stand.slots[3];
  for (let i = 0; i < 3; i++) {
    const s = stand.slots[i]; if (!s || s.item !== ITEMS.potion) continue;
    const j = s.meta, k = vanilla(j, ing.item.name), l = effList(j), l1 = effList(k);
    if ((j <= 0 || l !== l1) && (l === null || (!sameList(l, l1) && l1 !== null))) { if (j !== k) s.setItemDamage(k); }
    else if (!(j & 16384) && (k & 16384)) s.setItemDamage(k);
  }
  ing.stackSize--; if (ing.stackSize <= 0) stand.slots[3] = null;
}
/** TileEntityBrewingStand.update() */
function vanillaUpdate(stand) {
  if (stand.brewTime > 0) {
    stand.brewTime--;
    if (stand.brewTime === 0) { brewV(stand); stand.markDirty(); }
    else if (!canBrewV(stand)) { stand.brewTime = 0; stand.markDirty(); }
    else if (stand.ingredientItem !== stand.slots[3].item) { stand.brewTime = 0; stand.markDirty(); }
  } else if (canBrewV(stand)) { stand.brewTime = 400; stand.ingredientItem = stand.slots[3].item; }
}
const UPDATE = 'nmt_TileEntityBrewingStand_update', ENCH = 'nmi_ContainerEnchantment_enchantItem';
/** ContainerEnchantment.enchantItem(player, id): the game's own enchanting as far as it matters here: it needs id + 1 lapis in slot 1 (not in creative), a level of experience, and then puts a list of enchantments on the
 *  item in slot 0 (a book becomes an enchanted book with StoredEnchantments), takes the lapis and answers true; otherwise false. The enchantments (id, level) are those of the test table. */
const TABLE = [[16, 3], [19, 2], [35, 3], [21, 2], [62, 2], [33, 1], [0, 4], [51, 1]];
function vanillaEnchant(container, player, id) {
  const item = container.stacks[0], lapis = container.stacks[1], cost = id + 1;
  if (!item) return false;
  if ((!lapis || lapis.stackSize < cost) && !(player && player.creative)) return false;
  if (!(player && (player.creative || player.xp >= cost))) return false;
  const book = item.item === ITEMS.book; if (book) item.item = ITEMS.enchanted_book;
  const t = item.getTagCompound() || (() => { const n = new NBT(); item.setTagCompound(n); return n; })(), l = new NList();
  TABLE.forEach(([i2, lv]) => { const c = new NBT(); c.setShort('id', i2); c.setShort('lvl', lv); l.appendTag(c); });
  t.setTag(book ? 'StoredEnchantments' : 'ench', l);
  if (!(player && player.creative)) { lapis.stackSize -= cost; if (lapis.stackSize <= 0) container.stacks[1] = null; }
  return true;
}

/** A player as far as drinking is concerned: addPotionEffect keeps the bigger level (PotionEffect.combine), as the game does. */
class PEffect { constructor(id, dur, amp) { this.id = id; this.dur = dur; this.amp = amp; } }
Object.assign(PEffect.prototype, REF);
class Player { constructor(held) { this.effects = new Map(); this.held = held || null; this.log = []; }
  getHeldItem() { return this.held; }
  addPotionEffect(effRaw) { const e = unraw(effRaw), cur = this.effects.get(e.id); this.log.push([e.id, e.amp]); if (!cur) this.effects.set(e.id, { amp: e.amp, dur: e.dur }); else if (e.amp > cur.amp) { cur.amp = e.amp; cur.dur = e.dur; } else if (e.amp === cur.amp && cur.dur < e.dur) cur.dur = e.dur; }
  addChatMessage() {} }
Object.assign(Player.prototype, REF);
const DRINK = 'nmi_ItemPotion_onItemUseFinish';
/** ItemPotion.onItemUseFinish as the game does it: every custom effect of the potion is added to the player with the BYTE amplifier; one potion is used up. */
function vanillaDrink(selfRaw, stackRaw, world, playerRaw) {
  const stack = unraw(stackRaw), pl = unraw(playerRaw);
  if (stack.tag && stack.tag.hasKey('CustomPotionEffects', 9)) { const l = stack.tag.getTagList('CustomPotionEffects'); for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); pl.addPotionEffect(new PEffect(c.getByte('Id'), c.getInteger('Duration'), c.getByte('Amplifier')).getRef()); } }
  stack.stackSize--; return stack.getRef();
}
/** The enchanting table as the game has it, as far as stacking is concerned. */
const CRAFT = 'nmi_ContainerEnchantment_onCraftMatrixChanged', DETECT = 'nmi_ContainerEnchantment_detectAndSendChanges';
class Table extends Container { constructor(item, lapis) { super(item, lapis); this.levels = [0, 0, 0]; this.sent = []; this.crafts = 0; } }
const snapshot = (t) => { const it = t.stacks[0]; const l = it && it.tag && it.tag.hasKey('ench', 9) ? it.tag.getTagList('ench') : null; return { item: !!it, enchanted: !!l, n: l ? l.tagCount() : 0, named: !!(it && it.tag && it.tag.hasKey('display', 10)) }; };
/** ItemStack.isItemEnchantable: the item can be enchanted AND has no list "ench" yet */
const enchantable = (it) => !!(it && it.item.enchantable && !(it.tag && it.tag.hasKey('ench', 9)));
/** ContainerEnchantment.enchantItem as the game does it: needs an offer (levels[id] > 0), lapis, experience; ADDS the table's enchantments to the list "ench" without looking at what is there (ItemStack.addEnchantment);
 *  takes the lapis; then works out the offers again (a call that goes through the hook table, as every call of the game's methods does). `H` is the hook table of the world. */
const makeTableEnchant = (H) => function (selfRaw, player, id) {
  const t = unraw(selfRaw), item = t.stacks[0], lapis = t.stacks[1], cost = id + 1;
  if ((!lapis || lapis.stackSize < cost) && !(player && player.creative)) return false;
  if (!(t.levels[id] > 0 && item && (player.creative || (player.xp >= cost && player.xp >= t.levels[id])))) return false;
  const book = item.item === ITEMS.book; if (book) item.item = ITEMS.enchanted_book;
  const tg = item.getTagCompound() || (() => { const n = new NBT(); item.setTagCompound(n); return n; })(), key = book ? 'StoredEnchantments' : 'ench';
  if (!tg.hasKey(key, 9)) tg.setTag(key, new NList());
  const list = tg.getTagList(key);
  (player.table || TABLE).forEach(([i2, lv]) => { const c = new NBT(); c.setShort('id', i2); c.setShort('lvl', lv); list.appendTag(c); });
  if (!(player && player.creative)) { lapis.stackSize -= cost; if (lapis.stackSize <= 0) t.stacks[1] = null; }
  H[CRAFT](t.getRef());
  return true;
};
/** The game's damage bonus of an enchantment (EnchantmentDamage.calcDamageByCreature): Sharpness 1.25 per level, Smite 2.5 per level against the undead, Bane of Arthropods 2.5 per level against spiders. */
const calcDamage = (id, level, kind) => (id === 16 ? level * 1.25 : id === 17 ? (kind === 'undead' ? level * 2.5 : 0) : id === 18 ? (kind === 'arthropod' ? level * 2.5 : 0) : 0);
class Ench { constructor(id) { this.id = id; } calcDamageByCreature(level, kind) { return calcDamage(this.id, level, kind); } }
Object.assign(Ench.prototype, REF);
/** EnchantmentHelper.getModifierForCreature(stack, kind) as the game does it: the sum over the item's enchantments of calcDamageByCreature(the SHORT level). The arguments are RAW objects, as in the hook table. */
function vanillaBonus(stackArg, kind) {
  const stack = unraw(stackArg); if (!stack || !stack.hasTagCompound()) return 0;
  const l = stack.getTagCompound().getTagList('ench'); let sum = 0;
  for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); sum += calcDamage(c.getShort('id'), c.getShort('lvl'), kind); }
  return sum;
}
const BIGKEY = 'nmee_EnchantmentHelper_getModifierForCreature';

/** a server world: the hook table (with the game's own update in it) and the mock ModAPI */
function server(o) {
  o = o || {}; const chat = [], listeners = {}, H = {}, said = [];
  const ATTR = { raw: o.attrRaw || { $maximumValue: 2048 }, getRef() { return this.raw; } };
  const players = o.players || [{ addChatMessage: c => said.push(c.text) }];
  H[UPDATE] = o.update || vanillaUpdate;
  if (o.noHooks) delete H[UPDATE];
  H[ENCH] = o.enchant === 'table' ? makeTableEnchant(H) : (o.enchant || vanillaEnchant); if (o.noEnch) delete H[ENCH];
  if (!o.noBig) H[o.bigName || BIGKEY] = o.bigHook || vanillaBonus;
  if (!o.noPotion) H[DRINK] = o.drink || vanillaDrink;
  if (!o.noStack) {
    H[CRAFT] = o.craft || function (selfRaw) {
      const t = unraw(selfRaw); t.crafts++;
      if (enchantable(t.stacks[0])) { t.levels = [8, 17, 30]; if (H[DETECT]) H[DETECT](t.getRef()); else t.sent.push(snapshot(t)); } else t.levels = [0, 0, 0];
    };
    if (!o.noSend) H[DETECT] = function (selfRaw) { const t = unraw(selfRaw); t.sent.push(snapshot(t)); };
  }
  Object.keys(o.extraKeys || {}).forEach(k => { H[k] = o.extraKeys[k]; });
  ITEMS.potion.getEffects1 = o.noGE1 ? undefined : (meta) => effJava(meta, o);
  ITEMS.potion.getEffects = o.noGE ? undefined : (meta) => effJava(meta, o);
  const classes = {
    'net.minecraft.nbt.NBTTagCompound': { constructors: [function () { return new NBT().getRef(); }] },
    'net.minecraft.nbt.NBTTagList': o.noList ? { constructors: [function () { throw new Error('no lists today'); }] } : { constructors: [function () { return new NList().getRef(); }] },
    'net.minecraft.nbt.NBTTagString': o.noString ? { constructors: [] } : { constructors: [function (s) { return new NStr(s).getRef(); }] },
    'net.minecraft.potion.PotionHelper': o.noStatic ? { staticMethods: {} } : { staticMethods: { getPotionEffects: { method: (meta, flag) => o.badStatic ? jlist([{ potionID: 99, amplifier: 5, duration: 1, getAmplifier: () => 5, getDuration: () => 1 }]) : effJava(meta, o) } } },
    'net.minecraft.util.ChatComponentText': { constructors: [function (t) { return { text: t }; }] },
    'net.minecraft.entity.SharedMonsterAttributes': o.noAttr ? { staticVariables: {} } : { staticVariables: { attackDamage: ATTR } },
    'net.minecraft.potion.PotionEffect': o.noPotionClass ? { constructors: [] } : { constructors: [function (id, dur) { return new PEffect(id, dur, 0).getRef(); }, function (id, dur, amp) { return new PEffect(id, dur, amp).getRef(); }] },
    'net.minecraft.enchantment.Enchantment': o.noEnchObj ? { staticMethods: {} } : { staticMethods: { getEnchantmentById: { method: (id) => (o.nullEnch ? null : new Ench(id)) } } },
  };
  const items = o.noItems ? {} : Object.assign({}, ITEMS);
  const api = { flavour: 'injector', util: { wrap: x => (x && typeof x.getRef === 'function') ? {} : unraw(x), str: s => s, unstr: s => s }, items: items, hooks: o.noTable ? undefined : { methods: H },
    reflect: { getClassById: id => classes[id] || null }, addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); } };
  if (!o.noServerApi) api.server = { serverConfigManager: { playerEntityList: jlist(players) } };
  return { H, api, chat, said, attr: ATTR, listeners, fire: (n, ev) => (listeners[n] || []).forEach(f => f(ev)) };
}
/** run the server function in a world (fresh guard each time) */
function start(o) { const w = server(o); delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(Object.assign({}, SPEC, (o && o.spec) || {})); const own = globalThis.__brewPlus13; w.state = () => own; return w; }       // each world keeps its OWN state object (the global is replaced by the next world)
const potion = (meta, n) => new Stack(ITEMS.potion, n || 1, meta);
const customPotion = (meta, effects) => { const p = potion(meta); const t = new NBT(), l = new NList(); effects.forEach(([id, a, d]) => { const c = new NBT(); c.setByte('Id', id); c.setByte('Amplifier', a); c.setInteger('Duration', d); l.appendTag(c); }); t.setTag('CustomPotionEffects', l); p.setTagCompound(t); return p; };
const standOf = (slots, ing) => { const s = new Stand(); slots.forEach((p, i) => { s.slots[i] = p; }); s.slots[3] = ing ? new Stack(ITEMS[ing[0]], ing[1], 0) : null; return s; };
const effects = (p) => { const l = p.getTagCompound().getTagList('CustomPotionEffects'), o = []; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o.push([c.getByte('Id'), c.getByte('Amplifier'), c.getInteger('Duration')]); } return o; };
const loreOf = (p) => p.getTagCompound().getCompoundTag('display').getTagList('Lore').a.map(x => x.s);
// Fermented Glowstone as the game holds it: a sugar with a name and the hidden marker tag
const fermented = (n, marker) => { const s = new Stack(ITEMS.sugar, n, 0); const t = new NBT(); if (marker !== false) t.setByte(marker === 'red' ? 'FermentedRedstone' : 'FermentedGlowstone', 1); const d = new NBT(); d.setByte('x', 1); t.setTag('display', d); s.setTagCompound(t); return s; };
const hasCustom = (p) => !!p && p.hasTagCompound() && p.getTagCompound().hasKey('CustomPotionEffects', 9);
/** n game ticks of one stand */
const run = (w, stand, n) => { for (let i = 0; i < n; i++) w.H[UPDATE](stand); };
/** ticks until pred() holds (checked after every tick); fails after max */
const until = (w, stand, pred, max, what) => { for (let i = 1; i <= max; i++) { w.H[UPDATE](stand); if (pred()) return i; } assert.fail('not reached within ' + max + ' ticks: ' + (what || pred.toString())); };
const reply = (w, arg) => { const before = w.chat.length, ev = { command: '/brewcheck' + (arg ? ' ' + arg : ''), sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines: w.chat.slice(before) }; };
const ROUND = M.ROUND_TICKS, SPEC = { maxAmp: M.MAX_AMP, round: M.ROUND_TICKS, durMax: M.DURATION_MAX, shortMax: M.SHORT_MAX, bigLevel: M.BIG_LEVEL, step: M.FERM_STEP };

// ---------------------------------------------------------------- 1. the numerals, and the text that goes into the worker
{
  assert.deepStrictEqual([1, 2, 3, 4, 5, 9, 10, 14, 40, 49, 90, 128, 400, 3999].map(M.roman), ['I', 'II', 'III', 'IV', 'V', 'IX', 'X', 'XIV', 'XL', 'XLIX', 'XC', 'CXXVIII', 'CD', 'MMMCMXCIX']); ['x', 0, -1, 4000, NaN].forEach(v => assert.strictEqual(M.roman(v), String(v)));
  const src = M.serverSource(); assert.ok(!/[\\`]/.test(src) && src.indexOf('//') < 0 && src.indexOf('\u00a7') < 0, 'no backslash, backtick, two slashes or section sign in the text that goes into the worker');
  assert.ok(src.indexOf('$') < 0 && src.indexOf('</') < 0 && src.indexOf('<!--') < 0 && src.indexOf('-->') < 0, 'no dollar sign or markup in the text that goes into the worker: the injector pastes it into a page, and v7/v8 (which worked there) had none');
  assert.ok(/"round":400/.test(src) && /"maxAmp":127/.test(src));
  // it runs on its own, outside everything else in the file (a variable from outside would be a ReferenceError that the function swallows: nothing would be hooked)
  const w = server(); const ctx = vm.createContext({ ModAPI: w.api, console }); vm.runInContext(src, ctx);
  assert.ok(w.H[UPDATE].__brewPlus13, 'the standalone text hooks the game'); assert.strictEqual(vm.runInContext('globalThis.__brewPlus13.state', ctx), 'done');
  // and it works standing alone (the whole flow inside that one world)
  const stand = standOf([potion(8225)], ['glowstone_dust', 1]); run(w, stand, ROUND + 20); assert.ok(hasCustom(stand.slots[0]), 'the standalone text raised a potion');
  console.log('1. the numerals (I ... CXXVIII ... MMMCMXCIX, anything else stays as it is); the worker text has no backslash, backtick, // or section sign and works standing alone: ok');
}
// ---------------------------------------------------------------- 2. hooking: found by the end of the name, wrapped once, the game's own update first, said honestly, retried
{
  let w = start(); assert.deepStrictEqual(w.state().hooked, [UPDATE]); assert.strictEqual(w.state().state, 'done'); assert.ok(w.H[UPDATE].__brewPlus13);
  // the same server function a second time (a second copy of the code): not wrapped twice
  const before = w.H[UPDATE]; delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(SPEC); assert.strictEqual(w.H[UPDATE], before, 'no second wrapper');
  // the game's own update runs FIRST, gets the very same arguments, and its answer is passed on
  const seen = []; w = start({ update: function (stand, extra) { seen.push([stand, extra]); return 42; } }); const stand0 = standOf([potion(8235)], ['glowstone_dust', 2]);
  assert.strictEqual(w.H[UPDATE](stand0, 'x'), 42, 'the game\'s answer'); assert.strictEqual(seen[0][0], stand0); assert.strictEqual(seen[0][1], 'x');
  // order: while the game says "I am brewing" (brewTime > 0, set by its own update) the mod must wait. If the mod looked BEFORE the game's update, it would see 0 and start its own timer.
  const busy = standOf([potion(8235)], ['glowstone_dust', 2]); w = start({ update: function (s) { s.brewTime = 7; } }); run(w, busy, ROUND * 2); assert.strictEqual(busy.slots[3].stackSize, 2, 'nothing was used while the game was brewing'); assert.ok(!hasCustom(busy.slots[0])); assert.strictEqual(w.state().rounds, 0);
  // another package prefix is fine
  w = start({ noHooks: true, extraKeys: { abc_TileEntityBrewingStand_update: vanillaUpdate } }); assert.strictEqual(w.state().state, 'done'); assert.deepStrictEqual(w.state().hooked, ['abc_TileEntityBrewingStand_update']);
  // a similar name is not it
  w = start({ noHooks: true, extraKeys: { nmt_TileEntityBrewingStand_updateX: vanillaUpdate, nmt_TileEntityFurnace_update: vanillaUpdate } }); assert.strictEqual(w.state().state, 'failed'); assert.deepStrictEqual(w.state().hooked, []);
  // not there: said, with the keys that do mention a brewing stand; tried again at the next server start
  const w2 = server({ noHooks: true, extraKeys: { nmt_TileEntityBrewingStand_getField: function () {}, nmt_TileEntityBrewingStand_brewPotions: function () {} } }); delete globalThis.__brewPlus13; global.ModAPI = w2.api; M.brewServerMain(SPEC);
  assert.strictEqual(globalThis.__brewPlus13.state, 'failed'); let r = reply(w2); assert.ok(r.ev.preventDefault); assert.strictEqual(r.lines.length, 4, 'four lines');
  assert.strictEqual(r.lines[0], 'Brewing+ server check: NOT hooked (not found: a hook ending in _TileEntityBrewingStand_update; brewing stand keys: nmt_TileEntityBrewingStand_getField, nmt_TileEntityBrewingStand_brewPotions)');
  w2.H[UPDATE] = vanillaUpdate; w2.fire('serverstart', {}); assert.strictEqual(globalThis.__brewPlus13.state, 'done', 'found on the next start'); assert.ok(w2.H[UPDATE].__brewPlus13);
  // no hook table at all
  const w3 = server({ noTable: true }); delete globalThis.__brewPlus13; global.ModAPI = w3.api; M.brewServerMain(SPEC); assert.ok(/no hook table/.test(globalThis.__brewPlus13.err)); r = reply(w3); assert.ok(/^Brewing\+ server check: NOT hooked \(no hook table; brewing stand keys: none\)/.test(r.lines[0]), r.lines[0]);
  // the short answer (what the mod asks by itself five seconds after you join a world): ONE line, green when ready, red when not
  w = start(); r = reply(w, 'short'); assert.ok(r.ev.preventDefault); assert.deepStrictEqual(r.lines, ['\u00a7aBrewing+ is ready: it watches every brewing stand.'], 'one green line');
  const w4 = server({ noHooks: true }); delete globalThis.__brewPlus13; global.ModAPI = w4.api; M.brewServerMain(SPEC); r = reply(w4, 'short');
  assert.deepStrictEqual(r.lines, ['\u00a7cBrewing+ is NOT ready: not found: a hook ending in _TileEntityBrewingStand_update. Type /brewing and tell Claude what it says.'], 'one red line saying what to do');
  w = start({ noStatic: true, noGE1: true, noGE: true }); const sad = standOf([potion(8235)], ['glowstone_dust', 1]); run(w, sad, 3 * ROUND); r = reply(w, 'short'); assert.strictEqual(r.lines.length, 1);
  assert.ok(/^\u00a7aBrewing\+ is ready: it watches every brewing stand\.\u00a7e \(last problem: reading a potion's effects: no way to read/.test(r.lines[0]), r.lines[0]);
  [['/brewcheck foo'], ['/brewcheck short extra'], ['/brewchecks'], ['/brewcheck  short  x']].forEach(([c]) => { const e = { command: c, sender: { addChatMessage() {} }, preventDefault: false }; w.fire('processcommand', e); assert.strictEqual(e.preventDefault, false, c + ' is not ours'); });
  assert.strictEqual(reply(w).lines.length, 4, 'the full check is still four lines');
  // the reply after real work: four lines with the real numbers
  w = start(); const stand = standOf([potion(8235)], ['glowstone_dust', 1]); run(w, stand, ROUND + 20); r = reply(w);
  assert.strictEqual(r.lines[0], 'Brewing+ server check: hooked nmt_TileEntityBrewingStand_update');
  assert.ok(/^update calls \d+ \(stands seen 1\), rounds 1 \(0 fermented\), potions raised 1, potions at the top in the last scan 0; enchanting table: hooked \(0 enchantings seen, 0 enchantments raised\); big levels: hooked \(0 attacks seen, 0 with a big bonus\); big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits ON; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(r.lines[1]), r.lines[1]);
  assert.strictEqual(r.lines[2], 'effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by item objects');
  assert.ok(/^last scan: bottles 8235:8\/1 \| empty \| empty; last round: slot 0 now level 3; stand with our ingredient: a round is done: slot 0 now level 3; other stand: the ingredient slot is empty$/.test(r.lines[3]), r.lines[3]);
  const ev2 = { command: '/give @p apple', preventDefault: false }; w.fire('processcommand', ev2); assert.strictEqual(ev2.preventDefault, false, 'other commands are left alone'); const ev3 = { command: 'BREWCHECK', sender: { addChatMessage() {} }, preventDefault: false }; w.fire('processcommand', ev3); assert.strictEqual(ev3.preventDefault, true, 'with or without the slash, any case');
  console.log('2. hooking: the update found by the end of its name (not a similar one), wrapped once, the game\'s own update first with the same arguments and its answer passed on, "not found" lists what exists, tried again at the next start, /brewcheck answers in four lines with the real numbers: ok');
}
// ---------------------------------------------------------------- 3. the real situation: leaping I + 3 dust. The game does level II (first dust); the mod does III and IV
{
  const w = start(); const stand = standOf([potion(8203)], ['glowstone_dust', 3]);
  let t = until(w, stand, () => stand.slots[0].meta === 8235, ROUND + 50, 'the game\'s own level II');
  assert.ok(t >= 400 && t <= 402, 'the game itself: level II after one round, ' + t + ' ticks'); assert.strictEqual(stand.slots[3].stackSize, 2); assert.ok(!stand.slots[0].hasTagCompound(), 'the game wrote no custom effects');
  assert.strictEqual(w.state().rounds, 0, 'the mod did nothing yet');
  // the mod's turn: a stand that does nothing is looked at every 10th tick, so the timer starts within 10 ticks
  const bars = []; t = 0; while (!hasCustom(stand.slots[0]) && t < 700) { w.H[UPDATE](stand); t++; if (!hasCustom(stand.slots[0]) && stand.brewTime > 0) bars.push(stand.brewTime); }
  assert.ok(t >= 400 && t <= 412, 'the mod\'s round takes about 400 ticks: ' + t);
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]], 'level III (amplifier 2), the duration the potion had'); assert.strictEqual(stand.slots[0].meta, 8235); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 3']); assert.strictEqual(stand.slots[3].stackSize, 1, 'one dust a round'); assert.ok(stand.dirty > 0);
  assert.ok(bars.length >= 380, 'the arrow showed progress'); for (let i = 1; i < bars.length; i++) if (bars[i] !== 2) assert.strictEqual(bars[i - 1] - bars[i], 1, 'the arrow counts down one tick at a time (it stops at 2: the game finishes a brew by itself at 0)'); assert.ok(bars[0] >= 385 && bars[0] <= 399, 'from about 400: ' + bars[0]); assert.ok(bars[bars.length - 1] <= 5, 'down to the end: ' + bars[bars.length - 1]);
  t = until(w, stand, () => effects(stand.slots[0])[0][1] === 3, 700, 'level IV'); assert.ok(t >= 399 && t <= 402, 'the next round starts at once (no 10-tick wait): ' + t);
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 3, 1800]]); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 4']); assert.strictEqual(stand.slots[3], null, 'all three dust used');
  const snap = JSON.stringify([effects(stand.slots[0]), stand.slots[0].meta]); run(w, stand, 1200); assert.strictEqual(JSON.stringify([effects(stand.slots[0]), stand.slots[0].meta]), snap, 'nothing more happens'); assert.strictEqual(stand.slots[3], null); assert.strictEqual(w.state().rounds, 2); assert.strictEqual(w.state().raised, 2);
  console.log('3. leaping I + 3 dust: the game makes II, the mod makes III (about 400 ticks, one dust, the arrow counts down) and IV, with the duration kept, the lore line, the dust all used and nothing more after that: ok');
}
// ---------------------------------------------------------------- 4. other potions, several bottles, and what must be left alone
{
  const w = start(); let stand;
  // fire resistance has no level II in the game: the game does nothing, the mod starts at once and makes II, then III; the "level II" marker is set so the game never spends a dust on it by itself
  stand = standOf([potion(8195)], ['glowstone_dust', 2]); run(w, stand, 20); assert.strictEqual(stand.slots[0].meta, 8195, 'the game did nothing'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20);
  assert.deepStrictEqual(effects(stand.slots[0]), [[12, 1, 3600]]); assert.strictEqual(stand.slots[0].meta, 8227, 'the game\'s own level II marker (bit 32) is set'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 2']); assert.strictEqual(stand.slots[3].stackSize, 1);
  until(w, stand, () => effects(stand.slots[0])[0][1] === 2, ROUND + 10); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 3']); assert.strictEqual(stand.slots[3], null);
  // the game's own level II marker must stop the game from wasting a dust on its own afterwards: put a dust back and the GAME finds nothing to change
  stand.slots[3] = new Stack(ITEMS.glowstone_dust, 1, 0); assert.strictEqual(canBrewV(stand), false, 'the game finds nothing to change on a raised potion');
  // healing (instant): game II, mod III
  stand = standOf([potion(8197)], ['glowstone_dust', 2]); until(w, stand, () => hasCustom(stand.slots[0]), 2 * ROUND + 40, 'healing raised'); assert.deepStrictEqual(effects(stand.slots[0]), [[6, 2, 1]], 'amplifier 2 (healing III), duration 1');
  // a splash potion stays a splash potion
  stand = standOf([potion(16385)], ['glowstone_dust', 2]); until(w, stand, () => hasCustom(stand.slots[0]), 2 * ROUND + 40, 'splash raised'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 338]]); assert.strictEqual(stand.slots[0].meta, 16417, 'still a splash potion (bit 16384), with the level marker');
  // an extended potion: the game cannot add glowstone to it; the mod raises it and keeps the long time, and does not add the level marker (the game's own rules: not on an extended potion)
  stand = standOf([potion(8257)], ['glowstone_dust', 1]); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 1, 1800]]); assert.strictEqual(stand.slots[0].meta, 8257, 'extended stays extended');
  // three bottles: the game raises what it can, then the mod raises the effect potions TOGETHER with ONE dust; a custom level IV potion goes to V; water becomes the game's thick potion and is not touched by the mod
  stand = standOf([potion(8193), customPotion(8225, [[10, 3, 100]]), potion(0)], ['glowstone_dust', 3]); until(w, stand, () => stand.slots[3].stackSize === 2, ROUND + 20, 'the game\'s round'); assert.strictEqual(stand.slots[0].meta, 8225); assert.strictEqual(stand.slots[2].meta, 32, 'the game made a thick potion of the water bottle');
  until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 2, 450]]); assert.deepStrictEqual(effects(stand.slots[1]), [[10, 4, 100]]); assert.deepStrictEqual(loreOf(stand.slots[1]), ['Level 5']); assert.ok(!stand.slots[2].hasTagCompound(), 'the thick potion is untouched'); assert.strictEqual(stand.slots[3].stackSize, 1, 'one dust for the whole round');
  // water + glowstone: the game's own thick potion, nothing of the mod's; awkward + glowstone: nothing at all (the dust is kept)
  stand = standOf([potion(0)], ['glowstone_dust', 2]); const r0 = w.state().rounds; run(w, stand, 3 * ROUND); assert.strictEqual(stand.slots[0].meta, 32); assert.ok(!stand.slots[0].hasTagCompound()); assert.strictEqual(stand.slots[3].stackSize, 1, 'only the game\'s own round used a dust'); assert.strictEqual(w.state().rounds, r0);
  stand = standOf([potion(16)], ['glowstone_dust', 2]); run(w, stand, 3 * ROUND); assert.strictEqual(stand.slots[0].meta, 16); assert.strictEqual(stand.slots[3].stackSize, 2, 'awkward + glowstone: nothing happens, the dust is kept'); assert.strictEqual(stand.brewTime, 0);
  // other ingredients are the game's: redstone extends (no custom effects, the mod stays out), gunpowder makes a splash potion
  stand = standOf([potion(8193)], ['redstone', 2]); run(w, stand, 3 * ROUND); assert.strictEqual(stand.slots[0].meta, 8257); assert.ok(!stand.slots[0].hasTagCompound()); assert.strictEqual(stand.slots[3].stackSize, 1, 'the second redstone is not used: the game finds nothing to do');
  stand = standOf([potion(8193)], ['gunpowder', 1]); run(w, stand, ROUND + 20); assert.strictEqual(stand.slots[0].meta, 8193 | 16384); assert.ok(!hasCustom(stand.slots[0]));
  // empty stand, bottle without dust, dust without a bottle, an apple
  [standOf([], null), standOf([potion(8225)], null), standOf([], ['glowstone_dust', 3]), standOf([potion(8225)], ['apple', 3]), standOf([new Stack(ITEMS.glass_bottle, 1, 0)], ['glowstone_dust', 3])].forEach((s, i) => { run(w, s, 2 * ROUND); assert.ok(!hasCustom(s.slots[0]), 'case ' + i + ' untouched'); if (s.slots[3]) assert.strictEqual(s.slots[3].stackSize, 3); });
  // the top: level 127 goes to 128, level 128 is the end and the dust is kept
  stand = standOf([customPotion(8225, [[10, 126, 100]])], ['glowstone_dust', 3]); until(w, stand, () => effects(stand.slots[0])[0][1] === 127, ROUND + 20); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 128']); assert.strictEqual(stand.slots[3].stackSize, 2);
  run(w, stand, 3 * ROUND); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 127, 100]], 'level 128 is the top'); assert.strictEqual(stand.slots[3].stackSize, 2, 'the dust that is left is not used'); assert.strictEqual(reply(w).lines[1].match(/at the top in the last scan (\d+)/)[1], '1');
  stand = standOf([customPotion(8225, [[10, 127, 100]]), potion(8226)], ['glowstone_dust', 2]); until(w, stand, () => hasCustom(stand.slots[1]), 2 * ROUND + 40, 'the other bottle'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 127, 100]]); assert.deepStrictEqual(effects(stand.slots[1]), [[1, 2, 1800]], 'a potion at the top does not stop the others');
  // a stack of 64 dust is a stack of 64 rounds
  stand = standOf([potion(8235)], ['glowstone_dust', 64]); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(stand.slots[3].stackSize, 63);
  // a potion whose damage value has no potion type (made with commands: custom effects on an awkward bottle): it is raised, and its damage value is left alone (no level marker where the game has no level)
  stand = standOf([customPotion(16, [[10, 1, 100]])], ['glowstone_dust', 1]); until(w, stand, () => effects(stand.slots[0])[0][1] === 2, ROUND + 20, 'a command-made potion'); assert.strictEqual(stand.slots[0].meta, 16, 'the damage value is untouched');
  console.log('4. other potions: fire resistance (no level II in the game: the mod starts at once), healing, splash, extended, three bottles in one round with one dust, water/awkward/redstone/gunpowder/apple left alone, the top at 128 keeps the dust, 64 dust = 64 rounds: ok');
}
// ---------------------------------------------------------------- 5. changes while the timer runs
{
  const w = start(); let stand;
  // swap the potion: the timer starts over
  stand = standOf([potion(8235)], ['glowstone_dust', 2]); run(w, stand, 250); stand.slots[0] = potion(8226); run(w, stand, 250); assert.ok(!hasCustom(stand.slots[0]), 'the timer started over when the bottle changed'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND, 'raised after a full new round');
  // take the dust away: nothing is used, nothing happens, no leftover arrow; put it back: a fresh round
  stand = standOf([potion(8235)], ['glowstone_dust', 2]); run(w, stand, 200); assert.ok(stand.brewTime > 0, 'the arrow is showing'); const dust = stand.slots[3]; stand.slots[3] = null; run(w, stand, 2); assert.strictEqual(stand.brewTime, 0, 'the game reset the arrow by itself'); run(w, stand, 900); assert.ok(!hasCustom(stand.slots[0])); stand.slots[3] = dust;
  const t = until(w, stand, () => hasCustom(stand.slots[0]), 2 * ROUND + 40, 'a fresh round'); assert.ok(t >= 399, 'a fresh round after the dust came back: ' + t); assert.strictEqual(stand.slots[3].stackSize, 1);
  // a potion the game CAN raise is put in while the mod is waiting: the game brews it (its own timer), the mod waits, and nobody wastes a dust
  stand = standOf([potion(8235)], ['glowstone_dust', 3]); run(w, stand, 150); stand.slots[1] = potion(8203); run(w, stand, 5); assert.ok(stand.brewTime > 300, 'the game took over'); until(w, stand, () => stand.slots[1].meta === 8235, 400, 'the game\'s own level II'); assert.ok(!hasCustom(stand.slots[0]) && !hasCustom(stand.slots[1]));
  assert.strictEqual(stand.slots[3].stackSize, 2, 'one dust, used by the game'); until(w, stand, () => hasCustom(stand.slots[0]) && hasCustom(stand.slots[1]), 2 * ROUND + 40, 'then both are raised together'); assert.strictEqual(stand.slots[3].stackSize, 1); assert.deepStrictEqual(effects(stand.slots[1]), [[8, 2, 1800]]);
  // two stands at once do not disturb each other
  const a = standOf([potion(8235)], ['glowstone_dust', 1]), b = standOf([potion(8226)], ['glowstone_dust', 2]); for (let i = 0; i < 3 * ROUND; i++) { w.H[UPDATE](a); w.H[UPDATE](b); } assert.deepStrictEqual(effects(a.slots[0]), [[8, 2, 1800]]); assert.strictEqual(a.slots[3], null); assert.deepStrictEqual(effects(b.slots[0]), [[1, 3, 1800]]); assert.strictEqual(b.slots[3], null);
  // a stand that does nothing costs almost nothing: the slots are looked at every 10th tick only
  stand = standOf([], null); let looks = 0; const orig = stand.getStackInSlot.bind(stand); stand.getStackInSlot = (i) => { looks++; return orig(i); }; run(w, stand, 1000); assert.ok(looks <= 105, 'an idle stand was looked at ' + looks + ' times in 1000 ticks');
  console.log('5. changes while the timer runs: a swapped bottle restarts it, a removed dust cancels it (nothing used, no stuck arrow), a potion the game can raise is left to the game (no dust wasted), two stands are independent, an idle stand is looked at every 10th tick only: ok');
}
// ---------------------------------------------------------------- 6. when something goes wrong the items are left alone, and the report says where
{
  const brew = (meta, ing) => standOf([potion(meta)], ing || ['glowstone_dust', 2]);
  // PotionHelper missing: the next way of reading is used
  let w = start({ noStatic: true }), stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]]); assert.strictEqual(w.state().route, 'ItemPotion.getEffects1(meta)'); assert.strictEqual(reply(w).lines[2], 'effects read via ItemPotion.getEffects1(meta); items recognised by item objects');
  // PotionHelper gives nonsense: the self-test rejects it, the next way is used
  w = start({ badStatic: true }); stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]]); assert.strictEqual(w.state().route, 'ItemPotion.getEffects1(meta)', 'a wrong answer is not trusted');
  // the third way
  w = start({ noStatic: true, noGE1: true }); stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(w.state().route, 'ItemPotion.getEffects(meta)');
  // no way at all: normal potions are left alone (dust kept), custom potions still work, and the report says why
  w = start({ noStatic: true, noGE1: true, noGE: true }); stand = brew(8235); run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0]), 'untouched'); assert.strictEqual(stand.slots[3].stackSize, 2, 'no dust used');
  assert.ok(/^reading a potion's effects: no way to read a potion's effects \(PotionHelper\.getPotionEffects\(meta, 0\): not a static method here/.test(w.state().err), w.state().err);
  let r = reply(w); assert.strictEqual(r.lines[2], "effects read via NOTHING YET (PotionHelper.getPotionEffects(meta, 0): not a static method here | ItemPotion.getEffects1(meta): getEffects1 is missing | ItemPotion.getEffects(meta): getEffects is missing); items recognised by item objects", 'the report lists every way that was tried');
  assert.ok(/last problem: reading a potion's effects: no way/.test(r.lines[3]), r.lines.join(' / '));
  const cust = standOf([customPotion(8235, [[8, 4, 100]])], ['glowstone_dust', 1]); until(w, cust, () => effects(cust.slots[0])[0][1] === 5, ROUND + 20); assert.deepStrictEqual(loreOf(cust.slots[0]), ['Level 6']);
  // the failure is not repeated every tick
  let calls = 0; w = start({ noStatic: true, noGE1: true, noGE: true }); stand = brew(8235); const gs = stand.getStackInSlot.bind(stand); stand.getStackInSlot = (i) => { calls++; return gs(i); }; run(w, stand, 1000); assert.ok(calls < 120, 'a failing stand was looked at ' + calls + ' times in 1000 ticks (it backs off for 40 ticks after a failure)');
  // items cannot be compared as objects: the unlocalized names are used
  w = start({ noItems: true }); stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(w.state().itemRoute, 'unlocalized names'); assert.strictEqual(reply(w).lines[2], 'effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names');
  stand = standOf([new Stack(ITEMS.apple, 1, 0)], ['glowstone_dust', 2]); run(w, stand, 2 * ROUND); assert.ok(!hasCustom(stand.slots[0]), 'an apple is not a potion, also by name');
  // nothing can tell what the stack is: said, nothing happens
  w = start({ noItems: true }); stand = brew(8235); stand.slots[3].getUnlocalizedName = () => ''; run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0])); assert.ok(/cannot tell whether a stack is glowstone_dust/.test(w.state().err), w.state().err);
  // the tooltip line cannot be made: the potion is still raised, and it is said
  w = start({ noString: true }); stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]]); assert.ok(w.state().loreErr, 'said: ' + w.state().loreErr); assert.ok(/tooltip line: /.test(reply(w).lines[3]));
  // the potion cannot be written: nothing is changed and NO DUST IS USED
  w = start({ noList: true }); stand = brew(8235); run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0])); assert.strictEqual(stand.slots[3].stackSize, 2, 'no dust is used when the potion could not be raised'); assert.ok(/^raising a potion: no lists today/.test(w.state().err), w.state().err);
  // no progress arrow (setField missing): the round still happens, and it is said
  w = start(); stand = brew(8235); stand.setField = undefined; until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.ok(w.state().noField); assert.ok(/progress arrow: /.test(reply(w).lines[3]));
  // getField missing: the mod cannot tell whether the game is brewing, so it does nothing at all
  w = start(); stand = brew(8235); stand.getField = undefined; run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0])); assert.strictEqual(stand.slots[3].stackSize, 2); assert.ok(/^reading the brewing time: getField is missing/.test(w.state().err), w.state().err);
  // a thrown error inside the game's update is the game's own business: the mod does not swallow it
  w = start({ update: function () { throw new Error('game problem'); } }); assert.throws(() => w.H[UPDATE](standOf([], null)), /game problem/);
  console.log('6. trouble: PotionHelper missing or wrong (the self-test picks the next way), no way at all (potions untouched, no dust used, the report says why), names instead of item objects, an unwritable potion (no dust used), no progress arrow, no getField, a failure is not repeated every tick: ok');
}
// ---------------------------------------------------------------- 6b. the shapes the REAL game has (measured by a helper in the real game): no getPotionID, no ItemPotion.getEffects, items only by name, a stack that may lack getMetadata
{
  const brew = (meta, n) => standOf([potion(meta)], ['glowstone_dust', n || 2]);
  // the effect objects of the real game: fields, and no getPotionID at all
  const fx = effJava(8235).get(0); assert.strictEqual(fx.getPotionID, undefined); assert.strictEqual(fx.potionID, 8); assert.strictEqual(fx.amplifier, 1); assert.strictEqual(fx.duration, 1800);
  // exactly what the real game showed: PotionHelper works, no ItemPotion.getEffects / getEffects1, the items are recognised by their unlocalized names
  let w = start({ noGE1: true, noGE: true, noItems: true }), stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20);
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]], 'level III from the real game\'s shapes'); assert.strictEqual(w.state().route, 'PotionHelper.getPotionEffects(meta, 0)'); assert.strictEqual(w.state().itemRoute, 'unlocalized names');
  assert.strictEqual(reply(w).lines[2], 'effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names');
  // the whole story in the real shapes: leaping I + 3 dust -> the game's II, then the mod's III and IV
  stand = brew(8203, 3); until(w, stand, () => stand.slots[0].meta === 8235, ROUND + 50, 'the game\'s own level II'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); until(w, stand, () => effects(stand.slots[0])[0][1] === 3, ROUND + 20);
  assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 4']); assert.strictEqual(stand.slots[3], null);
  // the other shape (methods only, as in the base game's source) still works
  w = start({ oldEffects: true }); stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]]);
  // a mixed shape: an id only as a field, the level only as a method
  w = start({}); w.api.reflect.getClassById('net.minecraft.potion.PotionHelper').staticMethods.getPotionEffects.method = (meta) => { const l = effList(meta); return l ? jlist(l.map(x => ({ potionID: x[0], getAmplifier: () => x[1], duration: x[2] }))) : null; };
  stand = brew(8235); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]], 'each number is read the way that works');
  // an effect object that gives nothing: said, nothing happens, no dust is used
  w = start({ noGE1: true, noGE: true }); w.api.reflect.getClassById('net.minecraft.potion.PotionHelper').staticMethods.getPotionEffects.method = (meta) => jlist([{}]); stand = brew(8235); run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0])); assert.strictEqual(stand.slots[3].stackSize, 2);
  assert.ok(/^reading a potion's effects: no way to read a potion's effects \(PotionHelper\.getPotionEffects\(meta, 0\): cannot read a potion effe/.test(w.state().err), w.state().err); assert.ok(/PotionHelper\.getPotionEffects\(meta, 0\): cannot read a potion effect's id/.test(reply(w).lines[2]), 'the report has the whole reason: ' + reply(w).lines[2]);
  // the damage value: getMetadata missing -> getItemDamage; both missing -> the field; none -> said, untouched
  w = start({}); stand = brew(8235); stand.slots[0].getMetadata = undefined; until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]], 'by getItemDamage');
  w = start({}); stand = brew(8235); const sk = stand.slots[0]; sk.getMetadata = undefined; sk.getItemDamage = undefined; Object.defineProperty(sk, 'itemDamage', { get() { return this.meta; } }); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 2, 1800]], 'by the field');
  w = start({}); stand = brew(8235); stand.slots[0].getMetadata = undefined; stand.slots[0].getItemDamage = undefined; run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0])); assert.strictEqual(stand.slots[3].stackSize, 2); assert.ok(/cannot read a potion's damage value/.test(w.state().err), w.state().err);
  console.log('6b. the real game\'s shapes: effects without getPotionID (fields only), no ItemPotion.getEffects, items by name: the whole story (the game\'s II, the mod\'s III and IV) works; the methods-only shape, a mixed shape, an unreadable effect (nothing used, said), the damage value by getMetadata / getItemDamage / the field / none: ok');
}
/** a world where one Fermented Glowstone is enough for the top (/brewstep max): the rule of v5 to v8 */
const startMax = (o2) => start(Object.assign({ spec: { step: 127 } }, o2));
// ---------------------------------------------------------------- 6c. Fermented Glowstone: a sugar with the hidden marker as the ingredient sets every effect to the top, in one round
{
  const withFerm = (slots, n) => { const st = standOf(slots, null); st.slots[3] = fermented(n); return st; };
  let w = startMax(), stand = withFerm([potion(8203)], 2);
  run(w, stand, 30); assert.strictEqual(stand.slots[0].meta, 8203, 'the game does nothing with sugar on a potion that has an effect'); assert.strictEqual(stand.brewTime > 0 && stand.brewTime < 400, true, 'the arrow shows the mod\'s timer'); assert.ok(stand.slots[3].stackSize === 2);
  until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20, 'the fermented round');
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 127, 3600]], 'straight to the top (amplifier 127 = level 128), the duration kept'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 128']); assert.strictEqual(stand.slots[0].meta, 8235, 'the level marker is set so the game never uses a dust on it');
  assert.strictEqual(stand.slots[3].stackSize, 1, 'ONE fermented glowstone used'); assert.strictEqual(w.state().fermented, 1);
  // at the top: nothing more, the second one is kept
  run(w, stand, 3 * ROUND); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 127, 3600]]); assert.strictEqual(stand.slots[3].stackSize, 1, 'a potion at the top does not use up another');
  // every effect, every bottle, one round, one fermented glowstone; a level II custom potion and a splash potion included
  stand = withFerm([potion(8193), customPotion(8225, [[10, 3, 100]]), potion(16385)], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'all three in one round');
  [0, 1, 2].forEach(i => { assert.strictEqual(effects(stand.slots[i])[0][1], 127, 'bottle ' + i + ' at the top'); assert.deepStrictEqual(loreOf(stand.slots[i]), ['Level 128']); });
  assert.strictEqual(stand.slots[2].meta, 16385 + 32, 'a splash potion stays a splash potion'); assert.strictEqual(effects(stand.slots[0])[0][2], 900, 'durations kept'); assert.strictEqual(effects(stand.slots[2])[0][2], 675);
  // the numerals reach 128 (CXXVIII) through the client's hook; the instant effects stop at level 29 (28): above that the game's own arithmetic gives 0
  stand = withFerm([potion(8197), potion(8204)], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'healing and harming');
  assert.deepStrictEqual(effects(stand.slots[0]), [[6, 28, 1]], 'instant health stops at amplifier 28 (level 29)'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 29']); assert.deepStrictEqual(effects(stand.slots[1]), [[7, 28, 1]], 'instant damage too');
  stand = withFerm([customPotion(8229, [[6, 3, 1]]), customPotion(8225, [[10, 3, 100]])], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'custom potions'); assert.deepStrictEqual(effects(stand.slots[0]), [[6, 28, 1]], 'a custom instant potion also stops at 28'); assert.strictEqual(effects(stand.slots[1])[0][1], 127, 'a custom regeneration potion goes to 127');
  assert.ok((4 << 28) > 0 && (6 << 28) > 0 && (4 << 29) < 0 || (6 << 29) < 0, 'the arithmetic the cap protects against: 4 << 29 or 6 << 29 overflows, 4 << 28 and 6 << 28 do not');
  // plain glowstone also stops the instant potions at 29 (it would otherwise walk them into the overflow one level at a time)
  stand = standOf([customPotion(8229, [[6, 27, 1]])], ['glowstone_dust', 3]); until(w, stand, () => effects(stand.slots[0])[0][1] === 28, ROUND + 20, 'glowstone to 28'); run(w, stand, 3 * ROUND); assert.strictEqual(effects(stand.slots[0])[0][1], 28, 'the cap holds for plain glowstone too'); assert.strictEqual(stand.slots[3].stackSize, 2, 'the dust that is left is kept');
  // what is NOT Fermented Glowstone: plain sugar, sugar with other NBT, the marker on something else, an empty tag
  [fermented(2, false), new Stack(ITEMS.sugar, 2, 0)].forEach((ing, i) => { const sd = standOf([potion(8235)], null); sd.slots[3] = ing; run(w, sd, 3 * ROUND); assert.ok(!hasCustom(sd.slots[0]), 'case ' + i + ': not fermented, nothing happens'); assert.strictEqual(sd.slots[3].stackSize, 2); });
  const markedDust = new Stack(ITEMS.redstone, 2, 0); const mt = new NBT(); mt.setByte('FermentedGlowstone', 1); markedDust.setTagCompound(mt); stand = standOf([potion(8235)], null); stand.slots[3] = markedDust; run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0]), 'the marker on a redstone is not Fermented Glowstone');
  // sugar on a potion that has an effect really is left alone by the game (the whole idea): a fresh level I potion keeps its level until the mod does its round
  stand = withFerm([potion(8203)], 1); run(w, stand, 100); assert.strictEqual(stand.slots[0].meta, 8203); assert.strictEqual(stand.brewTime === 0 || stand.brewTime > 0, true);
  // swapping the glowstone for fermented glowstone while the timer runs restarts the timer (a different ingredient is a different round)
  stand = standOf([potion(8235)], ['glowstone_dust', 2]); run(w, stand, 250); stand.slots[3] = fermented(1); run(w, stand, 250); assert.ok(!hasCustom(stand.slots[0]), 'restarted'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND, 'a full fermented round'); assert.strictEqual(effects(stand.slots[0])[0][1], 127, 'and it is the fermented kind');
  // an awkward potion in the stand: the game turns it into swiftness with the sugar (that is the game's own rule, and why the header says to keep awkward potions out)
  stand = withFerm([potion(16)], 1); run(w, stand, ROUND + 20); assert.strictEqual(stand.slots[0].meta, 8194, 'the game\'s own swiftness'); assert.strictEqual(stand.slots[3], null, 'and the sugar is used up by the game');
  // /brewcheck says how many rounds were fermented
  w = startMax(); stand = withFerm([potion(8203)], 1); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); let r = reply(w); assert.ok(/rounds 1 \(1 fermented\), potions raised 1/.test(r.lines[1]), r.lines[1]); assert.ok(/last round: slot 0 now level 128 \(fermented glowstone: 1 used, \+127\); stand with our ingredient: /.test(r.lines[3]), r.lines[3]);
  console.log('6c. Fermented Glowstone (sugar with the hidden marker): one round sets every effect of every bottle to the top (level 128; instant health and damage level 29, where the game\'s arithmetic would give 0), duration and splash kept, one used per round, the game leaves it alone, plain sugar / a foreign tag / the marker on another item do nothing, swapping the ingredient restarts the timer, counted in /brewcheck: ok');
}
// ---------------------------------------------------------------- 6d. Fermented Redstone (a sugar with the hidden tag FermentedRedstone): every effect for the longest time, the level untouched
{
  const withRed = (slots, n) => { const st = standOf(slots, null); st.slots[3] = fermented(n, 'red'); return st; };
  const MAXD = M.DURATION_MAX; assert.strictEqual(MAXD, 2147483647, 'the biggest whole number the game can count');
  let w = startMax(), stand = withRed([potion(8203)], 2);
  run(w, stand, 30); assert.strictEqual(stand.slots[0].meta, 8203, 'the game does nothing with sugar'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20, 'the redstone round');
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 0, MAXD]], 'the duration is the longest, the level (amplifier 0) is untouched'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 1']); assert.strictEqual(stand.slots[0].meta, 8235, 'the level marker keeps the game from spending a glowstone on it by itself');
  assert.strictEqual(stand.slots[3].stackSize, 1, 'one used'); assert.strictEqual(w.state().fermented, 1);
  run(w, stand, 3 * ROUND); assert.deepStrictEqual(effects(stand.slots[0]), [[8, 0, MAXD]], 'at the longest time nothing more happens'); assert.strictEqual(stand.slots[3].stackSize, 1, 'and the second is kept');
  // both fermented kinds together make a level 128 potion that lasts the longest the game can count, in either order
  stand = withRed([potion(8193)], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'duration first'); stand.slots[3] = fermented(1); until(w, stand, () => effects(stand.slots[0])[0][1] === 127, ROUND + 20, 'then the level');
  assert.deepStrictEqual(effects(stand.slots[0]), [[10, 127, MAXD]], 'level 128 for the longest the game can count'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 128']);
  stand = standOf([potion(8193)], null); stand.slots[3] = fermented(1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'level first'); stand.slots[3] = fermented(1, 'red'); until(w, stand, () => effects(stand.slots[0])[0][2] === MAXD, ROUND + 20, 'then the duration'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 127, MAXD]]);
  // instant effects keep their duration of 1 (a long one would heal or hurt on every tick); the other potion in the stand is changed; a stand with only instants does nothing and keeps the ingredient
  stand = withRed([potion(8197), potion(8203)], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'one round for the stand'); assert.ok(!hasCustom(stand.slots[0]), 'instant health untouched'); assert.deepStrictEqual(effects(stand.slots[1]), [[8, 0, MAXD]]);
  stand = withRed([potion(8197), customPotion(8229, [[7, 2, 1]])], 2); run(w, stand, 3 * ROUND); assert.strictEqual(stand.slots[3].stackSize, 2, 'only instants: nothing to lengthen, nothing used'); assert.strictEqual(effects(stand.slots[1])[0][2], 1);
  // every effect of a potion with two effects; a splash potion stays splash; a duration already longer is never shortened; extended stays extended
  stand = withRed([customPotion(8225, [[10, 3, 100], [1, 0, 600]]), potion(16385), customPotion(8225, [[10, 0, MAXD]]), potion(8257)], 1); stand.slots[3] = fermented(1, 'red'); stand.slots.length = 4; stand.slots[2] = potion(8257);
  until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'three bottles'); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 3, MAXD], [1, 0, MAXD]], 'both effects'); assert.deepStrictEqual(effects(stand.slots[1]), [[10, 0, MAXD]]); assert.strictEqual(stand.slots[1].meta, 16385 + 32); assert.deepStrictEqual(effects(stand.slots[2]), [[10, 0, MAXD]], 'an extended potion is lengthened too, and stays extended'); assert.strictEqual(stand.slots[2].meta, 8257);
  // ONE potion with an instant effect and a lasting one (a command-made potion): the lasting one is lengthened, the instant one keeps its 1; and a duration longer than the longest in the same potion is kept
  stand = withRed([customPotion(8225, [[6, 2, 1], [8, 0, 3600]]), customPotion(8225, [[10, 0, MAXD], [1, 0, 600]])], 1); until(w, stand, () => stand.slots[3] === null, ROUND + 20, 'mixed potions');
  assert.deepStrictEqual(effects(stand.slots[0]), [[6, 2, 1], [8, 0, MAXD]], 'the instant effect keeps its duration of 1, the lasting one is lengthened'); assert.deepStrictEqual(effects(stand.slots[1]), [[10, 0, MAXD], [1, 0, MAXD]], 'the one that was longer than the longest is not shortened, the shorter one is lengthened');
  stand = withRed([customPotion(8225, [[10, 0, MAXD]])], 1); run(w, stand, 3 * ROUND); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 0, MAXD]], 'a longer duration is never made shorter'); assert.strictEqual(stand.slots[3].stackSize, 1);
  // not Fermented Redstone: sugar with the glowstone tag does the glowstone job, sugar with neither does nothing
  stand = standOf([potion(8235)], null); stand.slots[3] = fermented(1, false); run(w, stand, 3 * ROUND); assert.ok(!hasCustom(stand.slots[0]), 'no tag: nothing');
  // swapping the kind of ingredient while the timer runs restarts it
  stand = standOf([potion(8235)], ['glowstone_dust', 2]); run(w, stand, 250); stand.slots[3] = fermented(1, 'red'); run(w, stand, 250); assert.ok(!hasCustom(stand.slots[0]), 'restarted'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND, 'a full redstone round'); assert.strictEqual(effects(stand.slots[0])[0][2], MAXD);
  // the report counts it
  w = startMax(); stand = withRed([potion(8203)], 1); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); const r = reply(w); assert.ok(/rounds 1 \(1 fermented\), potions raised 1/.test(r.lines[1]), r.lines[1]); assert.ok(/last round: slot 0 now level 1 \(fermented redstone: longest duration\); stand with our ingredient: /.test(r.lines[3]), r.lines[3]);
  console.log('6d. Fermented Redstone: every effect for the longest the game can count, the level untouched, with Fermented Glowstone level 128 for the longest the game can count in either order, instants keep their 1, a longer duration is never shortened, splash/extended kept, nothing to do = nothing used, other kinds do other things, swapping restarts, counted: ok');
}
// ---------------------------------------------------------------- 6i. Fermented Glowstone STACKS: each piece adds 16 levels, a whole stack is used in one round (only as many as are needed)
{
  const withFerm = (slots, n) => { const st = standOf(slots, null); st.slots[3] = fermented(n); return st; };
  const amp = (p, i) => effects(p)[i || 0][1];
  const cmd = (w, text) => { const before = w.chat.length, ev = { command: text, sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines: w.chat.slice(before) }; };
  assert.strictEqual(M.FERM_STEP, 16);
  let w = start(), stand;
  assert.strictEqual(w.state().step, 16, 'a new world starts with 16');
  // one piece: +16 levels (level 17), the only piece is used
  stand = withFerm([potion(8203)], 1); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20, 'one piece');
  assert.deepStrictEqual(effects(stand.slots[0]), [[8, 16, 3600]]); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 17']); assert.strictEqual(stand.slots[3], null, 'the only piece is used'); assert.strictEqual(stand.slots[0].meta, 8235, 'the level marker is set');
  // it STACKS: the same potion again, another piece: 16 + 16 = 32 (level 33), and again: 48
  stand.slots[3] = fermented(1); until(w, stand, () => amp(stand.slots[0]) === 32, ROUND + 20, 'a second round'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 33']); assert.strictEqual(stand.slots[3], null);
  stand.slots[3] = fermented(1); until(w, stand, () => amp(stand.slots[0]) === 48, ROUND + 20, 'a third round'); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 49']);
  // a stack of pieces in the slot: ALL of them go in ONE round (3 pieces: +48)
  stand = withFerm([potion(8203)], 3); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 48); assert.strictEqual(stand.slots[3], null, 'a stack of 3 used in one round'); assert.strictEqual(w.state().fermPieces, 1 + 1 + 1 + 3);
  // 8 pieces take a level I potion to the top; with 9 the ninth is not needed and stays
  stand = withFerm([potion(8203)], 9); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 127); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 128']); assert.strictEqual(stand.slots[3].stackSize, 1, 'only 8 of 9 were needed');
  run(w, stand, 3 * ROUND); assert.strictEqual(stand.slots[3].stackSize, 1, 'a potion at the top uses nothing more');
  // 7 pieces are not enough for the top: 7 x 16 = 112
  stand = withFerm([potion(8203)], 7); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 112); assert.strictEqual(stand.slots[3], null);
  // a potion at level 100 (amplifier 99) needs only 2 pieces of the 5: the rest stay
  stand = withFerm([customPotion(8225, [[10, 99, 600]])], 5); until(w, stand, () => amp(stand.slots[0]) === 127, ROUND + 20); assert.strictEqual(stand.slots[3].stackSize, 3, 'ceil(28 / 16) = 2 used');
  // bottles at different levels share the round: the one that needs most decides how many pieces are used, the others are capped at the top
  stand = withFerm([potion(8203), customPotion(8225, [[10, 100, 600]])], 3); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 48); assert.strictEqual(amp(stand.slots[1]), 127, '100 + 48 stops at the top'); assert.strictEqual(stand.slots[3], null);
  // the bottle that needs the most can be the LAST one: the order does not matter
  stand = withFerm([customPotion(8225, [[10, 100, 600]]), potion(8203)], 3); until(w, stand, () => hasCustom(stand.slots[1]), ROUND + 20); assert.strictEqual(amp(stand.slots[1]), 48, 'the second bottle decides: 3 pieces used'); assert.strictEqual(amp(stand.slots[0]), 127); assert.strictEqual(stand.slots[3], null);
  stand = withFerm([customPotion(8225, [[10, 99, 600]]), customPotion(8225, [[10, 100, 600]])], 5); until(w, stand, () => amp(stand.slots[0]) === 127 && amp(stand.slots[1]) === 127, ROUND + 20); assert.strictEqual(stand.slots[3].stackSize, 3, 'both need 2 at the most');
  // every effect of a potion with two effects rises by the same levels; a splash potion stays a splash potion; the duration is kept
  stand = withFerm([customPotion(8225, [[10, 3, 100], [1, 0, 600]]), potion(16385)], 1); until(w, stand, () => hasCustom(stand.slots[0]) && hasCustom(stand.slots[1]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[10, 19, 100], [1, 16, 600]]); assert.strictEqual(stand.slots[1].meta, 16385 + 32); assert.strictEqual(amp(stand.slots[1]), 16); assert.strictEqual(effects(stand.slots[1])[0][2], 675);
  // instant health and damage stop at level 29 (amplifier 28): 2 pieces are enough for them (ceil(28 / 16))
  stand = withFerm([potion(8197), potion(8204)], 5); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.deepStrictEqual(effects(stand.slots[0]), [[6, 28, 1]]); assert.deepStrictEqual(effects(stand.slots[1]), [[7, 28, 1]]); assert.deepStrictEqual(loreOf(stand.slots[0]), ['Level 29']); assert.strictEqual(stand.slots[3].stackSize, 3, 'only 2 used');
  stand = withFerm([potion(8197)], 1); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 16, 'one piece: level 17 healing');
  // the other ingredients are as before: dust adds ONE level and uses one, Fermented Redstone only changes the time
  stand = standOf([potion(8235)], ['glowstone_dust', 3]); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 2, 'level II (the game\'s) + one level'); assert.strictEqual(stand.slots[3].stackSize, 2, 'one dust used');
  stand = standOf([potion(8203)], null); stand.slots[3] = fermented(2, 'red'); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 0, 'redstone leaves the level'); assert.strictEqual(stand.slots[3].stackSize, 1);
  // the number is read when the round ENDS: more pieces put in during the round count, and a changed /brewstep counts
  stand = withFerm([potion(8203)], 1); run(w, stand, 250); stand.slots[3].stackSize = 4; until(w, stand, () => hasCustom(stand.slots[0]), ROUND, 'the round'); assert.strictEqual(amp(stand.slots[0]), 64, 'the 4 pieces that were there at the end');
  // /brewstep: what it is, a number, max, default; anything wrong is said and changes nothing
  let r = cmd(w, '/brewstep'); assert.strictEqual(r.ev.preventDefault, true); assert.strictEqual(r.lines.length, 1); assert.ok(/^\u00a7aEach Fermented Glowstone adds 16 levels to a potion \(a potion's level stops at 128\)\. Put a whole stack in the brewing stand: one round uses as many as the potion needs\. \/brewstep with a number from 1 to 127 changes it, \/brewstep max makes one piece take any potion to level 128, \/brewstep default sets 16\.$/.test(r.lines[0]), r.lines[0]); assert.strictEqual(w.state().step, 16);
  r = cmd(w, '/brewstep 8'); assert.strictEqual(w.state().step, 8); assert.ok(/^\u00a7aEach Fermented Glowstone adds 8 levels/.test(r.lines[0]), r.lines[0]); assert.strictEqual(r.ev.preventDefault, true);
  stand = withFerm([potion(8203)], 1); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 8, 'one piece adds 8 now'); stand = withFerm([potion(8203)], 20); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 127); assert.strictEqual(stand.slots[3].stackSize, 4, 'ceil(127 / 8) = 16 used');
  r = cmd(w, '/brewstep max'); assert.strictEqual(w.state().step, 127); stand = withFerm([potion(8203)], 2); until(w, stand, () => hasCustom(stand.slots[0]), ROUND + 20); assert.strictEqual(amp(stand.slots[0]), 127, 'max: one piece is enough'); assert.strictEqual(stand.slots[3].stackSize, 1);
  r = cmd(w, '/brewstep default'); assert.strictEqual(w.state().step, 16); assert.ok(/adds 16 levels/.test(r.lines[0]));
  cmd(w, '/BREWSTEP 5'); assert.strictEqual(w.state().step, 5, 'upper case'); cmd(w, 'brewstep 127'); assert.strictEqual(w.state().step, 127, 'without the slash too'); cmd(w, '/brewstep 1'); assert.strictEqual(w.state().step, 1, 'the smallest');
  ['0', '128', '-5', '3.5', 'abc', '1e2', '+9', '08x'].forEach(a => { const keep = w.state().step; const x = cmd(w, '/brewstep ' + a); assert.strictEqual(x.ev.preventDefault, true, a); assert.strictEqual(x.lines.length, 1); assert.ok(/^\u00a7cUse \/brewstep followed by a number from 1 to 127, or max, or default\. Now each Fermented Glowstone adds \d+ levels\.$/.test(x.lines[0]), x.lines[0]); assert.strictEqual(w.state().step, keep, a + ' changes nothing'); });
  assert.strictEqual(cmd(w, '/brewstep 5 6').ev.preventDefault, false, 'too many words: not ours'); assert.strictEqual(cmd(w, '/brewstepx').ev.preventDefault, false);
  // the report says the step and how many pieces were used
  cmd(w, '/brewstep 16'); assert.ok(/; big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(\d+ used\); limits ON; stacking ON/.test(reply(w).lines[1]), reply(w).lines[1]); cmd(w, '/brewstep 9'); assert.ok(/; Fermented Glowstone \+9 each \(\d+ used\); limits ON/.test(reply(w).lines[1]), 'the report shows the step in use: ' + reply(w).lines[1]); cmd(w, '/brewstep default');
  // a new world starts with 16 again; the numbers in the file are what the spec says
  assert.strictEqual(start().state().step, 16); assert.strictEqual(start({ spec: { step: 4 } }).state().step, 4, 'the step comes from the spec');
  // at the top nothing is used and nothing changes; effects that cannot be read are left alone (a piece is still the one the round uses)
  stand = withFerm([potion(8203)], 2); w.H[UPDATE](stand); const wl = start({ noGE1: true, noGE: true, noStatic: true }); const dd = withFerm([potion(8203)], 4); run(wl, dd, 3 * ROUND); assert.ok(!hasCustom(dd.slots[0]), 'unreadable effects: nothing happens');
  console.log('6i. Fermented Glowstone stacks: +16 levels per piece (level 17, 33, 49 ... one round after another), a whole stack goes in one round and only as many as the bottle that needs most needs (8 reach 128, the 9th stays; 2 of 5 for a level 100 potion), bottles share a round, two effects rise together, splash kept, instants stop at 29, dust and redstone as before, read when the round ends, /brewstep n / max / default / upper case / bad values / too many words, a new world starts at 16, reported: ok');
}
// ---------------------------------------------------------------- 6j. what the mod says about a stand: the REASON it does not start a round, in /brewcheck line 4 (so a report from a real game names the cause)
{
  const line4 = (w) => reply(w).lines[3];
  const sugarWith = (setup, n) => { const sg = new Stack(ITEMS.sugar, n || 2, 0); if (setup) { const t = new NBT(); setup(t); sg.setTagCompound(t); } return sg; };
  const onStand = (w, ing, bottle, ticks) => { const st = standOf([bottle || potion(8203)], null); st.slots[3] = ing; run(w, st, ticks || 30); return st; };
  let w = start();
  assert.ok(/^no stand with glowstone in it seen yet; stand with our ingredient: none seen; other stand: none seen$/.test(line4(w)), line4(w));
  // an empty ingredient slot
  onStand(w, null); assert.ok(/; other stand: the ingredient slot is empty$/.test(line4(w)), line4(w));
  // an ingredient that is not ours, with what it really is: plain sugar, sugar with only a name, the marker with the WRONG TYPE (an int is not a byte: the mod would not see it), a vanilla ingredient
  w = start(); onStand(w, sugarWith(null, 2)); assert.ok(/; other stand: the ingredient is not one of ours: item\.sugar x2 dmg 0 no tag$/.test(line4(w)), line4(w));
  w = start(); onStand(w, sugarWith(t => { const d = new NBT(); d.setByte('x', 1); t.setTag('display', d); }, 3)); assert.ok(/; other stand: the ingredient is not one of ours: item\.sugar x3 dmg 0 tag\{display:compound\}$/.test(line4(w)), line4(w));
  w = start(); onStand(w, sugarWith(t => { t.setInteger('FermentedGlowstone', 1); }, 1)); assert.ok(/; other stand: the ingredient is not one of ours: item\.sugar x1 dmg 0 tag\{FermentedGlowstone:int\}$/.test(line4(w)), 'a marker of the wrong type is named: ' + line4(w));
  w = start(); onStand(w, sugarWith(t => { t.setByte('FermentedGlowstone', 0); }, 1)); assert.ok(/stand with our ingredient: round running: fglow \(item\.sugar x1 dmg 0 tag\{FermentedGlowstone:byte\}\) on bottle\(s\) 0; other stand: none seen$/.test(line4(w)), 'a marker that is a BYTE is ours (its value is not looked at): ' + line4(w));
  w = start(); onStand(w, new Stack(ITEMS.nether_wart, 1, 0)); assert.ok(/; other stand: the ingredient is not one of ours: item\.netherStalkSeeds x1 dmg 0 no tag$/.test(line4(w)), line4(w));
  // a stack with tags the mod does not know says so; a stack whose tag cannot be read is said to be unreadable (and nothing is thrown at the game)
  w = start(); onStand(w, sugarWith(t => { t.setByte('foo', 1); }, 4)); assert.ok(/; other stand: the ingredient is not one of ours: item\.sugar x4 dmg 0 tag\{no known keys\}$/.test(line4(w)), line4(w));
  w = start(); { const bad = sugarWith(null, 2); bad.hasTagCompound = () => { throw new Error('nbt boom'); }; onStand(w, bad); } assert.ok(/; other stand: the ingredient is not one of ours: item\.sugar x2 dmg 0 tag\{tag unreadable\}$/.test(line4(w)), line4(w)); assert.strictEqual(w.state().err, '', 'no error escaped');
  // the description of the stand is made when the round STARTS, not on every tick of the round (the stack is looked at a handful of times in 400 ticks, not 400)
  w = start(); { const ing = fermented(3); let looks = 0; const orig = ing.hasTagCompound.bind(ing); ing.hasTagCompound = () => { looks++; return orig(); }; const st = standOf([potion(8203)], null); st.slots[3] = ing; run(w, st, ROUND - 5); assert.ok(looks >= 1 && looks <= 3, 'described ' + looks + ' times in ' + (ROUND - 5) + ' ticks'); }
  // the marker on a stack with other tags: every known tag is listed with its type
  w = start(); onStand(w, sugarWith(t => { t.setByte('FermentedRedstone', 1); const d = new NBT(); d.setByte('x', 1); t.setTag('display', d); const e = new NList(); t.setTag('ench', e); }, 5)); assert.ok(/; stand with our ingredient: round running: fred \(item\.sugar x5 dmg 0 tag\{FermentedRedstone:byte,display:compound,ench:list\}\) on bottle\(s\) 0; other stand: none seen$/.test(line4(w)), line4(w));
  // the game itself is brewing (dust on a level I potion: the game makes level II first)
  w = start(); onStand(w, new Stack(ITEMS.glowstone_dust, 3, 0), potion(8203), 20); assert.ok(/; stand with our ingredient: the game is brewing by itself \(brewTime \d+\); other stand: none seen$/.test(line4(w)), line4(w));
  // our ingredient, but nothing to raise: no potion in the stand at all, an apple in the bottle slot, a water bottle (the game turns sugar + water into something: it brews), a potion that is already at the top
  w = start(); { const st = standOf([], null); st.slots[3] = fermented(2); run(w, st, 30); } assert.ok(/; stand with our ingredient: nothing to raise with fglow: bottles empty \| empty \| empty;/.test(line4(w)), line4(w));
  w = start(); onStand(w, fermented(2), new Stack(ITEMS.apple, 1, 0)); assert.ok(/stand with our ingredient: nothing to raise with fglow: bottles not a potion \(item\.apple x1 dmg 0 no tag\) \| empty \| empty;/.test(line4(w)), line4(w));
  w = start(); onStand(w, fermented(2), customPotion(8235, [[8, 127, 1800]])); assert.ok(/nothing to raise with fglow: bottles 8235:8\/127 \| empty \| empty; other stand: none seen$/.test(line4(w)), line4(w));
  // the real thing: it starts, and the reason says what is running, then what was done
  w = start(); const run1 = onStand(w, fermented(3), potion(8203), 30);
  assert.ok(/; stand with our ingredient: round running: fglow \(item\.sugar x3 dmg 0 tag\{FermentedGlowstone:byte,display:compound\}\) on bottle\(s\) 0; other stand: none seen$/.test(line4(w)), line4(w));
  until(w, run1, () => hasCustom(run1.slots[0]), ROUND + 20); assert.ok(/; stand with our ingredient: a round is done: slot 0 now level 49 \(fermented glowstone: 3 used, \+48\); other stand: the ingredient slot is empty$/.test(line4(w)) || /; stand with our ingredient: a round is done: slot 0 now level 49 \(fermented glowstone: 3 used, \+48\); other stand: none seen$/.test(line4(w)), line4(w));
  // two bottles: the stand says which bottles it works on
  w = start(); { const st2 = standOf([potion(8203), potion(8193)], null); st2.slots[3] = fermented(2); run(w, st2, 30); assert.ok(/round running: fglow \(item\.sugar x2 dmg 0 tag\{FermentedGlowstone:byte,display:compound\}\) on bottle\(s\) 0\+1/.test(line4(w)), line4(w)); }
  // the report in the chat is one more clause on line 4, never a fifth line
  assert.strictEqual(reply(w).lines.length, 4);
  console.log('6j. /brewcheck line 4 names the reason for every stand: empty slot, an ingredient that is not ours WITH its name / count / damage / tags and their types (an int marker is shown as int), a vanilla ingredient, the game brewing, nothing to raise (no bottles, a non-potion named, a potion at the top), a round running (which bottles) and done: ok');
}
// ---------------------------------------------------------------- 6k. /brewlevel: ANY level on the enchantments or the potion in your hand
{
  const SH = M.SHORT_MAX, POTMAX = 2147483646;
  const say = (w, held, text) => { const lines = [], ev = { command: text, sender: { getHeldItem: () => held, addChatMessage: c => lines.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines, text: lines.map(l => l.replace(/\u00a7./g, '')).join(' | ') }; };
  const entry = (id, lvl, big) => { const c = new NBT(); c.setShort('id', id); c.setShort('lvl', lvl); if (big !== undefined) c.setDouble('LvlBig', big); return c; };
  const sword = (entries) => { const s2 = new Stack(ITEMS.iron_sword, 1, 0); if (entries) { const t = new NBT(), l = new NList(); entries.forEach(e => l.appendTag(e)); t.setTag('ench', l); s2.setTagCompound(t); } return s2; };
  const ench = (stack) => { const l = stack.getTagCompound().getTagList('ench'), o = []; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o.push([c.getShort('id'), c.getShort('lvl'), c.hasKey('LvlBig', 99) ? c.getDouble('LvlBig') : null]); } return o; };
  const cust = (stack) => { const l = stack.getTagCompound().getTagList('CustomPotionEffects'), o = []; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o.push({ id: c.getByte('Id'), amp: c.getByte('Amplifier'), big: c.hasKey('AmplifierBig', 3) ? c.getInteger('AmplifierBig') : null, dur: c.getInteger('Duration') }); } return o; };
  let w = start(), it, r;
  // an enchantment by name, on an item that has none: added, the short is 32767, the real number is in LvlBig; the damage hook uses all of it
  it = sword(); r = say(w, it, '/brewlevel sharpness 1000000000000'); assert.strictEqual(r.ev.preventDefault, true); assert.strictEqual(r.lines.length, 1); assert.ok(/^\u00a7asharpness on your item is now level 1000000000000\.$/.test(r.lines[0]), r.lines[0]);
  assert.deepStrictEqual(ench(it), [[16, SH, 1e12]]); assert.strictEqual(w.H[BIGKEY](it.getRef(), 'none'), 1e12 * 1.25, 'a trillion Sharpness = 1.25 trillion damage'); assert.strictEqual(w.state().lvlSet, 1);
  // any number: more digits than a whole number holds; 300 digits is the longest, 301 is refused
  it = sword(); r = say(w, it, '/brewlevel sharpness 1' + '0'.repeat(30)); assert.deepStrictEqual(ench(it)[0].slice(0, 2), [16, SH]); assert.strictEqual(ench(it)[0][2], 1e30); assert.strictEqual(w.H[BIGKEY](it.getRef(), 'none'), 1e30 * 1.25);
  it = sword(); r = say(w, it, '/brewlevel sharpness ' + '9'.repeat(300)); assert.ok(/is now level /.test(r.text), r.text.slice(0, 80)); assert.strictEqual(ench(it)[0][2], Number('9'.repeat(300)), 'a 300-digit number is stored'); r = say(w, sword(), '/brewlevel sharpness ' + '9'.repeat(301)); assert.ok(/^Use \/brewlevel <enchantment> <number>/.test(r.text), 'too long: ' + r.text.slice(0, 60));
  // the other enchantments: the number is shown, but works as 32767 at most (said); small numbers are just the short
  it = sword(); r = say(w, it, '/brewlevel unbreaking 1000000'); assert.deepStrictEqual(ench(it), [[34, SH, 1e6]]); assert.ok(/^unbreaking on your item is now level 1000000\. This enchantment works as level 32767 at most \(the number is shown, not used\); only Sharpness, Smite and Bane of Arthropods use the whole number\.$/.test(r.text), r.text);
  it = sword(); r = say(w, it, '/brewlevel efficiency 5000'); assert.deepStrictEqual(ench(it), [[32, 5000, null]]); assert.ok(/works as level 5000 at most/.test(r.text), r.text);
  // names: upper case, underscores and hyphens, short names; the same enchantment again is changed, not added; a smaller number removes the old big one
  it = sword(); say(w, it, '/BREWLEVEL Fire_Aspect 7'); say(w, it, 'brewlevel bane-of-arthropods 9'); say(w, it, '/brewlevel bane 11'); say(w, it, '/brewlevel luck 3'); assert.deepStrictEqual(ench(it).map(x => [x[0], x[1]]), [[20, 7], [18, 11], [61, 3]]);
  it = sword([entry(16, SH, 1e12)]); say(w, it, '/brewlevel sharpness 5'); assert.deepStrictEqual(ench(it), [[16, 5, 5]], 'the old big number is replaced'); assert.strictEqual(w.H[BIGKEY](it.getRef(), 'none'), 5 * 1.25, 'and adds nothing');
  // every enchantment on the item: a number alone; the risky ones are held back while the limits are ON (said once), nothing is added that the item does not have
  it = sword([entry(16, 3), entry(34, 2), entry(19, 1)]); r = say(w, it, '/brewlevel 1000000000000'); assert.deepStrictEqual(ench(it), [[16, SH, 1e12], [34, SH, 1e12], [19, 20, null]], 'Knockback is held back at 20 by the limits'); assert.ok(/^Every enchantment on your item \(3\) is now level 1000000000000\. Note: held back at 20 by the limits \(\/brewlimits off removes them; it can freeze the game\)\. Sharpness, Smite and Bane of Arthropods use the whole number for their damage; every other enchantment works as level 32767 at most \(the number is shown, not used\)\.$/.test(r.text), r.text);
  say(w, null, '/brewlimits off'); it = sword([entry(19, 1)]); r = say(w, it, '/brewlevel knockback 1000'); assert.deepStrictEqual(ench(it), [[19, 1000, null]], 'limits OFF: Knockback 1000'); assert.ok(!/held back/.test(r.text), r.text); say(w, null, '/brewlimits on');
  [['looting', 100], ['fortune', 100], ['punch', 20], ['lure', 3], ['silktouch', 1], ['infinity', 1], ['blastprotection', 6]].forEach(([nm, cap]) => { const x = sword(); const rr = say(w, x, '/brewlevel ' + nm + ' 5000'); assert.strictEqual(ench(x)[0][1], cap, nm + ' is held back at ' + cap + ' by the limits'); assert.ok(/held back at \d+ by the limits/.test(rr.text), rr.text); });
  // without the damage hook a big Sharpness would be a lie: it is held to 32767 and says so
  { const wn = start({ noBig: true }); it = sword(); r = say(wn, it, '/brewlevel sharpness 1000000000000'); assert.deepStrictEqual(ench(it), [[16, SH, null]]); assert.ok(/Note: the damage hook was not found: it works as 32767\./.test(r.text), r.text); }
  // a number with minutes goes with a potion only; nothing in the hand; neither a potion nor enchanted
  it = sword([entry(16, 3)]); r = say(w, it, '/brewlevel 5 30'); assert.ok(/^A number of minutes only goes with a potion in your hand\.$/.test(r.text), r.text); assert.deepStrictEqual(ench(it), [[16, 3, null]], 'nothing was changed');
  r = say(w, new Stack(ITEMS.apple, 1, 0), '/brewlevel 5'); assert.ok(/^Your hand holds neither a potion nor an enchanted item\. Name the enchantment instead: \/brewlevel sharpness 5$/.test(r.text), r.text);
  r = say(w, null, '/brewlevel 5'); assert.ok(/^Hold the potion or the item in your hand first \(nothing is in your hand\)\.$/.test(r.text), r.text);
  { const lines = [], ev = { command: '/brewlevel 5', sender: { getHeldItem: () => { throw new Error('no hand'); }, addChatMessage: c => lines.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); assert.ok(/Hold the potion or the item in your hand first/.test(lines[0]), lines.join('|')); }
  // wrong words: said, nothing changed
  ['/brewlevel', '/brewlevel sharpness', '/brewlevel nonsense 5', '/brewlevel sharpness x', '/brewlevel sharpness 0', '/brewlevel sharpness -5', '/brewlevel sharpness 1.5', '/brewlevel 0', '/brewlevel -3', '/brewlevel a b c'].forEach(t => { const x = sword([entry(16, 3)]); const rr = say(w, x, t); assert.strictEqual(rr.ev.preventDefault, true, t); assert.strictEqual(rr.lines.length, 1, t); assert.deepStrictEqual(ench(x), [[16, 3, null]], t + ' changes nothing'); assert.ok(/^(\/brewlevel sets ANY level|Use \/brewlevel <enchantment> <number>|Your hand holds neither)/.test(rr.text) || /^Use /.test(rr.text), t + ' -> ' + rr.text); });
  r = say(w, sword(), '/brewlevel'); assert.ok(/^\/brewlevel sets ANY level on what you hold: \/brewlevel 1000 \(a potion: every effect; an enchanted item: every enchantment\), \/brewlevel 1000 30 \(a potion, lasting 30 minutes; max = as long as the game can count\), \/brewlevel sharpness 1000000000000 \(one enchantment, added when it is not there\)\. Enchantments: protection, fireprotection, featherfalling, blastprotection, projectileprotection, respiration, aquaaffinity, thorns, depthstrider, sharpness, smite, baneofarthropods, bane, knockback, fireaspect, looting, efficiency, silktouch, unbreaking, fortune, power, punch, flame, infinity, luckofthesea, luck, lure\.$/.test(r.text), r.text);
  assert.strictEqual(say(w, sword(), '/brewlevels 5').ev.preventDefault, false, 'another command is not ours'); assert.strictEqual(say(w, sword(), 'say hi').ev.preventDefault, false);
  // POTIONS: a strength potion to level 1000: the item keeps the byte (127) and the real number (999); the level marker and the lore are set
  let p = potion(8201); r = say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 127, big: 999, dur: 3600 }]); assert.deepStrictEqual(loreOf(p), ['Level 1000']); assert.strictEqual(p.meta, 8233, 'the level marker'); assert.ok(/^Your potion is now level 1000\.$/.test(r.text), r.text);
  p = potion(8201); say(w, p, '/brewlevel 1000 30'); assert.strictEqual(cust(p)[0].dur, 36000, '30 minutes'); p = potion(8201); r = say(w, p, '/brewlevel 5 max'); assert.strictEqual(cust(p)[0].dur, M.DURATION_MAX); assert.ok(/, lasting as long as the game can count\./.test(r.text), r.text);
  p = potion(8201); r = say(w, p, '/brewlevel 5 30'); assert.ok(/^Your potion is now level 5, lasting 30 minute\(s\)\.$/.test(r.text), r.text); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 4, big: null, dur: 36000 }]);
  // a level of 128 or less is a plain byte; a lower level after a big one leaves no big number
  p = potion(8201); say(w, p, '/brewlevel 128'); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 127, big: null, dur: 3600 }]); p = potion(8201); say(w, p, '/brewlevel 1000'); say(w, p, '/brewlevel 7'); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 6, big: null, dur: 3600 }]);
  // the effects that your screen works out from the byte stop at 128 (said), instant health and damage at 29 (said), a thrown potion at 128 (said)
  p = potion(8203); r = say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p), [{ id: 8, amp: 127, big: null, dur: 3600 }]); assert.ok(/Your potion is now level 128\. Note: haste, mining fatigue and jump boost stop at level 128: your screen works those out from one byte\.$/.test(r.text), r.text);
  p = customPotion(8201, [[3, 0, 3600], [5, 0, 3600]]); r = say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p).map(x => [x.id, x.amp, x.big]), [[3, 127, null], [5, 127, 999]], 'haste stays 128, strength goes on'); assert.ok(/Your potion is now level 1000\./.test(r.text) && /haste, mining fatigue and jump boost stop at level 128/.test(r.text), r.text);
  p = potion(8197); r = say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p), [{ id: 6, amp: 28, big: null, dur: 1 }]); assert.ok(/Your potion is now level 29\. Note: instant health and damage stop at level 29: above that the game's arithmetic gives 0\.$/.test(r.text), r.text);
  p = potion(16385); r = say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p), [{ id: 10, amp: 127, big: null, dur: 675 }]); assert.ok(/Your potion is now level 128\. Note: a thrown \(splash\) potion stops at level 128: drink a normal potion for more\.$/.test(r.text), r.text); assert.strictEqual(p.meta, 16385 + 32);
  // Speed and Health Boost: the game caps them at 1024, said above level 250; other effects and small levels: no such note
  p = customPotion(8201, [[21, 0, 3600]]); r = say(w, p, '/brewlevel 1000'); assert.ok(/Note: Health Boost and Speed are capped by the game at 1024 \(Health Boost is there at about level 250\): more would freeze your game\.$/.test(r.text), r.text);
  p = potion(8194); r = say(w, p, '/brewlevel 1000'); assert.ok(/Health Boost and Speed are capped by the game at 1024/.test(r.text), 'speed: ' + r.text); p = potion(8194); r = say(w, p, '/brewlevel 250'); assert.ok(!/capped by the game/.test(r.text), 'small level: ' + r.text); p = potion(8201); r = say(w, p, '/brewlevel 1000'); assert.ok(!/capped by the game/.test(r.text), 'strength: ' + r.text);
  // the biggest whole number the game can add 1 to
  p = potion(8201); r = say(w, p, '/brewlevel 99999999999'); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 127, big: POTMAX, dur: 3600 }]); assert.ok(/Your potion is now level 2147483647\. Note: a potion level stops at 2147483647, the biggest whole number the game can add 1 to\.$/.test(r.text), r.text);
  // a water bottle has nothing to raise; without the drinking hook a potion stops at 128 (said)
  r = say(w, potion(0), '/brewlevel 5'); assert.ok(/^That potion has no effects to raise \(a water bottle or an awkward potion\): use a potion with an effect\.$/.test(r.text), r.text);
  { const wn = start({ noPotion: true }); p = potion(8201); r = say(wn, p, '/brewlevel 1000'); assert.deepStrictEqual(cust(p), [{ id: 5, amp: 127, big: null, dur: 3600 }]); assert.ok(/Your potion is now level 128\. Note: the potion-drinking method was not found, so a potion stops at level 128\.$/.test(r.text), r.text); }
  // a potion with two effects: both change, the lore says the highest
  p = customPotion(8201, [[5, 0, 3600], [10, 2, 900]]); say(w, p, '/brewlevel 40'); assert.deepStrictEqual(cust(p).map(x => [x.id, x.amp, x.dur]), [[5, 39, 3600], [10, 39, 900]]); assert.deepStrictEqual(loreOf(p), ['Level 40']);
  // the count of what was set, the lore says the level that really applies, instants keep their duration, extra spaces are fine, a hyphen in a name is fine, a failure is said and never thrown
  { const before = w.state().lvlSet; p = potion(8201); say(w, p, '/brewlevel 50'); assert.strictEqual(w.state().lvlSet, before + 1, 'a potion counts'); it = sword([entry(16, 3)]); say(w, it, '/brewlevel 50'); assert.strictEqual(w.state().lvlSet, before + 2, 'every enchantment counts'); say(w, sword(), '/brewlevel nonsense 5'); assert.strictEqual(w.state().lvlSet, before + 2, 'a refused command does not count'); }
  p = potion(8203); say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(loreOf(p), ['Level 128'], 'the lore says what really applies'); p = potion(8197); say(w, p, '/brewlevel 1000'); assert.deepStrictEqual(loreOf(p), ['Level 29']);
  p = potion(8197); say(w, p, '/brewlevel 40 30'); assert.deepStrictEqual(cust(p), [{ id: 6, amp: 28, big: null, dur: 1 }], 'an instant potion keeps its duration of 1 whatever the minutes');
  it = sword(); say(w, it, '/brewlevel   sharpness     7'); assert.deepStrictEqual(ench(it), [[16, 7, null]], 'extra spaces'); it = sword(); say(w, it, '/brewlevel bane-of-arthropods 9'); assert.deepStrictEqual(ench(it).map(x => x.slice(0, 2)), [[18, 9]], 'hyphens in a name'); it = sword(); say(w, it, '/brewlevel Bane_Of_Arthropods 9'); assert.deepStrictEqual(ench(it).map(x => x.slice(0, 2)), [[18, 9]], 'upper case and underscores');
  { const lines = [], bad = potion(8201); bad.setTagCompound = () => { throw new Error('nbt boom'); }; const ev = { command: '/brewlevel 5', sender: { getHeldItem: () => bad, addChatMessage: c => lines.push(c.text) }, preventDefault: false }; assert.doesNotThrow(() => w.fire('processcommand', ev)); assert.ok(/^\u00a7c\/brewlevel failed: nbt boom$/.test(lines[0]), lines.join('|')); assert.ok(/nbt boom/.test(w.state().lvlErr), w.state().lvlErr); }
  console.log('6k. /brewlevel: any enchantment by name (upper case, underscores, short names) to any number up to 300 digits (short 32767 + LvlBig, the damage hook uses all of it, the others are shown and work as 32767 at most, said), every enchantment at once, the risky ones held back while the limits are ON (said) and free when OFF, no damage hook = held to 32767 (said), potions: the byte plus AmplifierBig, minutes / max, haste and jump stop at 128, instants at 29, splash at 128, the whole-number maximum, no drinking hook = 128, water bottle, wrong words change nothing, usage text: ok');
}
// ---------------------------------------------------------------- 6l. drinking a potion with a big level: the game's own drinking first, then the big effect on the server
{
  const POTMAX = 2147483646;
  const say = (w, held, text) => { const lines = [], ev = { command: text, sender: { getHeldItem: () => held, addChatMessage: c => lines.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines }; };
  let w = start(), p = potion(8201), pl = new Player();
  say(w, p, '/brewlevel 1000000'); assert.strictEqual(p.stackSize, 1);
  let ret = w.H[DRINK](null, p.getRef(), null, pl.getRef()); assert.strictEqual(ret, p.getRef(), 'the game\'s own answer is passed on'); assert.strictEqual(p.stackSize, 0, 'the game used the potion up');
  assert.deepStrictEqual(pl.effects.get(5), { amp: 999999, dur: 3600 }, 'strength level 1,000,000 on the server'); assert.deepStrictEqual(pl.log, [[5, 127], [5, 999999]], 'the game\'s own byte first, then the big level'); assert.strictEqual(w.state().potCalls, 1); assert.strictEqual(w.state().potApplied, 1);
  // not a big potion: only the game's own effect; effects your screen works out and instant ones are left to the game even when a big number is on the item
  pl = new Player(); p = potion(8201); w.H[DRINK](null, p.getRef(), null, pl.getRef()); assert.strictEqual(pl.effects.size, 0, 'a potion with no custom effects: nothing'); assert.strictEqual(w.state().potCalls, 2); assert.strictEqual(w.state().potApplied, 1);
  pl = new Player(); p = customPotion(8201, [[8, 127, 3600], [3, 127, 3600], [4, 127, 3600], [6, 28, 1], [5, 127, 3600], [1, 127, 3600], [12, 127, 3600]]);
  { const l = p.getTagCompound().getTagList('CustomPotionEffects'); [0, 1, 2, 3, 4].forEach(i => l.getCompoundTagAt(i).setInteger('AmplifierBig', 5000)); l.getCompoundTagAt(5).setInteger('AmplifierBig', 100); l.getCompoundTagAt(6).setInteger('AmplifierBig', POTMAX + 1); }
  w.H[DRINK](null, p.getRef(), null, pl.getRef()); assert.deepStrictEqual([...pl.effects].map(([k, v]) => [k, v.amp]).sort((a, b) => a[0] - b[0]), [[1, 127], [3, 127], [4, 127], [5, 5000], [6, 28], [8, 127], [12, 127]], 'only strength got the big level: jump, haste, mining fatigue (screen), instant (overflow), 100 (not above 127), too big: the game\'s own');
  assert.strictEqual(w.state().potApplied, 2);
  // two big effects
  pl = new Player(); p = customPotion(8201, [[5, 127, 3600], [10, 127, 900]]); { const l = p.getTagCompound().getTagList('CustomPotionEffects'); l.getCompoundTagAt(0).setInteger('AmplifierBig', 70000); l.getCompoundTagAt(1).setInteger('AmplifierBig', POTMAX); }
  w.H[DRINK](null, p.getRef(), null, pl.getRef()); assert.deepStrictEqual([pl.effects.get(5).amp, pl.effects.get(10).amp], [70000, POTMAX]);
  // the game keeps the bigger level when a weaker one is drunk afterwards (its own combine rule)
  p = potion(8201); say(w, p, '/brewlevel 500'); w.H[DRINK](null, p.getRef(), null, pl.getRef()); assert.strictEqual(pl.effects.get(5).amp, 70000, 'a weaker potion does not lower it');
  // trouble: a game without a 3-argument PotionEffect constructor, a potion that cannot be read: the game's own effect stays, nothing is thrown, the problem is said
  { const wn = start({ noPotionClass: true }); const q = new Player(), pp = potion(8201); say(wn, pp, '/brewlevel 1000'); assert.doesNotThrow(() => wn.H[DRINK](null, pp.getRef(), null, q.getRef())); assert.strictEqual(q.effects.get(5).amp, 127, 'the game\'s own'); assert.ok(/^big potions: the effects: PotionEffect has no 3-argument constructor/.test(wn.state().potErr), wn.state().potErr); }
  { const wp = start(); const q = new Player(), pp = potion(8201); say(wp, pp, '/brewlevel 1000'); pp.getTagCompound = () => { throw new Error('nbt boom'); }; const saved = pp.hasTagCompound; pp.hasTagCompound = () => true; const wd = start({ drink: (a, b, c, d) => b.__w ? b.__w.getRef() : b }); assert.doesNotThrow(() => wd.H[DRINK](null, pp.getRef(), null, q.getRef())); assert.ok(/^big potions: the effects: nbt boom/.test(wd.state().potErr), wd.state().potErr); }
  // /brewcheck says it; a game without the method says so; found later; wrapped once; a second copy of the server code does not wrap it twice
  assert.ok(/; big potions: hooked \(5 drunk, 5 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone/.test(reply(w).lines[1]), reply(w).lines[1]);
  { const wq = start({ noPotion: true }); assert.strictEqual(wq.state().potState, 'failed'); wq.H[DRINK] = vanillaDrink; reply(wq); assert.strictEqual(wq.state().potState, 'done', '/brewcheck looks again by itself'); assert.ok(wq.H[DRINK].__brewPlus13); }
  { const wn = start({ noPotion: true, extraKeys: { nmi_ItemPotion_getEffects: function () {}, nmi_ItemPotion_addInformation: function () {} } }); assert.strictEqual(wn.state().potState, 'failed'); assert.ok(/; big potions: NOT hooked \(ItemPotion keys: nmi_ItemPotion_getEffects, nmi_ItemPotion_addInformation\); attack damage cap: lifted attackDamage; Fermented Glowstone/.test(reply(wn).lines[1]), reply(wn).lines[1]); assert.ok(/the potion-drinking method was not found: potions stop at level 128/.test(reply(wn, 'short').lines[0]), reply(wn, 'short').lines[0]);
    global.ModAPI = wn.api; wn.H[DRINK] = vanillaDrink; wn.fire('serverstart', {}); assert.strictEqual(wn.state().potState, 'done'); assert.ok(wn.H[DRINK].__brewPlus13); const wrapped = wn.H[DRINK]; wn.fire('serverstart', {}); assert.strictEqual(wn.H[DRINK], wrapped, 'wrapped once'); }
  { const before = w.H[DRINK]; delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(SPEC); assert.strictEqual(w.H[DRINK], before, 'no second wrapper'); }
  console.log('6l. drinking: the game drinks first, then every effect with AmplifierBig above 127 is added again with the whole number (strength 1,000,000 and 70,000 / 2,147,483,646 on the server), haste / mining fatigue / jump / instant / small / too big left to the game, the game keeps the bigger level, its own answer passed on, a missing constructor or unreadable potion is said and never thrown, reported, not available / found later / wrapped once: ok');
}
// ---------------------------------------------------------------- 6m. the stand talks: what it does and why it will not start, in the chat, for Fermented ingredients only
{
  const plainText = (t) => t.replace(/\u00a7./g, '');
  const sugarWith = (setup, n) => { const sg = new Stack(ITEMS.sugar, n || 2, 0); if (setup) { const t = new NBT(); setup(t); sg.setTagCompound(t); } return sg; };
  const named = (nm) => (t) => { const d = new NBT(); d.setString('Name', nm); t.setTag('display', d); };
  const onStand = (w, ing, bottle, ticks) => { const st = standOf([bottle || potion(8203)], null); st.slots[3] = ing; run(w, st, ticks || 30); return st; };
  const said = (w) => w.said.map(plainText);
  let w = start(), st = onStand(w, fermented(3), potion(8203), 30);
  assert.deepStrictEqual(said(w), ['Brewing+: Fermented Glowstone x3 started on bottle(s) 0: ready in 20 seconds.'], 'a round starts: said once, to the player'); assert.ok(w.said[0].startsWith('\u00a77'), 'in grey');
  until(w, st, () => hasCustom(st.slots[0]), ROUND + 20); assert.strictEqual(said(w).length, 2); assert.ok(/^Brewing\+: done: slot 0 now level 49 \(fermented glowstone: 3 used, \+48\)\.$/.test(said(w)[1]), said(w)[1]);
  // Fermented Redstone talks too, glowstone dust does not (the game's own level II would make it chatter all the time)
  w = start(); onStand(w, fermented(2, 'red'), potion(8203), 30); assert.deepStrictEqual(said(w), ['Brewing+: Fermented Redstone x2 started on bottle(s) 0: ready in 20 seconds.']);
  w = start(); { const sd = onStand(w, new Stack(ITEMS.glowstone_dust, 3, 0), potion(8235), 30); until(w, sd, () => hasCustom(sd.slots[0]), ROUND + 40); assert.deepStrictEqual(said(w), [], 'dust: silent, a whole round long, done included'); }
  w = start(); onStand(w, new Stack(ITEMS.glowstone_dust, 3, 0), customPotion(8235, [[8, 127, 1800]]), 30); assert.deepStrictEqual(said(w), [], 'dust with nothing to raise: silent'); w = start(); onStand(w, new Stack(ITEMS.glowstone_dust, 3, 0), potion(8235), 30); w = start(); onStand(w, new Stack(ITEMS.nether_wart, 1, 0), potion(8203), 30); assert.deepStrictEqual(said(w), [], 'a vanilla ingredient: silent');
  // nothing to raise: it says what the bottles are
  w = start(); onStand(w, fermented(2), new Stack(ITEMS.apple, 1, 0), 30); assert.strictEqual(said(w).length, 1); assert.ok(/^Brewing\+: Fermented Glowstone is in this stand, but there is nothing to raise \(bottles not a potion \(item\.apple x1 dmg 0 no tag\) \| empty \| empty\)\. Put a potion that has an effect in a bottle slot: a water bottle or an awkward potion has none, and a potion that is already at the top cannot rise\.$/.test(said(w)[0]), said(w)[0]);
  w = start(); onStand(w, fermented(2), customPotion(8235, [[8, 127, 1800]]), 30); assert.ok(/nothing to raise \(bottles 8235:8\/127 \| empty \| empty\)/.test(said(w)[0]), 'a potion at the top: ' + said(w)[0]);
  // the same words are not said again at once, but again after two minutes of updates
  w = start(); { const s2 = onStand(w, fermented(2), new Stack(ITEMS.apple, 1, 0), 30); run(w, s2, 1000); assert.strictEqual(said(w).length, 1, 'not repeated'); run(w, s2, 2500); assert.strictEqual(said(w).length, 2, 'said again after a while'); }
  // an item that is named like a Fermented ingredient (or has its marker with the wrong type) but is not one: said, with what it is; plain sugar and an unrelated name are not
  w = start(); onStand(w, sugarWith(named('Fermented Glowstone'), 2)); assert.ok(/^Brewing\+: the item in this stand is named or tagged like a Fermented ingredient, but the mod does not take it for one \(item\.sugar x2 dmg 0 tag\{display:compound\}\)\. Make it again in a crafting table, or with \/forge fermented\.$/.test(said(w)[0]), said(w)[0]);
  w = start(); onStand(w, sugarWith(t => { t.setInteger('FermentedGlowstone', 1); }, 1)); assert.ok(/tag\{FermentedGlowstone:int\}\)\. Make it again/.test(said(w)[0]), said(w)[0]);
  w = start(); { const wart = new Stack(ITEMS.nether_wart, 1, 0), tw = new NBT(); named('Fermented Wart')(tw); wart.setTagCompound(tw); onStand(w, wart); assert.deepStrictEqual(said(w), [], 'a vanilla ingredient with a Fermented name: silent (only sugar and lapis can be ours)'); }
  w = start(); onStand(w, sugarWith(null, 2)); assert.deepStrictEqual(said(w), [], 'plain sugar: silent'); w = start(); onStand(w, sugarWith(named('My sugar'), 2)); assert.deepStrictEqual(said(w), [], 'another name: silent');
  w = start(); { const bad = sugarWith(null, 2); bad.hasTagCompound = () => { throw new Error('nbt boom'); }; onStand(w, bad); assert.deepStrictEqual(said(w), [], 'a hint that cannot be worked out is no error'); assert.strictEqual(w.state().err, ''); }
  // an error in the stand is said
  w = start({ noGE1: true, noGE: true, noStatic: true }); onStand(w, fermented(2), potion(8203), 30); assert.ok(said(w).some(t => /^Brewing\+: a stand could not be handled: reading a potion's effects: /.test(t)), said(w).join(' | '));
  // /brewtalk: what it is, off silences, on again, other words are not ours, a new world is ON, two players hear it, no player list: nothing thrown and said in the report
  w = start(); const lines = [], tk = (text) => { const ev = { command: text, sender: { addChatMessage: c => lines.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return ev; };
  assert.strictEqual(tk('/brewtalk').preventDefault, true); assert.ok(/^\u00a7aBrewing\+ talks: a stand with Fermented Glowstone or Fermented Redstone says here when a round starts, when it is done, and why it will not start\. Type \/brewtalk off to silence it\.$/.test(lines[0]), lines[0]);
  tk('/brewtalk off'); assert.strictEqual(w.state().talk, false); assert.ok(/^\u00a7eBrewing\+ is quiet: stands do not say anything\. Type \/brewtalk on to hear them again\.$/.test(lines[1]), lines[1]); onStand(w, fermented(2), potion(8203), 30); assert.deepStrictEqual(said(w), [], 'silenced'); tk('/BREWTALK ON'); assert.strictEqual(w.state().talk, true); tk('brewtalk off'); tk('brewtalk on');
  ['maybe', 'on off', 'off now'].forEach(a => { assert.strictEqual(tk('/brewtalk ' + a).preventDefault, false, a); }); assert.strictEqual(tk('/brewtalks').preventDefault, false); assert.strictEqual(start().state().talk, true);
  { const got = [[], []]; const w2 = start({ players: [{ addChatMessage: c => got[0].push(c.text) }, { addChatMessage: c => got[1].push(c.text) }] }); onStand(w2, fermented(2), potion(8203), 30); assert.strictEqual(got[0].length, 1); assert.deepStrictEqual(got[0], got[1], 'every player hears it'); }
  { const w3 = start({ noServerApi: true }); assert.doesNotThrow(() => onStand(w3, fermented(2), potion(8203), 30)); assert.ok(w3.state().talkErr.length > 0, w3.state().talkErr); assert.strictEqual(w3.state().err, '', 'a voice that cannot speak is no stand error'); const st3 = onStand(w3, fermented(2), potion(8203), 30); until(w3, st3, () => hasCustom(st3.slots[0]), ROUND + 20); assert.strictEqual(effects(st3.slots[0])[0][1], 32, 'and the round still happens'); }
  console.log('6m. the stand talks: round started / done for Fermented Glowstone and Redstone (not for dust or a vanilla ingredient), nothing to raise with what the bottles are, a Fermented-looking item that is not one (a name, a wrong-typed marker) with what it is, errors, never repeated within two minutes, /brewtalk on / off, every player hears it, a missing player list never breaks the stand: ok');
}
// ---------------------------------------------------------------- 6n. the game's cap on attack damage (a Strength potion of level 999,999 hit for 2048): lifted for that one attribute
{
  let w = start(); assert.strictEqual(w.attr.raw.$maximumValue, 1e300, 'lifted'); assert.strictEqual(w.state().capText, 'lifted attackDamage');
  // already higher: left alone; another attribute is not touched; a game without it or without the field: said, nothing else breaks
  { const w2 = start({ noAttr: true }); assert.ok(/^NOT lifted \(SharedMonsterAttributes\.attackDamage is missing\)$/.test(w2.state().capText), w2.state().capText); assert.ok(/; attack damage cap: NOT lifted \(SharedMonsterAttributes\.attackDamage is missing\); Fermented Glowstone/.test(reply(w2).lines[1]), reply(w2).lines[1]); assert.strictEqual(w2.state().state, 'done', 'the stands still work'); }
  { const raw = {}; const w3 = start({ attrRaw: raw }); assert.ok(/^NOT lifted \(attackDamage has no maximumValue\)$/.test(w3.state().capText), w3.state().capText); }
  { const raw = { $maximumValue: Infinity }; start({ attrRaw: raw }); assert.strictEqual(raw.$maximumValue, Infinity, 'a bigger cap stays'); }
  // tried once per world (the worker keeps it): a second attempt does not touch it again
  { const wm = start({ noBig: true }); assert.strictEqual(wm.attr.raw.$maximumValue, 1e300); wm.attr.raw.$maximumValue = 5; wm.fire('serverstart', {}); assert.strictEqual(wm.attr.raw.$maximumValue, 5, 'not repeated at every attempt (a hook that is still missing makes attempt() run again)'); }
  // the text that goes into the worker has no dollar sign (the field's name is made from its character code)
  assert.ok(M.serverSource().indexOf('$') < 0);
  console.log('6n. the attack damage cap: lifted once for generic.attackDamage (nothing else), a bigger cap stays, a missing attribute or field is said in /brewcheck and breaks nothing, the worker text has no dollar sign: ok');
}
// ---------------------------------------------------------------- 6e. Fermented Lapis in an enchanting table: what you get is set to the most the game can read, 32767 (a few held back while the limits are ON), only when it worked and only for the fermented lapis
{
  const lapis = (n, marker, damage) => { const l = new Stack(ITEMS.dye, n, damage === undefined ? 4 : damage); if (marker !== false) { const t = new NBT(); t.setByte('FermentedLapis', 1); l.setTagCompound(t); } return l; };
  const player = (o2) => Object.assign({ creative: false, xp: 30 }, o2);
  const lv = (stack, key) => { const l = stack.getTagCompound().getTagList(key || 'ench'), o = {}; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o[c.getShort('id')] = c.getShort('lvl'); } return o; };
  let w = start(), ct = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(5)), r = w.H[ENCH](ct, player(), 2);
  assert.strictEqual(r, true, 'the game\'s own answer is passed on'); assert.deepStrictEqual(lv(ct.stacks[0]), { 16: 32767, 19: 20, 35: 100, 21: 100, 62: 3, 33: 1, 0: 32767, 51: 1 }, '32767 (the biggest short), except where more would break things (Knockback 20, Fortune and Looting 100, Lure 3, the one-level ones stay)');
  assert.strictEqual(ct.stacks[1].stackSize, 2, 'the game took its 3 lapis'); assert.strictEqual(w.state().enchBoosted, 8); assert.strictEqual(w.state().enchCalls, 1);
  // plain lapis, the tag on something that is not blue dye, an empty lapis slot, not enough lapis, not enough levels: the game's own enchanting only
  const plain = [lapis(5, false), lapis(5, true, 1), null, lapis(1)], vanillaLv = { 16: 3, 19: 2, 35: 3, 21: 2, 62: 2, 33: 1, 0: 4, 51: 1 };
  plain.forEach((l, i) => { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), l); const res = w.H[ENCH](c, player({ xp: i === 2 ? 0 : 30 }), 2); if (i < 3) { assert.strictEqual(res, i === 2 ? false : (i === 2 ? false : res)); } if (res) assert.deepStrictEqual(lv(c.stacks[0]), vanillaLv, 'case ' + i + ': vanilla levels'); else assert.ok(!c.stacks[0].hasTagCompound(), 'case ' + i + ': nothing enchanted'); });
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(1)); assert.strictEqual(w.H[ENCH](c, player(), 2), false, 'three lapis needed, one there: the game says no'); assert.ok(!c.stacks[0].hasTagCompound(), 'and nothing is raised'); assert.strictEqual(c.stacks[1].stackSize, 1); }
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); assert.strictEqual(w.H[ENCH](c, player({ xp: 1 }), 2), false, 'not enough levels: no'); assert.ok(!c.stacks[0].hasTagCompound()); }
  // a button with one lapis; the last lapis of the stack is used up
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(1)); assert.strictEqual(w.H[ENCH](c, player(), 0), true); assert.strictEqual(c.stacks[1], null, 'used up'); assert.strictEqual(lv(c.stacks[0])[16], 32767); }
  // creative: no lapis is taken, but the fermented lapis in the slot still counts; an empty slot means plain enchanting
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(2)); assert.strictEqual(w.H[ENCH](c, player({ creative: true, xp: 0 }), 2), true); assert.strictEqual(c.stacks[1].stackSize, 2, 'creative takes nothing'); assert.strictEqual(lv(c.stacks[0])[16], 32767); }
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), null); assert.strictEqual(w.H[ENCH](c, player({ creative: true }), 0), true); assert.deepStrictEqual(lv(c.stacks[0]), vanillaLv, 'no lapis in creative: vanilla levels'); }
  // a book becomes an enchanted book and its STORED enchantments are raised
  { const c = new Container(new Stack(ITEMS.book, 1, 0), lapis(3)); assert.strictEqual(w.H[ENCH](c, player(), 2), true); assert.strictEqual(c.stacks[0].item, ITEMS.enchanted_book); assert.strictEqual(lv(c.stacks[0], 'StoredEnchantments')[16], 32767); assert.ok(!c.stacks[0].getTagCompound().hasKey('ench', 9), 'stored, not applied'); }
  // never lower than it was: an enchantment already above its cap stays (a game that left a higher one there)
  const w2 = start({ enchant: function (container, pl, id) { const item = container.stacks[0], t = new NBT(), l = new NList(); [[35, 150], [16, 5]].forEach(([i2, v2]) => { const c = new NBT(); c.setShort('id', i2); c.setShort('lvl', v2); l.appendTag(c); }); t.setTag('ench', l); item.setTagCompound(t); return 1; } });
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); assert.strictEqual(w2.H[ENCH](c, player(), 2), 1, 'a number answer is passed on as it is'); assert.deepStrictEqual(lv(c.stacks[0]), { 35: 150, 16: 32767 }); }
  // the game's answer false (a game that says no): nothing is raised even if enchantments are there
  const w3 = start({ enchant: function (container) { vanillaEnchant(container, { creative: true }, 0); return false; } });
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); assert.strictEqual(w3.H[ENCH](c, player(), 2), false); assert.deepStrictEqual(lv(c.stacks[0]), vanillaLv, 'only a successful enchanting is raised'); }
  // the game's own method gets the very same arguments and runs; the mod's own trouble never stops it
  const seen = []; const w4 = start({ enchant: function (container, pl, id) { seen.push([container, pl, id]); return vanillaEnchant(container, pl, id); } });
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)), pl = player(); assert.strictEqual(w4.H[ENCH](c, pl, 1), true); assert.deepStrictEqual(seen[0], [c, pl, 1], 'same arguments'); assert.strictEqual(lv(c.stacks[0])[16], 32767);
    const c2 = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); c2.getSlot = undefined; assert.strictEqual(w4.H[ENCH](c2, pl, 1), true, 'the game still enchants when the mod cannot read the slots'); assert.deepStrictEqual(lv(c2.stacks[0]), vanillaLv); assert.ok(/^enchanting: reading the lapis slot: getSlot is missing/.test(w4.state().enchErr), w4.state().enchErr);
    const c3 = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); const gs = Container.prototype.getSlot; c3.getSlot = (i) => (i === 0 ? { getRef() { return {}; }, getStack() { throw new Error('nbt boom'); } } : gs.call(c3, i)); assert.strictEqual(w4.H[ENCH](c3, pl, 1), true, 'and when it cannot raise them (the game\'s own enchanting is done): the answer is still true'); assert.deepStrictEqual(lv(c3.stacks[0]), vanillaLv); assert.ok(/^enchanting: raising the enchantments: nbt boom/.test(w4.state().enchErr), w4.state().enchErr); }
  // the reports
  w = start(); { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(5)); w.H[ENCH](c, player(), 2); } let rep = reply(w);
  assert.ok(/; enchanting table: hooked \(1 enchantings seen, 8 enchantments raised\); big levels: hooked \(0 attacks seen, 0 with a big bonus\); big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits ON; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(rep.lines[1]), rep.lines[1]); assert.strictEqual(rep.lines.length, 4);
  const w5 = start({ noEnch: true, extraKeys: { nmi_ContainerEnchantment_getXpSeed: function () {}, nmi_ContainerBrewingStand_x: function () {} } }); rep = reply(w5);
  assert.ok(/; enchanting table: NOT hooked \(keys: nmi_ContainerEnchantment_onCraftMatrixChanged, nmi_ContainerEnchantment_detectAndSendChanges, nmi_ContainerEnchantment_getXpSeed\); big levels: hooked \(0 attacks seen, 0 with a big bonus\); big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits ON; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(rep.lines[1]), rep.lines[1]); assert.strictEqual(reply(w5, 'short').lines[0], '\u00a7aBrewing+ is ready: it watches every brewing stand.\u00a7e (the enchanting table was not found: Fermented Lapis will not work)', 'the short line says it too');
  w5.H[ENCH] = vanillaEnchant; w5.fire('serverstart', {}); assert.strictEqual(w5.state().enchState, 'done', 'found at the next start'); assert.ok(w5.H[ENCH].__brewPlus13); const wrapped = w5.H[ENCH]; w5.fire('serverstart', {}); assert.strictEqual(w5.H[ENCH], wrapped, 'wrapped once');
  // a second copy of the server code does not wrap it twice
  { const before = w.H[ENCH]; delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(SPEC); assert.strictEqual(w.H[ENCH], before, 'no second wrapper'); }
  console.log('6e. the enchanting table: Fermented Lapis in the lapis slot sets the enchantments to 32767 (Knockback 20, Fortune and Looting 100, Lure 3, Blast Protection 6, one-level ones stay), books too, never lower, only after a successful enchanting, never for plain lapis / another dye / an empty slot, creative, the game\'s own answer and arguments untouched, trouble in the mod never stops the game, reported, found later, wrapped once: ok');
}
// ---------------------------------------------------------------- 6f. big levels: Sharpness, Smite and Bane of Arthropods keep the real level in LvlBig and the game's damage bonus gets the difference
{
  const BIG = M.BIG_LEVEL, SH = M.SHORT_MAX; assert.strictEqual(BIG, 2147483647); assert.strictEqual(SH, 32767);
  const lapis = (n) => { const l = new Stack(ITEMS.dye, n, 4); const t = new NBT(); t.setByte('FermentedLapis', 1); l.setTagCompound(t); return l; };
  const entry = (id, lvl, big) => { const c = new NBT(); c.setShort('id', id); c.setShort('lvl', lvl); if (big !== undefined) c.setInteger('LvlBig', big); return c; };
  const sword = (entries) => { const s2 = new Stack(ITEMS.iron_sword, 1, 0), t = new NBT(), l = new NList(); entries.forEach(e => l.appendTag(e)); t.setTag('ench', l); s2.setTagCompound(t); return s2; };
  const bigOf = (stack, i) => { const c = stack.getTagCompound().getTagList('ench').getCompoundTagAt(i); return c.hasKey('LvlBig', 99) ? c.getDouble('LvlBig') : null; };
  const player = { creative: false, xp: 30 };
  // enchanting with the fermented lapis: the short is 32767, the damage enchantments (and only those) get LvlBig
  let w = start(), ct = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(5)); assert.strictEqual(w.H[ENCH](ct, player, 2), true);
  const l0 = ct.stacks[0].getTagCompound().getTagList('ench'); const ids = [], bigs = []; for (let i = 0; i < l0.tagCount(); i++) { ids.push(l0.getCompoundTagAt(i).getShort('id')); bigs.push(bigOf(ct.stacks[0], i)); }
  assert.deepStrictEqual(ids, [16, 19, 35, 21, 62, 33, 0, 51]); assert.deepStrictEqual(bigs, [BIG, null, null, null, null, null, null, null], 'only Sharpness gets LvlBig');
  // the damage: the game's own bonus is of the SHORT (32767 x 1.25); the hook adds the rest, so the sum is exactly LvlBig x 1.25
  const held = ct.stacks[0], bonus = (k) => w.H[BIGKEY](held.getRef(), k);
  assert.strictEqual(bonus('none'), BIG * 1.25, 'Sharpness 2,147,483,647 = 2,684,354,558.75 damage'); assert.strictEqual(w.state().bigCalls, 1); assert.strictEqual(w.state().bigApplied, 1);
  // Sharpness, Smite and Bane of Arthropods together, against each kind of creature
  const trio = sword([entry(16, SH, BIG), entry(17, SH, BIG), entry(18, SH, BIG)]);
  assert.strictEqual(w.H[BIGKEY](trio.getRef(), 'none'), BIG * 1.25, 'against a pig: Sharpness only'); assert.strictEqual(w.H[BIGKEY](trio.getRef(), 'undead'), BIG * 1.25 + BIG * 2.5, 'against the undead: Sharpness and Smite'); assert.strictEqual(w.H[BIGKEY](trio.getRef(), 'arthropod'), BIG * 1.25 + BIG * 2.5, 'against spiders: Sharpness and Bane of Arthropods');
  // only what is there: no LvlBig = the game's own bonus; a LvlBig that is not bigger than the short = nothing extra; other enchantments with a LvlBig are ignored; no tag, no item
  assert.strictEqual(w.H[BIGKEY](sword([entry(16, 5)]).getRef(), 'none'), 5 * 1.25, 'no LvlBig: the game\'s own number'); assert.strictEqual(w.H[BIGKEY](sword([entry(16, SH, 100)]).getRef(), 'none'), SH * 1.25, 'a LvlBig below the short adds nothing'); assert.strictEqual(w.H[BIGKEY](sword([entry(16, SH, SH)]).getRef(), 'none'), SH * 1.25);
  assert.strictEqual(w.H[BIGKEY](sword([entry(34, SH, BIG)]).getRef(), 'none'), 0, 'Unbreaking with a LvlBig: ignored, only the damage enchantments use it'); assert.strictEqual(w.H[BIGKEY](new Stack(ITEMS.iron_sword, 1, 0).getRef(), 'none'), 0, 'no tag'); assert.strictEqual(w.H[BIGKEY](null, 'none'), 0, 'no item');
  assert.strictEqual(w.H[BIGKEY](sword([entry(16, 10, 1000)]).getRef(), 'none'), 1000 * 1.25, 'a LvlBig above a SMALL short: total = LvlBig (the difference is added)');
  // never lower than it was; the number is not made smaller by enchanting again
  { const c = new Container(sword([entry(16, 3, 5000000000 > BIG ? BIG : 5000000000)]), lapis(3)); w.H[ENCH](c, player, 2); }
  // the same arguments reach the game's own method, and its answer is the base of the result
  const seen = []; const w1 = start({ bigHook: function (st, kind) { seen.push([st, kind]); return 7; } }); { const sw = sword([entry(16, SH, BIG)]); assert.strictEqual(w1.H[BIGKEY](sw.getRef(), 'undead'), 7 + (BIG - SH) * 1.25, 'the game\'s own answer plus the difference'); assert.deepStrictEqual(seen[0], [sw.getRef(), 'undead'], 'same arguments'); }
  // the srg name of the same method is found too
  const w2 = start({ bigName: 'nmee_EnchantmentHelper_func_152377_a' }); assert.strictEqual(w2.state().bigState, 'done'); assert.deepStrictEqual(w2.state().bigHooked, ['nmee_EnchantmentHelper_func_152377_a']); assert.strictEqual(w2.H['nmee_EnchantmentHelper_func_152377_a'](trio.getRef(), 'none'), BIG * 1.25);
  // no such method: nothing is written to LvlBig (the number would be a lie), Sharpness is a plain 32767, and /brewcheck says so
  const w3 = start({ noBig: true, extraKeys: { nmee_EnchantmentHelper_getEnchantmentLevel: function () {}, nmee_EnchantmentHelper_getEnchantments: function () {} } }); assert.strictEqual(w3.state().bigState, 'failed');
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); assert.strictEqual(w3.H[ENCH](c, player, 2), true); assert.strictEqual(bigOf(c.stacks[0], 0), null, 'no LvlBig without the hook'); assert.strictEqual(c.stacks[0].getTagCompound().getTagList('ench').getCompoundTagAt(0).getShort('lvl'), SH, 'a plain 32767 Sharpness'); }
  let r = reply(w3); assert.ok(/; big levels: NOT hooked \(EnchantmentHelper keys: nmee_EnchantmentHelper_getEnchantmentLevel, nmee_EnchantmentHelper_getEnchantments\); big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits ON; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(r.lines[1]), r.lines[1]);
  r = reply(w3, 'short'); assert.ok(/the damage hook was not found: Sharpness stops at 32767/.test(r.lines[0]), r.lines[0]); assert.ok(!/damage hook/.test(reply(w, 'short').lines[0]), 'not said when it is there');
  // found later (at the next server start)
  w3.H[BIGKEY] = vanillaBonus; w3.fire('serverstart', {}); assert.strictEqual(w3.state().bigState, 'done'); assert.ok(w3.H[BIGKEY].__brewPlus13); const wrapped = w3.H[BIGKEY]; w3.fire('serverstart', {}); assert.strictEqual(w3.H[BIGKEY], wrapped, 'wrapped once');
  { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); w3.H[ENCH](c, player, 2); assert.strictEqual(bigOf(c.stacks[0], 0), BIG, 'now it is written'); }
  // a number that is already there (a double, from /brewlevel) is never lowered by Fermented Lapis
  { const keep = start({ enchant: function (container) { const item = container.stacks[0], t = new NBT(), l = new NList(); const dbl = new NBT(); dbl.setShort('id', 16); dbl.setShort('lvl', SH); dbl.setDouble('LvlBig', 1e12); l.appendTag(dbl); l.appendTag(entry(34, 5)); t.setTag('ench', l); item.setTagCompound(t); return true; } });
    const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); keep.H[ENCH](c, player, 2); assert.strictEqual(bigOf(c.stacks[0], 0), 1e12, 'a trillion stays a trillion'); assert.strictEqual(c.stacks[0].getTagCompound().getTagList('ench').getCompoundTagAt(1).getShort('lvl'), SH); }
  // trouble in the mod's own part never changes the game's answer
  [{ noEnchObj: true }, { nullEnch: true }].forEach(o2 => { const w5 = start(o2); const sw = sword([entry(16, SH, BIG)]); assert.strictEqual(w5.H[BIGKEY](sw.getRef(), 'none'), SH * 1.25, 'the game\'s own bonus when the enchantment cannot be looked up'); assert.ok(/^big levels: the damage bonus: /.test(w5.state().bigErr), w5.state().bigErr); assert.ok(/last problem: big levels: the damage bonus: /.test(reply(w5).lines[1])); });
  // books: stored enchantments get no LvlBig (it is only used in the damage hook, which reads the held item's list "ench")
  { const c = new Container(new Stack(ITEMS.book, 1, 0), lapis(3)); w.H[ENCH](c, player, 2); const l = c.stacks[0].getTagCompound().getTagList('StoredEnchantments'); for (let i = 0; i < l.tagCount(); i++) assert.ok(!l.getCompoundTagAt(i).hasKey('LvlBig'), 'a book has no LvlBig'); }
  // a second copy of the server code does not wrap it twice
  { const before = w.H[BIGKEY]; delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(SPEC); assert.strictEqual(w.H[BIGKEY], before, 'no second wrapper'); }
  // the report counts the attacks
  r = reply(w); assert.ok(/; big levels: hooked \(\d+ attacks seen, \d+ with a big bonus\); big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits ON; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(r.lines[1]), r.lines[1]);
  console.log('6f. big levels: Fermented Lapis writes LvlBig for Sharpness / Smite / Bane of Arthropods only (the short stays 32767), the damage bonus is exactly LvlBig x the worth of a level against that creature, nothing extra without a LvlBig or when it is not bigger, the game\'s own answer and arguments are the base, the srg name of the method is found, without the hook nothing is written and /brewcheck says so, found later, wrapped once, trouble never changes the game\'s answer, books get none, counted: ok');
}
// ---------------------------------------------------------------- 6g. /brewlimits: the limits on a few enchantments, on by default, off on request, per world
{
  const SH = M.SHORT_MAX, BIG = M.BIG_LEVEL;
  const lapis = (n) => { const l = new Stack(ITEMS.dye, n, 4); const t = new NBT(); t.setByte('FermentedLapis', 1); l.setTagCompound(t); return l; };
  const everything = [[16, 1], [0, 1], [3, 2], [6, 1], [19, 1], [21, 1], [33, 1], [35, 1], [49, 1], [50, 1], [51, 1], [61, 1], [62, 1], [34, 3]];
  const table = (list) => function (container, pl, id) { const item = container.stacks[0], t = new NBT(), l = new NList(); list.forEach(([i2, v2]) => { const c = new NBT(); c.setShort('id', i2); c.setShort('lvl', v2); l.appendTag(c); }); t.setTag('ench', l); item.setTagCompound(t); return true; };
  const levels = (st) => { const l = st.getTagCompound().getTagList('ench'), o = {}; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o[c.getShort('id')] = c.getShort('lvl'); } return o; };
  const enchantNow = (w) => { const c = new Container(new Stack(ITEMS.iron_sword, 1, 0), lapis(3)); w.H[ENCH](c, { creative: true }, 2); return c.stacks[0]; };
  const lim = (w, arg) => { const before = w.chat.length, ev = { command: '/brewlimits' + (arg ? ' ' + arg : ''), sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines: w.chat.slice(before) }; };
  let w = start({ enchant: table(everything) });
  // ON by default: held back where more would break things
  let sw = enchantNow(w); assert.deepStrictEqual(levels(sw), { 16: SH, 0: SH, 3: 6, 6: 1, 19: 20, 21: 100, 33: 1, 35: 100, 49: 20, 50: 1, 51: 1, 61: 3, 62: 3, 34: SH }, 'with the limits ON');
  assert.strictEqual(w.state().limits, true);
  let r = lim(w); assert.strictEqual(r.ev.preventDefault, true); assert.strictEqual(r.lines.length, 1); assert.ok(/^\u00a7eEnchantment limits are ON: Looting and Fortune stop at 100, Knockback and Punch at 20, Blast Protection at 6, Lure and Luck of the Sea at 3, Silk Touch, Infinity, Flame and Aqua Affinity at 1\. Everything else gets 32767, and Sharpness, Smite and Bane of Arthropods 2147483647\. Type \/brewlimits off to remove the limits\.$/.test(r.lines[0]), r.lines[0]);
  assert.strictEqual(w.state().limits, true, 'asking does not change it');
  // OFF: every enchantment gets the most a short can hold, from the next enchanting on; the damage ones still get LvlBig
  r = lim(w, 'off'); assert.strictEqual(w.state().limits, false); assert.ok(/^\u00a7cEnchantment limits are OFF: the next enchanting gives EVERY enchantment 32767 \(Sharpness, Smite and Bane of Arthropods 2147483647\)\. Some of these can freeze the game \(a Knockback of 32767 throws things across the world\)\. Type \/brewlimits on to put the limits back\.$/.test(r.lines[0]), r.lines[0]);
  const before = levels(sw); assert.deepStrictEqual(levels(sw), before, 'what was enchanted before is left as it was');
  sw = enchantNow(w); const all = levels(sw); Object.keys(all).forEach(k => assert.strictEqual(all[k], SH, 'limits OFF: enchantment ' + k + ' gets 32767')); assert.strictEqual(Object.keys(all).length, 14);
  assert.ok(/; big potions: hooked \(0 drunk, 0 raised\); attack damage cap: lifted attackDamage; Fermented Glowstone \+16 each \(0 used\); limits OFF; stacking ON: hooked \(0 enchanted items offered, 0 merges\)$/.test(reply(w).lines[1]), reply(w).lines[1]);
  r = lim(w, 'on'); assert.strictEqual(w.state().limits, true); assert.ok(/limits are ON/.test(r.lines[0])); sw = enchantNow(w); assert.strictEqual(levels(sw)[19], 20, 'back to the limits'); assert.strictEqual(levels(sw)[3], 6);
  // upper case works; anything else is not ours
  r = lim(w, 'OFF'); assert.strictEqual(w.state().limits, false); lim(w, 'on');
  ['maybe', 'on off', 'off now'].forEach(a => { const x = lim(w, a); assert.strictEqual(x.ev.preventDefault, false, a); assert.strictEqual(x.lines.length, 0); assert.strictEqual(w.state().limits, true); });
  { const ev = { command: '/brewlimitsx', sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); assert.strictEqual(ev.preventDefault, false); }
  { const ev = { command: 'brewlimits off', sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); assert.strictEqual(w.state().limits, false, 'without the slash too'); assert.strictEqual(ev.preventDefault, true); }
  assert.strictEqual(reply(w, 'short').ev.preventDefault, true, '/brewcheck is untouched');
  // a new world starts with the limits ON again
  w = start({ enchant: table(everything) }); assert.strictEqual(w.state().limits, true);
  // books: the same limits
  { const w6 = start({ enchant: function (container) { const item = container.stacks[0], t = new NBT(), l = new NList(); item.item = ITEMS.enchanted_book; [[21, 1], [16, 1]].forEach(([i2, v2]) => { const c = new NBT(); c.setShort('id', i2); c.setShort('lvl', v2); l.appendTag(c); }); t.setTag('StoredEnchantments', l); item.setTagCompound(t); return true; } }); const c = new Container(new Stack(ITEMS.book, 1, 0), lapis(3)); w6.H[ENCH](c, { creative: true }, 2); const l = c.stacks[0].getTagCompound().getTagList('StoredEnchantments'); assert.deepStrictEqual([l.getCompoundTagAt(0).getShort('lvl'), l.getCompoundTagAt(1).getShort('lvl')], [100, SH]); }
  console.log('6g. /brewlimits: ON by default (Looting and Fortune 100, Knockback and Punch 20, Blast Protection 6, Lure and Luck of the Sea 3, one-level ones 1, the rest 32767), OFF gives everything 32767 from the next enchanting, ON again, upper case, other words are not ours, a new world starts ON, books too, reported in /brewcheck: ok');
}
// ---------------------------------------------------------------- 6h. stacking: an item that is already enchanted can go back into the enchanting table, and what the table adds goes on top
{
  ITEMS.iron_sword.enchantable = true; ITEMS.book.enchantable = true; ITEMS.enchanted_book.enchantable = false;
  const SH = M.SHORT_MAX, BIG = M.BIG_LEVEL;
  const entry = (id, lvl, big) => { const c = new NBT(); c.setShort('id', id); c.setShort('lvl', lvl); if (big !== undefined) c.setInteger('LvlBig', big); return c; };
  const sword = (entries, named) => { const s2 = new Stack(ITEMS.iron_sword, 1, 0), t = new NBT(), l = new NList(); entries.forEach(e => l.appendTag(e)); t.setTag('ench', l); if (named) { const d = new NBT(); d.setByte('x', 1); t.setTag('display', d); } s2.setTagCompound(t); return s2; };
  const plainLapis = (n) => new Stack(ITEMS.dye, n, 4);
  const fermLapis = (n) => { const l = new Stack(ITEMS.dye, n, 4), t = new NBT(); t.setByte('FermentedLapis', 1); l.setTagCompound(t); return l; };
  const listOf = (stack) => { const l = stack.getTagCompound().getTagList('ench'), o = []; for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); o.push([c.getShort('id'), c.getShort('lvl'), c.hasKey('LvlBig', 99) ? c.getDouble('LvlBig') : null]); } return o; };
  const mk = (o2) => start(Object.assign({ enchant: 'table' }, o2));
  const player = { creative: false, xp: 40 };
  const cmd = (w, text) => { const before = w.chat.length, ev = { command: text, sender: { addChatMessage: c => w.chat.push(c.text) }, preventDefault: false }; w.fire('processcommand', ev); return { ev, lines: w.chat.slice(before) }; };
  // 1. the table offers something for an enchanted item: it is handed over without its tag, the very same tag is back afterwards, and the screen update in between is told about the REAL item
  let w = mk(), item = sword([entry(16, 3), entry(34, 2)], true), t = new Table(item, plainLapis(5)); const tagBefore = item.tag;
  w.H[CRAFT](t.getRef());
  assert.deepStrictEqual(t.levels, [8, 17, 30], 'offers for an enchanted item'); assert.strictEqual(item.tag, tagBefore, 'the very same tag is back'); assert.deepStrictEqual(listOf(item), [[16, 3, null], [34, 2, null]]); assert.ok(item.tag.hasKey('display', 10), 'the other tags are back too'); assert.strictEqual(w.state().stackSeen, 1);
  assert.deepStrictEqual(t.sent, [{ item: true, enchanted: true, n: 2, named: true }], 'the screen update saw the enchanted item, not the bare one');
  // a screen update outside of that call is the game's own
  w.H[DETECT](t.getRef()); assert.strictEqual(t.sent.length, 2); assert.strictEqual(t.sent[1].enchanted, true);
  // without the screen hook the update inside sees the bare item (it can flicker for a tick): said in the report, and the tag is back all the same
  { const w2 = mk({ noSend: true }), it2 = sword([entry(16, 3)]), t2 = new Table(it2, plainLapis(3)); w2.H[CRAFT](t2.getRef()); assert.deepStrictEqual(t2.sent, [{ item: true, enchanted: false, n: 0, named: false }], 'documented: without the hook the update sees the bare item'); assert.ok(it2.tag.hasKey('ench', 9)); assert.deepStrictEqual(t2.levels, [8, 17, 30]); assert.ok(/no screen hook: the item may flicker/.test(reply(w2).lines[1]), reply(w2).lines[1]); }
  // an item with no enchantments is not touched at all; no item, nothing happens
  { const it3 = new Stack(ITEMS.iron_sword, 1, 0), t3 = new Table(it3, null); w.H[CRAFT](t3.getRef()); assert.deepStrictEqual(t3.levels, [8, 17, 30]); assert.strictEqual(it3.tag, null); assert.strictEqual(w.state().stackSeen, 1, 'not counted: nothing was handed over'); const named = new Stack(ITEMS.iron_sword, 1, 0), nt0 = new NBT(), nd = new NBT(); nd.setByte('x', 1); nt0.setTag('display', nd); named.setTagCompound(nt0); w.H[CRAFT](new Table(named, null).getRef()); assert.strictEqual(w.state().stackSeen, 1, 'a name is not enchantments: nothing handed over'); assert.strictEqual(named.tag, nt0); const t4 = new Table(null, null); w.H[CRAFT](t4.getRef()); assert.deepStrictEqual(t4.levels, [0, 0, 0]); }
  // 2. the same game without stacking: refused, as in the base game; a book that is already enchanted never gets offers, and an item the game never enchants stays refused (its tag is back)
  { const w5 = mk(); cmd(w5, '/brewstack off'); const it5 = sword([entry(16, 3)]), t5 = new Table(it5, plainLapis(3)); w5.H[CRAFT](t5.getRef()); assert.deepStrictEqual(t5.levels, [0, 0, 0], 'stacking OFF: refused'); assert.strictEqual(w5.state().stackSeen, 0);
    const book = new Stack(ITEMS.enchanted_book, 1, 0), bt = new NBT(), sl = new NList(); sl.appendTag(entry(16, 3)); bt.setTag('StoredEnchantments', sl); book.setTagCompound(bt); const t6 = new Table(book, plainLapis(3)); w.H[CRAFT](t6.getRef()); assert.deepStrictEqual(t6.levels, [0, 0, 0], 'an enchanted book is never offered anything'); assert.strictEqual(book.tag, bt);
    const apple = new Stack(ITEMS.apple, 1, 0), at2 = new NBT(), al = new NList(); al.appendTag(entry(16, 3)); at2.setTag('ench', al); apple.setTagCompound(at2); const t7 = new Table(apple, plainLapis(3)); w.H[CRAFT](t7.getRef()); assert.deepStrictEqual(t7.levels, [0, 0, 0], 'an apple is not enchantable even without its tag'); assert.strictEqual(apple.tag, at2, 'and its tag is back'); }
  // 3. enchanting the enchanted sword: the old enchantments stay, the new ones are added, one entry per enchantment with the levels added up, the offers are there again, the other tags stay
  assert.strictEqual(w.H[ENCH](t.getRef(), player, 2), true); assert.strictEqual(w.state().stackMerged, 1); assert.strictEqual(t.stacks[1].stackSize, 2, 'three lapis taken');
  assert.deepStrictEqual(listOf(item), [[16, 6, null], [34, 2, null], [19, 2, null], [35, 3, null], [21, 2, null], [62, 2, null], [33, 1, null], [0, 4, null], [51, 1, null]], 'Sharpness 3 + 3 = 6, the others added in the order they appeared'); assert.deepStrictEqual(t.levels, [8, 17, 30], 'still offered: stack again'); assert.ok(item.tag.hasKey('display', 10), 'the name is still there');
  // again and again with plain lapis: Sharpness keeps adding up (3 + 3 + 3 + 3 + 3)
  for (let i = 0; i < 3; i++) { t.stacks[1] = plainLapis(5); assert.strictEqual(w.H[ENCH](t.getRef(), player, 0), true); }
  assert.strictEqual(listOf(item)[0][1], 15, 'Sharpness 6 + 3 + 3 + 3'); assert.strictEqual(listOf(item).length, 9, 'still one entry per enchantment'); assert.strictEqual(w.state().stackMerged, 4);
  // a fresh sword: nothing was repeated, the list is left exactly as the game made it
  { const fresh = new Stack(ITEMS.iron_sword, 1, 0), tf = new Table(fresh, plainLapis(3)); w.H[CRAFT](tf.getRef()); const merged0 = w.state().stackMerged; assert.strictEqual(w.H[ENCH](tf.getRef(), player, 0), true); assert.deepStrictEqual(listOf(fresh).map(x => x[0]), [16, 19, 35, 21, 62, 33, 0, 51]); assert.strictEqual(w.state().stackMerged, merged0, 'no merge when nothing repeats'); }
  // the game refused (one lapis for a three-lapis button): nothing is merged, whatever the list looks like
  { const it = sword([entry(16, 3), entry(16, 2)]), tr = new Table(it, plainLapis(1)); w.H[CRAFT](tr.getRef()); const m0 = w.state().stackMerged; assert.strictEqual(w.H[ENCH](tr.getRef(), player, 2), false); assert.strictEqual(listOf(it).length, 2, 'the list is left alone'); assert.strictEqual(w.state().stackMerged, m0); }
  // creative: no lapis, no experience
  { const it = sword([entry(16, 3)]), tc = new Table(it, null); w.H[CRAFT](tc.getRef()); assert.strictEqual(w.H[ENCH](tc.getRef(), { creative: true }, 2), true); assert.strictEqual(listOf(it)[0][1], 6); }
  // 4. the ceilings: the limits' caps (Looting 100) while ON, the short's biggest value (32767) when OFF
  { const it = sword([entry(21, 99)]), tl = new Table(it, plainLapis(3)); w.H[CRAFT](tl.getRef()); w.H[ENCH](tl.getRef(), player, 0); assert.deepStrictEqual(listOf(it)[0], [21, 100, null], 'limits ON: Looting stops at 100');
    const wo = mk(); cmd(wo, '/brewlimits off'); const it2 = sword([entry(21, 99)]), tl2 = new Table(it2, plainLapis(3)); wo.H[CRAFT](tl2.getRef()); wo.H[ENCH](tl2.getRef(), player, 0); assert.deepStrictEqual(listOf(it2)[0], [21, 101, null], 'limits OFF: 99 + 2');
    const it3 = sword([entry(34, SH - 1)]), tl3 = new Table(it3, plainLapis(3)); wo.H[CRAFT](tl3.getRef()); wo.H[ENCH](tl3.getRef(), { xp: 40, table: [[34, 5]] }, 0); assert.deepStrictEqual(listOf(it3)[0], [34, SH, SH + 4], 'the short stays at 32767 (what the game reads), the number goes on in LvlBig (32766 + 5)'); }
  // the damage enchantments go beyond the short when the damage hook is there: the real level is kept in LvlBig
  { const it = sword([entry(16, SH)]), tb = new Table(it, plainLapis(3)); w.H[CRAFT](tb.getRef()); w.H[ENCH](tb.getRef(), { xp: 40, table: [[16, 3]] }, 0); assert.deepStrictEqual(listOf(it)[0], [16, SH, SH + 3], 'Sharpness 32767 + 3 is kept in LvlBig');
    const it2 = sword([entry(16, SH, BIG - 2)]), tb2 = new Table(it2, plainLapis(3)); w.H[CRAFT](tb2.getRef()); w.H[ENCH](tb2.getRef(), { xp: 40, table: [[16, 5]] }, 0); assert.deepStrictEqual(listOf(it2)[0], [16, SH, BIG + 3], 'no ceiling any more: (BIG - 2) + 5');
    const wn = mk({ noBig: true }), it3 = sword([entry(16, SH)]), tb3 = new Table(it3, plainLapis(3)); wn.H[CRAFT](tb3.getRef()); wn.H[ENCH](tb3.getRef(), { xp: 40, table: [[16, 3]] }, 0); assert.deepStrictEqual(listOf(it3)[0], [16, SH, null], 'without the damage hook nothing is written to LvlBig'); }
  // a number that is already a double (from /brewlevel) is added to, not lost
  { const bigD = new NBT(); bigD.setShort('id', 16); bigD.setShort('lvl', SH); bigD.setDouble('LvlBig', 1e12); const it = sword([bigD]), tb = new Table(it, plainLapis(3)); w.H[CRAFT](tb.getRef()); w.H[ENCH](tb.getRef(), { xp: 40, table: [[16, 3]] }, 0); assert.deepStrictEqual(listOf(it)[0], [16, SH, 1e12 + 3], 'a trillion + 3'); }
  // the fermented lapis on top of stacking: added up first, then every enchantment to its cap
  { const it = sword([entry(16, 3), entry(34, 2)]), tf = new Table(it, fermLapis(5)); w.H[CRAFT](tf.getRef()); assert.strictEqual(w.H[ENCH](tf.getRef(), player, 2), true);
    assert.deepStrictEqual(listOf(it), [[16, SH, BIG], [34, SH, null], [19, 20, null], [35, 100, null], [21, 100, null], [62, 3, null], [33, 1, null], [0, SH, null], [51, 1, null]], 'with the limits ON'); }
  // a plain book becomes an enchanted book (stored enchantments), as in the base game
  { const book = new Stack(ITEMS.book, 1, 0), tbk = new Table(book, plainLapis(3)); w.H[CRAFT](tbk.getRef()); assert.deepStrictEqual(tbk.levels, [8, 17, 30]); assert.strictEqual(w.H[ENCH](tbk.getRef(), player, 0), true); assert.strictEqual(book.item, ITEMS.enchanted_book); assert.strictEqual(book.tag.getTagList('StoredEnchantments').tagCount(), 8); }
  // 5. when something goes wrong: the game still does its own work, the tag is always put back
  { const w6 = mk({ craft: function (selfRaw) { const t8 = unraw(selfRaw); if (t8.boom) throw new Error('game boom'); t8.levels = [8, 17, 30]; } }); const it = sword([entry(16, 3)], true), t8 = new Table(it, plainLapis(3)), tg = it.tag; t8.boom = true;
    assert.throws(() => w6.H[CRAFT](t8.getRef()), /game boom/); assert.strictEqual(it.tag, tg, 'the game threw: the tag is back all the same'); t8.boom = false; w6.H[CRAFT](t8.getRef()); assert.deepStrictEqual(t8.levels, [8, 17, 30], 'and the next call works (nothing is stuck)'); assert.strictEqual(it.tag, tg); }
  { const w7 = mk(); const it = sword([entry(16, 3)]), t9 = new Table(it, plainLapis(3)); t9.getSlot = undefined; w7.H[CRAFT](t9.getRef()); assert.deepStrictEqual(t9.levels, [0, 0, 0], 'the game\'s own answer: it cannot look, so the item is refused as before'); assert.ok(/^stacking: looking at the item in the table: getSlot is missing/.test(w7.state().stackErr), w7.state().stackErr); assert.ok(it.tag.hasKey('ench', 9));
    assert.ok(/stacking ON: hooked \(0 enchanted items offered, 0 merges, last problem: stacking: looking at the item in the table: getSlot is missing\)$/.test(reply(w7).lines[1]), reply(w7).lines[1]); }
  { const w8 = mk({ noSend: true }); const it = sword([entry(16, 3)]), tg = it.tag, t10 = new Table(it, plainLapis(3)); let calls = 0; it.setTagCompound = function (x) { calls++; if (calls === 2) throw new Error('boom once'); this.tag = unraw(x); }; w8.H[CRAFT](t10.getRef()); assert.strictEqual(it.tag, tg, 'putting the tag back is tried twice'); assert.strictEqual(calls, 3); assert.strictEqual(w8.state().stackErr, ''); }
  { const w9 = mk({ noSend: true }); const it = sword([entry(16, 3)]), t11 = new Table(it, plainLapis(3)); it.setTagCompound = function (x) { if (x === null || x === undefined) { this.tag = null; return; } throw new Error('never'); }; w9.H[CRAFT](t11.getRef()); assert.ok(/^stacking: could not put the tag back: never/.test(w9.state().stackErr), w9.state().stackErr); }
  { const w10 = mk(); const it = sword([entry(16, 3)]), t12 = new Table(it, plainLapis(3)); it.setTagCompound = function (x) { if (x === null) throw new Error('cannot strip'); this.tag = unraw(x); }; w10.H[CRAFT](t12.getRef()); assert.ok(it.tag.hasKey('ench', 9), 'a tag that cannot be taken off stays on'); assert.ok(/^stacking: looking at the item in the table: cannot strip/.test(w10.state().stackErr), w10.state().stackErr); }
  { // the game's craft calling itself again while the item is bare: the inner call is the game's own and the outer call puts the tag back
    let w11; w11 = mk({ craft: function (selfRaw) { const t13 = unraw(selfRaw); if (!t13.nested) { t13.nested = true; w11.H[CRAFT](selfRaw); } t13.levels = [8, 17, 30]; w11.H[DETECT](selfRaw); } }); const it = sword([entry(16, 3)]), tg = it.tag, t13 = new Table(it, plainLapis(3)); w11.H[CRAFT](t13.getRef()); assert.strictEqual(w11.state().stackSeen, 1, 'the inner call was not counted'); assert.strictEqual(it.tag, tg); assert.deepStrictEqual(t13.levels, [8, 17, 30]); assert.deepStrictEqual(t13.sent.map(x => x.enchanted), [true, true], 'after the inner call the screen update still gets the real item'); }
  { // a merge that cannot be done: the game's own enchanting stands (the duplicates stay), the answer is the game's, the problem is reported under stacking and the enchanting report stays clean
    let w12, real; w12 = mk({ enchant: function (selfRaw, pl, id) { const r = real(selfRaw, pl, id); unraw(selfRaw).stacks[0].getTagCompound = () => { throw new Error('nbt boom'); }; return r; } }); real = makeTableEnchant(w12.H);
    const it = sword([entry(16, 3)]), t14 = new Table(it, plainLapis(3)); w12.H[CRAFT](t14.getRef()); assert.strictEqual(w12.H[ENCH](t14.getRef(), player, 0), true, 'the game\'s answer'); assert.ok(/^stacking: adding the levels up: nbt boom/.test(w12.state().stackErr), w12.state().stackErr); assert.strictEqual(w12.state().enchErr, '', 'not an enchanting problem'); assert.strictEqual(w12.state().stackMerged, 0);
    assert.strictEqual(it.tag.getTagList('ench').tagCount(), 9, 'the game\'s list is left as it made it: 1 + 8 entries'); }
  { // stacking OFF leaves the game's own list alone: a list with the same enchantment twice (the game's own doing) stays as it is; ON adds the two up
    const off = mk(); cmd(off, '/brewstack off'); const on = mk(); const twice = { xp: 40, table: [[16, 3], [16, 2]] };
    const a = new Stack(ITEMS.iron_sword, 1, 0), ta = new Table(a, plainLapis(3)); off.H[CRAFT](ta.getRef()); off.H[ENCH](ta.getRef(), twice, 0); assert.deepStrictEqual(listOf(a).map(x => x[1]), [3, 2], 'OFF: two entries, as the game made them');
    const b = new Stack(ITEMS.iron_sword, 1, 0), tb = new Table(b, plainLapis(3)); on.H[CRAFT](tb.getRef()); on.H[ENCH](tb.getRef(), twice, 0); assert.deepStrictEqual(listOf(b).map(x => x[1]), [5], 'ON: one entry, 3 + 2'); }
  // 6. the commands: /brewstack says what it is, on and off, upper case, anything else is not ours; per world
  { const w13 = mk(); let r = cmd(w13, '/brewstack'); assert.strictEqual(r.ev.preventDefault, true); assert.strictEqual(r.lines.length, 1); assert.ok(/^\u00a7aStacking is ON: an item that is already enchanted can go back into the enchanting table, and what you get is added on top: new enchantments are added, the same enchantment gets its levels added up \(never above the limits: \/brewlimits\)\. An enchanted book still cannot be enchanted again\. Type \/brewstack off to turn it off\.$/.test(r.lines[0]), r.lines[0]);
    r = cmd(w13, '/brewstack off'); assert.strictEqual(w13.state().stack, false); assert.ok(/^\u00a7eStacking is OFF: the enchanting table works as in the base game and refuses an item that is already enchanted\. Type \/brewstack on to turn it on\.$/.test(r.lines[0]), r.lines[0]); assert.ok(/; stacking OFF: hooked \(/.test(reply(w13).lines[1]));
    r = cmd(w13, '/brewstack on'); assert.strictEqual(w13.state().stack, true); assert.ok(/Stacking is ON/.test(r.lines[0])); cmd(w13, '/BREWSTACK OFF'); assert.strictEqual(w13.state().stack, false); cmd(w13, 'brewstack on'); assert.strictEqual(w13.state().stack, true, 'without the slash too');
    ['maybe', 'on off', 'off now'].forEach(a => { const x = cmd(w13, '/brewstack ' + a); assert.strictEqual(x.ev.preventDefault, false, a); assert.strictEqual(x.lines.length, 0); assert.strictEqual(w13.state().stack, true); }); assert.strictEqual(cmd(w13, '/brewstackx').ev.preventDefault, false);
    assert.strictEqual(start().state().stack, true, 'a new world starts with stacking ON'); }
  // 7. a game without that method of the table: said, and the item is refused as before
  { const wn = mk({ noStack: true }); assert.strictEqual(wn.state().stackState, 'failed'); const r = cmd(wn, '/brewstack'); assert.ok(/^\u00a7cStacking is NOT available: the game's enchanting table method was not found \(keys: nmi_ContainerEnchantment_enchantItem\), so an enchanted item is still refused by the table\.$/.test(r.lines[0]), r.lines[0]);
    assert.ok(/; stacking ON: NOT hooked \(ContainerEnchantment keys: nmi_ContainerEnchantment_enchantItem\)$/.test(reply(wn).lines[1]), reply(wn).lines[1]); assert.ok(/the enchanting table update was not found: stacking will not work/.test(reply(wn, 'short').lines[0]), reply(wn, 'short').lines[0]); assert.ok(!/stacking will not work/.test(reply(w, 'short').lines[0]), 'not said when it is there');
    const late = function (selfRaw) { const t15 = unraw(selfRaw); t15.levels = enchantable(t15.stacks[0]) ? [8, 17, 30] : [0, 0, 0]; };
    { const wq = mk({ noStack: true }); wq.H[CRAFT] = late; assert.strictEqual(wq.state().stackState, 'failed'); reply(wq); assert.strictEqual(wq.state().stackState, 'done', '/brewcheck looks again by itself'); assert.ok(wq.H[CRAFT].__brewPlus13); }
    /* the server code looks ModAPI up when it runs: in the game there is one world, here it is the one that was created last */
    global.ModAPI = wn.api; wn.H[CRAFT] = late; wn.fire('serverstart', {}); assert.strictEqual(wn.state().stackState, 'done', 'found at the next start'); assert.ok(wn.H[CRAFT].__brewPlus13); const wrapped = wn.H[CRAFT]; wn.fire('serverstart', {}); assert.strictEqual(wn.H[CRAFT], wrapped, 'wrapped once'); }
  // a second copy of the server code does not wrap it twice
  { const before = w.H[CRAFT], beforeD = w.H[DETECT]; delete globalThis.__brewPlus13; global.ModAPI = w.api; M.brewServerMain(SPEC); assert.strictEqual(w.H[CRAFT], before); assert.strictEqual(w.H[DETECT], beforeD); }
  console.log('6h. stacking: an enchanted item gets offers (handed over without its tag, the same tag back in a finally, the screen update sees the real item), refused with /brewstack off or for a book / an unenchantable item, the table\'s new enchantments are merged into one entry each with the levels added up (3+3+3..., Looting 100 while the limits are ON, 32767 at most, LvlBig only with the damage hook), the other tags stay, fermented lapis on top, creative, a plain book, every failure leaves the game\'s own work and puts the tag back (twice tried, reported), nested calls, commands, not available / found later / wrapped once: ok');
}
// ---------------------------------------------------------------- 7. the client part: the box, the queued server code, /brewing, the numerals
function client(o) {
  o = o || {}; delete require.cache[FILE]; delete globalThis.__brewPlus13;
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
  let c = client(); assert.ok(c.banners.some(b => /Brewing\+ v13 loaded\. Glowstone dust raises a potion one level in a brewing stand; Fermented Glowstone adds 16 levels each \(stack them, up to level 128\), Fermented Redstone makes it last as long as the game can count, Fermented Lapis in an enchanting table gives huge enchantment levels, and enchantments stack: an enchanted item can go back into the table\. Type \/brewlevel to set ANY level on the potion or enchanted item in your hand\./.test(b.text) && /#2e7d32/.test(b.css)));
  assert.strictEqual(c.appended.length, 1, 'the server code is queued once'); assert.strictEqual(c.appended[0], M.serverSource()); assert.ok(!c.appended[0].includes('require('), 'no outside references');
  let ev = c.type('/brewing'); assert.strictEqual(ev.preventDefault, true); assert.ok(c.plain().some(t => /Server part: queued \(\d+ chars\) for the server worker\./.test(t)), c.plain().join('|')); assert.ok(c.plain().some(t => /Level numerals: not found/.test(t)));
  assert.deepStrictEqual(c.sent, ['/brewcheck'], 'the server is asked what it found'); assert.ok(c.plain().some(t => /Asking the server what it found \(four lines follow/.test(t))); assert.ok(c.plain().some(t => /the game makes level II with the first glowstone dust/.test(t)));
  assert.strictEqual(c.type('/forge').preventDefault, false); assert.strictEqual(c.type('say hi').preventDefault, false); assert.strictEqual(c.type('/brewingx').preventDefault, false);
  // five seconds after you join a world the mod asks its server part by itself (one short line comes back), once per join, never before, not when you are not in a world
  c = client(); c.fire('update'); for (let i = 0; i < 99; i++) c.fire('update'); assert.deepStrictEqual(c.sent, [], 'not yet (100 game ticks, the join tick included)'); c.fire('update'); assert.deepStrictEqual(c.sent, ['/brewcheck short'], '100 ticks after the join tick = 5 seconds'); for (let i = 0; i < 300; i++) c.fire('update'); assert.deepStrictEqual(c.sent, ['/brewcheck short'], 'once');
  global.ModAPI.player = undefined; c.fire('update'); global.ModAPI.player = { sendChatMessage: (x) => c.sent.push(x) }; for (let i = 0; i < 101; i++) c.fire('update'); assert.deepStrictEqual(c.sent, ['/brewcheck short', '/brewcheck short'], 'and once again for the next world');
  c = client({ out: true }); for (let i = 0; i < 300; i++) c.fire('update'); assert.deepStrictEqual(c.sent, [], 'outside a world nothing is asked'); global.ModAPI.player = { sendChatMessage: (x) => c.sent.push(x) }; global.ModAPI.world = {}; c.fire('update'); for (let i = 0; i < 99; i++) c.fire('update'); assert.deepStrictEqual(c.sent, [], 'not yet'); c.fire('update'); assert.deepStrictEqual(c.sent, ['/brewcheck short']);
  c = client({ late: true }); for (let i = 0; i < 120; i++) c.fire('update'); assert.deepStrictEqual(c.sent, ['/brewcheck short'], 'also when the server code could not be queued: the answer (or "Unknown command") shows it');
  c = client(); c.type('/brewing'); assert.ok(c.plain().some(t => /^Commands: \/brewing \(this; \/brewing report opens text to copy\), \/brewcheck \(what the server found\), \/brewlevel \(ANY level on what you hold\), \/brewstep \(levels per Fermented Glowstone\), \/brewtalk \(stands say what they do\), \/brewlimits \(enchantment limits\), \/brewstack \(stacking in the enchanting table\)\.$/.test(t)), c.plain().join('|'));
  c = client(); c.type('/brewing'); assert.ok(c.plain().some(t => /if you see "Unknown command" or nothing follows, the server part is not running: in Mods click Clear All Mods, add your mods again, reload/.test(t)));
  // the server already started: too late, said
  c = client({ late: true }); c.type('/brewing'); assert.ok(c.plain().some(t => /TOO LATE: the singleplayer server already started before this mod loaded/.test(t))); assert.strictEqual(c.appended.length, 0);
  c = client({ noDs: true }); c.type('/brewing'); assert.ok(c.plain().some(t => /unavailable: ModAPI\.dedicatedServer\.appendCode is missing/.test(t)));
  // a new world: the code is queued again once the old world is left
  c = client({ late: true }); c.ds._data.length = 0; c.fire('update'); global.ModAPI.player = undefined; c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'queued again after leaving the world'); c.fire('update'); c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'but only once'); global.ModAPI.player = {}; c.fire('update'); global.ModAPI.player = undefined; c.fire('update'); assert.strictEqual(c.ds._data.length, 1, 'a second visit to a world with the code still queued does not queue it a second time'); c.type('/brewing'); assert.ok(c.plain().some(t => /\(queued again 1x\)/.test(t)));
  // loaded twice (the old v1 entry still in the list): said clearly, the second copy does not start
  c = client({ window: { __brewPlusRunning: 'v12' } }); assert.ok(c.banners.some(b => /Brewing\+ is loaded TWICE \(v12 is already running, and this is v13\): in Mods delete the OLD Brewing\+ entry \(the one whose link does not end in \?v=13\)/.test(b.text) && /#b71c1c/.test(b.css))); assert.deepStrictEqual(Object.keys(c.listeners), ['update'], 'the second copy listens to nothing but the world join (to say it in the chat)'); assert.strictEqual(c.appended.length, 0, 'it queues no server code'); assert.strictEqual(c.sent.length, 0);
  c.fire('update'); assert.strictEqual(c.plain().filter(t => /Brewing\+ v13 did NOT start: Brewing\+ v12 is also in your Mods list and runs instead, so potions will not go past level II\. In Mods click Clear All Mods/.test(t)).length, 1, 'said in the chat when you are in a world: ' + c.plain().join('|')); c.fire('update'); c.fire('update'); assert.strictEqual(c.plain().length, 1, 'once'); assert.deepStrictEqual(c.sent, [], 'and it does not ask the server anything');
  c = client({ window: { __brewPlusRunning: 'v12' }, out: true }); c.fire('update'); assert.deepStrictEqual(c.plain(), [], 'not in a world: nothing yet'); global.ModAPI.player = {}; global.ModAPI.world = {}; c.fire('update'); assert.strictEqual(c.plain().length, 1, 'the moment you are');
  // not the Injector
  delete require.cache[FILE]; global.document = { body: { appendChild(e) { c.banners.push({ text: e.textContent }); } }, createElement: () => ({ style: {}, textContent: '' }) }; c.banners.length = 0; global.ModAPI = { flavour: 'other' }; require(FILE); assert.ok(c.banners.some(b => /Brewing\+ cannot run here/.test(b.text)));
  console.log('7. the client: a green box, the server code queued once (and again for the next world, once), "too late" and "no appendCode" said, /brewing says it and asks the server, other commands untouched, a second copy (the old v1 entry) says what to delete and does not start, not the Injector = a red box: ok');
}
// ---------------------------------------------------------------- 8. levels above IV get numerals (the game has words up to IV)
{
  const words = { 'potion.potency.1': 'II', 'potion.potency.2': 'III', 'potion.potency.3': 'IV' };
  const table = {}; table.nmu_StatCollector_translateToLocal = function (key) { const w = words[key.text]; return w !== undefined ? { text: w } : key; };      // the game: the words it has, or the very key back
  const c = client({ hooks: table }); const T = table.nmu_StatCollector_translateToLocal; global.ModAPI.util.unstr = (x) => (x && x.text !== undefined ? x.text : x); global.ModAPI.util.str = (t) => ({ text: t });       // the game's strings are not JavaScript strings
  assert.ok(T.__brewPotency, 'hooked'); c.type('/brewing'); assert.ok(c.plain().some(t => /Level numerals: hooked nmu_StatCollector_translateToLocal/.test(t)));
  const ask = (s) => { const k = { text: s }; const r = T(k); return r.text; };
  assert.strictEqual(ask('potion.potency.1'), 'II', 'the game\'s own words are kept'); assert.strictEqual(ask('potion.potency.3'), 'IV'); assert.strictEqual(ask('potion.potency.4'), 'V', 'amplifier 4 = level V'); assert.strictEqual(ask('potion.potency.9'), 'X'); assert.strictEqual(ask('potion.potency.127'), 'CXXVIII', 'the top');
  assert.strictEqual(ask('gui.done'), 'gui.done', 'any other missing key stays as it is'); assert.strictEqual(ask('potion.potency.x'), 'potion.potency.x'); assert.strictEqual(ask('potion.potency.'), 'potion.potency.'); assert.strictEqual(ask('potion.potency.4x'), 'potion.potency.4x');
  c.chat.length = 0; c.type('/brewing'); assert.ok(c.plain().some(t => /Level numerals: hooked nmu_StatCollector_translateToLocal \(used 3x\)/.test(t)), c.plain().join('|'));
  // enchantment levels: the game has words for 1 to 10; from 11 on the key comes back untouched and becomes a plain number (a level 1000 sword is shown as Sharpness 1000)
  assert.strictEqual(ask('enchantment.level.11'), '11'); assert.strictEqual(ask('enchantment.level.1000'), '1000'); assert.strictEqual(ask('enchantment.level.100'), '100'); assert.strictEqual(ask('enchantment.level.5'), 'V', 'a key that comes back for 1 to 10 (a game without the words) is the numeral'); assert.strictEqual(ask('enchantment.level.x'), 'enchantment.level.x'); assert.strictEqual(ask('enchantment.level.'), 'enchantment.level.'); assert.strictEqual(ask('enchantment.level.0'), 'enchantment.level.0', 'level 0 is left alone');
  assert.strictEqual(ask('potion.potency.4'), 'V', 'and the potion words are as before');
  // a game that has no such method: said
  const d = client({ hooks: { other_Thing_method() {} } }); d.type('/brewing'); assert.ok(d.plain().some(t => /Level numerals: not found \(no StatCollector\.translateToLocal in the hook table\): levels above IV show as potion\.potency\.N/.test(t)));
  // the hook never breaks the game: a result that cannot be read as text
  const t2 = { nmu_StatCollector_translateToLocal: function () { return { weird: true }; } }; client({ hooks: t2 }); assert.deepStrictEqual(t2.nmu_StatCollector_translateToLocal({ text: 'potion.potency.5' }), { weird: true });
  // the cost: a key that the game translated is passed through without being looked at
  let looked = 0; const t3 = { nmu_StatCollector_translateToLocal: function () { return { text: 'translated' }; } }; client({ hooks: t3 }); const orig = global.ModAPI.util.unstr; global.ModAPI.util.unstr = (x) => { looked++; return orig(x); }; for (let i = 0; i < 1000; i++) t3.nmu_StatCollector_translateToLocal({ text: 'x' + i }); assert.strictEqual(looked, 0, 'a translated key is not even read');
  console.log('8. levels above IV: a key the game gives back untouched (potion.potency.N) becomes the numeral (V ... CXXVIII), the game\'s own words and every other key stay, nothing is looked at for a key that was translated, a result that cannot be read is passed on: ok');
}
// ---------------------------------------------------------------- 8b. the real number on the tooltip: the game asks for "enchantment.level.32767" once per enchantment whose short is 32767, in the order of the list
{
  const SH = 32767, BIG = 2147483647;
  const entry = (id, lvl, big) => { const c = new NBT(); c.setShort('id', id); c.setShort('lvl', lvl); if (big !== undefined) c.setInteger('LvlBig', big); return c; };
  const item = (entries, key) => { const s2 = new Stack(ITEMS.iron_sword, 1, 0), t = new NBT(), l = new NList(); entries.forEach(e => l.appendTag(e)); t.setTag(key || 'ench', l); s2.setTagCompound(t); return s2; };
  const words = { 'enchantment.level.1': 'I', 'enchantment.level.2': 'II', 'enchantment.level.3': 'III', 'enchantment.level.4': 'IV', 'enchantment.level.5': 'V' };
  const make = (extra) => {
    const table = {};
    table.nmu_StatCollector_translateToLocal = function (key) { return words[key] !== undefined ? words[key] : key; };            // plain strings here: the key itself when the game has no words for it
    let tipCalls = 0;
    // the game building an item's tooltip: for every enchantment of the list "ench" (or of a book) the name, then the level
    table.nmi_ItemStack_getTooltipImpl = function (self, player, advanced) {
      tipCalls++; const out = [], T = table.nmu_StatCollector_translateToLocal;
      if (extra && extra.inner) extra.inner(self);
      const st2 = unraw(self); const keyName = st2.getTagCompound().hasKey('ench', 9) ? 'ench' : 'StoredEnchantments'; const l = st2.getTagCompound().getTagList(keyName);
      for (let i = 0; i < l.tagCount(); i++) { const c = l.getCompoundTagAt(i); out.push(T('enchantment.damage.all') + ' ' + T('enchantment.level.' + c.getShort('lvl'))); if (extra && extra.afterFirst && i === 0) extra.afterFirst(self); }
      if (extra && extra.boom) throw new Error('tooltip boom');
      return out;
    };
    const c = client({ hooks: table }); global.ModAPI.util.wrap = (x) => ((x && typeof x.getRef === 'function') ? {} : unraw(x));       // as the real one: a raw object is wrapped, an object that is already wrapped comes back WITHOUT methods
    return { c, table, tip: (st2) => table.nmi_ItemStack_getTooltipImpl(st2.getRef(), {}, false), ask: (k) => table.nmu_StatCollector_translateToLocal(k), calls: () => tipCalls };
  };
  let g = make();
  assert.ok(g.table.nmi_ItemStack_getTooltipImpl.__brewTip, 'hooked');
  // the order of the list decides which question gets which answer
  assert.deepStrictEqual(g.tip(item([entry(16, SH, BIG), entry(34, SH), entry(32, 5)])), ['enchantment.damage.all ' + BIG, 'enchantment.damage.all 32767', 'enchantment.damage.all V'], 'Sharpness first');
  g.c.type('/brewing'); assert.ok(g.c.plain().some(t => /Big enchantment numbers on the tooltip: hooked nmi_ItemStack_getTooltipImpl \(shown 1x\)\./.test(t)), g.c.plain().join('|'));
  // a LvlBig that is a DOUBLE (set by /brewlevel) is shown in full, digits and all; a bigger one in the usual way
  { const cd = new NBT(); cd.setShort('id', 16); cd.setShort('lvl', SH); cd.setDouble('LvlBig', 1e12); assert.deepStrictEqual(g.tip(item([cd])), ['enchantment.damage.all 1000000000000'], 'a double is shown in full'); const ce = new NBT(); ce.setShort('id', 16); ce.setShort('lvl', SH); ce.setDouble('LvlBig', 1e30); assert.deepStrictEqual(g.tip(item([ce])), ['enchantment.damage.all 1e+30']); }
  assert.deepStrictEqual(g.tip(item([entry(34, SH), entry(16, SH, BIG), entry(18, SH, 4000000000 > BIG ? BIG : 4000000000)])), ['enchantment.damage.all 32767', 'enchantment.damage.all ' + BIG, 'enchantment.damage.all ' + BIG], 'Unbreaking first: its 32767 is a real 32767, the next two are big');
  assert.deepStrictEqual(g.tip(item([entry(32, 5), entry(16, SH, BIG)])), ['enchantment.damage.all V', 'enchantment.damage.all ' + BIG], 'an enchantment that is not at 32767 in front of it does not shift the order');
  assert.deepStrictEqual(g.tip(item([entry(16, SH)])), ['enchantment.damage.all 32767'], 'no LvlBig: really 32767'); assert.deepStrictEqual(g.tip(item([entry(16, 5, BIG)])), ['enchantment.damage.all V'], 'a short that is not 32767 is the real level (the hook only answers for 32767)');
  assert.deepStrictEqual(g.tip(item([entry(16, SH, 100)])), ['enchantment.damage.all 32767'], 'a LvlBig that is not bigger than the short is not shown');
  assert.deepStrictEqual(g.tip(item([entry(16, SH, BIG)], 'StoredEnchantments')), ['enchantment.damage.all 32767'], 'a book keeps the plain number (no LvlBig is written for books)');
  // outside a tooltip nothing is changed; the state is back after each tooltip
  assert.strictEqual(g.ask('enchantment.level.32767'), '32767', 'outside a tooltip: the plain number'); g.tip(item([entry(16, SH, BIG)])); assert.strictEqual(g.ask('enchantment.level.32767'), '32767', 'and after one');
  // a tooltip inside a tooltip (a stack described while another is being described) keeps its own order, and the outer one carries on after it
  { const inner = item([entry(16, SH, 111111)]); let once = false; const g2 = make({ inner: (self) => { if (once) return; once = true; g2.nested = g2.tip(inner); } }); const outer = g2.tip(item([entry(34, SH), entry(16, SH, BIG)])); assert.deepStrictEqual(g2.nested, ['enchantment.damage.all 111111']); assert.deepStrictEqual(outer, ['enchantment.damage.all 32767', 'enchantment.damage.all ' + BIG], 'the outer tooltip was not disturbed'); }
  // ... also when the other tooltip is built in the MIDDLE of this one (the outer one has already asked once): the inner one starts counting from zero and the outer one carries on where it was
  { const inner2 = item([entry(16, SH, 222222)]); let once2 = false; const g6 = make({ afterFirst: (self) => { if (once2) return; once2 = true; g6.nested2 = g6.tip(inner2); } }); const outer2 = g6.tip(item([entry(34, SH), entry(16, SH, BIG)]));
    assert.deepStrictEqual(g6.nested2, ['enchantment.damage.all 222222'], 'the inner tooltip counts from zero'); assert.deepStrictEqual(outer2, ['enchantment.damage.all 32767', 'enchantment.damage.all ' + BIG], 'and the outer one carries on where it was'); }
  // the game throwing inside its own tooltip: the state is still put back, the error is the game's
  { const g3 = make({ boom: true }); assert.throws(() => g3.tip(item([entry(16, SH, BIG)])), /tooltip boom/); assert.strictEqual(g3.ask('enchantment.level.32767'), '32767', 'state restored after the game threw'); }
  // /brewing says what is hooked and how often a big number was shown
  const e = make(); e.tip(item([entry(16, SH, BIG)])); e.c.type('/brewing'); assert.ok(e.c.plain().some(t => /Big enchantment numbers on the tooltip: hooked nmi_ItemStack_getTooltipImpl \(shown 1x\)\./.test(t)), e.c.plain().join('|'));
  // a game without that method: said, and a big Sharpness shows as 32767
  { const d = client({ hooks: { nmu_StatCollector_translateToLocal: function (k) { return k; } } }); d.type('/brewing'); assert.ok(d.plain().some(t => /Big enchantment numbers on the tooltip: not found \(no ItemStack\.getTooltipImpl in the hook table\): a big Sharpness shows as 32767\./.test(t)), d.plain().join('|')); }
  // the numbers can never break the tooltip: a stack whose NBT cannot be read shows the plain number
  { const g4 = make(); const bad = item([entry(16, SH, BIG)]); const gt = bad.getTagCompound.bind(bad); let n = 0; bad.getTagCompound = () => { n++; if (n > 2) throw new Error('nbt boom'); return gt(); };
    // the game's own list is read through the first two calls; our read is the third and fails
    assert.deepStrictEqual(g4.tip(bad), ['enchantment.damage.all 32767'], 'the plain number when the real one cannot be read'); }
  // the cost: an item without a 32767 never makes the mod look into its tag
  { const g5 = make(); const plain = item([entry(16, 5), entry(34, 3)]); let looked = 0; const ht = plain.hasTagCompound.bind(plain); plain.hasTagCompound = () => { looked++; return ht(); }; g5.tip(plain); assert.strictEqual(looked, 0, 'no look at the tag for levels the game already shows right'); }
  console.log('8b. the tooltip: the n-th "enchantment.level.32767" of a tooltip is the LvlBig of the n-th enchantment whose short is 32767 (order of the list, Unbreaking in between is a real 32767), nothing outside a tooltip, nested tooltips keep their own order, state restored when the game throws, books keep the plain number, a LvlBig that is not bigger is not shown, /brewing says it, a game without the method said, an unreadable tag shows the plain number, no look into items without a 32767: ok');
}
// ---------------------------------------------------------------- 8c. the table's screen: the item is handed over without its tag while the screen's own onCraftMatrixChanged runs
{
  const entry = (id, lvl) => { const c = new NBT(); c.setShort('id', id); c.setShort('lvl', lvl); return c; };
  const sword = (entries, named) => { const s2 = new Stack(ITEMS.iron_sword, 1, 0), t = new NBT(), l = new NList(); entries.forEach(e => l.appendTag(e)); t.setTag('ench', l); if (named) { const d = new NBT(); d.setByte('x', 1); t.setTag('display', d); } s2.setTagCompound(t); return s2; };
  const realWrap = (x) => ((x && typeof x.getRef === 'function') ? {} : unraw(x));
  const make3 = (extra) => {
    const table = {}; const R = { during: [], calls: 0 };
    table.nmi_ContainerEnchantment_onCraftMatrixChanged = function (selfRaw) { R.calls++; const t = unraw(selfRaw); R.during.push(t.stacks[0] ? t.stacks[0].tag : 'none'); if (extra && extra.boom) throw new Error('screen boom'); return 'done'; };
    const c = client({ hooks: table }); global.ModAPI.util.wrap = realWrap;
    return { c, table, R, call: (t) => table.nmi_ContainerEnchantment_onCraftMatrixChanged(t.getRef()) };
  };
  let g = make3(); assert.ok(g.table.nmi_ContainerEnchantment_onCraftMatrixChanged.__brewStack, 'hooked');
  // an enchanted item: bare during the screen's own call, the very same tag back afterwards, the answer passed on
  const it = sword([entry(16, 3)], true), tg = it.tag, tb = new Table(it, null);
  assert.strictEqual(g.call(tb), 'done'); assert.deepStrictEqual(g.R.during, [null], 'bare inside'); assert.strictEqual(it.tag, tg, 'the same tag is back');
  g.c.type('/brewing'); assert.ok(g.c.plain().some(t => /Stacking in the enchanting table screen: hooked nmi_ContainerEnchantment_onCraftMatrixChanged \(used 1x\)\./.test(t)), g.c.plain().join('|'));
  // an item without enchantments, an empty table: not touched, not counted
  const plain = new Stack(ITEMS.iron_sword, 1, 0), tp = new Table(plain, null); g.call(tp); assert.deepStrictEqual(g.R.during[1], null); const te = new Table(null, null); g.call(te); assert.strictEqual(g.R.during[2], 'none'); assert.strictEqual(g.R.calls, 3);
  const withName = new Stack(ITEMS.iron_sword, 1, 0), nt = new NBT(), dd = new NBT(); dd.setByte('x', 1); nt.setTag('display', dd); withName.setTagCompound(nt); g.call(new Table(withName, null)); assert.strictEqual(g.R.during[3], nt, 'a tag without enchantments is left on');
  g.c.chat.length = 0; g.c.type('/brewing'); assert.ok(g.c.plain().some(t => /\(used 1x\)\./.test(t) && /Stacking/.test(t)), 'still counted once');
  // the screen's own call throws: the tag is back, the error is the game's
  { const g2 = make3({ boom: true }), it2 = sword([entry(16, 3)]), tg2 = it2.tag; assert.throws(() => g2.call(new Table(it2, null)), /screen boom/); assert.strictEqual(it2.tag, tg2); }
  // putting the tag back is tried twice
  { const g3 = make3(), it3 = sword([entry(16, 3)]), tg3 = it3.tag; let n = 0; it3.setTagCompound = function (x) { n++; if (n === 2) throw new Error('boom once'); this.tag = unraw(x); }; g3.call(new Table(it3, null)); assert.strictEqual(it3.tag, tg3); assert.strictEqual(n, 3); }
  // the screen's container cannot be read: the game's own call goes on, said in /brewing
  { const g4 = make3(), t4 = new Table(sword([entry(16, 3)]), null); t4.getSlot = undefined; assert.strictEqual(g4.call(t4), 'done'); g4.c.type('/brewing'); assert.ok(g4.c.plain().some(t => /Stacking in the enchanting table screen: hooked .*\(last problem: .*getSlot is not a function\)\./.test(t)), g4.c.plain().join('|')); }
  // a game without that method: said
  { const d = client({ hooks: { nmu_StatCollector_translateToLocal: function (k) { return k; } } }); d.type('/brewing'); assert.ok(d.plain().some(t => /Stacking in the enchanting table screen: not found \(no ContainerEnchantment\.onCraftMatrixChanged in the hook table\): the table screen may show no buttons for an enchanted item\./.test(t)), d.plain().join('|')); }
  console.log('8c. the table screen: an enchanted item is bare inside the screen\'s own call and has the very same tag back (also when the game throws, twice tried), the answer is passed on, items without enchantments are not touched, counted, an unreadable container / a game without the method said: ok');
}
// ---------------------------------------------------------------- 8d. /brewing report: a panel with text to copy (what the page knows + the server's answer read back from the chat)
{
  const makeDom = () => {
    const D = { listeners: {}, locked: 0 };
    const el = (tag) => { const e = { tag, id: '', style: {}, children: [], parentNode: null, textContent: '', clicks: [], appendChild(c) { c.parentNode = this; this.children.push(c); return c; }, removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }, addEventListener(t, f) { if (t === 'click') this.clicks.push(f); } }; return e; };
    const body = el('body'); const find = (root, id) => { for (const c of root.children) { if (c.id === id) return c; const f = find(c, id); if (f) return f; } return null; };
    D.document = { body, createElement: el, getElementById: (id) => find(body, id), exitPointerLock() { D.locked++; } };
    D.window = { addEventListener(t, f) { (D.listeners[t] = D.listeners[t] || []).push(f); } };
    D.panel = () => D.document.getElementById('bp-report'); D.text = () => { const p = D.panel(); return p ? p.children[0].children[1].textContent : null; }; D.overlays = () => body.children.filter(x => x.id === 'bp-report').length;
    return D;
  };
  const listOf2 = (texts) => ({ size: () => texts.length, get: (i) => ({ getChatComponent: () => ({ getUnformattedText: () => texts[texts.length - 1 - i] }) }) });
  /* MEASURED in the real game: the wrapped chat gui has a usable chatLines, getCorrective() hands out a RAW object whose chatLines has no methods */
  const withChat = (texts) => { global.ModAPI.javaClient = { $ingameGUI: { $persistantChatGUI: { chatLines: listOf2(texts), getCorrective() { return { chatLines: {} }; } } } }; };
  const serverLines = ['Brewing+ server check: hooked nmt_TileEntityBrewingStand_update', 'update calls 5272 (stands seen 1), rounds 2 (2 fermented), potions raised 2', 'effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names', 'last scan: bottles 8193:10/0 | empty | empty; stand with our ingredient: round running: fglow (...) on bottle(s) 0; other stand: none seen'];
  const setup = (o) => { const c = client(o); const D = makeDom(); global.document = D.document; global.window = D.window; return { c, D, timer: () => c.timers.filter(t => t.ms === 2000) }; };
  let { c, D, timer } = setup(); withChat(['\u00a7aBrewing+ is ready: it watches every brewing stand.'].concat(serverLines.map(l => '\u00a7e' + l)));
  const ev = c.type('/brewing report'); assert.strictEqual(ev.preventDefault, true); assert.deepStrictEqual(c.sent, ['/brewcheck'], 'it asks the server by itself'); assert.ok(c.plain().some(t => /^Brewing\+: asking the server and building the report: it opens in 2 seconds\. Click inside it, press Cmd\+A then Cmd\+C, and paste it to Claude\. Esc closes it\.$/.test(t)), c.plain().join('|'));
  assert.strictEqual(timer().length, 1, 'the panel opens after 2 seconds, not at once'); assert.strictEqual(D.panel(), null, 'not yet');
  timer()[0].f();
  assert.ok(D.panel(), 'the panel is there'); const txt = D.text(); assert.ok(/^BREWING\+ REPORT v13  \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n/.test(txt), txt.slice(0, 80)); assert.ok(/\nBROWSER: /.test(txt)); assert.ok(/\nSERVER PART: queued \(\d+ chars\) for the server worker\n/.test(txt)); assert.ok(/\nLEVEL NUMERALS: /.test(txt) && /\nTOOLTIP: /.test(txt) && /\nSTACKING SCREEN: /.test(txt));
  assert.ok(txt.indexOf("CHAT, oldest first (the server's answer to /brewcheck is the four lines that start at 'Brewing+ server check'):") > 0); serverLines.forEach(l => assert.ok(txt.indexOf('  | ' + l + '\n') > 0 || txt.endsWith('  | ' + l), 'the chat line is in the report, without colour codes: ' + l)); assert.ok(!/\u00a7/.test(txt), 'no section signs');
  assert.ok(txt.indexOf('  | Brewing+ is ready: it watches every brewing stand.') > 0, 'older chat lines too');
  assert.strictEqual(D.locked, 1, 'the mouse is let go of so the text can be selected'); assert.ok(/user-select:text/.test(D.panel().children[0].children[1].style.cssText), 'the text can be selected'); assert.strictEqual(D.panel().children[0].children[0].textContent, 'Brewing+ report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.');
  // Esc closes it (and only Esc), the close button too, once the key handler is there it is not added again
  assert.strictEqual(D.listeners.keydown.length, 1); let pd = 0; D.listeners.keydown[0]({ code: 'KeyA', preventDefault() { pd++; }, stopPropagation() {} }); assert.ok(D.panel(), 'another key does nothing'); D.listeners.keydown[0]({ code: 'Escape', preventDefault() { pd++; }, stopPropagation() {} }); assert.strictEqual(D.panel(), null, 'Esc closes'); assert.strictEqual(pd, 1, 'and keeps the game from also reacting');
  c.type('/brewing report'); timer()[1].f(); assert.ok(D.panel()); D.panel().children[0].children[2].clicks[0](); assert.strictEqual(D.panel(), null, 'the Close button closes'); assert.strictEqual(D.listeners.keydown.length, 1, 'the key handler is added once');
  c.type('/brewing report'); timer()[2].f(); c.type('/BREWING REPORT'); timer()[3].f(); assert.strictEqual(D.overlays(), 1, 'a second report replaces the first'); assert.strictEqual(D.listeners.keydown.length, 1);
  // the plain /brewing is as before (no timer, no panel); another word after it too
  { const k = setup(); k.c.type('/brewing'); assert.strictEqual(k.timer().length, 0); assert.strictEqual(k.D.panel(), null); k.c.type('/brewing now'); assert.strictEqual(k.timer().length, 0); assert.ok(k.c.plain().some(t => /^Server part: queued/.test(t))); }
  // the second way (a game whose wrapper has no chatLines of its own): the raw one, wrapped
  { const k = setup(); const texts = ['one', 'two', 'three']; global.ModAPI.util.wrap = (x) => (x && x.__w ? x.__w : x); global.ModAPI.javaClient = { $ingameGUI: { $persistantChatGUI: { getCorrective() { return { chatLines: { __w: listOf2(texts) } }; } } } }; k.c.type('/brewing report'); k.timer()[0].f(); assert.ok(/\n  \| one\n  \| two\n  \| three$/.test(k.D.text()), k.D.text().slice(-80)); }
  // the chat cannot be read: the report says so and tells what to do instead; not in a world: no /brewcheck is sent, the report still opens
  { const k = setup({ out: true }); delete global.ModAPI.javaClient; k.c.type('/brewing report'); assert.deepStrictEqual(k.c.sent, [], 'not in a world: nothing sent'); k.timer()[0].f(); assert.ok(/\n  \(the chat could not be read here: type \/brewcheck and read line 4 to Claude\)$/.test(k.D.text()), k.D.text()); }
  // only the newest 16 lines are read, oldest first
  { const k = setup(); const many = []; for (let i = 1; i <= 30; i++) many.push('line ' + i); withChat(many); k.c.type('/brewing report'); k.timer()[0].f(); const t2 = k.D.text(); assert.ok(t2.indexOf('  | line 14\n') < 0 && t2.indexOf('  | line 15\n') > 0 && t2.endsWith('  | line 30'), t2.slice(-120)); assert.ok(t2.indexOf('  | line 15\n') < t2.indexOf('  | line 16\n'), 'oldest first'); }
  // a failure in the panel is said in the chat, never thrown at the game
  { const k = setup(); withChat(['x']); k.D.document.createElement = () => { throw new Error('no dom today'); }; k.c.type('/brewing report'); k.timer()[0].f(); assert.ok(k.c.plain().some(t => /^Brewing\+: could not open the report: Error: no dom today$/.test(t)), k.c.plain().join('|')); }
  console.log('8d. /brewing report: asks the server, opens a selectable text panel after 2 seconds with the version, browser, what the page knows and the newest 16 chat lines (oldest first, no colour codes), Esc / the button close it, one panel, one key handler, a plain /brewing is as before, an unreadable chat or no world or a broken page is said, never thrown: ok');
}
console.log('BREWING+ TESTS: PASSED');
