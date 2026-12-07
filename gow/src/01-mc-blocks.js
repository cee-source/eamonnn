/* 01-mc-blocks.js  (owner: CORE)  Block registry, hot-loop lookup tables and the atlas tile name list.  Depends on 00-mc-core.js.
 *
 * MC.B            name -> id (MC.B.GRASS_BLOCK ...).  MC.BLOCKS[id] = full registry entry (see ENGINE.md), dense array 0..MC.BLOCK_COUNT-1.
 * MC.blockDef(id) entry, or the AIR entry for unknown ids.   MC.blockByName('stone'|'STONE').
 * MC.SOLID MC.OPAQUE MC.CUTOUT MC.CULLSAME MC.SHAPE MC.LIQUID MC.REPLACEABLE  Uint8Array(256) lookups (SHAPE: 0 none,1 cube,2 cross,3 liquid).
 * MC.LIGHT Uint8Array(256) emitted light, MC.HARDNESS Float32Array(256).
 * MC.TILE         tile name -> atlas index (< 256). The atlas task draws exactly these; MC.atlas.TILE aliases it.
 *                 destroy_0..9 live at 240..249, reserved UI/particle tiles at 250..255, block tiles are packed from 0.
 * MC.ITEMS = {}   placeholder, filled by the item task.
 *
 * Decisions beyond the contract:
 *  - tiles may carry an optional `front` index (crafting table, furnace). The mesher may ignore it (it only knows top/bottom/side);
 *    blockIcon() in the atlas task uses it for the hotbar icon. top/bottom/side are always present and valid.
 *  - drops(rng) takes an optional rng (()=>[0,1)); without one it uses a private deterministic stream, never Math.random.
 *    Drops are full-block drops: ore -> ore block (items come later), leaves -> 60% the leaves block else nothing,
 *    grass/snowy grass -> dirt, stone -> cobblestone, glass/ice/water/tall grass/dead bush/bedrock -> nothing (dead bush drops sticks in MC; no items yet). Torches and flowers drop themselves.
 *  - minTier is the tier needed for the block to DROP at all (stone 1=wood pickaxe, iron ore 2, gold/diamond ore 3, obsidian 4).
 *  - hardness -1 = unbreakable (bedrock, water).  tool null = any (hand is as good as anything).
 *  - ice and cactus and leaves are cutout + non-opaque; cullSame also set for cactus (stacked cacti hide their inner faces).
 *  - AIR's tiles point at tile 0; they are never drawn.
 *  - Extra ids: 40 WHITE_WOOL 41 GREEN_WOOL 42 BLACK_WOOL 43 GLOWSTONE 44 BOOKSHELF 45 OBSIDIAN 46 SPRUCE_PLANKS 47 BIRCH_PLANKS 48 CLAY.
 */
(function () {
  'use strict';

  // ---- atlas tile names: the single source of truth ----------------------------------------------------------------
  const TILE_NAMES = [
    'grass_top', 'grass_side', 'dirt', 'stone', 'cobblestone', 'sand', 'gravel', 'bedrock',
    'oak_log_side', 'oak_log_top', 'oak_leaves', 'oak_planks', 'water', 'snow', 'grass_snow_side',
    'sandstone_side', 'sandstone_top', 'sandstone_bottom', 'coal_ore', 'iron_ore', 'gold_ore', 'diamond_ore',
    'glass', 'bricks', 'tnt_side', 'tnt_top', 'tnt_bottom', 'crafting_top', 'crafting_side', 'crafting_front',
    'cactus_side', 'cactus_top', 'cactus_bottom', 'tall_grass', 'dandelion', 'poppy', 'dead_bush',
    'birch_log_side', 'birch_log_top', 'birch_leaves', 'spruce_log_side', 'spruce_log_top', 'spruce_leaves',
    'ice', 'stone_bricks', 'mossy_cobblestone', 'furnace_front', 'furnace_side', 'furnace_top', 'torch',
    'red_wool', 'blue_wool', 'yellow_wool', 'white_wool', 'green_wool', 'black_wool',
    'glowstone', 'bookshelf', 'obsidian', 'spruce_planks', 'birch_planks', 'clay'
  ];
  const TILE = {};
  TILE_NAMES.forEach(function (n, i) { TILE[n] = i; });
  for (let i = 0; i < 10; i++) TILE['destroy_' + i] = 240 + i;
  ['particle_dust', 'particle_smoke', 'ui_slot', 'ui_slot_selected', 'ui_heart', 'ui_food'].forEach(function (n, i) { TILE[n] = 250 + i; });
  MC.TILE = TILE;

  MC.ITEMS = {};
  MC.B = {};
  MC.BLOCKS = [];

  const T = TILE;
  const SHAPES = { none: 0, cube: 1, cross: 2, liquid: 3 };

  let dropRng = null;
  function defaultRng() { return (dropRng || (dropRng = MC.rng(0x5eed1e55)))(); }

  function expandTiles(t, id) {
    if (typeof t === 'number') return { top: t, bottom: t, side: t };
    const o = { top: t.top, bottom: t.bottom, side: t.side };
    if (o.top === undefined) o.top = t.side;
    if (o.bottom === undefined) o.bottom = o.top;
    if (o.side === undefined) o.side = o.top;
    if (t.front !== undefined) o.front = t.front;
    return o;
  }

  function selfDrop(id, count) { return function () { return [{ id: id, count: count || 1 }]; }; }
  function noDrop() { return []; }

  // def(id, NAME, props): props override the defaults below
  function def(id, NAME, p) {
    const shape = p.shape || 'cube';
    const isCube = shape === 'cube';
    const e = {
      id: id,
      name: NAME.toLowerCase(),
      shape: shape,
      solid: p.solid !== undefined ? p.solid : isCube,
      opaque: p.opaque !== undefined ? p.opaque : isCube,
      cutout: !!p.cutout,
      cullSame: !!p.cullSame,
      tiles: expandTiles(p.tiles, id),
      hardness: p.hardness !== undefined ? p.hardness : 1,
      tool: p.tool || null,
      minTier: p.minTier || 0,
      drops: p.drops || selfDrop(id),
      sound: p.sound || 'stone',
      color: p.color,
      replaceable: !!p.replaceable,
      placeable: p.placeable !== undefined ? p.placeable : true,
      light: p.light || 0
    };
    if (MC.BLOCKS[id]) throw new Error('duplicate block id ' + id);
    MC.BLOCKS[id] = e;
    MC.B[NAME] = id;
    return e;
  }

  const LEAF = { cutout: true, opaque: false, cullSame: true, hardness: 0.2, sound: 'grass' };
  function leaves(id, NAME, tile, color) {
    return def(id, NAME, Object.assign({}, LEAF, {
      tiles: tile, color: color,
      drops: function (rng) { return (rng || defaultRng)() < 0.6 ? [{ id: id, count: 1 }] : []; }
    }));
  }
  const PLANT = { shape: 'cross', cutout: true, hardness: 0, sound: 'grass' };
  const WOOL = { hardness: 0.8, sound: 'cloth' };
  const ORE = { hardness: 3, tool: 'pickaxe' };

  def(0, 'AIR', { shape: 'none', solid: false, opaque: false, tiles: 0, hardness: 0, drops: noDrop, sound: 'none', color: [0, 0, 0], replaceable: true, placeable: false });
  def(1, 'GRASS_BLOCK', { tiles: { top: T.grass_top, bottom: T.dirt, side: T.grass_side }, hardness: 0.6, tool: 'shovel', sound: 'grass', color: [95, 159, 53], drops: selfDrop(2) });
  def(2, 'DIRT', { tiles: T.dirt, hardness: 0.5, tool: 'shovel', sound: 'gravel', color: [134, 96, 67] });
  def(3, 'STONE', { tiles: T.stone, hardness: 1.5, tool: 'pickaxe', minTier: 1, color: [125, 125, 125], drops: selfDrop(4) });
  def(4, 'COBBLESTONE', { tiles: T.cobblestone, hardness: 2, tool: 'pickaxe', minTier: 1, color: [110, 110, 110] });
  def(5, 'SAND', { tiles: T.sand, hardness: 0.5, tool: 'shovel', sound: 'sand', color: [219, 207, 163] });
  def(6, 'GRAVEL', { tiles: T.gravel, hardness: 0.6, tool: 'shovel', sound: 'gravel', color: [131, 127, 126] });
  def(7, 'BEDROCK', { tiles: T.bedrock, hardness: -1, color: [54, 54, 54], drops: noDrop, placeable: false });
  def(8, 'OAK_LOG', { tiles: { top: T.oak_log_top, bottom: T.oak_log_top, side: T.oak_log_side }, hardness: 2, tool: 'axe', sound: 'wood', color: [102, 81, 50] });
  leaves(9, 'OAK_LEAVES', T.oak_leaves, [60, 120, 40]);
  def(10, 'OAK_PLANKS', { tiles: T.oak_planks, hardness: 2, tool: 'axe', sound: 'wood', color: [157, 128, 79] });
  def(11, 'WATER', { shape: 'liquid', solid: false, opaque: false, cullSame: true, tiles: T.water, hardness: -1, sound: 'water', color: [48, 92, 200], replaceable: true, placeable: false, drops: noDrop });
  def(12, 'SNOW_BLOCK', { tiles: T.snow, hardness: 0.2, tool: 'shovel', sound: 'snow', color: [245, 250, 250] });
  def(13, 'SNOWY_GRASS', { tiles: { top: T.snow, bottom: T.dirt, side: T.grass_snow_side }, hardness: 0.6, tool: 'shovel', sound: 'snow', color: [235, 240, 240], placeable: false, drops: selfDrop(2) });
  def(14, 'SANDSTONE', { tiles: { top: T.sandstone_top, bottom: T.sandstone_bottom, side: T.sandstone_side }, hardness: 0.8, tool: 'pickaxe', minTier: 1, color: [216, 203, 155] });
  def(15, 'COAL_ORE', Object.assign({ tiles: T.coal_ore, minTier: 1, color: [90, 90, 90] }, ORE));
  def(16, 'IRON_ORE', Object.assign({ tiles: T.iron_ore, minTier: 2, color: [136, 115, 100] }, ORE));
  def(17, 'GOLD_ORE', Object.assign({ tiles: T.gold_ore, minTier: 3, color: [143, 140, 110] }, ORE));
  def(18, 'DIAMOND_ORE', Object.assign({ tiles: T.diamond_ore, minTier: 3, color: [100, 140, 145] }, ORE));
  def(19, 'GLASS', { tiles: T.glass, opaque: false, cutout: true, cullSame: true, hardness: 0.3, sound: 'glass', color: [200, 225, 235], drops: noDrop });
  def(20, 'BRICKS', { tiles: T.bricks, hardness: 2, tool: 'pickaxe', minTier: 1, color: [150, 85, 70] });
  def(21, 'TNT', { tiles: { top: T.tnt_top, bottom: T.tnt_bottom, side: T.tnt_side }, hardness: 0, sound: 'grass', color: [190, 60, 50] });
  def(22, 'CRAFTING_TABLE', { tiles: { top: T.crafting_top, bottom: T.oak_planks, side: T.crafting_side, front: T.crafting_front }, hardness: 2.5, tool: 'axe', sound: 'wood', color: [140, 100, 60] });
  def(23, 'CACTUS', { tiles: { top: T.cactus_top, bottom: T.cactus_bottom, side: T.cactus_side }, opaque: false, cutout: true, cullSame: true, hardness: 0.4, sound: 'cloth', color: [20, 120, 40] });
  def(24, 'TALL_GRASS', Object.assign({ tiles: T.tall_grass, replaceable: true, placeable: false, drops: noDrop, color: [100, 160, 60] }, PLANT, { solid: false, opaque: false }));
  def(25, 'DANDELION', Object.assign({ tiles: T.dandelion, color: [235, 210, 40] }, PLANT, { solid: false, opaque: false }));
  def(26, 'POPPY', Object.assign({ tiles: T.poppy, color: [200, 30, 30] }, PLANT, { solid: false, opaque: false }));
  def(27, 'DEAD_BUSH', Object.assign({ tiles: T.dead_bush, drops: noDrop, color: [120, 90, 50] }, PLANT, { solid: false, opaque: false }));
  def(28, 'BIRCH_LOG', { tiles: { top: T.birch_log_top, bottom: T.birch_log_top, side: T.birch_log_side }, hardness: 2, tool: 'axe', sound: 'wood', color: [215, 215, 200] });
  leaves(29, 'BIRCH_LEAVES', T.birch_leaves, [100, 150, 60]);
  def(30, 'SPRUCE_LOG', { tiles: { top: T.spruce_log_top, bottom: T.spruce_log_top, side: T.spruce_log_side }, hardness: 2, tool: 'axe', sound: 'wood', color: [60, 40, 25] });
  leaves(31, 'SPRUCE_LEAVES', T.spruce_leaves, [40, 80, 50]);
  def(32, 'ICE', { tiles: T.ice, opaque: false, cutout: true, cullSame: true, hardness: 0.5, tool: 'pickaxe', sound: 'glass', color: [140, 180, 250], drops: noDrop });
  def(33, 'STONE_BRICKS', { tiles: T.stone_bricks, hardness: 1.5, tool: 'pickaxe', minTier: 1, color: [120, 120, 120] });
  def(34, 'MOSSY_COBBLESTONE', { tiles: T.mossy_cobblestone, hardness: 2, tool: 'pickaxe', minTier: 1, color: [95, 120, 95] });
  def(35, 'FURNACE', { tiles: { top: T.furnace_top, bottom: T.furnace_top, side: T.furnace_side, front: T.furnace_front }, hardness: 3.5, tool: 'pickaxe', minTier: 1, color: [105, 105, 105] });
  def(36, 'TORCH', { shape: 'cross', solid: false, opaque: false, cutout: true, tiles: T.torch, hardness: 0, sound: 'wood', color: [255, 190, 80], light: 14 });
  def(37, 'RED_WOOL', Object.assign({ tiles: T.red_wool, color: [160, 40, 40] }, WOOL));
  def(38, 'BLUE_WOOL', Object.assign({ tiles: T.blue_wool, color: [50, 70, 160] }, WOOL));
  def(39, 'YELLOW_WOOL', Object.assign({ tiles: T.yellow_wool, color: [230, 200, 50] }, WOOL));
  def(40, 'WHITE_WOOL', Object.assign({ tiles: T.white_wool, color: [230, 230, 230] }, WOOL));
  def(41, 'GREEN_WOOL', Object.assign({ tiles: T.green_wool, color: [80, 120, 40] }, WOOL));
  def(42, 'BLACK_WOOL', Object.assign({ tiles: T.black_wool, color: [30, 30, 35] }, WOOL));
  def(43, 'GLOWSTONE', { tiles: T.glowstone, hardness: 0.3, sound: 'glass', color: [240, 200, 120], light: 15 });
  def(44, 'BOOKSHELF', { tiles: { top: T.oak_planks, bottom: T.oak_planks, side: T.bookshelf }, hardness: 1.5, tool: 'axe', sound: 'wood', color: [130, 95, 60] });
  def(45, 'OBSIDIAN', { tiles: T.obsidian, hardness: 50, tool: 'pickaxe', minTier: 4, color: [20, 15, 30] });
  def(46, 'SPRUCE_PLANKS', { tiles: T.spruce_planks, hardness: 2, tool: 'axe', sound: 'wood', color: [110, 80, 50] });
  def(47, 'BIRCH_PLANKS', { tiles: T.birch_planks, hardness: 2, tool: 'axe', sound: 'wood', color: [195, 175, 120] });
  def(48, 'CLAY', { tiles: T.clay, hardness: 0.6, tool: 'shovel', sound: 'gravel', color: [160, 166, 179] });

  MC.BLOCK_COUNT = MC.BLOCKS.length;

  // ---- hot-loop lookup tables ----------------------------------------------------------------------------------------
  MC.SOLID = new Uint8Array(256);
  MC.OPAQUE = new Uint8Array(256);
  MC.CUTOUT = new Uint8Array(256);
  MC.CULLSAME = new Uint8Array(256);
  MC.SHAPE = new Uint8Array(256);
  MC.LIQUID = new Uint8Array(256);
  MC.REPLACEABLE = new Uint8Array(256);
  MC.LIGHT = new Uint8Array(256);
  MC.HARDNESS = new Float32Array(256);
  for (let i = 0; i < MC.BLOCKS.length; i++) {
    const b = MC.BLOCKS[i];
    MC.SOLID[i] = b.solid ? 1 : 0;
    MC.OPAQUE[i] = b.opaque ? 1 : 0;
    MC.CUTOUT[i] = b.cutout ? 1 : 0;
    MC.CULLSAME[i] = b.cullSame ? 1 : 0;
    MC.SHAPE[i] = SHAPES[b.shape];
    MC.LIQUID[i] = b.shape === 'liquid' ? 1 : 0;
    MC.REPLACEABLE[i] = b.replaceable ? 1 : 0;
    MC.LIGHT[i] = b.light;
    MC.HARDNESS[i] = b.hardness;
  }

  /** registry entry for id; unknown ids (and non-integers) resolve to AIR */
  MC.blockDef = function (id) { return MC.BLOCKS[id] || MC.BLOCKS[0]; };
  /** lookup by lowercase or uppercase name, or undefined */
  MC.blockByName = function (name) {
    const id = MC.B[String(name).toUpperCase()];
    return id === undefined ? undefined : MC.BLOCKS[id];
  };
})();
