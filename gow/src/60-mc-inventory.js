/* 60-mc-inventory.js  (owner: UI)  PURE gameplay data: items, tools, food, drops, recipes, inventory model.  No DOM, no THREE.
 * Depends on 00-mc-core.js, 01-mc-blocks.js.  02-mc-atlas.js is used lazily (block icons) and guarded.
 *
 * ---------------------------------------------------------------------------------------------------------------------------
 * IDS     blocks use their block id (1..255).  Non-block items start at 256.  MC.I = {NAME: id} (item names), MC.ITEMS[id] = def.
 *         256 STICK 257 COAL 258 IRON_INGOT 259 GOLD_INGOT 260 DIAMOND 261 APPLE 262 BREAD 263 RAW_PORKCHOP 264 COOKED_PORKCHOP
 *         265 RAW_BEEF 266 STEAK 267 ROTTEN_FLESH 268 BONE 269 GUNPOWDER 270 OAK_SAPLING 271 MAGIC_WAND
 *         272..275 WOODEN/STONE/IRON/DIAMOND_PICKAXE, 276..279 _AXE, 280..283 _SHOVEL, 284..287 _SWORD
 * MC.ITEMS[id] = {id, key, name, stack(1|16|64), kind:'tool'|'food'|'material'|'wand'|'misc', isBlock:false, placeable:false,
 *                 tool:{type,tier 1..4,speed,damage(half-hearts),durability}|null, food:{hunger,saturation[,bad]}|null,
 *                 damageHP, maxDur, icon: sprite key}
 * MC.items.get(id) -> unified def for block OR item (blocks: kind 'block', isBlock true, stack 64), null for 0/unknown.
 *   .name(id) .stackSize(id) .isPlaceable(id) .toolOf(id) .food(id) .maxDurability(id)
 *   .damageHP(id)   melee damage on the legacy 0..100 HP scale = vanilla half-hearts * 5:  fist 5, wood sword 20, stone 25, iron 30, diamond 35
 *                   (axes 15/20/25/30, pickaxes 10/15/20/25, shovels 8/13/18/23; anything else = fist 5)
 *   .canHarvest(blockId, heldId)  .breakTime(blockId, heldId, creative?) seconds (Infinity = unbreakable, 0 = instant)
 *   .drops(blockId, heldId, rng?) -> [{id,count}]   .iconPixels(id,size) -> Uint8ClampedArray(size*size*4)  .paletteIds() creative palette
 * Break rules (vanilla): hardness<0 -> Infinity (even in creative); creative -> 0; base = hardness*1.5 when the held tool can harvest
 *   the block, hardness*5 when the block needs a tier you lack; divided by the tool speed (wood 2, stone 4, iron 6, diamond 8) only when
 *   the tool TYPE matches the block's preferred tool.  Block.minTier: 1 wood, 2 stone, 3 iron, 4 diamond (see 01-mc-blocks.js).
 *
 * INVENTORY  MC.makeInventory() -> inv ; MC.inv = the game's singleton.
 *   inv.slots[36] ({id,count,dur?}|null; 0..8 hotbar; dur = uses consumed, absent = brand new), inv.sel 0..8, inv.creative, inv.version (bumped on
 *   every change), inv.cursor (stack carried by the inventory screen; never serialized).
 *   add(id,count)->leftover (hotbar first, stack into existing before empty slots), addStack({id,count,dur})->leftover stack|null, canAdd(id,count),
 *   remove(id,count)->bool (all-or-nothing, back to front), count(id), has(id,count=1), selected()->slot|null, consumeSelected(n=1)->bool
 *   (creative: true and unchanged), damageSelected(n=1)->bool broke (creative: never), setSlot(i,slot|null), swap(i,j), clear(), select(i), scroll(dir)
 *   (wraps), clickSlot(i, right:boolean) cursor pick/place/merge/swap (right = half / one), quickMove(i)->bool (hotbar <-> main), returnCursor()->leftover,
 *   onChange(fn)->unsubscribe, touch() (bump + notify after a direct slots[] edit), serialize()->{v:1,sel,creative,slots:[[id,count,dur]|0 x36]},
 *   deserialize(json|string)->bool (unknown ids/garbage dropped), starterKit(mode) ('survival'|'creative'; wand ends in slot index 8).
 * RECIPES    MC.recipes = [{id, out:{id,count}, ingredients:[{id,count,alt?:[ids]}], station:'hand'|'table'|'furnace'}]
 *   MC.craft.list(station, inv?) -> [{recipe, craftable}] ('hand' = hand recipes, 'table' = hand+table, 'furnace' = furnace only)
 *   MC.craft.canMake(recipeId, inv?) / MC.craft.make(recipeId, inv?) -> bool (consumes exactly, adds output, rolls back if the output does not fit)
 *   Furnace recipes burn 1 coal each (no fuel slot in this UI).  `alt` = interchangeable ingredient ids (any plank type).
 */
(function () {
  'use strict';

  // ================================================================================================================ items
  const I = MC.I = {};
  MC.ITEMS = MC.ITEMS || {};
  const B = MC.B;

  function titleCase(key) {
    return key.toLowerCase().split('_').map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(' ');
  }

  function addItem(id, key, name, kind, p) {
    p = p || {};
    const d = {
      id: id, key: key, name: name, stack: p.stack || 64, kind: kind, isBlock: false, placeable: false,
      tool: p.tool || null, food: p.food || null, damageHP: p.damageHP || 5, maxDur: p.tool ? p.tool.durability : 0, icon: key
    };
    MC.ITEMS[id] = d; I[key] = id;
    return d;
  }

  addItem(256, 'STICK', 'Stick', 'material');
  addItem(257, 'COAL', 'Coal', 'material');
  addItem(258, 'IRON_INGOT', 'Iron Ingot', 'material');
  addItem(259, 'GOLD_INGOT', 'Gold Ingot', 'material');
  addItem(260, 'DIAMOND', 'Diamond', 'material');
  addItem(261, 'APPLE', 'Apple', 'food', { food: { hunger: 4, saturation: 2.4 } });
  addItem(262, 'BREAD', 'Bread', 'food', { food: { hunger: 5, saturation: 6 } });
  addItem(263, 'RAW_PORKCHOP', 'Raw Porkchop', 'food', { food: { hunger: 3, saturation: 1.8 } });
  addItem(264, 'COOKED_PORKCHOP', 'Cooked Porkchop', 'food', { food: { hunger: 8, saturation: 12.8 } });
  addItem(265, 'RAW_BEEF', 'Raw Beef', 'food', { food: { hunger: 3, saturation: 1.8 } });
  addItem(266, 'STEAK', 'Steak', 'food', { food: { hunger: 8, saturation: 12.8 } });
  addItem(267, 'ROTTEN_FLESH', 'Rotten Flesh', 'food', { food: { hunger: 4, saturation: 0.8, bad: true } });
  addItem(268, 'BONE', 'Bone', 'misc');
  addItem(269, 'GUNPOWDER', 'Gunpowder', 'material', { stack: 16 });
  addItem(270, 'OAK_SAPLING', 'Sapling', 'misc', { stack: 16 });
  addItem(271, 'MAGIC_WAND', 'Magic Wand', 'wand', { stack: 1 });

  const MATERIALS = ['wooden', 'stone', 'iron', 'diamond'];
  const TIER_SPEED = [2, 4, 6, 8];
  const TIER_DUR = [59, 131, 250, 1561];
  const TOOL_TYPES = [
    { type: 'pickaxe', base: 272, hp: [10, 15, 20, 25] },
    { type: 'axe', base: 276, hp: [15, 20, 25, 30] },
    { type: 'shovel', base: 280, hp: [8, 13, 18, 23] },
    { type: 'sword', base: 284, hp: [20, 25, 30, 35] }
  ];
  TOOL_TYPES.forEach(function (tt) {
    MATERIALS.forEach(function (mat, ti) {
      const key = (mat + '_' + tt.type).toUpperCase();
      addItem(tt.base + ti, key, titleCase(mat + '_' + tt.type), 'tool', {
        stack: 1, damageHP: tt.hp[ti],
        tool: { type: tt.type, tier: ti + 1, speed: tt.type === 'sword' ? 1.5 : TIER_SPEED[ti], damage: tt.hp[ti] / 5, durability: TIER_DUR[ti] }
      });
    });
  });
  MC.ITEM_MIN = 256;
  MC.ITEM_MAX = 287;

  // ---- unified lookup ------------------------------------------------------------------------------------------------
  const blockDefCache = [];
  function get(id) {
    if (id === 0 || id === undefined || id === null) return null;
    id = id | 0;
    if (id >= 256) return MC.ITEMS[id] || null;
    let d = blockDefCache[id];
    if (d) return d;
    const b = MC.BLOCKS[id];
    if (!b) return null;
    const key = b.name.toUpperCase();
    d = {
      id: id, key: key, name: key === 'TNT' ? 'TNT' : titleCase(key), stack: 64, kind: 'block', isBlock: true, placeable: !!b.placeable,
      tool: null, food: null, damageHP: 5, maxDur: 0, icon: null
    };
    blockDefCache[id] = d;
    return d;
  }
  function toolOf(id) { const d = get(id); return d ? d.tool : null; }

  function canHarvest(blockId, heldId) {
    const b = MC.BLOCKS[blockId];
    if (!b || blockId === 0) return true;
    if (!b.minTier) return true;
    const t = toolOf(heldId);
    return !!(t && b.tool && t.type === b.tool && t.tier >= b.minTier);
  }

  function breakTime(blockId, heldId, creative) {
    const b = MC.BLOCKS[blockId];
    if (!b || blockId === 0) return 0;
    if (b.hardness < 0) return Infinity;
    if (creative === undefined) creative = !!(MC.inv && MC.inv.creative);
    if (creative) return 0;
    const h = b.hardness;
    if (h === 0) return 0;
    const t = toolOf(heldId);
    const matches = !!(t && b.tool && t.type === b.tool);
    const harvest = !b.minTier || (matches && t.tier >= b.minTier);
    return h * (harvest ? 1.5 : 5) / (matches ? t.speed : 1);
  }

  let dropRng = null;
  function defaultRng() { return (dropRng || (dropRng = MC.rng(0xd20b5eed)))(); }

  const LEAVES = {}; LEAVES[B.OAK_LEAVES] = 1; LEAVES[B.BIRCH_LEAVES] = 1; LEAVES[B.SPRUCE_LEAVES] = 1;

  function drops(blockId, heldId, rng) {
    const b = MC.BLOCKS[blockId];
    if (!b || blockId === 0 || b.hardness < 0) return [];
    rng = rng || defaultRng;
    if (!canHarvest(blockId, heldId)) return [];
    if (blockId === B.COAL_ORE) return [{ id: I.COAL, count: 1 }];
    if (blockId === B.DIAMOND_ORE) return [{ id: I.DIAMOND, count: 1 }];
    if (LEAVES[blockId]) {
      const r = rng();
      if (r < 0.06) return [{ id: I.OAK_SAPLING, count: 1 }];
      if (r < 0.08 && blockId === B.OAK_LEAVES) return [{ id: I.APPLE, count: 1 }];
      if (r < 0.10) return [{ id: I.STICK, count: 1 }];
      return [];
    }
    if (blockId === B.DEAD_BUSH) {
      const n = (rng() * 3) | 0;
      return n ? [{ id: I.STICK, count: n }] : [];
    }
    const out = b.drops ? b.drops(rng) : [];
    const res = [];
    for (let i = 0; i < out.length; i++) if (out[i] && out[i].count > 0) res.push({ id: out[i].id, count: out[i].count });
    return res;
  }

  MC.items = {
    get: get,
    name: function (id) { const d = get(id); return d ? d.name : ''; },
    stackSize: function (id) { const d = get(id); return d ? d.stack : 64; },
    isPlaceable: function (id) { const d = get(id); return !!(d && d.isBlock && d.placeable); },
    toolOf: toolOf,
    food: function (id) { const d = get(id); return d ? d.food : null; },
    maxDurability: function (id) { const d = get(id); return d ? d.maxDur : 0; },
    damageHP: function (id) { const d = get(id); return d ? d.damageHP : 5; },
    canHarvest: canHarvest,
    breakTime: breakTime,
    drops: drops,
    paletteIds: function () {
      const out = [];
      for (let id = 1; id < MC.BLOCKS.length; id++) if (MC.BLOCKS[id] && MC.BLOCKS[id].placeable) out.push(id);
      for (let id = MC.ITEM_MIN; id <= MC.ITEM_MAX; id++) if (MC.ITEMS[id]) out.push(id);
      return out;
    }
  };

  // ================================================================================================================ sprites
  // 16x16 hand-drawn pixel art.  Rows are palette-indexed strings ('.' = transparent); an outline pass adds the dark rim.
  const N = 16;
  function hex(h) { return [(h >> 16) & 255, (h >> 8) & 255, h & 255]; }

  function newBuf() { return new Uint8ClampedArray(N * N * 4); }
  function putPx(buf, x, y, c) {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
  }
  function opaque(buf, x, y) { return x >= 0 && y >= 0 && x < N && y < N && buf[(y * N + x) * 4 + 3] > 0; }
  function paintRows(buf, rows, pal) {
    for (let y = 0; y < rows.length && y < N; y++) {
      const r = rows[y];
      for (let x = 0; x < r.length && x < N; x++) {
        const ch = r.charAt(x);
        if (ch === '.' || ch === ' ') continue;
        const c = pal[ch];
        if (!c) throw new Error('sprite palette has no "' + ch + '"');
        putPx(buf, x, y, c);
      }
    }
  }
  function outline(buf, col, diag) {
    const add = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      if (opaque(buf, x, y)) continue;
      let hit = opaque(buf, x - 1, y) || opaque(buf, x + 1, y) || opaque(buf, x, y - 1) || opaque(buf, x, y + 1);
      if (!hit && diag) hit = opaque(buf, x - 1, y - 1) || opaque(buf, x + 1, y - 1) || opaque(buf, x - 1, y + 1) || opaque(buf, x + 1, y + 1);
      if (hit) add.push(x, y);
    }
    for (let i = 0; i < add.length; i += 2) putPx(buf, add[i], add[i + 1], col);
  }
  function line(buf, x0, y0, x1, y1, cols) { // diagonal walk up-right; cols alternate
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + (x1 - x0) * i / (n || 1)), y = Math.round(y0 + (y1 - y0) * i / (n || 1));
      putPx(buf, x, y, cols[i % cols.length]);
    }
  }

  const OUT = hex(0x1c1618);
  const WOOD_HI = hex(0xb08a4c), WOOD_MID = hex(0x8c6a36), WOOD_LO = hex(0x5e4524);
  const MAT = [
    { L: hex(0xd7b274), M: hex(0xa7824a), D: hex(0x6e5230) },   // wooden head
    { L: hex(0xb9b9b9), M: hex(0x8b8b8b), D: hex(0x5b5b5b) },   // stone
    { L: hex(0xf4f4f4), M: hex(0xcfcfcf), D: hex(0x8f9097) },   // iron
    { L: hex(0xb4fff6), M: hex(0x45dccc), D: hex(0x1b9aa4) }    // diamond
  ];

  const HEAD = {
    pickaxe: [
      '................',
      '................',
      '.....LLLLLL.....',
      '...LLMMMMMMDD...',
      '..LLMM.....MMD..',
      '..LMM.......MDD.',
      '.LMD.........MD.',
      '.DD..........DD.',
      '................'
    ],
    axe: [
      '................',
      '.......LLL......',
      '......LMMMMD....',
      '....LLMMMMMMD...',
      '...LLMMMMMMMD...',
      '...LM..MMMMD....',
      '...LD...DDD.....',
      '................'
    ],
    shovel: [
      '................',
      '...........LLL..',
      '..........LMMMD.',
      '.........LMMMMMD',
      '.........LMMMMMD',
      '.........LMMMMD.',
      '..........DMMD..',
      '...........DD...'
    ]
  };

  function toolSprite(type, tier) {
    const buf = newBuf(), m = MAT[tier];
    const hp = [WOOD_MID, WOOD_LO];
    const pal = { L: m.L, M: m.M, D: m.D };
    if (type === 'pickaxe') {
      line(buf, 1, 14, 10, 5, hp);
      paintRows(buf, HEAD.pickaxe, pal);
    } else if (type === 'axe') {
      line(buf, 1, 14, 10, 5, hp);
      paintRows(buf, HEAD.axe, pal);
    } else if (type === 'shovel') {
      line(buf, 1, 14, 10, 5, hp);
      paintRows(buf, HEAD.shovel, pal);
    } else { // sword: blade along the diagonal, cross guard, short grip
      for (let t = 0; t <= 8; t++) {
        const x = 6 + t, y = 9 - t;
        if (t === 8) { putPx(buf, x, y, m.L); break; }
        putPx(buf, x - 1, y, m.L); putPx(buf, x, y, m.M);
        if (t > 0) putPx(buf, x + 1, y, m.D);
      }
      const gl = tier === 0 ? WOOD_HI : hex(0x8a6a3a), gd = tier === 0 ? WOOD_LO : hex(0x5a4020);
      line(buf, 3, 8, 7, 12, [gl, gd]);
      line(buf, 4, 8, 7, 11, [gd]);
      line(buf, 1, 14, 4, 11, hp);
    }
    outline(buf, OUT, true);
    return buf;
  }

  function sheetFromRows(rows, pal, diag) {
    const buf = newBuf(); paintRows(buf, rows, pal); outline(buf, pal.k || OUT, !!diag); return buf;
  }

  const SPRITES = { STICK: function () {
      const buf = newBuf();
      line(buf, 3, 13, 12, 4, [WOOD_HI, WOOD_MID]);
      line(buf, 4, 13, 13, 4, [WOOD_MID, WOOD_LO]);
      outline(buf, hex(0x2e2012), true);
      return buf;
    },
    COAL: function () {
      return sheetFromRows([
        '................', '................', '................', '................',
        '......MMMM......',
        '....MMLLMMMD....',
        '...MLLLMMMMMD...',
        '..MLLMMMMDMMDD..',
        '..MMMMMDDMMMDD..',
        '..MMMDMMMMDDD...',
        '...MDDMMMDDD....',
        '....DDDDDDD.....'
      ], { M: hex(0x3c3c44), L: hex(0x6a6a76), D: hex(0x25252b), k: hex(0x0c0c10) }, false);
    },
    IRON_INGOT: function () { return ingot([hex(0xf4f4f4), hex(0xcfcfcf), hex(0x8f9097), hex(0xffffff)]); },
    GOLD_INGOT: function () { return ingot([hex(0xfff08a), hex(0xf5c82a), hex(0xb77f12), hex(0xffffe0)]); },
    DIAMOND: function () {
      return sheetFromRows([
        '................', '................',
        '....LLLLLLLL....',
        '..LLWWWLLWWWLL..',
        '.LWWLLMMMMLLWWL.',
        '.LWLLMMMMMMLLWL.',
        '..LLMMMMMMMMLL..',
        '..LMMMMDDMMMML..',
        '...MMMMDDMMMM...',
        '....MMMDDMMM....',
        '.....MMDDMM.....',
        '......MDDM......',
        '.......DD.......'
      ], { L: hex(0xa9fff4), W: hex(0xe8fffc), M: hex(0x33d6c6), D: hex(0x138e9c), k: hex(0x0d3f48) }, false);
    },
    APPLE: function () {
      return sheetFromRows([
        '................', '................',
        '.........ss.GG..',
        '.........s.GGG..',
        '....RRRR.sRRR...',
        '...RWWRRRRRRRD..',
        '..RWWRRRRRRRRRD.',
        '..RWRRRRRRRRRRD.',
        '..RRRRRRRRRRRDD.',
        '..RRRRRRRRRRRDD.',
        '..RRRRRRRRRRDD..',
        '...RRRRRRRRDD...',
        '....RRRDDRDD....',
        '.....DD..DD.....'
      ], { R: hex(0xd42222), W: hex(0xff8a80), D: hex(0x8e1010), s: hex(0x5a3a1a), G: hex(0x4cae2c), k: hex(0x2a0505) }, false);
    },
    BREAD: function () {
      return sheetFromRows([
        '................', '................', '................', '................',
        '......BBBBBB....',
        '....BBCCCCCCBB..',
        '..BBCCTTTTTTTBB.',
        '.BCCTTTTTTTTTTDB',
        '.BCTTTTTTTTTTTDB',
        '.BTTTTTTTTTTTDDB',
        '..BDTTTTTTTTDDB.',
        '...BBDDDDDDBB...'
      ], { B: hex(0xa8681f), C: hex(0xe2a95a), T: hex(0xd0903f), D: hex(0x9a5a1e), k: hex(0x4a2a0c) }, false);
    },
    RAW_PORKCHOP: function () { return porkchop({ P: hex(0xf08c9a), L: hex(0xffc8cf), D: hex(0xc4607a), B: hex(0xeee8d6), k: hex(0x5a2030) }); },
    COOKED_PORKCHOP: function () { return porkchop({ P: hex(0xb36a3a), L: hex(0xd9a064), D: hex(0x7a421f), B: hex(0xeee8d6), k: hex(0x3a1c0a) }); },
    RAW_BEEF: function () { return beef({ R: hex(0xc23a40), L: hex(0xe8737a), D: hex(0x8a1f2a), x: hex(0xf0a0a0), k: hex(0x3c0a10) }); },
    STEAK: function () { return beef({ R: hex(0x8a4a28), L: hex(0xb07040), D: hex(0x5a2a14), x: hex(0x3a1a0c), k: hex(0x22100a) }); },
    ROTTEN_FLESH: function () {
      return sheetFromRows([
        '................', '................', '................',
        '.......GG.......',
        '....GGGGGGG.....',
        '...GMMGGGGGGG...',
        '..GGMMMGGDGGGG..',
        '..GMMGGGGDDGGD..',
        '...GGGGDDGGGDD..',
        '....GGDDDGGDD...',
        '....GDD.GGDD....',
        '.....D...DD.....'
      ], { G: hex(0x6f7f3a), M: hex(0xa8864a), D: hex(0x464a24), k: hex(0x1c200e) }, false);
    },
    BONE: function () {
      const buf = newBuf(), W = hex(0xf2f2e6), G = hex(0xc4c4b4);
      for (let t = 0; t <= 8; t++) { putPx(buf, 3 + t, 12 - t, W); putPx(buf, 4 + t, 12 - t, G); }
      [[10, 2], [11, 2], [10, 3], [11, 3], [13, 4], [14, 4], [13, 5], [14, 5], [1, 12], [2, 12], [1, 13], [2, 13], [3, 13], [4, 13], [3, 14], [4, 14]]
        .forEach(function (p, i) { putPx(buf, p[0], p[1], i % 4 === 3 || i % 4 === 2 ? G : W); });
      outline(buf, hex(0x35352c), true);
      return buf;
    },
    GUNPOWDER: function () {
      return sheetFromRows([
        '................', '................', '................', '................', '................', '................',
        '.......LL.......',
        '.....DMMMMD.....',
        '...DDMMLMMMDD...',
        '..DMMMLLMMMMMD..',
        '.DDMMMMMMMMMMDD.',
        '..DDDDDDDDDDDD..'
      ], { L: hex(0x9a9aa2), M: hex(0x6c6c74), D: hex(0x45454c), k: hex(0x1c1c20) }, false);
    },
    OAK_SAPLING: function () {
      return sheetFromRows([
        '................', '................',
        '....GG....GG....',
        '...GLGG..GGLG...',
        '..GGGGGGGGGGGG..',
        '...GGLGGGLGGG...',
        '....GGGGGGGG....',
        '......GGGG......',
        '.......ss.......',
        '.......ss.......',
        '......sdd.......',
        '.....sdd........'
      ], { G: hex(0x3f8f26), L: hex(0x72c844), s: hex(0x7a5a2c), d: hex(0x4a3418), k: hex(0x15300c) }, false);
    },
    MAGIC_WAND: function () {
      const buf = newBuf();
      line(buf, 2, 13, 10, 5, [WOOD_MID, WOOD_LO]);
      line(buf, 3, 13, 10, 6, [WOOD_HI, WOOD_MID]);
      paintRows(buf, [
        '................', '................',
        '.........PPP....', '........PWWVP...', '........PWVVP...', '.........PVP....'
      ].map(function (r, y) { return r; }), { P: hex(0x8a2be2), W: hex(0xf0d8ff), V: hex(0xc07cff) });
      // gold ferrule
      putPx(buf, 9, 7, hex(0xf5c82a)); putPx(buf, 8, 8, hex(0xb77f12));
      outline(buf, hex(0x1c0f30), true);
      return buf;
    }
  };

  function ingot(c) { // c = [light, mid, dark, shine]
    const buf = newBuf();
    // front face
    for (let y = 8; y <= 11; y++) for (let x = 2; x <= 10; x++) putPx(buf, x, y, y === 11 ? c[2] : c[1]);
    // top face (parallelogram shifting right as it goes up)
    for (let j = 1; j <= 3; j++) for (let x = 2 + j; x <= 10 + j; x++) putPx(buf, x, 8 - j, c[0]);
    // right side
    for (let k = 1; k <= 3; k++) for (let y = 8 - k; y <= 11 - k; y++) putPx(buf, 10 + k, y, c[2]);
    putPx(buf, 11, 8, c[2]); putPx(buf, 11, 9, c[2]);
    // shine
    putPx(buf, 4, 5, c[3]); putPx(buf, 5, 5, c[3]); putPx(buf, 3, 8, c[3]); putPx(buf, 4, 8, c[3]);
    outline(buf, hex(0x201a14), true);
    return buf;
  }
  function porkchop(pal) {
    return sheetFromRows([
      '................', '................',
      '.....PPPPP......',
      '...PPLLLPPPP....',
      '..PLLLPPPPPPD...',
      '.PLLPPPPPPPPDD..',
      '.PLPPPPPPPPPDD..',
      '.PPPPPPPPPDDDD..',
      '..PPPPPPPDDDD...',
      '...DDPPDDDDB....',
      '....DDDDD.BBB...',
      '..........BB....'
    ], pal, false);
  }
  function beef(pal) {
    return sheetFromRows([
      '................', '................', '................',
      '....RRRRRR......',
      '..RRLLRRRRRR....',
      '.RLLRRxRRRRRRD..',
      'RRLRRRRRRxRRRDD.',
      'RRRRxRRRRRRRDDD.',
      '.RRRRRRRxRRDDD..',
      '..DRRRRRRDDDD...',
      '....DDDDDD......'
    ], pal, false);
  }

  const spriteCache = Object.create(null);
  function itemSprite(id) { // 16x16 RGBA (cached, never mutated)
    let s = spriteCache[id];
    if (s) return s;
    const d = MC.ITEMS[id];
    if (!d) return null;
    if (d.tool) {
      s = toolSprite(d.tool.type, d.tool.tier - 1);
    } else {
      const f = SPRITES[d.key];
      s = f ? f() : null;
    }
    if (s) spriteCache[id] = s;
    return s;
  }
  MC.items.sprite16 = itemSprite;

  function scaleNearest(src, sw, size) {
    const out = new Uint8ClampedArray(size * size * 4);
    if (size === sw) { out.set(src); return out; }
    for (let y = 0; y < size; y++) {
      const sy = Math.min(sw - 1, Math.floor(y * sw / size));
      for (let x = 0; x < size; x++) {
        const sx = Math.min(sw - 1, Math.floor(x * sw / size));
        const si = (sy * sw + sx) * 4, di = (y * size + x) * 4;
        out[di] = src[si]; out[di + 1] = src[si + 1]; out[di + 2] = src[si + 2]; out[di + 3] = src[si + 3];
      }
    }
    return out;
  }

  MC.items.iconPixels = function (id, size) {
    size = size | 0;
    id = id | 0;
    if (size < 1) return new Uint8ClampedArray(0);
    if (id >= 256) {
      const s = itemSprite(id);
      if (!s) return new Uint8ClampedArray(size * size * 4);
      return scaleNearest(s, N, size);
    }
    const b = MC.BLOCKS[id];
    if (!b || id === 0) return new Uint8ClampedArray(size * size * 4);
    if (MC.atlas && MC.atlas.iconPixels) {
      try { return MC.atlas.iconPixels(id, size); } catch (e) { /* fall through to the flat colour square */ }
    }
    const out = new Uint8ClampedArray(size * size * 4), c = b.color || [128, 128, 128];
    const m = Math.max(0, Math.floor(size / 8));
    for (let y = m; y < size - m; y++) for (let x = m; x < size - m; x++) {
      const o = (y * size + x) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
    }
    return out;
  };
  MC.items.spriteKeys = function () { return Object.keys(SPRITES); };

  // ============================================================================================================ inventory
  const SLOTS = 36, HOTBAR = 9;

  function cloneSlot(s) {
    if (!s) return null;
    const o = { id: s.id, count: s.count };
    if (s.dur) o.dur = s.dur;
    return o;
  }
  function mkSlot(id, count, dur) {
    const o = { id: id | 0, count: count | 0 };
    if (dur > 0) o.dur = dur | 0;
    return o;
  }
  function validId(id) { return typeof id === 'number' && id > 0 && (id >= 256 ? !!MC.ITEMS[id] : !!MC.BLOCKS[id]); }
  function maxStack(id) { const d = get(id); return d ? d.stack : 64; }

  MC.makeInventory = function () {
    const inv = {
      slots: new Array(SLOTS), sel: 0, creative: false, version: 0, cursor: null,
      SIZE: SLOTS, HOTBAR: HOTBAR
    };
    for (let i = 0; i < SLOTS; i++) inv.slots[i] = null;
    const listeners = [];

    function changed() {
      inv.version++;
      for (let i = 0; i < listeners.length; i++) {
        try { listeners[i](inv); } catch (e) { if (MC.reportError) MC.reportError('inv:onChange', e); }
      }
    }
    inv.touch = changed;
    inv.onChange = function (fn) {
      listeners.push(fn);
      return function () { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
    };

    // fill order: hotbar first, then the main grid
    function eachSlot(fn) { for (let i = 0; i < SLOTS; i++) if (fn(i) === true) return; }

    /** how many of `count` could be added (pure simulation) */
    function room(id, count) {
      const max = maxStack(id);
      let left = count;
      for (let i = 0; i < SLOTS && left > 0; i++) {
        const s = inv.slots[i];
        if (s && s.id === id && max > 1 && s.count < max) left -= Math.min(left, max - s.count);
      }
      for (let i = 0; i < SLOTS && left > 0; i++) if (!inv.slots[i]) left -= Math.min(left, max);
      return count - left;
    }
    inv.canAdd = function (id, count) { return validId(id) && room(id, count | 0) >= (count | 0); };

    inv.addStack = function (st) {
      if (!st || !validId(st.id) || !(st.count > 0)) return st ? cloneSlot(st) : null;
      const id = st.id, max = maxStack(id);
      let left = st.count | 0;
      const startLeft = left;
      if (max > 1) {
        for (let i = 0; i < SLOTS && left > 0; i++) {
          const s = inv.slots[i];
          if (s && s.id === id && s.count < max) { const n = Math.min(left, max - s.count); s.count += n; left -= n; }
        }
      }
      for (let i = 0; i < SLOTS && left > 0; i++) {
        if (!inv.slots[i]) { const n = Math.min(left, max); inv.slots[i] = mkSlot(id, n, left === st.count ? st.dur : 0); left -= n; }
      }
      if (left !== startLeft) changed();
      return left > 0 ? mkSlot(id, left, 0) : null;
    };
    inv.add = function (id, count) {
      count = count === undefined ? 1 : count | 0;
      if (count <= 0) return 0;
      const rest = inv.addStack({ id: id, count: count });
      return rest ? rest.count : 0;
    };
    inv.count = function (id) {
      let n = 0;
      for (let i = 0; i < SLOTS; i++) { const s = inv.slots[i]; if (s && s.id === id) n += s.count; }
      return n;
    };
    inv.has = function (id, count) { return inv.count(id) >= (count === undefined ? 1 : count); };
    inv.remove = function (id, count) {
      count = count === undefined ? 1 : count | 0;
      if (count <= 0) return true;
      if (inv.count(id) < count) return false;
      let left = count;
      for (let i = SLOTS - 1; i >= 0 && left > 0; i--) {
        const s = inv.slots[i];
        if (s && s.id === id) {
          const n = Math.min(left, s.count); s.count -= n; left -= n;
          if (s.count <= 0) inv.slots[i] = null;
        }
      }
      changed();
      return true;
    };
    inv.selected = function () { return inv.slots[inv.sel] || null; };
    inv.consumeSelected = function (n) {
      n = n === undefined ? 1 : n | 0;
      const s = inv.slots[inv.sel];
      if (!s || s.count < n) return false;
      if (inv.creative) return true;
      s.count -= n;
      if (s.count <= 0) inv.slots[inv.sel] = null;
      changed();
      return true;
    };
    inv.damageSelected = function (n) {
      n = n === undefined ? 1 : n | 0;
      const s = inv.slots[inv.sel];
      if (!s || inv.creative) return false;
      const max = MC.items.maxDurability(s.id);
      if (!max) return false;
      s.dur = (s.dur || 0) + n;
      let broke = false;
      if (s.dur >= max) { inv.slots[inv.sel] = null; broke = true; }
      changed();
      return broke;
    };
    inv.setSlot = function (i, slot) {
      i = i | 0;
      if (i < 0 || i >= SLOTS) return;
      inv.slots[i] = (slot && validId(slot.id) && slot.count > 0) ? mkSlot(slot.id, Math.min(slot.count, maxStack(slot.id)), slot.dur) : null;
      changed();
    };
    inv.swap = function (i, j) {
      i = i | 0; j = j | 0;
      if (i < 0 || j < 0 || i >= SLOTS || j >= SLOTS || i === j) return;
      const t = inv.slots[i]; inv.slots[i] = inv.slots[j]; inv.slots[j] = t;
      changed();
    };
    inv.clear = function () {
      for (let i = 0; i < SLOTS; i++) inv.slots[i] = null;
      inv.cursor = null; inv.sel = 0;
      changed();
    };
    inv.select = function (i) {
      i = i | 0;
      if (i < 0 || i >= HOTBAR || i === inv.sel) return;
      inv.sel = i; changed();
    };
    /** wheel scrolling: dir > 0 = next slot (to the right), < 0 = previous; wraps around */
    inv.scroll = function (dir) {
      if (!dir) return;
      inv.sel = ((inv.sel + (dir > 0 ? 1 : -1)) % HOTBAR + HOTBAR) % HOTBAR;
      changed();
    };

    // ---- inventory-screen cursor mechanics (pure so they can be tested) ----
    inv.clickSlot = function (i, right) {
      i = i | 0;
      if (i < 0 || i >= SLOTS) return;
      const s = inv.slots[i], c = inv.cursor;
      if (!c) {
        if (!s) return;
        if (right && s.count > 1) {
          const take = Math.ceil(s.count / 2);
          inv.cursor = mkSlot(s.id, take, 0); s.count -= take;
        } else { inv.cursor = s; inv.slots[i] = null; }
      } else if (!s) {
        if (right && c.count > 1) { inv.slots[i] = mkSlot(c.id, 1, 0); c.count--; }
        else { inv.slots[i] = c; inv.cursor = null; }
      } else if (s.id === c.id && maxStack(c.id) > 1) {
        const max = maxStack(c.id);
        const n = right ? Math.min(1, max - s.count) : Math.min(c.count, max - s.count);
        if (n > 0) { s.count += n; c.count -= n; if (c.count <= 0) inv.cursor = null; }
      } else { // different items (or unstackable): swap
        inv.slots[i] = c; inv.cursor = s;
      }
      changed();
    };
    inv.returnCursor = function () {
      const c = inv.cursor;
      if (!c) return null;
      inv.cursor = null;
      const rest = inv.addStack(c);
      changed();
      return rest;
    };
    inv.quickMove = function (i) {
      i = i | 0;
      const s = inv.slots[i];
      if (!s) return false;
      const lo = i < HOTBAR ? HOTBAR : 0, hi = i < HOTBAR ? SLOTS : HOTBAR; // target range
      const max = maxStack(s.id);
      let moved = false;
      if (max > 1) {
        for (let j = lo; j < hi && s.count > 0; j++) {
          const t = inv.slots[j];
          if (t && t.id === s.id && t.count < max) { const n = Math.min(s.count, max - t.count); t.count += n; s.count -= n; moved = true; }
        }
      }
      for (let j = lo; j < hi && s.count > 0; j++) {
        if (!inv.slots[j]) { inv.slots[j] = mkSlot(s.id, s.count, s.dur); s.count = 0; moved = true; }
      }
      if (s.count <= 0) inv.slots[i] = null;
      if (moved) changed();
      return moved;
    };

    // ---- persistence ----
    inv.serialize = function () {
      const slots = [];
      for (let i = 0; i < SLOTS; i++) {
        const s = inv.slots[i];
        slots.push(s ? (s.dur ? [s.id, s.count, s.dur] : [s.id, s.count]) : 0);
      }
      return { v: 1, sel: inv.sel, creative: !!inv.creative, slots: slots };
    };
    inv.deserialize = function (json) {
      let j = json;
      try { if (typeof j === 'string') j = JSON.parse(j); } catch (e) { return false; }
      if (!j || typeof j !== 'object' || !Array.isArray(j.slots)) return false;
      for (let i = 0; i < SLOTS; i++) {
        const r = j.slots[i];
        let s = null;
        if (Array.isArray(r) && validId(r[0]) && r[1] > 0) {
          s = mkSlot(r[0], Math.min(r[1] | 0, maxStack(r[0])), r[2]);
          const md = MC.items.maxDurability(s.id);
          if (s.dur && (!md || s.dur >= md)) delete s.dur;
        }
        inv.slots[i] = s;
      }
      inv.sel = (typeof j.sel === 'number' && j.sel >= 0 && j.sel < HOTBAR) ? (j.sel | 0) : 0;
      if (typeof j.creative === 'boolean') inv.creative = j.creative;
      inv.cursor = null;
      changed();
      return true;
    };

    inv.starterKit = function (mode) {
      for (let i = 0; i < SLOTS; i++) inv.slots[i] = null;
      inv.cursor = null; inv.sel = 0;
      const hot = [];
      if (mode === 'creative') {
        inv.creative = true;
        [B.GRASS_BLOCK, B.STONE, B.COBBLESTONE, B.OAK_PLANKS, B.OAK_LOG, B.GLASS, B.BRICKS, B.TNT].forEach(function (id) { hot.push(mkSlot(id, 64, 0)); });
        hot.push(mkSlot(I.MAGIC_WAND, 1, 0));
      } else {
        inv.creative = false;
        hot.push(mkSlot(I.WOODEN_PICKAXE, 1, 0), mkSlot(I.WOODEN_AXE, 1, 0), mkSlot(I.WOODEN_SHOVEL, 1, 0), mkSlot(I.WOODEN_SWORD, 1, 0),
          mkSlot(B.OAK_PLANKS, 16, 0), mkSlot(B.CRAFTING_TABLE, 1, 0), mkSlot(B.TORCH, 8, 0), mkSlot(I.APPLE, 6, 0), mkSlot(I.MAGIC_WAND, 1, 0));
      }
      for (let i = 0; i < hot.length; i++) inv.slots[i] = hot[i];
      changed();
      return inv;
    };
    return inv;
  };
  MC.inv = MC.makeInventory();

  // ================================================================================================================ recipes
  const R = MC.recipes = [];
  const PLANKS = [B.OAK_PLANKS, B.BIRCH_PLANKS, B.SPRUCE_PLANKS];
  function ing(id, count, alt) { const o = { id: id, count: count }; if (alt) o.alt = alt.slice(); return o; }
  function planks(n) { return ing(B.OAK_PLANKS, n, [B.BIRCH_PLANKS, B.SPRUCE_PLANKS]); }
  function rec(id, outId, outCount, ingredients, station) {
    R.push({ id: id, out: { id: outId, count: outCount }, ingredients: ingredients, station: station });
  }

  // hand (2x2)
  rec('oak_planks', B.OAK_PLANKS, 4, [ing(B.OAK_LOG, 1)], 'hand');
  rec('birch_planks', B.BIRCH_PLANKS, 4, [ing(B.BIRCH_LOG, 1)], 'hand');
  rec('spruce_planks', B.SPRUCE_PLANKS, 4, [ing(B.SPRUCE_LOG, 1)], 'hand');
  rec('sticks', I.STICK, 4, [planks(2)], 'hand');
  rec('crafting_table', B.CRAFTING_TABLE, 1, [planks(4)], 'hand');
  rec('torch', B.TORCH, 4, [ing(I.COAL, 1), ing(I.STICK, 1)], 'hand');
  rec('sandstone', B.SANDSTONE, 1, [ing(B.SAND, 4)], 'hand');
  // crafting table (3x3)
  rec('furnace', B.FURNACE, 1, [ing(B.COBBLESTONE, 8)], 'table');
  const HEAD_ING = [planks(3), ing(B.COBBLESTONE, 3), ing(I.IRON_INGOT, 3), ing(I.DIAMOND, 3)];
  const HEAD_ING_1 = [planks(1), ing(B.COBBLESTONE, 1), ing(I.IRON_INGOT, 1), ing(I.DIAMOND, 1)];
  const HEAD_ING_2 = [planks(2), ing(B.COBBLESTONE, 2), ing(I.IRON_INGOT, 2), ing(I.DIAMOND, 2)];
  MATERIALS.forEach(function (mat, ti) {
    rec(mat + '_pickaxe', I[(mat + '_pickaxe').toUpperCase()], 1, [HEAD_ING[ti], ing(I.STICK, 2)], 'table');
    rec(mat + '_axe', I[(mat + '_axe').toUpperCase()], 1, [HEAD_ING[ti], ing(I.STICK, 2)], 'table');
    rec(mat + '_shovel', I[(mat + '_shovel').toUpperCase()], 1, [HEAD_ING_1[ti], ing(I.STICK, 2)], 'table');
    rec(mat + '_sword', I[(mat + '_sword').toUpperCase()], 1, [HEAD_ING_2[ti], ing(I.STICK, 1)], 'table');
  });
  rec('stone_bricks', B.STONE_BRICKS, 4, [ing(B.STONE, 4)], 'table');
  rec('tnt_gunpowder', B.TNT, 1, [ing(I.GUNPOWDER, 5), ing(B.SAND, 4)], 'table');
  rec('tnt_coal', B.TNT, 1, [ing(I.COAL, 4), ing(B.SAND, 4)], 'table');
  // furnace (each smelt burns one coal)
  rec('smelt_iron', I.IRON_INGOT, 1, [ing(B.IRON_ORE, 1), ing(I.COAL, 1)], 'furnace');
  rec('smelt_gold', I.GOLD_INGOT, 1, [ing(B.GOLD_ORE, 1), ing(I.COAL, 1)], 'furnace');
  rec('smelt_stone', B.STONE, 1, [ing(B.COBBLESTONE, 1), ing(I.COAL, 1)], 'furnace');
  rec('smelt_glass', B.GLASS, 1, [ing(B.SAND, 1), ing(I.COAL, 1)], 'furnace');
  rec('smelt_bricks', B.BRICKS, 1, [ing(B.CLAY, 1), ing(I.COAL, 1)], 'furnace');
  rec('cook_porkchop', I.COOKED_PORKCHOP, 1, [ing(I.RAW_PORKCHOP, 1), ing(I.COAL, 1)], 'furnace');
  rec('cook_steak', I.STEAK, 1, [ing(I.RAW_BEEF, 1), ing(I.COAL, 1)], 'furnace');

  const recById = Object.create(null);
  R.forEach(function (r) { recById[r.id] = r; });

  function ingCount(inv, g) {
    let n = inv.count(g.id);
    if (g.alt) for (let i = 0; i < g.alt.length; i++) n += inv.count(g.alt[i]);
    return n;
  }
  function recipeOf(r) { return typeof r === 'string' ? recById[r] : r; }
  function canMake(recipeId, inv) {
    inv = inv || MC.inv;
    const r = recipeOf(recipeId);
    if (!r) return false;
    for (let i = 0; i < r.ingredients.length; i++) if (ingCount(inv, r.ingredients[i]) < r.ingredients[i].count) return false;
    return true;
  }
  function make(recipeId, inv) {
    inv = inv || MC.inv;
    const r = recipeOf(recipeId);
    if (!r || !canMake(r, inv)) return false;
    const snap = inv.slots.map(cloneSlot);
    for (let i = 0; i < r.ingredients.length; i++) {
      const g = r.ingredients[i];
      let need = g.count;
      const ids = [g.id].concat(g.alt || []);
      for (let k = 0; k < ids.length && need > 0; k++) {
        const have = inv.count(ids[k]), take = Math.min(have, need);
        if (take > 0) { inv.remove(ids[k], take); need -= take; }
      }
    }
    const rest = inv.add(r.out.id, r.out.count);
    if (rest > 0) { // does not fit: roll everything back
      for (let i = 0; i < inv.slots.length; i++) inv.slots[i] = snap[i];
      if (inv.touch) inv.touch();
      return false;
    }
    return true;
  }
  function list(station, inv) {
    inv = inv || MC.inv;
    const out = [];
    for (let i = 0; i < R.length; i++) {
      const r = R[i];
      const ok = station === 'furnace' ? r.station === 'furnace'
        : station === 'table' ? (r.station === 'hand' || r.station === 'table')
        : r.station === 'hand';
      if (ok) out.push({ recipe: r, craftable: canMake(r, inv) });
    }
    return out;
  }
  MC.craft = { list: list, make: make, canMake: canMake, ingredientCount: ingCount, byId: function (id) { return recById[id] || null; } };
})();
