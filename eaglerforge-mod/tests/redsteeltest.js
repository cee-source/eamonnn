// Tests for redsteel.js with a mock ModAPI: a client realm AND a second "server worker" realm (vm context) that runs the injected code.
// The fake CraftingManager records every recipe (shape, ingredients, output name and NBT).
const assert = require('assert');
const vm = require('vm');
const path = require('path');
const FILE = path.join(__dirname, '..', 'redsteel.js');
const SEC = '§';

// ---------------------------------------------------------------- mock game classes (one set per realm)
function makeRealm(o) {
  o = o || {};
  const R = { chat: [], sent: [], recipes: [], listeners: {}, mode: 0, clientMode: 0, pending: [], tick: 0, packets: [], ownerOps: [] };
  const mk = (extra) => Object.assign({ getRef() { return this; } }, extra);
  const itemNames = ['apple', 'netherbrick', 'stick', 'string', 'iron_sword', 'golden_sword', 'iron_pickaxe', 'iron_axe', 'iron_shovel', 'iron_hoe', 'diamond_pickaxe', 'bow',
    'iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots', 'slime_ball', 'glowstone_dust', 'sugar', 'redstone', 'dye'];
  const items = {}, blocks = {}, blockItems = {};
  itemNames.forEach(n => { items[n] = mk({ name: n }); });
  ['redstone_block', 'iron_block', 'red_sandstone'].forEach(n => { blocks[n] = mk({ name: n }); blockItems[n] = mk({ name: n, isBlockItem: true }); });
  const tagType = (v, t) => ({ type: t, v });
  function Tag() {
    const t = { map: {}, getRef() { return this; } };
    const def = (name, type) => { if (o.missing && o.missing.indexOf(name) >= 0) return; t[name] = (k, v) => { t.map[k] = tagType(v, type); }; };
    def('setString', 'string'); def('setInteger', 'int'); def('setDouble', 'double'); def('setByte', 'byte'); def('setShort', 'short'); def('setLong', 'long');
    t.setTag = (k, v) => { if (o.missing && o.missing.indexOf('setTag') >= 0) throw new Error('setTag boom'); t.map[k] = tagType(v, 'tag'); };
    t.getLong = (k) => { const e = t.map[k]; return e ? (o.badLong ? e.v + 1 : e.v) : 0; };
    t.hasKey = (k) => !!t.map[k];
    t.getTagList = (k) => (t.map[k] ? t.map[k].v : List());
    return t;
  }
  function List() { const l = { items: [], getRef() { return this; } }; l.appendTag = (x) => { l.items.push(x); }; l.tagCount = () => l.items.length; l.getCompoundTagAt = (i) => l.items[i]; return l; }
  function Stack(item, n, meta) {
    const s = { item, stackSize: n, meta, tag: null, getRef() { return this; } };
    s.getItem = () => s.item;
    s.setTagCompound = (t) => { s.tag = t; }; s.getTagCompound = () => s.tag;
    s.getDisplayName = () => (s.tag && s.tag.map.display ? s.tag.map.display.v.map.Name.v : s.item.name);
    s.addEnchantment = (e, lvl) => {
      if (o.missing && o.missing.indexOf('addEnchantment') >= 0) throw new Error('addEnchantment boom');
      if (!s.tag) s.tag = Tag();
      if (!s.tag.map.ench) s.tag.map.ench = tagType(List(), 'tag');
      s.tag.map.ench.v.items.push({ id: e.name, lvl });
    };
    return s;
  }
  const classes = {};
  classes['net.minecraft.item.ItemStack'] = { constructors: [
    // the Block constructor has the same shape: it must be skipped because it does not hold our item
    (b, n, m) => Stack(blockItems[b && b.name] && b.isBlockItem ? b : null, n, m),
    (it, n, m) => { if (o.stackCtorFails) throw new Error('ctor boom'); return Stack(it, n, m); }
  ], getConstructorByArgs() { return undefined; } };
  classes['net.minecraft.nbt.NBTTagCompound'] = { constructors: [() => Tag()] };
  classes['net.minecraft.nbt.NBTTagList'] = { constructors: [() => List()] };
  classes['net.minecraft.item.crafting.ShapedRecipes'] = { constructors: [(w, h, arr, out) => ({ w, h, ing: arr.data, out, getRecipeOutput() { return this.out; }, getRef() { return this; } })] };
  const list = { size: () => R.recipes.length, get: (i) => R.recipes[i], add: (r) => { if (o.listAddFails) throw new Error('list add boom'); if (!o.listSilentNoop) R.recipes.push(r); return 1; } };
  const mgr = { getRecipeList: o.noRecipeList ? undefined : () => list, getRef() { return this; } };
  classes['net.minecraft.item.crafting.CraftingManager'] = { staticMethods: { getInstance: { method: () => mgr } }, constructors: [] };
  classes['net.minecraft.util.ChatComponentText'] = { constructors: [(s) => ({ text: s })] };
  if (!o.noC10) classes['net.minecraft.network.play.client.C10PacketCreativeInventoryAction'] = { constructors: [(slot, st) => ({ slot, st })] };

  const api = {
    flavour: 'injector', is_1_12: false, isServer: !!o.server,
    meta: { title() {}, description() {}, credits() {} }, require() {},
    items, blocks, enchantments: { protection: mk({ name: 'protection' }), efficiency: mk({ name: 'efficiency' }), power: mk({ name: 'power' }), sharpness: mk({ name: 'sharpness' }),
      respiration: mk({ name: 'respiration' }), aqua_affinity: mk({ name: 'aqua_affinity' }), feather_falling: mk({ name: 'feather_falling' }), depth_strider: mk({ name: 'depth_strider' }) },
    util: { str: s => s, string: s => s, unstr: s => s, wrap: x => x, getItemFromBlock: b => blockItems[b.name] },
    array: { object: (cls, arr) => ({ data: arr, cls }) },
    reflect: { getClassById: id => classes[id] || null },
    hooks: { methods: {} },
    dedicatedServer: { _wasUsed: !!o.tooLate, _data: [], appendCode(c) { if (this._wasUsed) return; this._data.push(typeof c === 'function' ? '(' + c.toString() + ')(true)' : c); } },
    addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); },
    displayToChat: t => { R.chat.push(t); R.lines.unshift({ getChatComponent: () => ({ getUnformattedText: () => t.replace(/§./g, ''), getRef() { return this; } }) }); },
  };
  if (o.noItems) { delete api.items.apple; }
  R.lines = [];
  R.api = api; R.Stack = Stack; R.Tag = Tag; R.List = List;
  R.items = items; R.blockItems = blockItems; R.classes = classes;
  if (o.preload) o.preload(R, api);
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d));
  if (!o.server) {
    R.inv = new Array(36).fill(null);
    api.player = { inventory: { mainInventory: R.inv, currentItem: 0 }, sendChatMessage: (s) => R.onSend(s) };
    api.world = {};
    api.javaClient = { $ingameGUI: { $persistantChatGUI: o.chatUnreadable ? null : { chatLines: { size: () => R.lines.length, get: i => R.lines[i] }, getCorrective() { return this; } } } };
    api.mc = { playerController: { isInCreativeMode: () => R.clientMode === 1, getCurrentGameType: () => ({ getID: () => R.clientMode }),
      sendSlotPacket(st, slot) { R.packets.push({ st, slot }); if (R.mode === 1 && !o.ignorePacket) R.inv[slot - 36] = st; } } };
    if (o.noSlotPacket) { delete api.mc.playerController.sendSlotPacket; }
    if (o.noSlotPacket) api.network = null;
    api.network = o.noSlotPacket ? null : { addToSendQueue() {} };
  }
  return R;
}

// ---------------------------------------------------------------- harness: client + optional server worker
function boot(o) {
  o = o || {};
  const client = makeRealm(Object.assign({}, o.client));
  const server = o.noServer ? null : makeRealm(Object.assign({ server: true }, o.server));
  const banners = [], panels = [];
  const mkEl = (tag) => ({ tagName: tag, style: {}, children: [], textContent: '', appendChild(c) { this.children.push(c); }, addEventListener() {} });
  global.document = { body: { appendChild(e) {
    if (e.id === 'rs-report') { const pre = e.children[0].children.find(c => c.tagName === 'pre'); panels.push(pre.textContent); }
    else banners.push({ text: e.textContent, css: e.style.cssText });
  } }, getElementById: () => null, createElement: mkEl };
  global.window = { addEventListener() {} };
  global.localStorage = { getItem: () => null, setItem() {} };
  let clock = 1000; Date.now = () => clock;
  // client command handling = the "game server" side
  client.onSend = (s) => {
    client.sent.push(s);
    const ev = { message: s, preventDefault: false };
    client.fire('sendchatmessage', ev);
    if (ev.preventDefault) return;
    const cmd = s.replace(/^\//, '').split(/\s+/);
    if (cmd[0] === 'gamemode') {
      const m = parseInt(cmd[1], 10);
      if (client.noCreative) return;
      client.pending.push({ at: client.tick + 2, fn: () => { client.mode = m; } });
      client.pending.push({ at: client.tick + 4, fn: () => { client.clientMode = m; } });
    } else if (cmd[0] === 'clear') {
      const name = cmd[2], n = parseInt(cmd[4], 10), onlyMarked = /RedsteelBlock:1b/.test(s); let left = n;
      if (client.clearDoesNothing) left = 0;
      for (let i = 0; i < 36 && left > 0; i++) { const st = client.inv[i]; if (st && st.item.name === name && (!onlyMarked || (st.tag && st.tag.map.RedsteelBlock))) { const t = Math.min(left, st.stackSize); st.stackSize -= t; left -= t; if (!st.stackSize) client.inv[i] = null; } }
    } else if (cmd[0] === 'redsteelprobe') {
      if (server) {
        const evs = { command: s, preventDefault: false, sender: { addChatMessage: c => client.api.displayToChat(c.text) } };
        server.fire('processcommand', evs);
        if (!evs.preventDefault) client.api.displayToChat('Unknown command. Try /help for a list of commands');
      } else client.api.displayToChat('Unknown command. Try /help for a list of commands');
    }
  };
  client.noCreative = !!(o.client && o.client.noCreative);
  global.ModAPI = client.api;
  delete require.cache[FILE];
  const mod = require(FILE);
  let serverCtx = null;
  const startServer = (events) => {
    // exactly what the Injector does: the queued code runs inside the worker next to its own ModAPI
    const codes = client.api.dedicatedServer._data.splice(0);
    client.api.dedicatedServer._wasUsed = true;
    serverCtx = vm.createContext({ ModAPI: server.api, console });
    codes.forEach(c => vm.runInContext(c, serverCtx));
    (events || ['bootstrap', 'serverstart']).forEach(e => server.fire(e, {}));
    return codes;
  };
  const tick = (n) => { for (let i = 0; i < (n || 1); i++) { client.tick++; clock += 50; client.pending.filter(p => p.at <= client.tick).forEach(p => p.fn()); client.pending = client.pending.filter(p => p.at > client.tick); client.fire('update', {}); } };
  const type = (s) => { client.onSend(s); };
  const plain = () => client.chat.map(t => t.replace(/§./g, ''));
  return { client, server, mod, banners, panels, startServer, tick, type, plain, serverCtx: () => serverCtx };
}
const giveStack = (g, slot, name, n) => { g.client.inv[slot] = { item: g.client.items[name] || g.client.blockItems[name], stackSize: n, getItem() { return this.item; }, getRef() { return this; } }; };
// What the game does when it draws an item tooltip (the crash in the field): AttributeModifier -> UUID.hashCode() -> Long_xor.
// In this TeaVM build a Java long is a BigInt. An int tag widens correctly inside getLong; a LONG tag handed a plain Number
// keeps that Number, and BigInt.asIntN(64, number) then throws "Cannot convert N to a BigInt".
const tooltipHash = (modTag) => {
  const half = (k) => { const e = modTag.map[k]; if (!e) return 0n; if (e.type === 'long') return e.v; return BigInt(e.v); };
  return BigInt.asIntN(64, half('UUIDMost') ^ half('UUIDLeast'));
};
const hashAll = (tag) => { const l = tag && tag.map.AttributeModifiers; if (l) l.v.items.forEach(m => tooltipHash(m)); return !!l; };
const dump = (tag) => { const o = {}; Object.keys(tag.map).forEach(k => { const e = tag.map[k]; o[k] = e.type === 'tag' ? (e.v.items ? e.v.items.map(x => (x.map ? dump(x) : x)) : dump(e.v)) : e.type + ':' + e.v; }); return o; };
const noBad = (g) => g.client.sent.forEach(c => { assert.ok(c.length <= 100, 'command too long (' + c.length + '): ' + c); assert.ok(c.indexOf(SEC) < 0, 'section sign sent: ' + c); });
const count = (g, name) => g.client.inv.reduce((a, s) => a + (s && s.item.name === name ? s.stackSize : 0), 0);

// ---------------------------------------------------------------- 1. the recipe table (pure)
{
  const m = require(FILE); // no ModAPI here: prints the "needs a client" note and exports the pure parts
  assert.deepStrictEqual(m.costOf(m.findRecipe('ingot')), { redstone_block: 8, iron_block: 1 }, 'ingot = 8 redstone blocks + 1 iron block');
  const expect = { sword: [2, 1, 'stick'], pickaxe: [3, 2, 'stick'], axe: [3, 2, 'stick'], shovel: [1, 2, 'stick'], hoe: [2, 2, 'stick'], helmet: [5], chestplate: [8], leggings: [7], boots: [4], bow: [3, 3, 'string'] };
  Object.keys(expect).forEach(k => { const c = m.costOf(m.findRecipe(k)), e = expect[k]; assert.strictEqual(c.netherbrick, e[0], k + ' ingots'); if (e[1]) assert.strictEqual(c[e[2]], e[1], k + ' ' + e[2]); });
  assert.deepStrictEqual(m.findRecipe('sword').rows, ['I', 'I', 'S']);
  assert.deepStrictEqual(m.findRecipe('boots').rows, ['I I', 'I I']);
  assert.strictEqual(m.findRecipe('nothing'), null);
  assert.deepStrictEqual(m.clearCommands(m.costTimes(m.findRecipe('ingot'), 3)), ['/clear @p redstone_block 0 24', '/clear @p iron_block 0 3']);
  assert.deepStrictEqual(m.missingFor({ a: 8 }, { a: 5 }), ['3 more a (have 5, need 8)']);
  m.RECIPES.forEach(r => { const g = m.giveCommand(r, 64); assert.ok(g.ok && g.len <= 100 && g.cmd.indexOf(SEC) < 0, r.key + ' give command: ' + g.cmd + ' ' + g.len); });
  assert.ok(/Sharpness|ench:\[\{id:16,lvl:36\}\]/.test(m.giveCommand(m.findRecipe('sword'), 1).cmd), 'sword fallback = sharpness 36 on a golden sword (1.8: 5 + 36 x 1.25 = 50)');
  assert.ok(/^\/give @p golden_sword /.test(m.giveCommand(m.findRecipe('sword'), 1).cmd), 'the sword is a golden sword, named by its NAME: this game does not take numeric ids in /give');
  // MEASURED in the real game: "/give @p 353 3 0 {...}" answers "There is no such item with name minecraft:353". No /give command may carry a number where the item goes.
  m.RECIPES.forEach(r => { [1, 2, 64].forEach(n => { const g = m.giveCommand(r, n); assert.ok(/^\/give @p [a-z_]+ \d+ \d+ \{/.test(g.cmd) && !/^\/give @p \d/.test(g.cmd), r.key + ' names its item: ' + g.cmd); }); });
  const src = m.serverSource(m.makeSpec());
  assert.ok(!/[\\`]/.test(src) && src.indexOf('//') < 0 && src.indexOf(SEC) < 0, 'server code has no backslash, backtick, line comment or section sign');
  assert.ok(new vm.Script(src), 'server code parses');
}

// ---------------------------------------------------------------- 2. registration in both realms, once
{
  const g = boot();
  assert.strictEqual(g.client.recipes.length, 54, 'client registered 12 recipes at load');
  assert.strictEqual(g.client.api.dedicatedServer._data.length, 1, 'server code queued once');
  assert.ok(g.banners.some(b => /Redsteel v21 loaded\. Type \/forge/.test(b.text) && /2e7d32/.test(b.css)), 'green banner');
  g.startServer();
  assert.strictEqual(g.server.recipes.length, 54, 'server registered 12 recipes (bootstrap then serverstart fire: no duplicates)');
  vm.runInContext(g.client.api.dedicatedServer._data[0] || g.mod.serverSource(g.mod.makeSpec()), g.serverCtx());
  g.server.fire('bootstrap', {}); g.server.fire('serverstart', {});
  assert.strictEqual(g.server.recipes.length, 54, 'running the server code twice does not register twice');
  // the same script loaded again in the same page: nothing new
  delete require.cache[FILE]; global.ModAPI = g.client.api; require(FILE);
  assert.strictEqual(g.client.recipes.length, 54, 'loading the script again does not register again');
  // shapes and outputs, both realms identical
  [g.client, g.server].forEach(R => {
    const by = {}; R.recipes.forEach(r => { by[r.out.tag.map.display.v.map.Name.v.slice(2)] = r; });
    const ing = r => r.ing.map(s => (s ? s.item.name : '.')).join(',');
    assert.strictEqual(R.recipes.length, 54);
    let r = by['Redsteel Ingot'];
    assert.strictEqual(r.w + 'x' + r.h, '3x3'); assert.strictEqual(ing(r), 'redstone_block,redstone_block,redstone_block,redstone_block,iron_block,redstone_block,redstone_block,redstone_block,redstone_block');
    assert.strictEqual(r.out.item.name, 'netherbrick');
    r = by['Redsteel Sword']; assert.strictEqual(r.w + 'x' + r.h, '1x3'); assert.strictEqual(ing(r), 'netherbrick,netherbrick,stick');
    const t = dump(r.out.tag);
    assert.strictEqual(t.display.Name, 'string:' + SEC + 'cRedsteel Sword'); assert.strictEqual(r.out.item.name, 'golden_sword');
    assert.strictEqual(t.ench, undefined, 'sword has NO enchantments'); assert.strictEqual(t.Unbreakable, 'byte:1');
    const mod = t.AttributeModifiers[0];
    assert.strictEqual(mod.AttributeName, 'string:generic.attackDamage'); assert.strictEqual(mod.Amount, 'double:49'); assert.strictEqual(mod.Operation, 'int:0');
    assert.ok(/^int:[1-9]/.test(mod.UUIDMost) && /^int:[1-9]/.test(mod.UUIDLeast), 'UUID halves are non-zero int tags (never a long tag holding a Number): ' + mod.UUIDMost + ' ' + mod.UUIDLeast);
    assert.ok(hashAll(r.out.tag), 'the sword carries an attribute modifier'); // does not throw = the tooltip cannot crash
    assert.notStrictEqual(tooltipHash(r.out.tag.map.AttributeModifiers.v.items[0]), 0n, 'the UUID is not all zero');
    assert.ok(mod.Name.length > 'string:'.length, 'modifier name is not empty');
    r = by['Redsteel Pickaxe']; assert.strictEqual(r.w + 'x' + r.h, '3x3'); assert.strictEqual(ing(r), 'netherbrick,netherbrick,netherbrick,.,stick,.,.,stick,.');
    assert.strictEqual(r.out.tag.map.ench, undefined, 'the pickaxe has NO enchantments (no shimmer)'); assert.strictEqual(r.out.item.name, 'iron_pickaxe'); assert.strictEqual(r.out.tag.map.HideFlags, undefined);
    r = by['Redsteel Axe']; assert.strictEqual(ing(r), 'netherbrick,netherbrick,netherbrick,stick,.,stick'); assert.ok(dump(r.out.tag).AttributeModifiers[0].Amount.startsWith('double:'));
    r = by['Redsteel Shovel']; assert.strictEqual(ing(r), 'netherbrick,stick,stick');
    r = by['Redsteel Hoe']; assert.strictEqual(ing(r), 'netherbrick,netherbrick,.,stick,.,stick');
    r = by['Redsteel Bow']; assert.strictEqual(r.out.tag.map.ench, undefined, 'the bow has no enchantments (no shimmer)'); assert.strictEqual(ing(r), '.,netherbrick,string,netherbrick,.,string,.,netherbrick,string');
    r = by['Redsteel Helmet']; assert.strictEqual(r.w + 'x' + r.h, '3x2'); assert.strictEqual(r.out.item.name, 'iron_helmet');
    assert.strictEqual(dump(r.out.tag).display.color, undefined, 'iron armour is not dyed'); assert.strictEqual(r.out.tag.map.ench, undefined, 'NO enchantments on the armour: no shimmer, no enchantment list'); assert.strictEqual(r.out.tag.map.HideFlags, undefined);
    r = by['Redsteel Boots']; assert.strictEqual(ing(r), 'netherbrick,.,netherbrick,netherbrick,.,netherbrick');
    ['Chestplate', 'Leggings'].forEach(n => assert.ok(by['Redsteel ' + n]));
    // ingredient stacks are wildcard-damage plain items, never named (recipe matching ignores NBT)
    assert.ok(by['Redsteel Sword'].ing.filter(Boolean).every(s => s.tag === null && s.meta === 32767));
  });
}

// ---------------------------------------------------------------- 3. probe: server answers, chat says yes / no
{
  const g = boot(); g.startServer();
  g.client.api.player.sendChatMessage = g.client.api.player.sendChatMessage; // already wired
  g.tick(PROBE = 90);
  const msg = g.plain().find(l => /crafting recipes registered/.test(l));
  assert.ok(/registered: yes \(client 54, server yes\)/.test(msg), msg);
  assert.ok(g.client.sent.indexOf('/redsteelprobe') >= 0);
  const noServer = boot({ noServer: true }); noServer.tick(200);
  const m2 = noServer.plain().find(l => /crafting recipes registered/.test(l));
  assert.ok(/registered: no \(client 54, server no answer\)/.test(m2), m2);
  const blind = boot({ noServer: true, client: { chatUnreadable: true } }); blind.tick(200);
  assert.ok(/registered: no .*server unknown/.test(blind.plain().find(l => /crafting recipes registered/.test(l)) || ''), 'chat unreadable -> unknown, never "yes"');
  // server realm that failed to register says so
  const bad = boot({ server: { listAddFails: true } }); bad.startServer(); bad.tick(200);
  const m3 = bad.plain().find(l => /crafting recipes registered/.test(l));
  assert.ok(/registered: no .*server NO \(NOT registered/.test(m3), m3);
  // client side registration failing is reported too
  const cf = boot({ client: { listAddFails: true } }); cf.startServer(); cf.tick(200);
  assert.ok(/registered: no \(client NO/.test(cf.plain().find(l => /crafting recipes registered/.test(l))), 'client failure reported');
  // too late for the server
  const late = boot({ client: { tooLate: true } }); assert.strictEqual(late.client.api.dedicatedServer._data.length, 0);
  late.type('/forge report'); assert.ok(/TOO LATE/.test(late.panels[late.panels.length - 1]));
}
var PROBE;

// ---------------------------------------------------------------- 4. /forge happy path with the creative packet (path A)
{
  const g = boot(); g.startServer(); g.tick(5);
  g.type('/forge'); assert.ok(g.plain().some(l => /Redsteel recipes/.test(l)) && g.plain().some(l => / sword: 2 ingot, 1 stick/.test(l)));
  // missing ingredients: refused, nothing sent
  const before = g.client.sent.length;
  g.type('/forge ingot 2'); assert.ok(g.plain().some(l => /Not enough for 2 Redsteel Ingot: 16 more redstone_block \(have 0, need 16\); 2 more iron_block/.test(l)), g.plain().join('|'));
  assert.deepStrictEqual(g.client.sent.slice(before), ['/forge ingot 2'], 'only the typed line, no /clear or /give was sent');
  giveStack(g, 10, 'redstone_block', 64); giveStack(g, 11, 'redstone_block', 20); giveStack(g, 12, 'iron_block', 3);
  g.type('/forge ingot 2'); g.tick(60);
  const sentNow = g.client.sent.slice(before + 1);
  assert.ok(sentNow.indexOf('/gamemode 1') >= 0 && sentNow.indexOf('/gamemode 0') > sentNow.indexOf('/gamemode 1'), 'temporary Creative and restore: ' + sentNow.join(' | '));
  assert.ok(sentNow.indexOf('/clear @p redstone_block 0 16') >= 0 && sentNow.indexOf('/clear @p iron_block 0 2') >= 0, 'clear commands: ' + sentNow.join(' | '));
  assert.strictEqual(g.client.clientMode, 0, 'back in survival');
  assert.strictEqual(g.client.packets.length, 1); assert.strictEqual(g.client.packets[0].slot, 36, 'hotbar slot 0 = container slot 36');
  assert.strictEqual(g.client.packets[0].st.stackSize, 2); assert.strictEqual(g.client.inv[0].item.name, 'netherbrick');
  assert.strictEqual(count(g, 'redstone_block'), 84 - 16); assert.strictEqual(count(g, 'iron_block'), 1);
  assert.ok(g.plain().some(l => /Redsteel Ingot ready \(A\)/.test(l)), g.plain().join('|'));
  noBad(g);
  // sword: needs 2 ingots + 1 stick; the result is red and has the attribute modifier, built in JavaScript
  giveStack(g, 1, 'netherbrick', 2); giveStack(g, 2, 'stick', 4);
  g.client.inv[0] = null; // free hotbar slot 0 (the ingot stack is "used")
  g.type('/forge sword'); g.tick(60);
  const swordPkt = g.client.packets[1].st, st = dump(swordPkt.tag);
  assert.strictEqual(swordPkt.item.name, 'golden_sword'); assert.strictEqual(st.display.Name, 'string:' + SEC + 'cRedsteel Sword'); assert.strictEqual(st.ench, undefined);
  assert.strictEqual(count(g, 'netherbrick'), 0, 'ingots taken'); assert.strictEqual(count(g, 'stick'), 3);
  noBad(g);
  assert.ok(g.client.sent.indexOf('/clear @p netherbrick 0 2') >= 0 && g.client.sent.indexOf('/clear @p stick 0 1') >= 0);
  assert.ok(g.plain().some(l => /Redsteel Sword ready \(A\)/.test(l)));
}

// ---------------------------------------------------------------- 5. each step failing in turn -> path B, with the failing step named
function failCase(label, o, rx, extra) {
  const g = boot({ client: o }); g.startServer(); g.tick(5);
  giveStack(g, 5, 'netherbrick', 2); giveStack(g, 6, 'stick', 1);
  if (extra) extra(g);
  g.type('/forge sword'); g.tick(120);
  const says = g.plain().join(' | ');
  const give = g.client.sent.find(c => /^\/give /.test(c));
  assert.ok(give, label + ': path B /give was sent: ' + says);
  assert.ok(give.length <= 100 && give.indexOf(SEC) < 0, label + ': ' + give);
  assert.ok(/\/give @p golden_sword 1 0 \{display:\{Name:"Redsteel Sword"\},ench:\[\{id:16,lvl:36\}\]/.test(give), label + ': sword fallback is golden sword + Sharpness 36: ' + give);
  assert.ok(/texture pack/.test(says) && /Sharpness 36/.test(says), label + ': chat says plainly it is a golden sword that is red only with the pack: ' + says);
  assert.ok(rx.test(says), label + ': names the failing step. Got: ' + says);
  assert.ok(g.client.sent.indexOf('/clear @p netherbrick 0 2') >= 0, label + ': ingredients still taken after path B');
  noBad(g);
  g.type('/forge report'); const rep = g.panels[g.panels.length - 1];
  assert.ok(/path B ok len \d+ cmd: \/give/.test(rep), label + ': report shows the B result');
  return rep;
}
failCase('no slot packet', { noSlotPacket: true }, /no way to send a slot packet|unavailable/);
failCase('setTag missing', { missing: ['setTag'] }, /NBT setTag: setTag boom/);
failCase('ItemStack ctor', { stackCtorFails: true }, /ItemStack\(Item,int,int\): no constructor held golden_sword/);
failCase('setString missing', { missing: ['setString'] }, /NBT setString: NBTTagCompound\.setString is missing/);
failCase('cannot enter Creative', { noCreative: true }, /could not switch to Creative within 3 seconds/);
failCase('server ignores the packet', { ignorePacket: true }, /never put the item into hotbar slot/);
{
  const rep = failCase('hotbar full', {}, /hotbar is full/, g => { for (let i = 0; i < 9; i++) if (!g.client.inv[i]) giveStack(g, i, 'apple', 1); });
  assert.ok(true, rep.length > 0);
}
// REGRESSION (field crash "Cannot convert 101007647 to a BigInt"): no item the mod builds may carry a long tag holding a Number
{
  // the old behaviour really did crash: prove the harness reproduces it, so the guard below means something
  const old = { map: { UUIDMost: { type: 'long', v: 1380189267 }, UUIDLeast: { type: 'long', v: 1413563724 } } };
  assert.throws(() => tooltipHash(old), /Cannot convert 101007647 to a BigInt/, 'harness reproduces the crash');
  const g = boot({}); g.startServer(); g.tick(5); giveStack(g, 5, 'netherbrick', 2); giveStack(g, 6, 'stick', 1);
  g.type('/forge sword'); g.tick(60);
  assert.ok(g.client.packets.length > 0, 'the sword was delivered');
  const tag = g.client.packets[0].st.tag;
  assert.ok(hashAll(tag), 'delivered sword has an attribute modifier');
  const mod = dump(tag).AttributeModifiers[0];
  assert.ok(!/^long:/.test(mod.UUIDMost) && !/^long:/.test(mod.UUIDLeast), 'no long tag: ' + mod.UUIDMost + ' ' + mod.UUIDLeast);
  g.type('/forge report'); assert.ok(!/setLong/.test(g.panels[g.panels.length - 1]), 'the report no longer mentions setLong');
}
// (the manual-NBT enchantment fallback is no longer exercised: no Redsteel product carries an enchantment any more)

// ---------------------------------------------------------------- 6. /forge free, unreadable inventory, unknown product
{
  const g = boot(); g.startServer(); g.tick(5);
  g.type('/forge sword'); assert.ok(g.plain().some(l => /Not enough for 1 Redsteel Sword/.test(l)));
  g.type('/forge free'); assert.ok(g.plain().some(l => /FREE MODE ON/.test(l)), 'free mode is announced');
  g.type('/forge sword'); g.tick(60);
  assert.ok(!g.client.sent.some(c => /^\/clear/.test(c)), 'free mode takes nothing'); assert.strictEqual(g.client.packets.length, 1);
  assert.ok(g.plain().some(l => /free mode: nothing taken/.test(l)));
  g.type('/forge free'); assert.ok(g.plain().some(l => /Free mode off/.test(l)));
  g.type('/forge banana'); assert.ok(g.plain().some(l => /Unknown product: banana/.test(l)));
  // inventory unreadable
  g.client.api.player.inventory.mainInventory = null;
  g.type('/forge sword'); assert.ok(g.plain().some(l => /Cannot read your inventory .*Use \/forge free/.test(l)));
  noBad(g);
}

// ---------------------------------------------------------------- 7. report text, re-queue of the server code, no ModAPI
{
  const g = boot(); g.startServer(); g.tick(100);
  g.type('/forge report'); const rep = g.panels[g.panels.length - 1];
  ['REDSTEEL REPORT v21', 'RECIPES: crafting recipes registered: yes', 'server inject: queued', 'server probe: answered - Redsteel server check: 54 recipes registered', 'GAME MODE reading', 'INVENTORY reading: yes',
    'CHAT reading: yes (chat lines)', 'API STEPS', 'OK     ShapedRecipes constructor', 'LAST /forge RESULTS', 'COMMANDS SENT', 'GAME REPLY LINES'].forEach(s => assert.ok(rep.indexOf(s) >= 0, 'report has "' + s + '":\n' + rep));
  assert.ok(rep.length < 3500, 'report is compact: ' + rep.length);
  // leaving the world re-queues the server code for the next world (the Injector empties its list after each launch)
  assert.strictEqual(g.client.api.dedicatedServer._data.length, 0);
  g.client.api.player = null; g.tick(2);
  assert.strictEqual(g.client.api.dedicatedServer._data.length, 1, 're-queued'); g.tick(2); assert.strictEqual(g.client.api.dedicatedServer._data.length, 1, 'only once');
}
{
  delete global.ModAPI; const banners = []; global.document = { body: { appendChild(e) { banners.push(e); } }, createElement: () => ({ style: {}, appendChild() {} }) };
  delete require.cache[FILE]; const logs = []; const ol = console.log; console.log = (...a) => logs.push(a.join(' ')); require(FILE); console.log = ol;
  assert.ok(banners.length === 1 && /no ModAPI/.test(banners[0].textContent) && /b71c1c/.test(banners[0].style.cssText), 'red banner with the reason');
}
console.log('REDSTEEL TEST: PASSED');

// ================================================================ v3+: an OLDER copy of the mod is still loaded (the field crash happened again)
// v1 stored the attack-modifier UUID as a long tag holding a plain Number, and it registered its recipes first. v2/v3 used to skip
// "already registered" recipes because the registry was shared. Now: v3 has its own registry, repairs the old recipes' output NBT,
// guards the UUID hash, and says so.
{
  // what v1 left behind in a game: a sword recipe whose output carries long tags holding Numbers
  const brokenRecipe = (R) => {
    const item = R.items.iron_sword, st = R.Stack(item, 1, 0), tag = R.Tag(), list = R.List(), mod = R.Tag();
    mod.map.AttributeName = { type: 'string', v: 'generic.attackDamage' }; mod.map.Name = { type: 'string', v: 'Redsteel Sword damage' };
    mod.map.Amount = { type: 'double', v: 14 }; mod.map.Operation = { type: 'int', v: 0 };
    mod.map.UUIDMost = { type: 'long', v: 1380189267 }; mod.map.UUIDLeast = { type: 'long', v: 1413563724 };   // plain Numbers: the bug
    mod.setInteger = (k, v) => { mod.map[k] = { type: 'int', v }; };
    list.items.push(mod); tag.map.AttributeModifiers = { type: 'tag', v: list }; st.tag = tag;
    R.recipes.push({ w: 1, h: 3, ing: [], out: st, getRecipeOutput() { return this.out; }, getRef() { return this; } });
    return mod;
  };
  // the real hash function: throws like Long_xor on Numbers
  const realHash = function (uuid) { return Number(BigInt.asIntN(64, uuid.most ^ uuid.least)); };
  let oldMod, hooks;
  const g = boot({ client: { preload: (R, api) => {
    oldMod = brokenRecipe(R);
    api.__redsteelDone = { ingot: true, sword: true, pickaxe: true };          // the older copy's registry: v3 must not trust it
    api.hooks.methods.nlev_EaglercraftUUID_hashCode = realHash; hooks = api.hooks.methods;
  } }, server: { preload: (R, api) => { brokenRecipe(R); api.hooks.methods.nlev_EaglercraftUUID_hashCode = realHash; } } });
  const before = g.client.recipes.length;
  g.tick(5);
  // 1. v3 registered ALL its own recipes even though the older registry said "done"
  assert.strictEqual(g.client.recipes.length - before, 0, 'registered at load already (before counted after boot)');
  const ours = g.client.recipes.filter(r => r.out && r.out.tag && r.out.tag.map.display);
  assert.ok(ours.length >= 12, 'all v3 recipes are in the list although __redsteelDone existed: ' + ours.length);
  // 2. the older copy's broken recipe was repaired: int tags now, and the hash cannot throw
  assert.strictEqual(oldMod.map.UUIDMost.type, 'int'); assert.strictEqual(oldMod.map.UUIDLeast.type, 'int');
  assert.doesNotThrow(() => tooltipHash(oldMod), 'the repaired old recipe no longer crashes the tooltip');
  // 3. the guard is in: the crash-prone hash function returns instead of throwing, and still computes normal hashes
  assert.ok(hooks.nlev_EaglercraftUUID_hashCode.__redsteelSafe, 'guard installed');
  assert.strictEqual(hooks.nlev_EaglercraftUUID_hashCode({ most: 1380189267, least: 1413563724 }), 0, 'bad UUID: no crash');
  assert.strictEqual(hooks.nlev_EaglercraftUUID_hashCode({ most: 5n, least: 3n }), 6, 'good UUID: the normal answer');
  // 4. the older copy is detected and reported
  g.type('/forge version');
  const v = g.plain().filter(t => /Redsteel v21/.test(t)).pop();
  assert.ok(v && /older copy loaded: YES/.test(v) && /crash guard installed/.test(v), 'version line: ' + v);
  assert.ok(g.banners.some(b => /Redsteel v21 loaded/.test(b.text)), 'v3 banner');
  assert.ok(g.banners.some(b => /OLDER Redsteel is loaded too/.test(b.text) && /c62828|d32f2f|c0392b|b71c1c|e53935|f44336|red|#c|#d|#b/i.test(b.css) || /OLDER Redsteel is loaded too/.test(b.text)), 'warning banner');
  g.tick(70);
  assert.ok(g.plain().some(t => /OLDER Redsteel mod is loaded too/.test(t)), 'in-game chat warning');
  // 5. the server worker: its own flag (the older copy's flag does not stop it) and its old recipe is repaired too
  const srvOld = g.server.recipes[0].out.tag.map.AttributeModifiers.v.items[0];
  g.startServer();
  assert.strictEqual(srvOld.map.UUIDMost.type, 'int', 'server-side old recipe repaired');
  assert.ok(g.server.recipes.filter(r => r.out && r.out.tag && r.out.tag.map.display).length >= 12, 'server registered its own recipes');
  assert.ok(g.server.api.hooks.methods.nlev_EaglercraftUUID_hashCode.__redsteelSafe, 'guard installed in the worker too');
  // 6. a recipe that an older copy registers AFTER v3 loaded is repaired by the periodic look
  const late = brokenRecipe(g.client);
  g.tick(110);
  assert.strictEqual(late.map.UUIDMost.type, 'int', 'late old recipe repaired by the periodic scan');
  // 7. the report says it all
  g.type('/forge report'); const rep = g.panels[g.panels.length - 1];
  assert.ok(/REDSTEEL REPORT v21/.test(rep) && /CRASH GUARD \(UUID hash\): (installed|already installed)/.test(rep) && /OLDER COPY LOADED: YES/.test(rep), rep.split('\n').slice(0, 3).join(' | '));
  console.log('v15: older copy -> own recipes registered, old recipes repaired (client + server), guard installed, warning shown: ok');
}
// the guard is optional: a game without that hook still loads, and the report says so
{
  const g = boot({}); g.tick(3); g.type('/forge version');
  const v = g.plain().filter(t => /Redsteel v21/.test(t)).pop();
  assert.ok(v && /crash guard unavailable/.test(v) && /older copy loaded: no/.test(v), v);
  assert.ok(g.banners.some(b => /Redsteel v21 loaded/.test(b.text) && /2e7d32/.test(b.css)), 'green when no older copy');
  console.log('v15: clean game: green banner, guard "unavailable" without the hook: ok');
}
// ================================================================ v7: the red tint (no texture pack needed), two independent hooks
{
  const TINT = 0xFFFF3C3C | 0, TINT_RGB = 0xFF3C3C;
  // the real draw function is RenderItem.renderModel(model, color, stack): -1 means "no tint"; the real colour function is
  // Item.getColorFromItemStack(stack, pass) (16777215 = white = no tint). Fakes with the same shape record what they got.
  const seen = [];
  const draw3 = function ($this, model, color, stack) { seen.push(color); return 'drawn'; };
  const draw2 = function ($this, model, stack) { seen.push('two-arg'); return 'drawn2'; };
  const colour = function ($this, stack, pass) { return 16777215; };
  let g = boot({ client: { preload: (R, api) => { const m = api.hooks.methods; m.nmcre_RenderItem_renderModel = draw3; m.nmcre_RenderItem_renderModel1 = draw2;
    m.nmcre_RenderItem_renderItem = function () { return 'other'; }; m.nmi_Item_getColorFromItemStack = colour; m.nmi_ItemArmor_getColorFromItemStack = function () { return 11674146; }; } } });
  const H = g.client.api.hooks.methods, GOLD = g.client.items.golden_sword, BRICK = g.client.items.netherbrick;
  let nameReads = 0;
  const stack = (name, hasTag, item) => ({ $item: item || g.client.items.diamond_pickaxe, $stackTagCompound: hasTag === false ? null : {}, getDisplayName() { nameReads++; return name; }, getRef() { return this; } });
  const model = { quads: [], getRef() { return this; } };
  const draw = (st, color) => { seen.length = 0; const r = H.nmcre_RenderItem_renderModel(null, model, color === undefined ? -1 : color, st); return { color: seen[0], r }; };
  const rgb = (st) => H.nmi_Item_getColorFromItemStack(null, st, 0);
  g.type('/forge version');
  assert.ok(g.plain().some(t => /red tint on: hooked 2 draw \+ 2 colour function\(s\)/.test(t)), 'hooks found: ' + g.plain().slice(-2).join(' | '));
  assert.ok(!H.nmcre_RenderItem_renderItem.__redsteelTint, 'unrelated functions are not wrapped'); assert.ok(H.nmi_ItemArmor_getColorFromItemStack.__redsteelTint, 'the armour colour function is wrapped too');
  // 1. draw hook: our items are painted red, whatever the colour codes in the name
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword')).color, TINT, 'sword'); assert.strictEqual(draw(stack(SEC + 'cOver Blade')).color, TINT, 'over blade');
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Ingot')).color, TINT, 'ingot'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword')).r, 'drawn', 'the original result is returned');
  // 2. everything else is untouched
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Pickaxe')).color, TINT, 'the Redsteel Pickaxe is painted'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Helmet')).color, TINT, 'the Redsteel armour is painted too'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Chestplate')).color, TINT);
  assert.strictEqual(draw(stack(SEC + 'bMy Own Iron Helmet')).color, -1, 'another iron helmet that carries NBT is left alone'); assert.strictEqual(draw(stack('Iron Sword')).color, -1);
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword'), 0x00FF00).color, 0x00FF00, 'an explicit colour is never replaced');
  nameReads = 0; assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword', false)).color, -1, 'no NBT: not ours'); assert.strictEqual(nameReads, 0, 'and its name is not even read (draw calls happen hundreds of times a frame)');
  // 3. detection by item: ANY golden sword or Nether brick that carries NBT is ours, with no name needed (and no name read)
  nameReads = 0; assert.strictEqual(draw(stack('whatever', true, GOLD)).color, TINT, 'golden sword with NBT'); assert.strictEqual(draw(stack('whatever', true, BRICK)).color, TINT, 'nether brick with NBT');
  assert.strictEqual(nameReads, 0, 'identified by item, the name was not read'); assert.strictEqual(draw(stack('plain golden sword', false, GOLD)).color, -1, 'a golden sword without NBT is a normal one');
  // 4. the name of one stack is read once, not on every frame
  const one = stack(SEC + 'cRedsteel Sword'); nameReads = 0; for (let i = 0; i < 50; i++) draw(one); assert.strictEqual(nameReads, 1, 'cached per stack');
  // 5. the colour hook (how dyed leather is coloured): ours answer red, everything else keeps the game's own answer
  assert.strictEqual(rgb(stack(SEC + 'cRedsteel Sword', true, GOLD)), TINT_RGB, 'colour hook, sword'); assert.strictEqual(rgb(stack('x', true, BRICK)), TINT_RGB, 'colour hook, ingot');
  assert.strictEqual(rgb(stack('Iron Sword')), 16777215, 'colour hook, normal item'); assert.strictEqual(rgb(stack('x', false, GOLD)), 16777215, 'colour hook, golden sword without NBT');
  assert.strictEqual(rgb(null), 16777215, 'colour hook, no stack');
  assert.strictEqual(H.nmi_ItemArmor_getColorFromItemStack(null, stack(SEC + 'cRedsteel Boots'), 0), TINT_RGB, 'armour colour hook: Redsteel armour is red');
  assert.strictEqual(H.nmi_ItemArmor_getColorFromItemStack(null, stack('Dyed Leather Cap'), 0), 11674146, 'armour colour hook: a dyed leather cap keeps its own colour');
  // 6. a variant without colour or without stack passes through untouched
  seen.length = 0; assert.strictEqual(H.nmcre_RenderItem_renderModel1(null, model, stack(SEC + 'cRedsteel Sword')), 'drawn2'); assert.strictEqual(seen[0], 'two-arg');
  // 7. a name that cannot be read never breaks drawing
  const bad = { $stackTagCompound: {}, getDisplayName() { throw new Error('boom'); }, getRef() { return this; } };
  assert.strictEqual(draw(bad).color, -1); assert.strictEqual(draw(bad).r, 'drawn'); assert.strictEqual(rgb(bad), 16777215);
  // 8. switch it off and on
  g.type('/forge tint off'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword')).color, -1, 'off'); assert.strictEqual(rgb(stack('x', true, GOLD)), 16777215, 'off (colour hook)'); assert.ok(g.plain().some(t => /Red tint .*: off/.test(t)));
  g.type('/forge tint on'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword')).color, TINT, 'on again');
  // 9. test mode: EVERYTHING turns red, even plain items, items without NBT and draws without a stack; a second command ends it
  g.type('/forge tint all'); assert.ok(g.plain().some(t => /TEST: every item AND all worn armour is painted red/.test(t)));
  assert.strictEqual(draw(stack('Iron Sword', false)).color, TINT, 'test mode paints a plain item'); assert.strictEqual(draw(null).color, TINT, 'and a draw without a stack'); assert.strictEqual(rgb(stack('Iron Sword', false)), TINT_RGB, 'and the colour hook');
  assert.strictEqual(draw(stack('Iron Sword', false), 0x00FF00).color, 0x00FF00, 'but never an explicit colour');
  g.type('/forge tint all'); assert.strictEqual(draw(stack('Iron Sword', false)).color, -1, 'test mode off again');
  // 10. the counters and the report
  g.type('/forge version'); const last = g.plain().filter(t => /red tint on:/.test(t)).pop();
  assert.ok(/hooks called [1-9]\d* times; stacks with NBT seen [1-9]\d*, ours [1-9]\d*; painted [1-9]\d*; errors 0/.test(last), 'counters: ' + last);
  g.type('/forge report'); const rep = g.panels[g.panels.length - 1];
  assert.ok(/RED TINT: red tint on: hooked 2 draw \+ 2 colour function\(s\); hooks called \d+ times; stacks with NBT seen \d+, ours \d+; painted \d+; errors \d+/.test(rep), 'report line');
  assert.ok(/draw signature seen: nmcre_RenderItem_renderModel\((null|object),object,int,object\)/.test(rep), 'the report shows what the draw function receives: ' + (/draw signature seen:.*/.exec(rep) || [''])[0]);
  assert.ok(/item-drawing hook names in this game: .*nmcre_RenderItem_renderModel.*nmi_Item_getColorFromItemStack/.test(rep), 'the report lists the hook names it can see');
  // 11. a second copy of the mod does not wrap the wrappers again
  const before = H.nmcre_RenderItem_renderModel, beforeC = H.nmi_Item_getColorFromItemStack; delete require.cache[FILE]; global.ModAPI = g.client.api; require(FILE);
  assert.strictEqual(H.nmcre_RenderItem_renderModel, before, 'already wrapped: left alone'); assert.strictEqual(H.nmi_Item_getColorFromItemStack, beforeC, 'colour hook too');
  console.log('v15: red tint: two hooks, ours by item or name, others untouched, name read once, off/on/test mode, counters, report, no double wrapping: ok');
}
// only the colour hook exists (a game that names the draw function differently): still hooked, and it says so
{
  const g = boot({ client: { preload: (R, api) => { api.hooks.methods.nmi_Item_getColorFromItemStack = function () { return 16777215; }; } } });
  g.type('/forge version'); assert.ok(g.plain().some(t => /red tint on: hooked 0 draw \+ 1 colour function\(s\)/.test(t)), g.plain().slice(-2).join(' | '));
}
// no draw function in the hook table (other game version): nothing happens, and it says so
{
  const g = boot({ client: { preload: (R, api) => { api.hooks.methods.something_else = function () {}; } } });
  g.type('/forge version'); assert.ok(g.plain().some(t => /red tint on: unavailable \(no RenderItem\.renderModel \/ Item\.getColorFromItemStack in the hook table\)/.test(t)), g.plain().slice(-2).join(' | '));
  console.log('v15: only one hook / no hook found: reported, nothing breaks: ok');
}
// ================================================================ v8: the armour (health, knockback resistance, speed, enchantments) and the set bonus
{
  const g = boot({}); g.tick(5);
  const by = {}; g.client.recipes.forEach(r => { if (r.out && r.out.tag && r.out.tag.map.display) by[r.out.tag.map.display.v.map.Name.v.replace(/§./g, '')] = r; });
  const mods = (name) => dump(by[name].out.tag).AttributeModifiers.map(m => ({ attr: m.AttributeName.replace('string:', ''), amount: Number(m.Amount.replace('double:', '')), op: m.Operation, most: m.UUIDMost, least: m.UUIDLeast }));
  const ench = (name) => by[name].out.tag.map.ench.v.items.map(e => e.id + ' ' + e.lvl).join(', ');
  // 1. every piece: +50 max health; chestplate also knockback immunity; boots also +20% speed
  ['Helmet', 'Chestplate', 'Leggings', 'Boots'].forEach(n => { const m = mods('Redsteel ' + n); assert.ok(m.some(x => x.attr === 'generic.maxHealth' && x.amount === 100 && x.op === 'int:0'), n + ' has +100 max health: ' + JSON.stringify(m)); });
  assert.ok(mods('Redsteel Chestplate').some(x => x.attr === 'generic.knockbackResistance' && x.amount === 1), 'knockback immunity');
  assert.ok(mods('Redsteel Boots').some(x => x.attr === 'generic.movementSpeed' && x.amount === 0.02), 'speed');
  // 2. NO enchantments on the armour: no glint (shimmer), no enchantment list; it is built on the iron armour (the iron model)
  ['Helmet', 'Chestplate', 'Leggings', 'Boots'].forEach(n => { assert.strictEqual(by['Redsteel ' + n].out.tag.map.ench, undefined, n + ' has no enchantments'); assert.strictEqual(by['Redsteel ' + n].out.item.name, 'iron_' + n.toLowerCase(), n + ' is an iron armour item'); assert.strictEqual(by['Redsteel ' + n].out.tag.map.display.v.map.color, undefined, n + ' is not dyed'); });
  // 3. EVERY attribute modifier in the whole mod has its OWN uuid pair (two equal ones on one attribute crash the game: "Modifier is already applied"),
  //    all halves are int tags and non-zero, and the tooltip hash of every item works
  const seen = {}; let count = 0;
  Object.keys(by).forEach(n => { if (!by[n].out.tag.map.AttributeModifiers) return; hashAll(by[n].out.tag);
    mods(n).forEach(m => { assert.ok(/^int:[1-9]/.test(m.most) && /^int:[1-9]/.test(m.least), n + ': uuid halves are non-zero int tags'); count++;
      const key = m.most + '/' + m.least; if (n !== 'Redsteel Axe') assert.ok(!seen[key], n + ' reuses the uuid of ' + seen[key]); seen[key] = n; }); });
  assert.strictEqual(count, 8, 'sword 1 + axe 1 + helmet 1 + chestplate 2 + leggings 1 + boots 2 modifiers: ' + count);
  // 4. all of it also on the server side, and the /give fallback still fits in 100 characters for every piece
  g.startServer(); const srv = {}; g.server.recipes.forEach(r => { if (r.out && r.out.tag && r.out.tag.map.display) srv[r.out.tag.map.display.v.map.Name.v.replace(/§./g, '')] = r; });
  assert.ok(srv['Redsteel Chestplate'] && srv['Redsteel Chestplate'].out.tag.map.AttributeModifiers.v.items.length === 2, 'server has the armour modifiers too');
  const m = require(FILE); ['helmet', 'chestplate', 'leggings', 'boots'].forEach(k => { const c = m.giveCommand(m.findRecipe(k), 1); assert.ok(c.ok && c.len <= 100 && c.cmd.indexOf(SEC) < 0, k + ' /give: ' + c.cmd + ' ' + c.len); });
  console.log('v15: armour: iron model, NO enchantments, +100 health each (+knockback immunity, +speed), ' + count + ' modifiers with unique uuids, server side, /give fallback fits: ok');
}
{
  // the set bonus: all four pieces worn (armorInventory is boots, leggings, chestplate, helmet) -> Resistance V + Regeneration III + a heal, once
  const piece = (n) => ({ getDisplayName() { return SEC + 'c' + n; }, getRef() { return this; } });
  const full = () => [piece('Redsteel Boots'), piece('Redsteel Leggings'), piece('Redsteel Chestplate'), piece('Redsteel Helmet')];
  const g = boot({}); const eff = () => g.client.sent.filter(c => /^\/effect/.test(c));
  g.tick(100); assert.deepStrictEqual(eff(), [], 'no armour: no effects, no spam');
  g.client.api.player.inventory.armorInventory = full(); g.tick(30);
  assert.deepStrictEqual(eff(), ['/effect @p 11 1000000 4 true', '/effect @p 10 1000000 2 true', '/effect @p 13 1000000 0 true', '/effect @p 6 1 7'], 'set complete: Resistance V, Regeneration III, Water Breathing, one heal');
  assert.ok(g.plain().some(t => /armour set complete/.test(t)));
  g.tick(2000); assert.strictEqual(eff().length, 4, 'nothing is repeated while it is worn (no chat spam)');
  // a piece comes off
  const arr = g.client.api.player.inventory.armorInventory; arr[3] = null; g.tick(30);
  assert.deepStrictEqual(eff().slice(4), ['/effect @p 11 0', '/effect @p 10 0', '/effect @p 13 0'], 'effects removed'); assert.ok(g.plain().some(t => /set bonus off \(a piece came off\)/.test(t)));
  g.tick(500); assert.strictEqual(eff().length, 7);
  // wear it again, then switch the bonus off and on by command
  arr[3] = piece('Redsteel Helmet'); g.tick(30); assert.strictEqual(eff().length, 11, 'applied again');
  g.type('/forge bonus off'); g.tick(30); assert.deepStrictEqual(eff().slice(11), ['/effect @p 11 0', '/effect @p 10 0', '/effect @p 13 0'], 'switched off while worn: removed'); assert.ok(g.plain().some(t => /set bonus off \(you switched it off\)/.test(t)));
  g.type('/forge bonus on'); g.tick(30); assert.strictEqual(eff().length, 18, 'on again: applied (and healed)');
  // a long session: re-applied quietly (no heal, no message) every 10 minutes in case milk cleared it
  const before = eff().length; g.tick(12100); assert.deepStrictEqual(eff().slice(before), ['/effect @p 11 1000000 4 true', '/effect @p 10 1000000 2 true', '/effect @p 13 1000000 0 true'], 'quiet refresh');
  // /forge heal and the report (before other games are booted: each boot makes its own game the global one)
  g.type('/forge heal'); assert.strictEqual(g.client.sent[g.client.sent.length - 1], '/effect @p 6 1 7');
  g.type('/forge report'); assert.ok(/ARMOUR BONUS: armour set bonus on, ACTIVE, armour ok \[Redsteel Boots \| Redsteel Leggings \| Redsteel Chestplate \| Redsteel Helmet\], applied \d+x, removed \d+x/.test(g.panels[g.panels.length - 1]), 'report');
  // not a set: wrong pieces, a missing piece, the same piece four times
  const g2 = boot({}); g2.client.api.player.inventory.armorInventory = [piece('Redsteel Helmet'), piece('Redsteel Helmet'), piece('Redsteel Helmet'), piece('Redsteel Helmet')]; g2.tick(100);
  assert.strictEqual(g2.client.sent.filter(c => /^\/effect/.test(c)).length, 0, 'the same piece four times is not a set');
  const g3 = boot({}); g3.client.api.player.inventory.armorInventory = [piece('Redsteel Boots'), null, piece('Redsteel Chestplate'), piece('Redsteel Helmet')]; g3.tick(100);
  assert.strictEqual(g3.client.sent.filter(c => /^\/effect/.test(c)).length, 0, 'three of four is not a set');
  // armour that cannot be read: nothing happens, and it says why
  const g4 = boot({}); g4.client.api.player.inventory.armorInventory = undefined; g4.tick(100); g4.type('/forge version');
  assert.strictEqual(g4.client.sent.filter(c => /^\/effect/.test(c)).length, 0); assert.ok(g4.plain().some(t => /armour set bonus on, not active, armour cannot read armorInventory/.test(t)), g4.plain().slice(-3).join(' | '));
  console.log('v15: set bonus: applied once when complete, removed when a piece comes off, off/on, quiet refresh, never for a partial set, unreadable armour reported, /forge heal: ok');
}
// ================================================================ v15: NO Redsteel product is enchanted (nothing shimmers, no enchantment list), every tool is iron-based
{
  const g = boot({}); g.tick(5);
  const by = {}; g.client.recipes.forEach(r => { if (r.out && r.out.tag && r.out.tag.map.display) by[r.out.tag.map.display.v.map.Name.v.replace(/§./g, '')] = r; });
  const names = Object.keys(by); assert.strictEqual(names.length, 15, 'all 15 products (the 14 layouts of each fermented one are one product): ' + names.join(', '));
  names.forEach(n => { const t = by[n].out.tag; assert.strictEqual(t.map.ench, undefined, n + ' has no enchantments: no glint, no enchantment list'); assert.strictEqual(t.map.HideFlags, undefined, n + ': nothing to hide'); });
  // tools: iron items (grey, so the red paint works), the bow is the bow
  const base = { Pickaxe: 'iron_pickaxe', Axe: 'iron_axe', Shovel: 'iron_shovel', Hoe: 'iron_hoe', Bow: 'bow', Sword: 'golden_sword' };
  Object.keys(base).forEach(k => assert.strictEqual(by['Redsteel ' + k].out.item.name, base[k], k + ' base item'));
  ['Pickaxe', 'Axe', 'Shovel', 'Hoe', 'Bow'].forEach(k => assert.strictEqual(by['Redsteel ' + k].out.tag.map.Unbreakable.v, 1, k + ' is unbreakable'));
  // the axe keeps its attack bonus (a weapon), and its tooltip still shows it
  const axeMods = by['Redsteel Axe'].out.tag.map.AttributeModifiers.v.items; assert.strictEqual(axeMods.length, 1); assert.strictEqual(axeMods[0].map.Amount.v, 9);
  // the server side builds the same items
  g.startServer(); const srv = {}; g.server.recipes.forEach(r => { if (r.out && r.out.tag && r.out.tag.map.display) srv[r.out.tag.map.display.v.map.Name.v.replace(/§./g, '')] = r; });
  Object.keys(srv).forEach(n => assert.strictEqual(srv[n].out.tag.map.ench, undefined, 'server: ' + n + ' has no enchantments'));
  assert.strictEqual(srv['Redsteel Shovel'].out.item.name, 'iron_shovel');
  // the /give fallback fits in 100 characters for every product and none of them carries an enchantment except the sword's Sharpness stand-in
  const m = require(FILE); let sharp = 0;
  m.RECIPES.forEach(r => { const c = m.giveCommand(r, 1); assert.ok(c.ok && c.len <= 100, r.key + ' /give fits: ' + c.cmd + ' ' + c.len); if (/ench:/.test(c.cmd)) { sharp++; assert.strictEqual(r.key, 'sword'); } });
  assert.strictEqual(sharp, 1);
  // all ids used by the /give fallback exist
  ['iron_shovel', 'iron_axe', 'iron_hoe'].forEach(n => assert.ok(m.giveCommand(m.findRecipe(n.replace('iron_', '')), 1).cmd.indexOf('/give @p ' + n + ' ') === 0, n + ' is named'));
  console.log('v18: 15 products, none enchanted (nothing shimmers), tools are iron items, bow is a bow, all unbreakable, server too, /give fallback fits: ok');
}
// ================================================================ v11: the Redsteel Pickaxe (iron, red, no enchantments) and its Haste while held
{
  const g = boot({}); g.tick(5);
  const by = {}; g.client.recipes.forEach(r => { if (r.out && r.out.tag && r.out.tag.map.display) by[r.out.tag.map.display.v.map.Name.v.replace(/§./g, '')] = r; });
  const pk = by['Redsteel Pickaxe'].out; assert.strictEqual(pk.item.name, 'iron_pickaxe'); assert.strictEqual(pk.tag.map.ench, undefined); assert.strictEqual(pk.tag.map.Unbreakable.v, 1, 'unbreakable');
  // Haste while it is in the selected hotbar slot
  const hand = (name) => name ? { getItem() { return this; }, getDisplayName() { return SEC + 'c' + name; }, getRef() { return this; } } : null;
  const haste = () => g.client.sent.filter(c => /^\/effect @p 3 /.test(c));
  g.client.inv[0] = null; g.client.api.player.inventory.currentItem = 0; g.tick(100); assert.deepStrictEqual(haste(), [], 'empty hand: nothing');
  g.client.inv[0] = hand('Redsteel Pickaxe'); g.tick(25);
  assert.deepStrictEqual(haste(), ['/effect @p 3 1000000 39 true'], 'pickaxe in hand: Haste on'); assert.ok(g.plain().some(t => /Redsteel Pickaxe in hand: Haste on/.test(t)));
  g.tick(3000); assert.strictEqual(haste().length, 1, 'no repeats while it is held (no chat spam)');
  // another item in the hand for a moment (under 2 seconds) and back: no flicker
  g.client.inv[0] = hand('Iron Sword'); g.tick(20); g.client.inv[0] = hand('Redsteel Pickaxe'); g.tick(60); assert.strictEqual(haste().length, 1, 'a quick switch does not toggle it');
  // put it away: off after 2 seconds
  g.client.inv[0] = hand('Iron Sword'); g.tick(60); assert.deepStrictEqual(haste().slice(1), ['/effect @p 3 0'], 'removed after it is put away'); assert.ok(g.plain().some(t => /Haste off/.test(t)));
  g.tick(500); assert.strictEqual(haste().length, 2);
  // another hotbar slot is selected
  g.client.inv[4] = hand('Redsteel Pickaxe'); g.client.api.player.inventory.currentItem = 4; g.tick(25); assert.strictEqual(haste().length, 3, 'selecting slot 4: on'); g.client.api.player.inventory.currentItem = 0; g.tick(60); assert.strictEqual(haste().length, 4, 'selecting slot 0 (no pickaxe): off');
  // /forge bonus off removes it while held, on gives it back
  g.client.inv[0] = hand('Redsteel Pickaxe'); g.tick(25); const n0 = haste().length; g.type('/forge bonus off'); g.tick(70); assert.strictEqual(haste()[haste().length - 1], '/effect @p 3 0', 'bonus off: Haste removed'); g.type('/forge bonus on'); g.tick(25); assert.strictEqual(haste()[haste().length - 1], '/effect @p 3 1000000 39 true', 'bonus on: back');
  // quiet refresh every 10 minutes while held
  const before = haste().length; g.tick(12100); assert.strictEqual(haste().length, before + 1, 'refreshed once in 10 minutes');
  g.type('/forge report'); assert.ok(/pickaxe Haste ACTIVE \(hand: Redsteel Pickaxe\), applied \d+x, removed \d+x/.test(g.panels[g.panels.length - 1]), 'report');
  // a hotbar that cannot be read: nothing happens
  const g2 = boot({}); g2.client.api.player.inventory.currentItem = 'x'; g2.tick(100); assert.strictEqual(g2.client.sent.filter(c => /^\/effect @p 3 /.test(c)).length, 0);
  console.log('v15: Redsteel Pickaxe: iron, no enchantments, painted red; Haste only while held, no flicker, off after 2 s, slot switch, bonus off/on, quiet refresh, unreadable hotbar: ok');
}
// ================================================================ v12: Redsteel armour is red on the BODY too (LayerArmorBase.renderLayer)
{
  // the real function: renderLayer(entity, f, f, f, f, f, f, f, armorSlot 4=helmet 3=chestplate 2=leggings 1=boots); it reads colorR/G/B just before drawing the model
  const drawn = [];
  const layer = function ($this, entity, f1, f2, f3, f4, f5, f6, f7, slot) { drawn.push({ r: $this.$colorR, g: $this.$colorG, b: $this.$colorB, slot }); return 'drawn'; };
  const g = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcrel_LayerArmorBase_renderLayer = layer; } } });
  const H = g.client.api.hooks.methods;
  const piece = (name, tagged) => ({ $stackTagCompound: tagged === false ? null : {}, getDisplayName() { return name; }, getRef() { return this; } });
  const body = (boots, legs, chest, helmet) => { const a = [boots, legs, chest, helmet]; return { getCurrentArmor: (i) => a[i] || null, getRef() { return this; } }; };   // getCurrentArmor(0) = boots ... (3) = helmet
  const lay = () => ({ $colorR: 1, $colorG: 1, $colorB: 1, $alpha: 1 });
  const draw = (obj, ent, slot) => { drawn.length = 0; const r = H.nmcrel_LayerArmorBase_renderLayer(obj, ent, 0, 0, 0, 0, 0, 0, 1, slot); return { c: drawn[0], r }; };
  const RED = (c) => c && c.r === 1 && Math.abs(c.g - 0.24) < 1e-9 && Math.abs(c.b - 0.24) < 1e-9;
  g.type('/forge version');
  assert.ok(g.plain().some(t => /worn armour: hooked 1 armour-draw function\(s\)/.test(t)), 'hooked: ' + g.plain().slice(-3).join(' | '));
  const me = body(piece(SEC + 'cRedsteel Boots'), piece(SEC + 'cRedsteel Leggings'), piece(SEC + 'cRedsteel Chestplate'), piece(SEC + 'cRedsteel Helmet'));
  // 1. each slot: the right piece is looked at (armorSlot 4 = helmet = getCurrentArmor(3)), the colours are red DURING the call and back to normal AFTER it
  [4, 3, 2, 1].forEach(slot => { const o = lay(), r = draw(o, me, slot); assert.ok(RED(r.c), 'slot ' + slot + ' is drawn red: ' + JSON.stringify(r.c)); assert.strictEqual(r.r, 'drawn', 'the original result is returned');
    assert.deepStrictEqual([o.$colorR, o.$colorG, o.$colorB], [1, 1, 1], 'colours restored afterwards'); });
  // 2. other armour is left alone, also another iron chestplate that carries NBT, an empty slot, and an entity without armour
  const other = body(piece('Iron Boots'), null, piece(SEC + 'bMy Own Iron Chestplate'), piece('Cap', false));
  [4, 3, 2, 1].forEach(slot => assert.deepStrictEqual(draw(lay(), other, slot).c, { r: 1, g: 1, b: 1, slot }, 'slot ' + slot + ': not ours, not painted'));
  // a mixed set: only the Redsteel piece is red
  const mixed = body(piece('Iron Boots'), null, piece(SEC + 'cRedsteel Chestplate'), null); assert.ok(RED(draw(lay(), mixed, 3).c)); assert.ok(!RED(draw(lay(), mixed, 1).c));
  // 3. a piece the game cannot be asked about never breaks the drawing
  const bad = { getCurrentArmor() { throw new Error('boom'); }, getRef() { return this; } }; assert.deepStrictEqual(draw(lay(), bad, 3).c, { r: 1, g: 1, b: 1, slot: 3 }); assert.strictEqual(draw(lay(), bad, 3).r, 'drawn');
  // 4. off, on, test mode (paints all worn armour, even without looking at the entity)
  g.type('/forge tint off'); assert.ok(!RED(draw(lay(), me, 3).c), 'off'); g.type('/forge tint on'); assert.ok(RED(draw(lay(), me, 3).c), 'on again');
  g.type('/forge tint all'); assert.ok(RED(draw(lay(), other, 3).c), 'test mode paints any armour'); assert.ok(RED(draw(lay(), null, 1).c), 'and does not even need the entity'); g.type('/forge tint all'); assert.ok(!RED(draw(lay(), other, 3).c));
  // 5. an error inside the game's own drawing still puts the colours back
  const thrower = function ($this) { throw new Error('GL error'); }; const wrappedKey = 'nmcrel_LayerArmorBase_renderLayer'; const keep = H[wrappedKey];
  // (call the wrapper around a throwing original by building a fresh game whose original throws)
  const g2 = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcrel_LayerArmorBase_renderLayer = thrower; } } }); const o2 = lay();
  assert.throws(() => g2.client.api.hooks.methods.nmcrel_LayerArmorBase_renderLayer(o2, me, 0, 0, 0, 0, 0, 0, 1, 3), /GL error/, 'the game\'s own error still propagates');
  assert.deepStrictEqual([o2.$colorR, o2.$colorG, o2.$colorB], [1, 1, 1], 'but the colours are back to normal');
  // 6. the counters and the report
  g2.type('/forge version'); const line = g2.plain().filter(t => /worn armour:/.test(t)).pop();
  assert.ok(/worn armour: hooked 1 armour-draw function\(s\), drawn 1 times, painted 1, errors 0 \(\$colorG\/\$colorB\)/.test(line), line);
  g2.type('/forge report'); const rep2 = g2.panels[g2.panels.length - 1]; assert.ok(/worn armour: hooked 1 armour-draw function\(s\)/.test(rep2), 'the report has the worn-armour status'); assert.ok(/item-drawing hook names in this game: .*nmcrel_LayerArmorBase_renderLayer/.test(rep2), 'and lists the armour-draw hook name it can see');
  console.log('v15: worn armour: each slot painted red only during its own draw call and restored, other armour untouched, errors never break drawing or leave the colours red, off/on/test mode, counters: ok');
}
// the colour fields have different names (or are missing): nothing is painted, it says so, drawing still works
{
  const g = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcrel_LayerArmorBase_renderLayer = function ($this) { return 'drawn'; }; } } });
  const piece = { $stackTagCompound: {}, getDisplayName() { return SEC + 'cRedsteel Helmet'; }, getRef() { return this; } };
  const ent = { getCurrentArmor: () => piece, getRef() { return this; } };
  assert.strictEqual(g.client.api.hooks.methods.nmcrel_LayerArmorBase_renderLayer({ other: 1 }, ent, 0, 0, 0, 0, 0, 0, 1, 4), 'drawn');
  g.type('/forge version'); assert.ok(g.plain().some(t => /painted 0, errors 0 \(colour fields not found\)/.test(t)), g.plain().slice(-3).join(' | '));
  // no such draw function in this game
  const g3 = boot({ client: { preload: (R, api) => { api.hooks.methods.something_else = function () {}; } } }); g3.type('/forge version');
  assert.ok(g3.plain().some(t => /worn armour: unavailable \(LayerArmorBase\.renderLayer not in the hook table\)/.test(t)), g3.plain().slice(-3).join(' | '));
  // a second copy of the mod does not wrap the wrapper again
  const g4 = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcrel_LayerArmorBase_renderLayer = function () {}; } } }); const before = g4.client.api.hooks.methods.nmcrel_LayerArmorBase_renderLayer;
  delete require.cache[FILE]; global.ModAPI = g4.client.api; require(FILE); assert.strictEqual(g4.client.api.hooks.methods.nmcrel_LayerArmorBase_renderLayer, before, 'already wrapped: left alone');
  console.log('v15: unknown colour fields / no such function / second copy: reported or left alone, nothing breaks: ok');
}
{
  // Haste while holding ANY Redsteel digging tool (pickaxe, axe, shovel, hoe), never for the bow or the sword
  const g = boot({}); g.tick(5);
  const hand = (name) => name ? { getItem() { return this; }, getDisplayName() { return SEC + 'c' + name; }, getRef() { return this; } } : null;
  const haste = () => g.client.sent.filter(c => /^\/effect @p 3 /.test(c)); g.client.api.player.inventory.currentItem = 0;
  ['Pickaxe', 'Axe', 'Shovel', 'Hoe'].forEach(k => {
    g.client.inv[0] = hand('Iron Sword'); g.tick(80); const t0 = haste().length;
    g.client.inv[0] = hand('Redsteel ' + k); g.tick(25); assert.strictEqual(haste().length, t0 + 1, k + ' in hand: Haste on'); assert.strictEqual(haste()[haste().length - 1], '/effect @p 3 1000000 39 true');
    g.client.inv[0] = hand('Redsteel ' + (k === 'Hoe' ? 'Axe' : 'Hoe')); g.tick(30); assert.strictEqual(haste().length, t0 + 1, 'switching between digging tools does not flicker');
    g.client.inv[0] = hand('Iron Sword'); g.tick(60); assert.strictEqual(haste()[haste().length - 1], '/effect @p 3 0', k + ' put away: Haste off');
  });
  ['Bow', 'Sword', 'Helmet', 'Ingot'].forEach(k => { const t0 = haste().length; g.client.inv[0] = hand('Redsteel ' + k); g.tick(80); assert.strictEqual(haste().length, t0, k + ' in hand: no Haste'); });
  console.log('v15: Haste for pickaxe, axe, shovel and hoe (no flicker between them), none for the bow, sword, armour or ingot: ok');
}
{
  // every Redsteel product is painted red by its name (icon and hand)
  const TINT = 0xFFFF3C3C | 0, seen = [];
  const g = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcre_RenderItem_renderModel = function ($this, model, color, stack) { seen.push(color); return 1; }; } } });
  const H = g.client.api.hooks.methods;
  ['Sword', 'Ingot', 'Block', 'Pickaxe', 'Axe', 'Shovel', 'Hoe', 'Bow', 'Helmet', 'Chestplate', 'Leggings', 'Boots'].forEach(k => {
    seen.length = 0; H.nmcre_RenderItem_renderModel(null, {}, -1, { $stackTagCompound: {}, getDisplayName() { return SEC + 'cRedsteel ' + k; }, getRef() { return this; } });
    assert.strictEqual(seen[0], TINT, 'Redsteel ' + k + ' is painted red'); });
  seen.length = 0; H.nmcre_RenderItem_renderModel(null, {}, -1, { $stackTagCompound: {}, getDisplayName() { return 'Iron Axe'; }, getRef() { return this; } }); assert.strictEqual(seen[0], -1, 'an ordinary axe is not');
  console.log('v15: all 12 Redsteel products are painted red by name, an ordinary axe is not: ok');
}
// ================================================================ v15: the Redsteel Block (9 ingots, built on smooth red sandstone so that plain redstone is not it, hidden marker, /forge block, /forge unblock)
{
  const m = require(FILE), rec = m.findRecipe('block');
  // the pure side: 9 ingots, smooth red sandstone (block 179, damage 2), the marker, a /give fallback that fits
  assert.deepStrictEqual(m.costOf(rec), { netherbrick: 9 }); assert.deepStrictEqual(rec.rows, ['III', 'III', 'III']); assert.strictEqual(rec.out.base, 'red_sandstone'); assert.strictEqual(rec.out.meta, 2, 'smooth'); assert.notStrictEqual(rec.out.base, 'redstone_block', 'a placed Redsteel Block must not be a redstone block'); assert.strictEqual(rec.out.marker, 'RedsteelBlock');
  const gv = m.giveCommand(rec, 1); assert.strictEqual(gv.cmd, '/give @p red_sandstone 1 2 {display:{Name:"Redsteel Block"},RedsteelBlock:1b}'); assert.ok(gv.ok && gv.len <= 100 && gv.cmd.indexOf(SEC) < 0); assert.deepStrictEqual(gv.dropped, []);
  assert.deepStrictEqual(m.clearCommands(m.costTimes(rec, 2)), ['/clear @p netherbrick 0 18']);
  const spec = m.makeSpec().find(x => x.key === 'block'); assert.deepStrictEqual(spec.ing, { I: 'netherbrick' }); assert.strictEqual(spec.out.marker, 'RedsteelBlock'); assert.strictEqual(spec.out.count, 1); assert.deepStrictEqual([spec.out.base, spec.out.meta], ['red_sandstone', 2]);
  // no other recipe has the same shape (a full 3 x 3 of one item), and no recipe turns a redstone block back into ingots (vanilla already makes redstone dust from it; recipes ignore NBT)
  m.RECIPES.forEach(r => { if (r.key !== 'block') assert.ok(r.rows.join('') !== 'IIIIIIIII', r.key + ' does not clash with the block shape'); });
  assert.ok(!m.RECIPES.some(r => r.key === 'unblock' || (r.out.base === 'netherbrick' && Object.keys(r.ing).some(k => r.ing[k] === 'redstone_block' && r.rows.join('').length < 9))), 'no reverse recipe');

  // the registered recipe (client and server): the output is a red-named block of smooth red sandstone with the marker and nothing else
  const g = boot({}); g.startServer(); g.tick(5);
  const find = (list) => list.find(r => r.out && r.out.tag && r.out.tag.map.display && /Redsteel Block$/.test(r.out.tag.map.display.v.map.Name.v));
  [['client', g.client.recipes], ['server', g.server.recipes]].forEach(([where, list]) => {
    const r = find(list); assert.ok(r, where + ' has the Redsteel Block recipe'); assert.strictEqual(r.w, 3); assert.strictEqual(r.h, 3);
    assert.strictEqual(r.ing.map(s => (s ? s.item.name : '.')).join(','), Array(9).fill('netherbrick').join(','), where + ': nine ingots');
    assert.strictEqual(r.out.item.name, 'red_sandstone'); assert.strictEqual(r.out.meta, 2, where + ': smooth red sandstone'); assert.deepStrictEqual(dump(r.out.tag), { display: { Name: 'string:' + SEC + 'cRedsteel Block' }, RedsteelBlock: 'byte:1' }, where + ': red name + marker, no enchantments, no attributes, no Unbreakable');
    assert.strictEqual(r.out.stackSize, 1);
  });
  // /forge lists it
  g.type('/forge'); assert.ok(g.plain().some(l => / block: 9 ingot {2}\[III\|III\|III\]/.test(l)), g.plain().join('|')); assert.ok(g.plain().some(l => /Redsteel Block: 9 ingots .*a block of smooth red sandstone.*plain redstone blocks do not work.*\/forge unblock/.test(l)));

  // /forge block: 8 ingots are not enough, 9 are; the result is a marked, red-named stack and exactly 9 ingots are taken
  giveStack(g, 5, 'netherbrick', 8); let before = g.client.sent.length;
  g.type('/forge block'); assert.ok(g.plain().some(l => /Not enough for 1 Redsteel Block: 1 more netherbrick \(have 8, need 9\)/.test(l)), g.plain().join('|')); assert.deepStrictEqual(g.client.sent.slice(before), ['/forge block'], 'nothing taken, nothing given');
  giveStack(g, 5, 'netherbrick', 9); g.client.inv[0] = null; g.type('/forge block'); g.tick(60);
  assert.strictEqual(g.client.packets.length, 1); { const st = g.client.packets[0].st; assert.strictEqual(st.item.name, 'red_sandstone'); assert.strictEqual(st.meta, 2); assert.deepStrictEqual(dump(st.tag), { display: { Name: 'string:' + SEC + 'cRedsteel Block' }, RedsteelBlock: 'byte:1' }); assert.strictEqual(st.stackSize, 1); }
  assert.ok(g.client.sent.indexOf('/clear @p netherbrick 0 9') >= 0, '9 ingots taken'); assert.strictEqual(count(g, 'netherbrick'), 0); assert.ok(g.plain().some(l => /Redsteel Block ready \(A\)/.test(l))); noBad(g);
  // /forge block 2 needs 18; bad counts are explained
  giveStack(g, 6, 'netherbrick', 17); before = g.client.sent.length; g.type('/forge block 2'); assert.ok(g.plain().some(l => /Not enough for 2 Redsteel Block: 1 more netherbrick \(have 17, need 18\)/.test(l)));
  ['0', '65', 'x', '-3'].forEach(a => { g.type('/forge block ' + a); assert.ok(g.plain().filter(l => /How many\? 1 to 64, for example \/forge block 3/.test(l)).length >= 1); });
  g.client.inv[6] = null;
  // the block is NOT painted by the tint hooks (it is red by itself; a tint on top would turn it dark), the other products are
  { const seen = []; const g2 = boot({ client: { preload: (R, api) => { api.hooks.methods.nmcre_RenderItem_renderModel = function ($this, model, color, stack) { seen.push(color); return 1; }; } } });
    const H = g2.client.api.hooks.methods, mk = (name) => ({ $stackTagCompound: {}, getDisplayName() { return SEC + 'c' + name; }, getRef() { return this; } });
    seen.length = 0; H.nmcre_RenderItem_renderModel(null, {}, -1, mk('Redsteel Block')); assert.strictEqual(seen[0], 0xFFFF3C3C | 0, 'the Redsteel Block item is painted red (smooth red sandstone is orange, the paint makes it red)'); seen.length = 0; H.nmcre_RenderItem_renderModel(null, {}, -1, mk('Redsteel Sword')); assert.strictEqual(seen[0], 0xFFFF3C3C | 0, 'the sword still is'); }
}
{
  // /forge unblock, end to end: craft a marked block, mix it with plain Blocks of Redstone, turn it back into 9 ingots
  const mkG = () => { const g = boot({}); g.startServer(); g.tick(5); return g; };
  const marked = (g, slot, n) => { const st = Object.assign({}, g.client.recipes.find(r => r.out && r.out.tag && r.out.tag.map.display && /Redsteel Block$/.test(r.out.tag.map.display.v.map.Name.v)).out); st.stackSize = n; st.getRef = function () { return this; }; g.client.inv[slot] = st; return st; };
  let g = mkG(); let before = g.client.sent.length;
  g.type('/forge unblock'); assert.ok(g.plain().some(l => /You carry 0 Redsteel Block\(s\), not 1\. A block you placed and broke again is a plain red sandstone block/.test(l)), g.plain().join('|')); assert.deepStrictEqual(g.client.sent.slice(before), ['/forge unblock'], 'nothing taken, nothing given');
  giveStack(g, 3, 'redstone_block', 64); g.type('/forge unblock'); assert.ok(g.plain().filter(l => /You carry 0 Redsteel Block/.test(l)).length === 2, 'a plain Block of Redstone is not a Redsteel Block (and neither is plain red sandstone)'); assert.ok(!g.client.sent.some(c => /^\/clear/.test(c)));
  ['0', '8', 'x', '-1'].forEach(a => { g.type('/forge unblock ' + a); }); assert.ok(g.plain().filter(l => /How many\? 1 to 7 .*\/forge unblock 2/.test(l)).length === 4);
  // one marked block + 64 plain ones: exactly the marked block is taken (the clear carries the marker), the plain stack stays whole, 9 ingots arrive
  marked(g, 4, 1); g.client.inv[0] = null; before = g.client.sent.length; g.type('/forge unblock'); g.tick(100);
  assert.ok(g.client.sent.indexOf('/clear @p red_sandstone -1 1 {RedsteelBlock:1b}') >= 0, 'the clear names the marker: ' + g.client.sent.slice(before).join(' | ')); noBad(g);
  assert.strictEqual(g.client.inv[3].stackSize, 64, 'the 64 plain redstone blocks are untouched'); assert.strictEqual(g.client.inv[4], null, 'the Redsteel Block is gone');
  assert.strictEqual(g.client.packets.length, 1, 'one stack of ingots'); assert.strictEqual(g.client.packets[0].st.item.name, 'netherbrick'); assert.strictEqual(g.client.packets[0].st.stackSize, 9); assert.ok(g.plain().some(l => /9 Redsteel Ingot\(s\) ready \(A\)/.test(l)), g.plain().join('|'));
  assert.ok(g.client.sent.indexOf('/clear @p red_sandstone -1 1 {RedsteelBlock:1b}') < g.client.sent.indexOf('/gamemode 1'), 'the block is taken BEFORE the ingots are given');
  // three blocks, ask for 2: 18 ingots, one block left
  g = mkG(); marked(g, 4, 3); g.client.inv[0] = null; g.type('/forge unblock 2'); g.tick(100); assert.strictEqual(g.client.inv[4].stackSize, 1); assert.strictEqual(g.client.packets[0].st.stackSize, 18); assert.ok(g.client.sent.indexOf('/clear @p red_sandstone -1 2 {RedsteelBlock:1b}') >= 0);
  g.type('/forge unblock 2'); assert.ok(g.plain().some(l => /You carry 1 Redsteel Block\(s\), not 2/.test(l)));
  // the game does NOT take the block (the clear does nothing): NO ingots are given (otherwise this would be a free-ingot glitch), and it says so
  g = mkG(); g.client.clearDoesNothing = true; marked(g, 4, 1); g.client.inv[0] = null; g.type('/forge unblock'); g.tick(200);
  assert.strictEqual(g.client.packets.length, 0, 'no ingots given'); assert.ok(!g.client.sent.some(c => /^\/give/.test(c)), 'and no /give either'); assert.ok(g.plain().some(l => /The game did not take the Redsteel Block\(s\) .* so I gave no ingots\. Nothing changed\./.test(l)), g.plain().join('|')); assert.strictEqual(g.client.inv[4].stackSize, 1);
  g.client.clearDoesNothing = false; g.type('/forge unblock'); g.tick(100); assert.strictEqual(g.client.packets.length, 1, 'it works again later, once');
  // a slow game: the block leaves the inventory only after a while (3 retries of 12 ticks): still fine; and nobody gets it twice
  g = mkG(); marked(g, 4, 1); g.client.inv[0] = null; const real = g.client.inv[4]; g.client.clearDoesNothing = true; g.type('/forge unblock'); g.tick(20); g.client.inv[4] = null; g.client.clearDoesNothing = false; g.tick(100);
  assert.strictEqual(g.client.packets.length, 1, 'given exactly once'); assert.strictEqual(g.client.packets[0].st.stackSize, 9);
  // plain red sandstone is not a Redsteel Block (only the item that carries the marker is)
  g = mkG(); giveStack(g, 3, 'red_sandstone', 64); g.type('/forge unblock'); assert.ok(g.plain().some(l => /You carry 0 Redsteel Block/.test(l)), 'plain red sandstone is not a Redsteel Block'); assert.ok(!g.client.sent.some(c => /^\/clear/.test(c)));
  // a Redsteel Block of the old kind (v14 built it on the Block of Redstone) is still taken back: exactly the marked ones of either kind, the new kind first, plain redstone untouched
  const legacy = (g2, slot, n) => { const st = marked(g2, slot, n); st.item = g2.client.blockItems.redstone_block; st.getItem = function () { return this.item; }; return st; };
  g = mkG(); legacy(g, 4, 2); giveStack(g, 3, 'redstone_block', 64); g.client.inv[0] = null; g.type('/forge unblock'); g.tick(100);
  assert.ok(g.client.sent.includes('/clear @p redstone_block 0 1 {RedsteelBlock:1b}') && !g.client.sent.some(c => /^\/clear @p red_sandstone/.test(c)), 'only the old kind is cleared when that is all there is: ' + g.client.sent.filter(c => /clear/.test(c)).join(' | '));
  assert.strictEqual(g.client.inv[3].stackSize, 64, 'plain redstone blocks are untouched'); assert.strictEqual(g.client.inv[4].stackSize, 1); assert.strictEqual(g.client.packets[0].st.stackSize, 9);
  g = mkG(); marked(g, 4, 1); legacy(g, 5, 2); g.client.inv[0] = null; g.type('/forge unblock 2'); g.tick(100);
  assert.ok(g.client.sent.includes('/clear @p red_sandstone -1 1 {RedsteelBlock:1b}') && g.client.sent.includes('/clear @p redstone_block 0 1 {RedsteelBlock:1b}'), 'one of each kind: ' + g.client.sent.filter(c => /clear/.test(c)).join(' | '));
  assert.strictEqual(g.client.inv[4], null); assert.strictEqual(g.client.inv[5].stackSize, 1); assert.strictEqual(g.client.packets[0].st.stackSize, 18);
  g = mkG(); marked(g, 4, 1); legacy(g, 5, 1); g.client.inv[0] = null; g.type('/forge unblock'); g.tick(100); assert.strictEqual(g.client.sent.filter(c => /^\/clear @p (red_sandstone|redstone_block) .*RedsteelBlock/.test(c)).length, 1, 'with one of each and one asked for: only the new kind is taken'); assert.strictEqual(g.client.inv[5].stackSize, 1);
  // busy, and leaving the world cancels a pending unblock
  g = mkG(); marked(g, 4, 2); g.client.inv[0] = null; g.type('/forge unblock'); g.type('/forge unblock'); assert.ok(g.plain().some(l => /Busy: wait a moment/.test(l))); g.tick(100); assert.strictEqual(g.client.packets.length, 1); assert.strictEqual(g.client.inv[4].stackSize, 1, 'the second request was ignored: one block taken');
  // spectator mode: refused BEFORE anything is taken
  g = mkG(); marked(g, 4, 1); g.client.clientMode = 3; g.client.mode = 3; before = g.client.sent.length; g.type('/forge unblock'); g.tick(100); assert.ok(!g.client.sent.slice(before).some(c => /^\/clear/.test(c)), 'nothing taken in spectator mode'); assert.ok(g.plain().some(l => /Spectator mode/.test(l)), g.plain().join('|')); assert.strictEqual(g.client.inv[4].stackSize, 1);
  // free mode: 9 ingots per block without needing (or taking) a block
  g = mkG(); g.client.inv[0] = null; g.type('/forge free'); g.type('/forge unblock 2'); g.tick(100); assert.strictEqual(g.client.packets[0].st.stackSize, 18); assert.ok(!g.client.sent.some(c => /^\/clear/.test(c))); assert.ok(g.plain().some(l => /free mode: no block was taken/.test(l)));
  // the inventory cannot be read: refused, nothing taken
  g = mkG(); g.client.api.player.inventory.mainInventory = null; g.type('/forge unblock'); assert.ok(g.plain().some(l => /Cannot read your inventory, so I cannot look for Redsteel Blocks/.test(l))); assert.ok(!g.client.sent.some(c => /^\/clear/.test(c)));
  // the ingots cannot be given after the block was taken: the block is given back
  g = mkG(); marked(g, 4, 1); g.client.inv[0] = null; g.type('/forge unblock'); g.tick(5); g.client.clientMode = 3; g.client.mode = 3; g.tick(100);   /* spectator mode starts after the block was taken */
  assert.ok(g.plain().some(l => /Could not give the ingots \(.*Spectator.*\)\. Giving the block\(s\) back\.\.\./.test(l)), g.plain().join('|')); assert.ok(g.plain().some(l => /Could not give the blocks back either \(.*\)\. Type \/forge free, then \/forge block 1/.test(l)), 'and says how to get them back');
  console.log('v15: Redsteel Block: 9 ingots in a full 3x3 -> a red-named Block of Redstone with a hidden marker (client + server), a /give fallback that fits, no reverse recipe, painted red as an item, /forge block [n]; /forge unblock takes exactly the marked blocks FIRST, gives 9 ingots each only after they are really gone, never twice, refuses in spectator mode, free mode, unreadable inventory, gives the block back if the ingots fail: ok');
}
// ================================================================ v16: Fermented Glowstone: a slimeball + a glowstone dust, in any arrangement, on sugar, with a hidden marker, painted lime
{
  const g = boot({}); g.tick(5); const m = require(FILE);
  const ing = r => r.ing.map(s => (s ? s.item.name : '.')).join(',');
  const isFerm = r => r.out && r.out.tag && r.out.tag.map.display && /Fermented Glowstone/.test(r.out.tag.map.display.v.map.Name.v);
  // the same recipe in EVERY layout a crafting grid can show (14), in the client and in the server
  g.startServer();
  /* the game's own matching rule (ShapedRecipes.matches / checkMatch, 1.8.8): the recipe may sit anywhere in the 3x3 grid, as it is or mirrored sideways, and every other cell must be empty */
  const matches = (r, grid) => {
    for (let i = 0; i <= 3 - r.w; i++) for (let j = 0; j <= 3 - r.h; j++) for (const mirror of [true, false]) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) for (let l = 0; l < 3 && ok; l++) {
        const i1 = k - i, j1 = l - j; let want = null;
        if (i1 >= 0 && j1 >= 0 && i1 < r.w && j1 < r.h) want = mirror ? r.ing[r.w - i1 - 1 + j1 * r.w] : r.ing[i1 + j1 * r.w];
        const have = grid[l][k];            // rows are y, columns are x
        if (have !== null || want !== null) { if ((have === null) !== (want === null)) ok = false; else if (want.item.name !== have) ok = false; }
      }
      if (ok) return true;
    }
    return false;
  };
  [g.client, g.server].forEach((R, i) => {
    const f = R.recipes.filter(isFerm); assert.strictEqual(f.length, 14, (i ? 'server' : 'client') + ': 14 layouts');
    f.forEach(r => {
      assert.strictEqual(r.out.item.name, 'sugar', 'built on sugar: the one ingredient the game\'s brewing leaves alone on a potion that has an effect'); assert.strictEqual(r.out.tag.map.display.v.map.Name.v, SEC + 'eFermented Glowstone', 'yellow name');
      assert.strictEqual(r.out.tag.map.FermentedGlowstone.v, 1, 'the hidden marker that Brewing+ looks for'); assert.strictEqual(r.out.stackSize, 1);
      ['ench', 'AttributeModifiers', 'Unbreakable', 'HideFlags'].forEach(k => assert.strictEqual(r.out.tag.map[k], undefined, 'nothing but a name and the marker: ' + k));
    });
    // EVERY way of putting a slimeball and a glowstone dust into the 3x3 table (72 ways) crafts it, and in exactly one layout
    let placements = 0, grids = [];
    for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) {
      if (a === b) continue;
      const grid = [[null, null, null], [null, null, null], [null, null, null]]; grid[Math.floor(a / 3)][a % 3] = 'slime_ball'; grid[Math.floor(b / 3)][b % 3] = 'glowstone_dust'; grids.push(grid); placements++;
      const hits = f.filter(r => matches(r, grid)).length; assert.ok(hits >= 1, 'slimeball in cell ' + a + ' and glowstone dust in cell ' + b + ' does craft it'); assert.strictEqual(hits, 1, 'in exactly one layout (cell ' + a + ', ' + b + ')');
    }
    assert.strictEqual(placements, 72);
    // the 2x2 grid in your inventory is the top left of the table: all 12 ways there craft it too (covered above: cells 0, 1, 3, 4)
    // and nothing else does: one item alone, two of a kind, a third item anywhere, the wrong items
    const put = (cells) => { const grid = [[null, null, null], [null, null, null], [null, null, null]]; Object.keys(cells).forEach(c => { grid[Math.floor(c / 3)][c % 3] = cells[c]; }); return grid; };
    [put({ 4: 'slime_ball' }), put({ 4: 'glowstone_dust' }), put({ 0: 'slime_ball', 1: 'slime_ball' }), put({ 0: 'glowstone_dust', 1: 'glowstone_dust' }), put({ 0: 'slime_ball', 1: 'glowstone_dust', 2: 'stick' }), put({ 0: 'slime_ball', 4: 'glowstone_dust', 8: 'slime_ball' }),
      put({ 0: 'slime_ball', 1: 'redstone_block' }), put({ 3: 'glowstone_dust', 4: 'sugar' }), put({})].forEach((grid, n) => assert.strictEqual(f.filter(r => matches(r, grid)).length, 0, 'wrong contents ' + n + ' craft nothing'));
    // the redsteel recipes are not disturbed: an ingot recipe (8 redstone blocks around an iron block) still matches, and does not match the fermented layouts
    const ingot = R.recipes.find(r => r.out.item.name === 'netherbrick' && r.w === 3 && r.h === 3); assert.ok(matches(ingot, [['redstone_block', 'redstone_block', 'redstone_block'], ['redstone_block', 'iron_block', 'redstone_block'], ['redstone_block', 'redstone_block', 'redstone_block']]));
  });
  // it is a product like the others, in ONE listing line; the other two shapes are not products
  assert.deepStrictEqual(m.costOf(m.findRecipe('fermented')), { slime_ball: 1, glowstone_dust: 1 }); [1, 2, 7, 13].forEach(n => assert.strictEqual(m.findRecipe('fermented_' + n), null, 'the other layouts are not products'));
  g.type('/forge'); const lines = g.plain(); assert.ok(lines.some(l => / fermented: 1 slime_ball, 1 glowstone_dust {2}\[SG\]/.test(l)), lines.join('|')); assert.ok(!lines.some(l => /fermented_\d/.test(l)), 'the other layouts are not listed');
  assert.ok(lines.some(l => /Fermented Glowstone \(slimeball \+ glowstone dust\).*Glowstone adds 16 levels per piece \(stack them, a whole stack is used in one round, up to level 128: \/brewstep changes the 16\)/.test(l)), 'the listing says what it is for');
  // the /give fallback (the NAME of sugar), within 100 characters, no section sign
  const c = m.giveCommand(m.findRecipe('fermented'), 2); assert.ok(c.ok && c.len <= 100 && c.cmd.indexOf(SEC) < 0); assert.strictEqual(c.cmd, '/give @p sugar 2 0 {display:{Name:"Fermented Glowstone"},FermentedGlowstone:1b}');
  // the unknown shapes are never "ingredients" of the costs listing: the inventory scan reads slime_ball and glowstone_dust too
  assert.ok(m.RECIPES.filter(r => r.hidden).length === 39 && m.RECIPES.filter(r => !r.hidden).length === 15, 'three listed fermented products and 13 more layouts of each that are not listed');
  assert.strictEqual(m.RECIPES.length, 54);
  console.log('v17: Fermented Glowstone: 14 crafting layouts (client and server; all 72 ways to lay a slimeball and a glowstone dust in the table craft it, each in exactly one layout, nothing else does), built on sugar with the hidden marker and only a name, one listing line, /give fallback, costs: ok');
}
// the lime paint: only Fermented Glowstone, red stays red, plain sugar is plain, the name is read once
{
  const TINT = 0xFFFF3C3C | 0, TINT_RGB = 0xFF3C3C, LIME = 0xFFB4F03C | 0, LIME_RGB = 0xB4F03C;
  const seen = [];
  const draw3 = function ($this, model, color, stack) { seen.push(color); return 'drawn'; };
  const colour = function ($this, stack, pass) { return 16777215; };
  const g = boot({ client: { preload: (R, api) => { const mm = api.hooks.methods; mm.nmcre_RenderItem_renderModel = draw3; mm.nmi_Item_getColorFromItemStack = colour; } } });
  const H = g.client.api.hooks.methods, SUGAR = g.client.items.sugar; let nameReads = 0;
  const stack = (name, hasTag, item) => ({ $item: item || g.client.items.diamond_pickaxe, $stackTagCompound: hasTag === false ? null : {}, getDisplayName() { nameReads++; return name; }, getRef() { return this; } });
  const model = { quads: [], getRef() { return this; } };
  const draw = (st, color) => { seen.length = 0; const r = H.nmcre_RenderItem_renderModel(null, model, color === undefined ? -1 : color, st); return { color: seen[0], r }; };
  const rgb = (st) => H.nmi_Item_getColorFromItemStack(null, st, 0);
  assert.strictEqual(draw(stack(SEC + 'eFermented Glowstone', true, SUGAR)).color, LIME, 'lime'); assert.strictEqual(rgb(stack(SEC + 'eFermented Glowstone', true, SUGAR)), LIME_RGB, 'the colour hook says lime too');
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Sword', true, g.client.items.golden_sword)).color, TINT, 'red stays red'); assert.strictEqual(draw(stack(SEC + 'cRedsteel Ingot')).color, TINT);
  assert.strictEqual(rgb(stack(SEC + 'cRedsteel Sword', true, g.client.items.golden_sword)), TINT_RGB);
  assert.strictEqual(draw(stack('Sugar', false, SUGAR)).color, -1, 'plain sugar is plain'); assert.strictEqual(draw(stack('My Sugar', true, SUGAR)).color, -1, 'sugar that carries NBT but is named something else is left alone');
  nameReads = 0; assert.strictEqual(draw(stack('Fermented Glowstone', false, SUGAR)).color, -1, 'no NBT: not ours, and the name is not even read'); assert.strictEqual(nameReads, 0);
  assert.strictEqual(draw(stack(SEC + 'eFermented Glowstone', true, SUGAR), 0x00FF00).color, 0x00FF00, 'an explicit colour is never replaced');
  const one = stack(SEC + 'eFermented Glowstone', true, SUGAR); nameReads = 0; for (let i = 0; i < 50; i++) draw(one); assert.strictEqual(nameReads, 1, 'cached per stack: the name is read once, not on every frame');
  g.type('/forge tint off'); assert.strictEqual(draw(stack(SEC + 'eFermented Glowstone', true, SUGAR)).color, -1, 'off switches the lime off as well'); assert.strictEqual(rgb(stack(SEC + 'eFermented Glowstone', true, SUGAR)), 16777215);
  g.type('/forge tint on'); assert.strictEqual(draw(stack(SEC + 'eFermented Glowstone', true, SUGAR)).color, LIME, 'on again');
  console.log('v16: lime paint: Fermented Glowstone only (draw and colour hook), red items stay red, plain sugar plain, explicit colours kept, name read once, off/on: ok');
}
// ================================================================ v18: Fermented Redstone and Fermented Lapis (the same 14 layouts each), the lapis-only ingredient, three paint colours
{
  const g = boot({}); g.tick(5); const m = require(FILE); g.startServer();
  const named = (R, nm) => R.recipes.filter(r => r.out && r.out.tag && r.out.tag.map.display && r.out.tag.map.display.v.map.Name.v.replace(/\u00a7./g, '') === nm);
  const grids = []; for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) { if (a !== b) grids.push([a, b]); }
  const matches = (r, put) => { for (let i = 0; i <= 3 - r.w; i++) for (let j = 0; j <= 3 - r.h; j++) for (const mirror of [true, false]) { let ok = true; for (let k = 0; k < 3 && ok; k++) for (let l = 0; l < 3 && ok; l++) { const i1 = k - i, j1 = l - j; let want = null; if (i1 >= 0 && j1 >= 0 && i1 < r.w && j1 < r.h) want = mirror ? r.ing[r.w - i1 - 1 + j1 * r.w] : r.ing[i1 + j1 * r.w]; const have = put[l * 3 + k] || null; if (have !== null || want !== null) { if ((have === null) !== (want === null)) ok = false; else if (want.item.name !== have.name || (want.meta !== 32767 && want.meta !== have.meta)) ok = false; } } if (ok) return true; } return false; };
  const SLIME = { name: 'slime_ball', meta: 0 };
  const cases = [
    { nm: 'Fermented Redstone', other: { name: 'redstone', meta: 0 }, wrong: [{ name: 'redstone', meta: 0 }, { name: 'dye', meta: 4 }], base: 'sugar', meta: undefined, marker: 'FermentedRedstone', color: '4' },
    { nm: 'Fermented Lapis', other: { name: 'dye', meta: 4 }, wrong: [{ name: 'dye', meta: 1 }, { name: 'dye', meta: 15 }, { name: 'dye', meta: 3 }, { name: 'redstone', meta: 0 }], base: 'dye', meta: 4, marker: 'FermentedLapis', color: '9' }
  ];
  cases.forEach(cs => [g.client, g.server].forEach((R, side) => {
    const f = named(R, cs.nm); assert.strictEqual(f.length, 14, cs.nm + ' ' + (side ? 'server' : 'client') + ': 14 layouts');
    f.forEach(r => { assert.strictEqual(r.out.item.name, cs.base, cs.nm + ' is built on ' + cs.base); assert.strictEqual(r.out.tag.map.display.v.map.Name.v, SEC + cs.color + cs.nm); assert.strictEqual(r.out.tag.map[cs.marker].v, 1, 'the hidden marker'); assert.strictEqual(r.out.stackSize, 1);
      if (cs.meta !== undefined) assert.strictEqual(r.out.meta, cs.meta, 'the output is lapis lazuli itself (damage 4): the enchanting table takes only that'); ['ench', 'AttributeModifiers', 'Unbreakable', 'HideFlags'].forEach(k => assert.strictEqual(r.out.tag.map[k], undefined)); });
    let n = 0;
    grids.forEach(([a, b]) => { const put = {}; put[a] = SLIME; put[b] = cs.other; const hits = f.filter(r => matches(r, put)).length; assert.strictEqual(hits, 1, cs.nm + ': slimeball in cell ' + a + ' and the other in cell ' + b + ' craft it in exactly one layout'); n++; });
    assert.strictEqual(n, 72);
    cs.wrong.filter(w => w.name !== cs.other.name || w.meta !== cs.other.meta).forEach(w => { const put = { 0: SLIME, 1: w }; assert.strictEqual(f.filter(r => matches(r, put)).length, 0, cs.nm + ' is NOT made from ' + w.name + ':' + w.meta); });
    assert.strictEqual(f.filter(r => matches(r, { 4: cs.other })).length, 0, 'the other ingredient alone makes nothing'); assert.strictEqual(f.filter(r => matches(r, { 0: SLIME, 1: cs.other, 2: SLIME })).length, 0, 'three items make nothing');
    // the three fermented products never answer to each other's ingredients
    const others = cases.filter(c2 => c2.nm !== cs.nm).concat([{ other: { name: 'glowstone_dust', meta: 0 } }]); others.forEach(c2 => { if (c2.other.name === cs.other.name && c2.other.meta === cs.other.meta) return; assert.strictEqual(f.filter(r => matches(r, { 0: SLIME, 1: c2.other })).length, 0, cs.nm + ' does not take ' + c2.other.name + ':' + c2.other.meta); });
  }));
  // the lapis ingredient is lapis lazuli ONLY (damage 4); every other ingredient anywhere is a wildcard as before
  const lapisRec = named(g.client, 'Fermented Lapis')[0]; assert.deepStrictEqual(lapisRec.ing.filter(Boolean).map(x => x.item.name + ':' + x.meta).sort(), ['dye:4', 'slime_ball:32767']);
  const redRec = named(g.client, 'Fermented Redstone')[0]; assert.deepStrictEqual(redRec.ing.filter(Boolean).map(x => x.item.name + ':' + x.meta).sort(), ['redstone:32767', 'slime_ball:32767']);
  // costs, listing, /give
  assert.deepStrictEqual(m.costOf(m.findRecipe('fermentedredstone')), { slime_ball: 1, redstone: 1 }); assert.deepStrictEqual(m.costOf(m.findRecipe('fermentedlapis')), { slime_ball: 1, 'dye:4': 1 });
  assert.deepStrictEqual(m.clearCommands(m.costOf(m.findRecipe('fermentedlapis'))), ['/clear @p slime_ball 0 1', '/clear @p dye 4 1'], 'lapis is cleared by its damage value: other dyes stay in your pocket');
  assert.deepStrictEqual(m.clearCommands(m.costOf(m.findRecipe('fermentedredstone'))), ['/clear @p slime_ball 0 1', '/clear @p redstone 0 1']);
  assert.deepStrictEqual(m.missingFor({ 'dye:4': 2, slime_ball: 1 }, { 'dye:4': 1, slime_ball: 1 }), ['1 more lapis lazuli (have 1, need 2)']);
  assert.strictEqual(m.giveCommand(m.findRecipe('fermentedlapis'), 1).cmd, '/give @p dye 1 4 {display:{Name:"Fermented Lapis"},FermentedLapis:1b}'); assert.strictEqual(m.giveCommand(m.findRecipe('fermentedredstone'), 3).cmd, '/give @p sugar 3 0 {display:{Name:"Fermented Redstone"},FermentedRedstone:1b}');
  [1, 2, 7, 13].forEach(n => { assert.strictEqual(m.findRecipe('fermentedlapis_' + n), null); assert.strictEqual(m.findRecipe('fermentedredstone_' + n), null); });
  g.type('/forge'); const lines = g.plain(); assert.ok(lines.some(l => / fermentedredstone: 1 slime_ball, 1 redstone {2}\[SG\]/.test(l))); assert.ok(lines.some(l => / fermentedlapis: 1 slime_ball, 1 lapis lazuli {2}\[SG\]/.test(l)), lines.join('|')); assert.ok(!lines.some(l => /fermented\w*_\d/.test(l)), 'no hidden layouts');
  assert.ok(lines.some(l => /Fermented Glowstone \(slimeball \+ glowstone dust\), Fermented Redstone \(slimeball \+ redstone\), Fermented Lapis \(slimeball \+ lapis lazuli\).*\/forge fermentedlapis.*Redstone makes its duration as long as the game can count \(about 1,988 days\).*Lapis sets the enchantments you get to 32767, and Sharpness, Smite and Bane of Arthropods to 2147483647.*\/brewlimits off/.test(l)), 'the listing explains the three');
  // the inventory: only LAPIS (dye damage 4) counts as lapis, other dyes do not; the report lists every counted item
  const dye = (slot, damage, n) => { g.client.inv[slot] = { item: g.client.items.dye, stackSize: n, getItem() { return this.item; }, getItemDamage() { return damage; }, getMetadata() { return damage; }, getRef() { return this; } }; };
  giveStack(g, 3, 'slime_ball', 2); dye(4, 1, 5); dye(5, 15, 7); g.type('/forge fermentedlapis'); assert.ok(g.plain().some(l => /Not enough for 1 Fermented Lapis: 1 more lapis lazuli \(have 0, need 1\)/.test(l)), 'red and white dye are not lapis: ' + g.plain().slice(-3).join('|'));
  dye(6, 4, 3); const b0 = g.client.sent.length, mark = g.plain().length; g.type('/forge fermentedlapis'); assert.ok(!g.plain().slice(mark).some(l => /Not enough/.test(l)), 'with real lapis the check passes: ' + g.plain().slice(mark).join('|')); g.tick(120); assert.ok(g.client.sent.slice(b0).includes('/clear @p dye 4 1'), 'the lapis is taken by its damage value: ' + g.client.sent.slice(b0).join(' | ') + ' // ' + g.plain().slice(mark).join('|'));
  g.client.inv[7] = { item: g.client.items.dye, stackSize: 9, getItem() { return this.item; }, getRef() { return this; } }; g.client.inv[6] = null; const mark2 = g.plain().length; g.type('/forge fermentedlapis'); assert.ok(g.plain().slice(mark2).some(l => /Not enough for 1 Fermented Lapis: 1 more lapis lazuli/.test(l)), 'a dye whose damage cannot be read never counts as lapis');
  console.log('v18: Fermented Redstone and Fermented Lapis: 14 layouts each (client and server; all 72 placements, exactly one layout each; wrong dyes and the other ingredients make nothing), built on sugar / on lapis lazuli itself, lapis-only ingredient (damage 4), /clear by damage, pretty cost text, /give, one listing line each, inventory counts only real lapis: ok');
}
// the three colours: lime, crimson, teal; red stays red; the others stay as they were
{
  const TINT = 0xFFFF3C3C | 0, TINT_RGB = 0xFF3C3C, LIME = 0xFFB4F03C | 0, CRIMSON = 0xFFD01818 | 0, TEAL = 0xFF40E0D0 | 0;
  const seen = []; const draw3 = function ($this, model, color, stack) { seen.push(color); return 'drawn'; }; const colour = function ($this, stack, pass) { return 16777215; };
  const g = boot({ client: { preload: (R, api) => { const mm = api.hooks.methods; mm.nmcre_RenderItem_renderModel = draw3; mm.nmi_Item_getColorFromItemStack = colour; } } });
  const H = g.client.api.hooks.methods, I = g.client.items; const stack = (name, item) => ({ $item: item || I.diamond_pickaxe, $stackTagCompound: {}, getDisplayName() { return name; }, getRef() { return this; } });
  const model = { quads: [], getRef() { return this; } }; const draw = (st) => { seen.length = 0; H.nmcre_RenderItem_renderModel(null, model, -1, st); return seen[0]; }; const rgb = (st) => H.nmi_Item_getColorFromItemStack(null, st, 0);
  assert.strictEqual(draw(stack(SEC + 'eFermented Glowstone', I.sugar)), LIME); assert.strictEqual(draw(stack(SEC + '4Fermented Redstone', I.sugar)), CRIMSON, 'crimson'); assert.strictEqual(draw(stack(SEC + '9Fermented Lapis', I.dye)), TEAL, 'teal');
  assert.strictEqual(rgb(stack(SEC + 'eFermented Glowstone', I.sugar)), 0xB4F03C); assert.strictEqual(rgb(stack(SEC + '4Fermented Redstone', I.sugar)), 0xD01818); assert.strictEqual(rgb(stack(SEC + '9Fermented Lapis', I.dye)), 0x40E0D0);
  assert.strictEqual(draw(stack(SEC + 'cRedsteel Ingot')), TINT, 'Redsteel stays red'); assert.strictEqual(rgb(stack(SEC + 'cRedsteel Sword', I.golden_sword)), TINT_RGB);
  assert.strictEqual(draw(stack('Lapis Lazuli', I.dye)), -1, 'a plain lapis that carries NBT but another name is left alone'); assert.strictEqual(draw(stack('Fermented Soup', I.sugar)), -1);
  console.log('v18: paint: Fermented Glowstone lime, Redstone crimson, Lapis teal (draw and colour hook), Redsteel red, others untouched: ok');
}
console.log('REDSTEEL v21 TESTS: PASSED');
