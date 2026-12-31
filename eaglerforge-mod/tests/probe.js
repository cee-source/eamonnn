// probe.js only LOOKS: the report must never throw, whatever the game offers, and the mod must change nothing and send nothing.
const assert = require('assert'), path = require('path');
const FILE = path.join(__dirname, '..', 'probe.js');
const pure = require(FILE);

// 1. a game that offers nothing: no exception, everything is reported as missing
{
  const r = pure.buildReport({});
  assert.ok(/^PROBE REPORT v1/.test(r) && /in a world: NO/.test(r) && /ModAPI\.reflect: MISSING/.test(r) && /HOOK TABLE .*: 0 functions/.test(r) && /item golden_sword: NO/.test(r) && /could not create one/.test(r), r.slice(0, 400));
  assert.ok(/join a world and type \/probe again/.test(r));
  assert.doesNotThrow(() => pure.buildReport(null && {})); // (null is not a game: covered below)
}
// 2. a 1.12-like game in a world
{
  const cls = (n) => ({ constructors: Array.from({ length: n }, (_, i) => (function () { return { setString() {}, setInteger() {}, setDouble() {}, setTag() {}, getTagList() {}, hasKey() {} }; }).bind(null)), staticMethods: { getInstance: {} }, staticVariables: { REGISTRY: 1 } });
  const nbtCls = { constructors: [() => ({})] };
  const fake = { flavour: 'injector', is_1_12: true, reflect: { getClassById: id => ({ 'net.minecraft.util.math.BlockPos': cls(3), 'net.minecraft.item.crafting.CraftingManager': cls(0), 'net.minecraft.nbt.NBTTagCompound': nbtCls }[id] || null) },
    util: { wrap: x => x }, hooks: { methods: { nmcre_RenderItem_renderModel: 1, nmcre_RenderItem_renderItem: 1, nmcrel_LayerArmorBase_renderLayer: 1, nmi_Item_getColorFromItemStack: 1, nlev_EaglercraftUUID_hashCode: 1, other: 1 } },
    items: { golden_sword: 1, iron_pickaxe: 1, netherbrick: 1, bow: 1, saddle: 1 }, blocks: { redstone_block: 1, iron_block: 1 }, enchantments: { protection: 1, sharpness: 1 },
    player: { posX: 1, getUniqueID() {}, sendChatMessage() {}, inventory: { mainInventory: new Array(36), armorInventory: new Array(4), currentItem: 0 } },
    world: { loadedEntityList: { size: () => 7 }, getBlockState() {}, getHeight() {} }, mc: { gameSettings: { renderDistanceChunks: 6 } } };
  const r = pure.buildReport(fake);
  const must = [/is_1_12: true/, /in a world: yes/, /: 6 functions/, /item drawing \(RenderItem\): nmcre_RenderItem_renderModel, nmcre_RenderItem_renderItem/, /worn armour drawing: nmcrel_LayerArmorBase_renderLayer/, /uuid hash \(crash guard\): nlev_EaglercraftUUID_hashCode/,
    /item golden_sword: yes/, /item iron_sword: NO/, /item nether_brick: NO/, /block redstone_block: yes/, /items: 5 {3}blocks: 2 {3}enchantments: 2/, /enchantments: protection, sharpness/,
    /util\.math\.BlockPos: yes \(0\/0\/0 ctor args\)|util\.math\.BlockPos: yes/, /util\.BlockPos: no/, /CraftingManager static methods: getInstance {3}static variables: REGISTRY/, /mainInventory: object length 36 {3}armorInventory: object length 4/,
    /loadedEntityList object size 7/, /renderDistanceChunks\): 6/];
  must.forEach(re => assert.ok(re.test(r), 'report has ' + re + '\n' + r));
}
// 3. things that throw inside the game's objects do not break the report
{
  const evil = new Proxy({}, { get() { throw new Error('boom'); }, ownKeys() { throw new Error('boom'); } });
  const r = pure.buildReport({ flavour: 'injector', reflect: evil, util: evil, hooks: evil, items: evil, blocks: evil, enchantments: evil, player: evil, world: evil, mc: evil });
  assert.ok(/PROBE REPORT/.test(r) && /== CLASSES/.test(r), 'still a report');
}
// 4. the mod itself: a banner, /probe opens the window, nothing is sent
{
  const R = { listeners: {}, sent: [], chat: [], banners: [], overlays: [], required: [] };
  const mkEl = () => ({ style: {}, children: [], textContent: '', appendChild(c) { this.children.push(c); }, addEventListener() {} });
  global.document = { body: { appendChild(e) { if (e.id === 'probe-report') R.overlays.push(e); else R.banners.push(e.textContent); } }, createElement: () => mkEl(), getElementById: () => null };
  global.window = { addEventListener() {} };
  global.ModAPI = { flavour: 'injector', is_1_12: true, meta: { title() {}, description() {}, credits() {} }, require: n => R.required.push(n), util: {}, hooks: { methods: {} }, items: {}, blocks: {}, enchantments: {},
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); }, player: { sendChatMessage: s => R.sent.push(s) } };
  delete require.cache[FILE]; require(FILE);
  assert.ok(R.banners.some(t => /Probe v1 loaded \(this looks like a 1\.12 game\)/.test(t)), R.banners.join('|')); assert.deepStrictEqual(R.required.sort(), ['player', 'world']);
  const ev = { message: '/probe', preventDefault: false }; R.listeners.sendchatmessage.forEach(f => f(ev));
  assert.strictEqual(ev.preventDefault, true); assert.strictEqual(R.overlays.length, 1, 'the report window opened'); assert.strictEqual(R.sent.length, 0, 'nothing was sent to the game');
  const pre = R.overlays[0].children[0].children.find(c => c.textContent && /PROBE REPORT/.test(c.textContent)); assert.ok(pre, 'the window holds the report');
  const other = { message: '/forge', preventDefault: false }; R.listeners.sendchatmessage.forEach(f => f(other)); assert.strictEqual(other.preventDefault, false, 'other commands are left alone');
  // no ModAPI: only says so
  delete global.ModAPI; R.banners.length = 0; delete require.cache[FILE]; require(FILE); assert.ok(R.banners.some(t => /cannot run here/.test(t)));
}
console.log('probe: report never throws (empty game, 1.12-like game, hostile objects), the window opens, nothing is sent or changed: ok');
console.log('PROBE: PASSED');
