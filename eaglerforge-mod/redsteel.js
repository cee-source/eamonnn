/*
 * Redsteel v1 - an EaglerForge (Injector build) mod. One file, no dependencies, no network, no eval.
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL) or "Upload". Then start a world
 *          (mods must be loaded BEFORE the world is opened: the server part is injected when the world starts).
 *
 * WHAT IT ADDS: a new metal, Redsteel.
 *   CRAFT IT in a real crafting table:  8 redstone blocks around 1 iron block (ring) = 1 Redsteel Ingot.
 *   Then tools / armor with the normal vanilla shapes, ingots instead of planks/iron (see RECIPES below).
 *   The Redsteel Sword is RED (texture pack), deals 50 damage with NO enchantments (attack modifier +49, base 1), unbreakable.
 *   Its name is exactly "Redsteel Sword": warrior-diary.js (Over Blade, keys G then H) looks for that name.
 *   The REDSTEEL BLOCK (9 ingots, full 3x3) is built on a block of SMOOTH RED SANDSTONE (v14 used the Block of Redstone: once placed, a Redsteel Block was then
 *   indistinguishable from a plain redstone block, so the redsteel portal in realm.js would have accepted plain redstone). A mod cannot add a block with its own
 *   picture, so once PLACED it is an ordinary smooth red sandstone block; broken, it drops a plain one. The item is painted red in your inventory and hand.
 *
 * COMMANDS (typed in chat, never sent to the server):
 *   /forge                 list the recipes and how many ingots you have
 *   /forge ingot [n]       take 8 redstone blocks + 1 iron block per ingot, give n ingots
 *   /forge block [n]       take 9 ingots per block, give n Redsteel Blocks (also craftable: 9 ingots in a full 3x3 grid)
 *   /forge unblock [n]     turn n Redsteel Blocks back into 9 ingots each (it takes the blocks first, checks they are gone, then gives the ingots)
 *   /forge <product>       sword pickaxe axe shovel hoe bow helmet chestplate leggings boots
 *   /forge bonus [on|off]  wearing all 4 armour pieces = Resistance V + Regeneration III + Water Breathing; holding a pickaxe/axe/shovel/hoe = Haste (on by default)
 *   /forge heal            fill the health bar (the armour raises the maximum to 420)
 *   /forge tint [on|off|all]  the red paint for the sword/ingot (all = test: paints every item)
 *   /forge free            toggle: skip the ingredient check (announced loudly)
 *   /forge probe           ask the server part if the crafting recipes are registered there
 *   /forge report          copy-and-paste panel with every step, OK or FAILED, and the exact error
 *
 * WHERE RECIPES GET REGISTERED (researched in the Injector source, core/postinit.js, see the report panel):
 *   EaglercraftX runs the singleplayer server in a separate worker (a second JavaScript world with its own copy of
 *   CraftingManager). ModAPI.dedicatedServer.appendCode(code) puts code into that worker before it starts
 *   (postinit.js lines 209-217, 1011-1027), and the "bootstrap"/"serverstart" events run there (lines 1089, 1178).
 *   So this mod registers the SAME recipes in BOTH places: the worker (the server decides what a crafting table
 *   produces) and the client (the client predicts the output slot and sends it back in the click packet; a client
 *   that does not know the recipe makes the server refuse the click). A recipe known only to the client does nothing.
 *   Recipe MATCHING ignores NBT, so a plain nether brick also works as an "ingot" in the grid. Accepted loophole:
 *   the output still carries the red name, enchantments and attribute modifier (ShapedRecipes copies the output stack).
 *   Fallback that was NOT built: hooking PlayerControllerMP.windowClick to swap the output slot. It could duplicate
 *   or delete the crafted stack (client and server disagree about the cursor item) and is more fragile than the
 *   recipe registration, so /forge (command path) is the fallback instead.
 */
(function () {
  "use strict";

  var S = "§";
  var VERSION = "v21";                // shown in the green box and /forge version: proves WHICH file is running

  // ======================================================================================================
  // RECIPE TABLE: edit here. "rows" = the crafting grid, a space is an empty cell, letters map to items in "ing".
  // "@ingot" means the Redsteel Ingot (the base item INGOT_ITEM). "out" describes the product stack:
  //   base item, name (shown in red when color is "c"), atk = attack damage added by an attribute modifier
  //   (player base damage is 1, so the sword hits for 1 + 49 = 50; a custom modifier REPLACES the item's own damage),
  //   ench = [[enchantment, level]], unb = Unbreakable, dye = leather colour (11674146 = red).
  // ======================================================================================================
  var INGOT_ITEM = "netherbrick";
  /** Every way a slimeball (S) and a glowstone dust (G) can lie in a 3x3 crafting grid, as rows of a shaped recipe. A shaped recipe needs the exact layout, so "any arrangement" means one recipe per layout: next to each other,
   *  above each other, diagonal, with a gap. The game mirrors a shaped recipe sideways by itself, so a layout and its mirror image are counted once. The first one is "SG". 14 layouts. */
  function fermentedShapes() {
    var seen = {}, out = [], x1, y1, x2, y2;
    function rowsOf(cells) {
      var minx = 9, miny = 9, maxx = -1, maxy = -1, rows = [], x, y, r, c, k;
      for (k = 0; k < cells.length; k++) { c = cells[k]; if (c.x < minx) minx = c.x; if (c.y < miny) miny = c.y; if (c.x > maxx) maxx = c.x; if (c.y > maxy) maxy = c.y; }
      for (y = miny; y <= maxy; y++) {
        r = "";
        for (x = minx; x <= maxx; x++) { c = " "; for (k = 0; k < cells.length; k++) if (cells[k].x === x && cells[k].y === y) c = cells[k].ch; r += c; }
        rows.push(r);
      }
      return rows;
    }
    function mirror(rows) { return rows.map(function (r) { return r.split("").reverse().join(""); }); }
    for (y1 = 0; y1 < 3; y1++) for (x1 = 0; x1 < 3; x1++) for (y2 = 0; y2 < 3; y2++) for (x2 = 0; x2 < 3; x2++) {
      if (x1 === x2 && y1 === y2) continue;
      var rows = rowsOf([{ x: x1, y: y1, ch: "S" }, { x: x2, y: y2, ch: "G" }]), k1 = rows.join("|"), k2 = mirror(rows).join("|");
      if (seen[k1] || seen[k2]) continue;
      seen[k1] = true; out.push(rows);
    }
    return out;
  }
  /* THE THREE FERMENTED INGREDIENTS (each is a slimeball plus one more ingredient, anywhere in the grid). The potion two are SUGAR (of all potion ingredients the one the game's own brewing leaves alone on a potion
     that has an effect: it changes only an awkward potion; and white, so the paint shows), the enchanting one is LAPIS LAZULI itself (the enchanting table only takes lapis in its lapis slot). Each has a hidden
     byte tag that tells it from the plain item. Brewing+ reads the tags: Glowstone = the level of a potion to the top, Redstone = its duration to the longest, Lapis = the enchantments of what you enchant. */
  var FERMENTED = [
    { key: "fermented", G: "glowstone_dust", out: { base: "sugar", name: "Fermented Glowstone", color: "e", marker: "FermentedGlowstone" } },
    { key: "fermentedredstone", G: "redstone", out: { base: "sugar", name: "Fermented Redstone", color: "4", marker: "FermentedRedstone" } },
    { key: "fermentedlapis", G: "dye:4", out: { base: "dye", meta: 4, name: "Fermented Lapis", color: "9", marker: "FermentedLapis" } }          /* dye:4 = lapis lazuli (damage 4), not any dye */
  ];
  var FERMENTED_RECIPES = [];
  FERMENTED.forEach(function (f) {
    fermentedShapes().forEach(function (rows, n) {
      var r = { key: n === 0 ? f.key : f.key + "_" + n, rows: rows, ing: { S: "slime_ball", G: f.G }, out: f.out };
      if (n > 0) r.hidden = true;                        /* the same recipe in another layout: not listed, not a /forge product */
      FERMENTED_RECIPES.push(r);
    });
  });
  var RECIPES = [
    { key: "ingot", rows: ["RRR", "RIR", "RRR"], ing: { R: "redstone_block", I: "iron_block" },
      out: { base: INGOT_ITEM, name: "Redsteel Ingot", color: "c" } },
    { key: "sword", rows: ["I", "I", "S"], ing: { I: "@ingot", S: "stick" },
      out: { base: "golden_sword", name: "Redsteel Sword", color: "c", atk: 49, unb: 1 } },   /* a golden sword: the Redsteel texture pack paints it red */
    { key: "pickaxe", rows: ["III", " S ", " S "], ing: { I: "@ingot", S: "stick" },
      /* TOOLS (pickaxe, axe, shovel, hoe): IRON items (grey: the red paint works on them; diamond ones are cyan and would turn dark), NO enchantments (no
         shimmer). Their speed comes from Haste while you hold one (see heldTick). Iron mines everything except obsidian (that needs diamond). */
      out: { base: "iron_pickaxe", name: "Redsteel Pickaxe", color: "c", unb: 1 } },
    { key: "axe", rows: ["II", "IS", " S"], ing: { I: "@ingot", S: "stick" },
      out: { base: "iron_axe", name: "Redsteel Axe", color: "c", atk: 9, unb: 1 } },
    { key: "shovel", rows: ["I", "S", "S"], ing: { I: "@ingot", S: "stick" },
      out: { base: "iron_shovel", name: "Redsteel Shovel", color: "c", unb: 1 } },
    { key: "hoe", rows: ["II", " S", " S"], ing: { I: "@ingot", S: "stick" },
      out: { base: "iron_hoe", name: "Redsteel Hoe", color: "c", unb: 1 } },
    { key: "bow", rows: [" IS", "I S", " IS"], ing: { I: "@ingot", S: "string" },
      /* the bow: no enchantments either (no shimmer), so its arrows hit as hard as any bow's: Power would be an enchantment */
      out: { base: "bow", name: "Redsteel Bow", color: "c", unb: 1 } },
    /* ARMOUR. Built on the IRON armour items, so it has the iron armour model and 15 armour points, and it carries NO enchantments: no glint (shimmer)
       and no enchantment list. Its toughness comes from attribute modifiers on the item (1.8 applies them while the piece is worn): +100 max health per
       piece (20 + 4 x 100 = 420), knockback immunity on the chestplate, speed on the boots. Each modifier needs its OWN uuid pair (the pairs below are all
       different and different from the sword's). Arithmetic (Minecraft 1.8): iron armour = 2 + 6 + 5 + 2 = 15 points = damage x 0.40, so 420 / 0.40 = 1050
       "effective health"; a plain full diamond set (20 points, no enchantments) is 20 / 0.20 = 100: about 10.5 times. Wearing all four also gives the
       set bonus (Resistance V, Regeneration III, Water Breathing). The icon and the held piece are painted red by the tint hooks; the worn model is
       the iron model. See tests/damage.js. */
    { key: "helmet", rows: ["III", "I I"], ing: { I: "@ingot" },
      out: { base: "iron_helmet", name: "Redsteel Helmet", color: "c", unb: 1,
        attrs: [{ attr: "generic.maxHealth", amount: 100, op: 0, uuid: [1380189301, 1413563701] }] } },
    { key: "chestplate", rows: ["I I", "III", "III"], ing: { I: "@ingot" },
      out: { base: "iron_chestplate", name: "Redsteel Chestplate", color: "c", unb: 1,
        attrs: [{ attr: "generic.maxHealth", amount: 100, op: 0, uuid: [1380189302, 1413563702] },
          { attr: "generic.knockbackResistance", amount: 1, op: 0, uuid: [1380189302, 1413563712] }] } },
    { key: "leggings", rows: ["III", "I I", "I I"], ing: { I: "@ingot" },
      out: { base: "iron_leggings", name: "Redsteel Leggings", color: "c", unb: 1,
        attrs: [{ attr: "generic.maxHealth", amount: 100, op: 0, uuid: [1380189303, 1413563703] }] } },
    { key: "boots", rows: ["I I", "I I"], ing: { I: "@ingot" },
      out: { base: "iron_boots", name: "Redsteel Boots", color: "c", unb: 1,
        attrs: [{ attr: "generic.maxHealth", amount: 100, op: 0, uuid: [1380189304, 1413563704] },
          { attr: "generic.movementSpeed", amount: 0.02, op: 0, uuid: [1380189304, 1413563714] }] } },
    /* THE BLOCK: 9 ingots in a full 3x3 grid. Built on SMOOTH RED SANDSTONE (block id 179, damage 2): a block that nothing else in this game makes, so the redsteel portal in
       realm.js can ask for it and plain redstone blocks no longer count (v14 used the Block of Redstone, which a placed Redsteel Block cannot be told apart from). A hidden marker
       tag (RedsteelBlock:1b) tells a Redsteel Block from a plain red sandstone item, so /forge unblock can take back exactly these. There is NO reverse crafting recipe: recipes
       ignore NBT, so any red sandstone would be accepted. */
    { key: "block", rows: ["III", "III", "III"], ing: { I: "@ingot" },
      out: { base: "red_sandstone", meta: 2, name: "Redsteel Block", color: "c", marker: "RedsteelBlock" } }
    /* + the FERMENTED recipes (42: three products, 14 layouts each, generated above) */
  ].concat(FERMENTED_RECIPES);
  // The items the /give fallback can name, and enchantment ids. MEASURED in the real game: /give does NOT take numeric item ids in this version ("There is no such item with name minecraft:353"), only names, so the
  // fallback uses the item's registry name (the same word the recipes use as "base").
  var GIVE_NAMES = { netherbrick: "netherbrick", golden_sword: "golden_sword", iron_shovel: "iron_shovel", iron_axe: "iron_axe", iron_hoe: "iron_hoe",
    bow: "bow", iron_pickaxe: "iron_pickaxe", iron_helmet: "iron_helmet", iron_chestplate: "iron_chestplate", iron_leggings: "iron_leggings", iron_boots: "iron_boots", red_sandstone: "red_sandstone", redstone_block: "redstone_block", sugar: "sugar", dye: "dye" };
  var ENCH_IDS = { protection: 0, sharpness: 16, efficiency: 32, power: 48 };
  var BLOCK_MARKER = "RedsteelBlock";   // the hidden tag on a Redsteel Block
  var LEGACY_BLOCK = "redstone_block";   // what a Redsteel Block was built on in v14: those can still be turned back into ingots
  var MAX_CMD = 100;                 // chat and commands are cut at 100 characters
  var JOB_TIMEOUT_TICKS = 60, VERIFY_TICKS = 30, PROBE_DELAY_TICKS = 80, PROBE_WAIT_MS = 4000;

  // ---------- pure logic (unit-testable, no ModAPI) ----------
  function findRecipe(key) {
    key = String(key || "").toLowerCase();
    for (var i = 0; i < RECIPES.length; i++) if (RECIPES[i].key === key && !RECIPES[i].hidden) return RECIPES[i];
    return null;
  }
  /** An ingredient or cost key is an item name, or "name:damage" for one particular kind (dye:4 = lapis lazuli: any other dye must NOT count). */
  function itemNameOf(key) { var i = String(key).indexOf(":"); return i < 0 ? String(key) : String(key).slice(0, i); }
  function itemMetaOf(key) { var i = String(key).indexOf(":"); return i < 0 ? null : parseInt(String(key).slice(i + 1), 10); }
  var PRETTY = { "dye:4": "lapis lazuli" };
  function prettyItem(k) { return PRETTY[k] || k; }
  function itemOfLetter(rec, ch) { var n = rec.ing[ch]; return n === "@ingot" ? INGOT_ITEM : n; }
  /** { item: count } needed for one craft of rec. */
  function costOf(rec) {
    var need = {};
    rec.rows.forEach(function (row) {
      for (var i = 0; i < row.length; i++) {
        if (row.charAt(i) === " ") continue;
        var it = itemOfLetter(rec, row.charAt(i));
        need[it] = (need[it] || 0) + 1;
      }
    });
    return need;
  }
  function costTimes(rec, n) { var c = costOf(rec), o = {}; Object.keys(c).forEach(function (k) { o[k] = c[k] * n; }); return o; }
  /** have: {item: count}. Returns [] when affordable, else lines like "3 more redstone_block (have 5, need 8)". */
  function missingFor(need, have) {
    var out = [];
    Object.keys(need).forEach(function (k) {
      var h = have[k] || 0;
      if (h < need[k]) out.push((need[k] - h) + " more " + prettyItem(k) + " (have " + h + ", need " + need[k] + ")");
    });
    return out;
  }
  function clearCommands(need) {
    return Object.keys(need).filter(function (k) { return need[k] > 0; }).map(function (k) { var m = itemMetaOf(k); return "/clear @p " + itemNameOf(k) + " " + (m === null ? 0 : m) + " " + need[k]; });
  }
  /** The flat recipe description sent to both realms (plain JSON, no quotes or backslashes inside the strings). */
  function makeSpec() {
    return RECIPES.map(function (r) {
      var ing = {};
      Object.keys(r.ing).forEach(function (k) { ing[k] = itemOfLetter(r, k); });
      var o = r.out, out = { base: o.base, name: o.name, color: o.color || "", count: 1 };
      if (o.atk) out.atk = o.atk;
      if (o.ench) out.ench = o.ench;
      if (o.attrs) out.attrs = o.attrs;
      if (o.unb) out.unb = 1;
      if (o.hide) out.hide = o.hide;
      if (o.dye != null) out.dye = o.dye;
      if (o.marker) out.marker = o.marker;
      if (o.meta) out.meta = o.meta;
      return { key: r.key, rows: r.rows, ing: ing, out: out };
    });
  }
  /**
   * /give command for the fallback path B (item NAMES, no section sign, at most 100 characters).
   * Returns { cmd, len, dropped: [what had to go], red: bool, enchanted: bool }.
   */
  function giveCommand(rec, count) {
    var o = rec.out, id = GIVE_NAMES[o.base];
    if (typeof id !== "string") return null;
    function build(parts) {
      var tag = [];
      var disp = 'Name:"' + o.name + '"';
      if (parts.dye && o.dye != null) disp += ",color:" + o.dye;
      tag.push("display:{" + disp + "}");
      if (o.marker) tag.push(o.marker + ":1b");
      var en = [];
      if (rec.key === "sword") en.push("{id:16,lvl:36}");           // sword fallback: Sharpness 36 (1.8 gives 1.25 per level = +45; golden sword 1 + 4 = 5; total 50)
      else if (o.ench) o.ench.slice(0, 1).forEach(function (e) { en.push("{id:" + ENCH_IDS[e[0]] + ",lvl:" + e[1] + "}"); });
      if (en.length && parts.ench) tag.push("ench:[" + en.join(",") + "]");
      if (parts.atk && o.atk && rec.key !== "sword") {
        tag.push('AttributeModifiers:[{AttributeName:"generic.attackDamage",Name:"r",Amount:' + o.atk + "d,Operation:0,UUIDMost:1L,UUIDLeast:1L}]");
      }
      if (parts.unb && o.unb) tag.push("Unbreakable:1");
      if (parts.hide && o.hide) tag.push("HideFlags:1");
      return "/give @p " + id + " " + count + " " + (o.meta || 0) + " {" + tag.join(",") + "}";
    }
    var H = "hidden enchantment text";
    var stages = [
      { parts: { dye: 1, ench: 1, atk: 1, unb: 1, hide: 1 }, dropped: [] },
      { parts: { dye: 1, ench: 1, atk: 1, unb: 1, hide: 0 }, dropped: [H] },
      { parts: { dye: 1, ench: 1, atk: 0, unb: 1, hide: 0 }, dropped: [H, "attack bonus"] },
      { parts: { dye: 1, ench: 1, atk: 0, unb: 0, hide: 0 }, dropped: [H, "attack bonus", "unbreakable"] },
      { parts: { dye: 0, ench: 1, atk: 0, unb: 0, hide: 0 }, dropped: [H, "attack bonus", "unbreakable", "red dye"] }
    ];
    var plain = o.base === INGOT_ITEM;
    if (plain) { return finish({ cmd: "/give @p " + id + " " + count + " 0 {display:{Name:\"" + o.name + "\"}}", dropped: [] }); }
    for (var i = 0; i < stages.length; i++) {
      var cmd = build(stages[i].parts);
      if (cmd.length <= MAX_CMD) return finish({ cmd: cmd, dropped: applicable(stages[i].dropped) });
    }
    return finish({ cmd: build(stages[stages.length - 1].parts), dropped: applicable(stages[stages.length - 1].dropped) });
    function applicable(list) {   /* only name what this product really had */
      return list.filter(function (d) { return d === "attack bonus" ? !!o.atk && rec.key !== "sword" : d === "unbreakable" ? !!o.unb : d === H ? !!o.hide : o.dye != null; });
    }
    function finish(r) { r.len = r.cmd.length; r.ok = r.len <= MAX_CMD && r.cmd.indexOf(S) < 0; r.red = false; r.enchanted = rec.key === "sword"; return r; }
  }

  // ---------- the Creative swap state machine (from warrior-diary v4, plus a verify phase) ----------
  /** env: { isCreative(), sendCmd(text), sendStack(stack, slot) -> bool, verify() -> true|false|null (null = cannot read) }. */
  function newJob(prev, slot, stack) {
    return { phase: "start", ticks: 0, prev: prev, slot: slot, stack: stack, needRestore: false, seen: false,
      done: false, ok: false, msg: "", failMsg: "" };
  }
  function jobFinish(j, ok, msg) { j.done = true; j.ok = ok; j.msg = msg || ""; }
  function stepJob(j, env) {
    if (j.done) return j;
    j.ticks++;
    if (j.phase === "start") {
      if (env.isCreative()) { j.phase = "send"; j.ticks = 0; return j; }
      j.needRestore = true;
      env.sendCmd("/gamemode 1");
      j.phase = "waitCreative"; j.ticks = 0;
    } else if (j.phase === "waitCreative") {
      if (env.isCreative()) {
        if (!j.seen) { j.seen = true; return j; }           // one settle tick: the server switched first, the client follows
        j.phase = "send"; j.ticks = 0;
      } else if (j.ticks > JOB_TIMEOUT_TICKS) {
        jobFinish(j, false, "could not switch to Creative within 3 seconds (cheats must be ON). Nothing was changed.");
      }
    } else if (j.phase === "send") {
      if (!env.sendStack(j.stack, j.slot)) j.failMsg = "the creative slot packet could not be sent.";
      j.phase = j.failMsg ? "settle" : "verify"; j.ticks = 0;
    } else if (j.phase === "verify") {
      var v = null;
      try { v = env.verify(); } catch (e) { v = null; }
      if (v === true) { j.phase = "settle"; j.ticks = 0; }
      else if (v === null && j.ticks >= 4) { j.phase = "settle"; j.ticks = 0; }       // slot unreadable: trust the packet
      else if (j.ticks > VERIFY_TICKS) {
        j.failMsg = "the server never put the item into hotbar slot " + (j.slot - 35) + " (slot packet ignored).";
        j.phase = "settle"; j.ticks = 0;
      }
    } else if (j.phase === "settle") {
      if (j.ticks < 2) return j;
      if (j.needRestore) {
        env.sendCmd("/gamemode " + j.prev);
        j.phase = "waitRestore"; j.ticks = 0;
      } else jobFinish(j, !j.failMsg, j.failMsg);
    } else if (j.phase === "waitRestore") {
      if (!env.isCreative()) jobFinish(j, !j.failMsg, j.failMsg);
      else if (j.ticks > JOB_TIMEOUT_TICKS) {
        jobFinish(j, !j.failMsg, (j.failMsg ? j.failMsg + " " : "") + "Could not switch back automatically: type /gamemode " + j.prev + ".");
      }
    }
    return j;
  }
  function pickGiveSlot(held, selected) {
    if (selected >= 0 && selected < 9 && !held[selected]) return selected;
    for (var i = 0; i < 9; i++) if (!held[i]) return i;
    return -1;
  }

  // ======================================================================================================
  // THE KIT: runs in BOTH worlds (client page and singleplayer server worker). It is converted to text with
  // toString() and injected into the worker, so it must be completely self-contained: no variables from outside,
  // no backslashes, no backticks, no line comments, no section-sign literal (the worker bootstrap forbids them).
  // Every game call goes through step(name, fn) which records OK / FAILED + the exact error for /forge report.
  // ======================================================================================================
  function redsteelKit(ModAPI) {
    var log = {};
    /* The two halves of the attack modifier's UUID. ALWAYS stored as INT tags: a long tag that holds a plain JavaScript Number
       (what v1 did) crashes the item tooltip, because in this game a Java long is a BigInt. */
    var UUID_MOST = 1380189267, UUID_LEAST = 1413563724;
    var SEC = String.fromCharCode(167);
    function step(name, fn) {
      var e = log[name] || (log[name] = { ok: 0, fail: 0, err: "" });
      try { var r = fn(); e.ok++; return r; }
      catch (x) {
        var m = String(x && x.message || x).slice(0, 140);
        e.fail++; e.err = m;
        throw new Error(name + ": " + m);
      }
    }
    function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    function wrap(o) { try { return ModAPI.util.wrap(o) || o; } catch (e) { return o; } }
    function jstr(x) { try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
    function str(s) { return ModAPI.util.str(s); }
    /* an ingredient key is an item name, or name:damage for one particular kind (dye:4 = lapis lazuli). These copies live INSIDE the kit: the kit's text alone is what the server worker gets, so anything it uses must be in it. */
    function nameOfKey(key) { var i = String(key).indexOf(":"); return i < 0 ? String(key) : String(key).slice(0, i); }
    function metaOfKey(key) { var i = String(key).indexOf(":"); return i < 0 ? null : parseInt(String(key).slice(i + 1), 10); }
    function need(obj, name, what) {
      if (!obj || typeof obj[name] !== "function") throw new Error(what + "." + name + " is missing in this client");
      return obj[name].bind(obj);
    }
    function classOf(id) {
      var c = ModAPI.reflect.getClassById(id);
      if (!c) throw new Error(id.split(".").pop() + " class not found");
      return c;
    }
    function newObj(id, argc) {
      var c = classOf(id), ctors = c.constructors || [];
      var f = ctors.filter(function (x) { return x.length === argc; })[0];
      if (!f) throw new Error(id.split(".").pop() + " has no " + argc + "-argument constructor");
      return f;
    }
    function newNbt(id) {
      var f = newObj(id, 0), o = f();
      if (!o) throw new Error("could not construct " + id.split(".").pop());
      return wrap(o);
    }
    function itemRaw(name) {
      return step("item lookup", function () {
        var it = ModAPI.items && ModAPI.items[name];
        if (it) return raw(it);
        var b = ModAPI.blocks && ModAPI.blocks[name];
        if (b) {
          var r = ModAPI.util.getItemFromBlock(raw(b));
          if (r) return raw(r);
          throw new Error("no item for block " + name);
        }
        throw new Error("item or block " + name + " not found (items ready: " + !!(ModAPI.items && ModAPI.items.apple) + ")");
      });
    }
    function makeStack(name, count, meta) {
      var ir = itemRaw(name);
      return step("ItemStack(Item,int,int)", function () {
        var cls = classOf("net.minecraft.item.ItemStack"), tries = [];
        try { var g = cls.getConstructorByArgs("itemIn", "amount", "meta"); if (g) tries.push(g); } catch (e) { /* next */ }
        (cls.constructors || []).forEach(function (f) { if (f.length === 3 && tries.indexOf(f) < 0) tries.push(f); });
        for (var i = 0; i < tries.length; i++) {
          try {
            var st = wrap(tries[i](ir, count, meta));
            if (raw(st.getItem()) === ir) return st;
          } catch (e) { /* the Block constructor has the same shape: try the next one */ }
        }
        throw new Error("no constructor held " + name);
      });
    }
    function setS(tag, k, v) { step("NBT setString", function () { need(tag, "setString", "NBTTagCompound")(str(k), str(v)); }); }
    function setI(tag, k, v) { step("NBT setInteger", function () { need(tag, "setInteger", "NBTTagCompound")(str(k), v); }); }
    function setD(tag, k, v) { step("NBT setDouble", function () { need(tag, "setDouble", "NBTTagCompound")(str(k), v); }); }
    function setB(tag, k, v) { step("NBT setByte", function () { need(tag, "setByte", "NBTTagCompound")(str(k), v); }); }
    function setT(tag, k, v) { step("NBT setTag", function () { need(tag, "setTag", "NBTTagCompound")(str(k), raw(v)); }); }
    /** UUID halves must be non-zero longs. In this game a Java long is a JavaScript BigInt: handing setLong a plain Number
     *  stores a Number inside the NBT and later crashes the item tooltip ("Cannot convert 101007647 to a BigInt" in
     *  UUID.hashCode). So always store an INT tag: the game's own compiled getLong widens it correctly. */
    function setUuid(tag, k, v) { setI(tag, k, v | 0); }
    function setShortOrInt(tag, k, v) {
      try { step("NBT setShort", function () { need(tag, "setShort", "NBTTagCompound")(str(k), v); }); }
      catch (e) { setI(tag, k, v); }
    }
    function addEnchant(stack, tag, name, lvl) {
      var ench = ModAPI.enchantments && ModAPI.enchantments[name];
      try {
        step("ItemStack.addEnchantment", function () {
          if (!ench) throw new Error("enchantment " + name + " not found");
          need(stack, "addEnchantment", "ItemStack")(raw(ench), lvl);
        });
        return;
      } catch (e) { /* manual NBT below */ }
      var ids = { protection: 0, fire_protection: 1, feather_falling: 2, blast_protection: 3, projectile_protection: 4, respiration: 5,
        aqua_affinity: 6, thorns: 7, depth_strider: 8, sharpness: 16, efficiency: 32, power: 48 };
      if (typeof ids[name] !== "number") throw new Error("no id for enchantment " + name);
      var list = null;
      try { if (need(tag, "hasKey", "NBTTagCompound")(str("ench"), 9)) list = need(tag, "getTagList", "NBTTagCompound")(str("ench"), 10); } catch (e) { list = null; }
      var fresh = !list;
      if (!list) list = newNbt("net.minecraft.nbt.NBTTagList");
      var c = newNbt("net.minecraft.nbt.NBTTagCompound");
      setShortOrInt(c, "id", ids[name]);
      setShortOrInt(c, "lvl", lvl);
      step("NBTTagList.appendTag", function () { need(list, "appendTag", "NBTTagList")(raw(c)); });
      if (fresh) setT(tag, "ench", list);
    }
    /** def: { base, name, color, count, atk, ench, unb, dye }. Returns the finished ItemStack (proxy). */
    function buildProduct(def) {
      var stack = makeStack(def.base, def.count || 1, def.meta || 0);
      var tag = newNbt("net.minecraft.nbt.NBTTagCompound");
      var disp = newNbt("net.minecraft.nbt.NBTTagCompound");
      setS(disp, "Name", (def.color ? SEC + def.color : "") + def.name);
      if (typeof def.dye === "number") setI(disp, "color", def.dye);
      setT(tag, "display", disp);
      /* attribute modifiers: the attack bonus (sword, axe) and the armour bonuses (health, knockback resistance, speed). Every one has its own uuid pair. */
      var mods = [];
      if (def.atk) mods.push({ attr: "generic.attackDamage", name: def.name + " damage", amount: def.atk, op: 0, uuid: [UUID_MOST, UUID_LEAST] });
      (def.attrs || []).forEach(function (a) { mods.push({ attr: a.attr, name: def.name + " " + a.attr.split(".").pop(), amount: a.amount, op: a.op || 0, uuid: a.uuid }); });
      if (mods.length) {
        var alist = newNbt("net.minecraft.nbt.NBTTagList");
        mods.forEach(function (m) {
          var mod = newNbt("net.minecraft.nbt.NBTTagCompound");
          setS(mod, "AttributeName", m.attr);
          setS(mod, "Name", m.name);
          setD(mod, "Amount", m.amount);
          setI(mod, "Operation", m.op);
          setUuid(mod, "UUIDMost", m.uuid[0]);
          setUuid(mod, "UUIDLeast", m.uuid[1]);
          step("NBTTagList.appendTag", function () { need(alist, "appendTag", "NBTTagList")(raw(mod)); });
        });
        setT(tag, "AttributeModifiers", alist);
      }
      if (def.unb) setB(tag, "Unbreakable", 1);
      if (def.marker) setB(tag, def.marker, 1);              /* a hidden byte tag: tells this stack from a plain one (see /forge unblock) */
      if (def.hide) setI(tag, "HideFlags", def.hide);       /* 1 = do not list the enchantments in the tooltip */
      step("ItemStack.setTagCompound", function () { need(stack, "setTagCompound", "ItemStack")(raw(tag)); });
      (def.ench || []).forEach(function (e) { addEnchant(stack, tag, e[0], e[1]); });
      return stack;
    }

    /* ----- crafting recipes ----- */
    function manager() {
      return step("CraftingManager.getInstance", function () {
        var c = classOf("net.minecraft.item.crafting.CraftingManager");
        var g = c.staticMethods && c.staticMethods.getInstance;
        var inst = g && typeof g.method === "function" ? g.method() : null;
        if (!inst) { try { inst = c.staticVariables && c.staticVariables.instance; } catch (e) { inst = null; } }
        if (!inst) throw new Error("getInstance is missing");
        return raw(inst);
      });
    }
    function recipeList(instRaw) {
      return step("CraftingManager recipe list", function () {
        var w = wrap(instRaw), l = null;
        try { if (typeof w.getRecipeList === "function") l = w.getRecipeList(); } catch (e) { l = null; }
        if (!l) { try { l = w.recipes; } catch (e) { l = null; } }
        if (!l) { try { l = w.getCorrective().recipes; } catch (e) { l = null; } }
        if (!l || typeof l.size !== "function" || typeof l.add !== "function") throw new Error("the recipe list cannot be reached");
        return l;
      });
    }
    /** Flat ingredient array (width x height, null = empty cell) of ItemStacks; 32767 = any damage value, like vanilla. */
    function ingredientArray(rec) {
      var h = rec.rows.length, w = 0, flat = [];
      rec.rows.forEach(function (r) { if (r.length > w) w = r.length; });
      var cache = {};
      rec.rows.forEach(function (row) {
        for (var i = 0; i < w; i++) {
          var ch = i < row.length ? row.charAt(i) : " ";
          if (ch === " ") { flat.push(null); continue; }
          if (!cache[ch]) { var meta = metaOfKey(rec.ing[ch]); cache[ch] = raw(makeStack(nameOfKey(rec.ing[ch]), 1, meta === null ? 32767 : meta)); }
          flat.push(cache[ch]);
        }
      });
      return { w: w, h: h, flat: flat };
    }
    function registry() {
      /* v3 keeps its OWN registry. v1/v2 used ModAPI.__redsteelDone: if one of them is still loaded, sharing it made this copy
         believe its recipes were already registered, so the old (broken) recipes stayed the only ones. */
      if (!ModAPI.__redsteelDone3) ModAPI.__redsteelDone3 = {};
      return ModAPI.__redsteelDone3;
    }
    /** Recipes that an OLDER copy of this mod registered still hold the broken attack modifier (UUID halves as long tags holding a Number):
     *  the crafting-table result slot crashed the tooltip, and the item cannot be sent to the server. Rewrite both halves as int tags in
     *  every recipe output that has an attack modifier. Idempotent; vanilla recipes have no NBT, so they are untouched.
     *  Returns how many modifiers were rewritten. UNVERIFIED: getRecipeOutput/getTagCompound/getTagList/tagCount/getCompoundTagAt/setInteger. */
    function scrubRecipes(list, from) {
      var n = 0, size = list.size(), i, rcp, out, tag, lst, cnt, j, m;
      for (i = from || 0; i < size; i++) {
        try {
          rcp = wrap(raw(list.get(i)));
          if (!rcp || typeof rcp.getRecipeOutput !== "function") continue;
          out = rcp.getRecipeOutput(); if (!out) continue;
          out = wrap(raw(out));
          if (typeof out.getTagCompound !== "function") continue;
          tag = out.getTagCompound(); if (!tag) continue;
          tag = wrap(raw(tag));
          lst = wrap(raw(tag.getTagList(str("AttributeModifiers"), 10)));
          cnt = lst.tagCount();
          for (j = 0; j < cnt; j++) {
            m = wrap(raw(lst.getCompoundTagAt(j)));
            m.setInteger(str("UUIDMost"), UUID_MOST); m.setInteger(str("UUIDLeast"), UUID_LEAST); n++;
          }
        } catch (e) { /* this recipe cannot be read: leave it alone */ }
      }
      return n;
    }
    /** Looks at recipes added since the last look (another mod, or an older copy of this one, may register later). Cheap when nothing changed. */
    function scrubNew() {
      var list = recipeList(manager()), from = ModAPI.__redsteelScan3 || 0, size = list.size();
      if (size <= from) return 0;
      var n = scrubRecipes(list, from);
      ModAPI.__redsteelScan3 = size;
      return n;
    }
    /** Last line of defence: if an item with a broken attack modifier ever reaches a tooltip again, draw it instead of crashing the game.
     *  The crash report names the function: ModAPI.hooks.methods.nlev_EaglercraftUUID_hashCode (called from AttributeModifier.hashCode). */
    function guardUuidHash() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods, nm = "nlev_EaglercraftUUID_hashCode";
        if (!H || typeof H[nm] !== "function") return "unavailable";
        if (H[nm].__redsteelSafe) return "already installed";
        var orig = H[nm];
        var safe = function () { try { return orig.apply(this, arguments); } catch (e) { return 0; } };
        safe.__redsteelSafe = true;
        H[nm] = safe;
        return "installed";
      } catch (e) { return "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    /** Adds every recipe that is not in the registry yet. Never registers a recipe twice. Returns { ok, total, added, before, after, route, errors }. */
    function registerAll(spec) {
      var done = registry(), res = { ok: false, total: 0, added: 0, before: -1, after: -1, route: "", errors: [], scrubbed: 0 };
      var inst = manager(), list = recipeList(inst);
      res.before = list.size();
      try { res.scrubbed = scrubRecipes(list, 0); } catch (e) { /* not fatal */ }
      spec.forEach(function (rec) {
        if (done[rec.key]) { res.total++; return; }
        try {
          var out = buildProduct(rec.out);
          var ing = ingredientArray(rec);
          var arr = step("ModAPI.array.object", function () { return ModAPI.array.object("net.minecraft.item.ItemStack", ing.flat); });
          var recipe = step("ShapedRecipes constructor", function () {
            var f = newObj("net.minecraft.item.crafting.ShapedRecipes", 4);
            var r = f(ing.w, ing.h, arr, raw(out));
            if (!r) throw new Error("constructor returned nothing");
            return r;
          });
          var n0 = list.size();
          step("recipe list add", function () { list.add(raw(recipe)); });
          var n1 = list.size();
          if (n1 !== n0 + 1) throw new Error("recipe list did not grow (" + n0 + " -> " + n1 + ")");
          done[rec.key] = true; res.total++; res.added++; res.route = "ShapedRecipes + recipe list";
        } catch (e) { res.errors.push(rec.key + " " + String(e && e.message || e).slice(0, 120)); }
      });
      res.after = list.size();
      try { ModAPI.__redsteelScan3 = res.after; } catch (e) { /* ignore */ }
      res.ok = res.total === spec.length && res.errors.length === 0;
      return res;
    }
    return { log: log, step: step, raw: raw, wrap: wrap, jstr: jstr, itemRaw: itemRaw, makeStack: makeStack, buildProduct: buildProduct,
      registerAll: registerAll, scrubNew: scrubNew, guardUuidHash: guardUuidHash, newObj: newObj, classOf: classOf };
  }

  /** Runs inside the singleplayer server worker (after postinit): registers the recipes and answers /redsteelprobe. */
  function redsteelServerMain(makeKit, spec) {
    try {
      var G = typeof globalThis !== "undefined" ? globalThis : self;
      if (G.__redsteelSrv3) return;                      /* v3's own flag: an older copy's __redsteelSrv must not stop us */
      var st = G.__redsteelSrv3 = { state: "waiting", msg: "", info: null, guard: "not tried", scrubbed: 0 };
      var kit = makeKit(ModAPI);
      try { st.guard = kit.guardUuidHash(); } catch (e) { st.guard = "failed"; }
      var attempt = function () {
        if (st.state === "done") return;
        try {
          st.info = kit.registerAll(spec);
          st.scrubbed += st.info.scrubbed || 0;
          st.state = st.info.ok ? "done" : "failed";
          st.msg = st.info.ok ? "" : st.info.errors.join("; ").slice(0, 100);
        } catch (e) { st.state = "failed"; st.msg = String(e && e.message || e).slice(0, 100); }
      };
      ModAPI.addEventListener("bootstrap", attempt);
      ModAPI.addEventListener("serverstart", attempt);
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim();
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          try { if (st.state === "done") st.scrubbed += kit.scrubNew(); } catch (e2) { /* ignore */ }
          if (cmd !== "redsteelprobe") return;
          if (st.state !== "done") attempt();
          var text = "Redsteel server check: " + (st.state === "done"
            ? st.info.total + " recipes registered (" + st.info.route + ", list " + st.info.before + " -> " + st.info.after + ", old recipes repaired " + st.scrubbed + ", crash guard " + st.guard + ")"
            : "NOT registered: " + (st.msg || st.state));
          var mk = ModAPI.util.string || ModAPI.util.str;
          var comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(text));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e) { /* no reply: the client reports "no answer" */ }
      });
      try { if (ModAPI.items && ModAPI.items.apple) attempt(); } catch (e) { /* not bootstrapped yet: the events do it */ }
    } catch (e) { try { console.log("[Redsteel] server code failed: " + e); } catch (e2) { /* ignore */ } }
  }
  /** The text that goes into the worker. */
  function serverSource(spec) {
    return "(" + redsteelServerMain.toString() + ")(" + redsteelKit.toString() + "," + JSON.stringify(spec) + ")";
  }

  // ---------- exports for tests ----------
  var api = {
    RECIPES: RECIPES, INGOT_ITEM: INGOT_ITEM, findRecipe: findRecipe, costOf: costOf, costTimes: costTimes, missingFor: missingFor,
    clearCommands: clearCommands, makeSpec: makeSpec, giveCommand: giveCommand, newJob: newJob, stepJob: stepJob,
    pickGiveSlot: pickGiveSlot, serverSource: serverSource, redsteelKit: redsteelKit, MAX_CMD: MAX_CMD
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  // On-screen status box so a failed start is visible without opening the console.
  /** Each mod's box takes the next row down (8, 46, 84 ... px), so every mod's name and version can be read at once, and a mod that is loaded twice shows up twice. */
  function bannerTop() { try { if (typeof window === "undefined") return 8; var n = (window.__eamBanners || 0) + 1; window.__eamBanners = n; return 8 + (n - 1) * 38; } catch (e) { return 8; } }
  function banner(text, good, tries) {
    try {
      if (typeof document === "undefined") return;
      if (!document.body) {
        if ((tries || 0) < 20) setTimeout(function () { banner(text, good, (tries || 0) + 1); }, 500);
        return;
      }
      var d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = "position:fixed;top:" + bannerTop() + "px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
        "padding:8px 14px;font:14px monospace;color:#fff;border:2px solid #000;max-width:90vw;" +
        "pointer-events:none;background:" + (good ? "#2e7d32" : "#b71c1c");
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { /* ignore */ }
  }

  // ---------- everything below needs the real EaglerForge Injector ModAPI ----------
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.reflect || !ModAPI.util) {
    var why = typeof ModAPI === "undefined" ? "this game has no ModAPI"
      : "ModAPI found, flavour: " + String(ModAPI.flavour) + ", reflect: " + typeof ModAPI.reflect + ", util: " + typeof ModAPI.util;
    if (typeof console !== "undefined") console.log("[Redsteel] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Redsteel loaded but cannot run here: " + why, false);
    return;
  }

  try {
    try {
      ModAPI.meta.title("Redsteel");
      ModAPI.meta.description("A new metal: craft Redsteel ingots, a red 15-damage sword, tools and armor. Type /forge.");
      ModAPI.meta.credits("Eamonn");
    } catch (e) { /* metadata is optional */ }
    ModAPI.require("player");
    ModAPI.require("world");
    try { ModAPI.require("network"); } catch (e) { /* only for the second packet route */ }

    var kit = redsteelKit(ModAPI), SPEC = makeSpec();
    var raw = kit.raw, jstr = kit.jstr;
    var steps = kit.log;                                  // every API step with OK/FAILED, shared with the report
    var free = false;                                     // /forge free
    var job = null, forgeLog = [], ownLines = [];

    function plain(t) { return String(t).replace(/§./g, ""); }
    function say(text) {
      ownLines.push(plain(text)); if (ownLines.length > 150) ownLines.shift();
      try { ModAPI.displayToChat(text); } catch (e) { /* not in a world */ }
    }
    function sendCmd(text) {
      if (text.length > MAX_CMD || text.indexOf(S) >= 0) throw new Error("refused to send a command that is too long or has a section sign: " + text.slice(0, 40));
      ModAPI.player.sendChatMessage(ModAPI.util.str(text));
      cmdSent.push(text);
    }
    var cmdSent = [];
    function inWorld() { return !!(ModAPI.player && ModAPI.world); }
    function record(r) { forgeLog.push(r); if (forgeLog.length > 8) forgeLog.shift(); }
    function mstep(name, fn) { return kit.step(name, fn); }

    // ----- reading chat (same idea as villagetown.js: chat lines list, hook as fallback) -----
    var hookBuf = [];
    function compText(comp) { try { return plain(jstr(ModAPI.util.wrap(raw(comp)).getUnformattedText())); } catch (e) { return ""; } }
    function hookChat() {
      ["nmcg_GuiNewChat_printChatMessage"].forEach(function (nm) {
        try {
          var orig = ModAPI.hooks.methods[nm];
          if (typeof orig !== "function") return;
          ModAPI.hooks.methods[nm] = function ($this, $comp) {
            var r = orig.apply(this, arguments);
            try { hookBuf.push($comp); if (hookBuf.length > 60) hookBuf.shift(); } catch (e) { /* never break the chat */ }
            return r;
          };
        } catch (e) { /* hook not possible */ }
      });
    }
    function chatLinesAll(max) {
      try {
        var gui = ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI);
        var cg = typeof gui.getCorrective === "function" ? gui.getCorrective() : gui;
        var lines = cg.chatLines, n = lines.size(), out = [];
        for (var i = 0; i < n && i < max; i++) {
          var cl = lines.get(i), t = "";
          try { t = compText(cl.getChatComponent()); } catch (e) { t = ""; }
          out.push(t);
        }
        return out.reverse();
      } catch (e) { return null; }
    }
    function chatLines(max) {
      var all = chatLinesAll(max || 60);
      if (all) return { lines: all, how: "chat lines" };
      if (hookBuf.length) return { lines: hookBuf.slice(-(max || 60)).map(compText), how: "hook" };
      return { lines: null, how: "no" };
    }
    function gameReplies(n) {
      var c = chatLines(80);
      if (!c.lines) return null;
      return c.lines.filter(function (t) { return t && ownLines.indexOf(t) < 0; }).slice(-n);
    }
    try { hookChat(); } catch (e) { /* ignore */ }

    // ----- recipes: client side, server side, probe -----
    var reg = { client: null, clientErr: "", tries: 0, inject: "not tried", rearm: 0, probe: { state: "idle", text: "", worlds: 0 },
      guard: "not tried", scrubbed: 0, older: false, olderTold: false };
    try { reg.guard = kit.guardUuidHash(); } catch (e) { reg.guard = "failed"; }
    try { reg.older = !!ModAPI.__redsteelDone; } catch (e) { reg.older = false; }       // v1/v2 registry: an older copy is loaded too

    /* ----- red tint: paint the Redsteel Sword, Over Blade and Redsteel Ingot red WITHOUT a texture pack -----
       A texture pack was the only way to change a sword's picture, and it did not take on the user's game. So the mod does it while the
       game draws the item. Two independent hooks (the hook table is ModAPI.hooks.methods.<package>_<Class>_<method>, as in the crash report):
        1. RenderItem.renderModel(model, color, stack): "color" multiplies the picture, -1 means no tint; for our items it becomes red.
        2. Item.getColorFromItemStack(stack, pass) (and ItemArmor's own version): flat items are drawn with a tint index, and this is the very method
           that colours dyed leather armour; for our items it answers red.
       Ours = a golden sword or Nether brick that carries NBT (only this mod makes those), or a stack named Redsteel Sword / Over Blade /
       Redsteel Ingot. "/forge tint all" paints EVERY item red for a test: if everything turns red the hooks work. UNVERIFIED in the game. */
    var TINT = 0xFFFF3C3C | 0, TINT_RGB = 0xFF3C3C, TINT_NAME = /Redsteel (Sword|Ingot|Block|Pickaxe|Axe|Shovel|Hoe|Bow|Helmet|Chestplate|Leggings|Boots)|Over Blade/, tintOn = true, tintAll = false;
    var FERM_TINTS = [{ re: /Fermented Glowstone/, argb: 0xFFB4F03C | 0, rgb: 0xB4F03C }, { re: /Fermented Redstone/, argb: 0xFFD01818 | 0, rgb: 0xD01818 }, { re: /Fermented Lapis/, argb: 0xFF40E0D0 | 0, rgb: 0x40E0D0 }];   /* sugar is white: lime, crimson; lapis is dark blue: a teal */
    var tintInfo = { state: "not tried", hooked: [], hits: 0, errors: 0, seen: 0, ours: 0, calls: {}, sig: "" };
    var tintCache = typeof WeakMap === "function" ? new WeakMap() : null;
    var goldRaw, brickRaw, refTries = 0;
    function tintRefs() {
      if (goldRaw !== undefined || refTries >= 30) return;
      refTries++;
      try { goldRaw = kit.itemRaw("golden_sword"); brickRaw = kit.itemRaw("netherbrick"); } catch (e) { goldRaw = undefined; brickRaw = undefined; }
    }
    /** 0 = not ours, 1 = a Redsteel item (red), 2 / 3 / 4 = Fermented Glowstone / Redstone / Lapis (lime / crimson / teal), by its display name. */
    function tintName(o) {
      try { var n = kit.jstr(kit.wrap(o).getDisplayName()).replace(/\u00a7./g, ""), i; if (TINT_NAME.test(n)) return 1; for (i = 0; i < FERM_TINTS.length; i++) if (FERM_TINTS[i].re.test(n)) return 2 + i; return 0; } catch (e) { return 0; }
    }
    function isTinted(o) {
      var t = o.$stackTagCompound !== undefined ? o.$stackTagCompound : o.stackTagCompound;
      if (t == null) return false;                              /* no NBT: cannot be one of ours (also true for the baked model argument) */
      var c = tintCache && tintCache.get(o);
      if (c && c.t === t) return c.r;
      tintRefs();
      var it = o.$item !== undefined ? o.$item : o.item;
      var r = (it != null && goldRaw != null && (it === goldRaw || it === brickRaw)) ? 1 : tintName(o);        /* 0, 1 = red, 2 = lime */
      tintInfo.seen++; if (r) tintInfo.ours++;
      if (tintCache) tintCache.set(o, { t: t, r: r });
      return r;
    }
    function installTint() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { tintInfo.state = "unavailable (no hook table)"; return; }
        var draw = Object.keys(H).filter(function (k) { return /_RenderItem_renderModel/.test(k) && typeof H[k] === "function"; });
        var color = Object.keys(H).filter(function (k) { return /_Item(Armor)?_getColorFromItemStack$/.test(k) && typeof H[k] === "function"; });
        draw.forEach(function (k) {
          var orig = H[k];
          if (orig.__redsteelTint) return;
          var wrapped = function () {
            try {
              tintInfo.calls[k] = (tintInfo.calls[k] || 0) + 1;
              var a = arguments, ci = -1, i, o, tv;
              if (tintOn) {
                for (i = 1; i < a.length; i++) if (a[i] === -1) { ci = i; break; }
                if (ci > 0) {
                  if (tintAll) { a[ci] = TINT; tintInfo.hits++; }
                  else for (i = 1; i < a.length; i++) {
                    o = a[i];
                    if (i !== ci && o && typeof o === "object" && (tv = isTinted(o))) { a[ci] = tv === 1 ? TINT : FERM_TINTS[tv - 2].argb; tintInfo.hits++; break; }
                  }
                  if (!tintInfo.sig) tintInfo.sig = k + "(" + Array.prototype.map.call(a, function (x) { return x === null ? "null" : typeof x === "number" ? "int" : typeof x; }).join(",") + ")";
                }
              }
            } catch (e) { tintInfo.errors++; }
            return orig.apply(this, arguments);
          };
          wrapped.__redsteelTint = true;
          H[k] = wrapped; tintInfo.hooked.push(k);
        });
        color.forEach(function (k) {
          var orig = H[k];
          if (orig.__redsteelTint) return;
          var wrapped = function ($this, stack) {
            try {
              tintInfo.calls[k] = (tintInfo.calls[k] || 0) + 1;
              if (tintOn && stack && typeof stack === "object") {
                if (tintAll) { tintInfo.hits++; return TINT_RGB; }
                var cv = isTinted(stack);
                if (cv) { tintInfo.hits++; return cv === 1 ? TINT_RGB : FERM_TINTS[cv - 2].rgb; }
              }
            } catch (e) { tintInfo.errors++; }
            return orig.apply(this, arguments);
          };
          wrapped.__redsteelTint = true;
          H[k] = wrapped; tintInfo.hooked.push(k);
        });
        tintInfo.state = tintInfo.hooked.length ? "hooked " + draw.length + " draw + " + color.length + " colour function(s)"
          : (draw.length + color.length ? "already hooked" : "unavailable (no RenderItem.renderModel / Item.getColorFromItemStack in the hook table)");
      } catch (e) { tintInfo.state = "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    function tintLine() {
      var n = 0, k; for (k in tintInfo.calls) n += tintInfo.calls[k];
      return "red tint " + (tintAll ? "TEST MODE (everything)" : tintOn ? "on" : "off") + ": " + tintInfo.state + "; hooks called " + n + " times; stacks with NBT seen " + tintInfo.seen +
        ", ours " + tintInfo.ours + "; painted " + tintInfo.hits + "; errors " + tintInfo.errors +
        " | worn armour: " + armorInfo.state + ", drawn " + armorInfo.calls + " times, painted " + armorInfo.hits + ", errors " + armorInfo.errors + (armorInfo.fields ? " (" + armorInfo.fields + ")" : "");
    }
    installTint();

    /* ----- worn armour: paint it red on the body too (yours in third person, and other players' that wear it) -----
       The inventory icon and the piece in your hand go through RenderItem (painted above). Armour on a body is drawn by LayerArmorBase.renderLayer(entity, ...,
       armorSlot 1-4), which sets the GL colour from its own fields colorR/colorG/colorB (1.0 each) just before it draws an iron/gold/diamond/chain model. So for a
       Redsteel piece those fields are set to red for the duration of that one call and put back afterwards. The armour texture is grey iron, so it turns red.
       Only players who have this mod loaded see it red (it is drawn on THEIR screen). UNVERIFIED in the real game: the hook name and the field names. */
    var armorInfo = { state: "not tried", calls: 0, hits: 0, errors: 0, fields: "" };
    function slotStack(entity, slot) {
      try {
        var st = kit.wrap(entity).getCurrentArmor(slot - 1);          /* LayerArmorBase uses armorSlot 4..1 for helmet..boots: getCurrentArmor(armorSlot - 1) */
        return st ? kit.raw(st) : null;
      } catch (e) { return null; }
    }
    function installArmorTint() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { armorInfo.state = "unavailable (no hook table)"; return; }
        var keys = Object.keys(H).filter(function (k) { return /_LayerArmorBase_renderLayer$/.test(k) && typeof H[k] === "function"; });
        if (!keys.length) { armorInfo.state = "unavailable (LayerArmorBase.renderLayer not in the hook table)"; return; }
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__redsteelArmor) return;
          var wrapped = function ($this) {
            var restore = null;
            try {
              armorInfo.calls++;
              if (tintOn && $this && typeof $this === "object") {
                var a = arguments, entity = a[1], slot = a[a.length - 1], st = null;
                if (tintAll) st = true; else if (typeof slot === "number" && entity) { st = slotStack(entity, slot); st = st && isTinted(st) === 1; }
                if (st) {
                  var kg = "$colorG" in $this ? "$colorG" : ("colorG" in $this ? "colorG" : null), kb = "$colorB" in $this ? "$colorB" : ("colorB" in $this ? "colorB" : null);
                  if (kg && kb && typeof $this[kg] === "number" && typeof $this[kb] === "number") {
                    restore = { o: $this, kg: kg, kb: kb, g: $this[kg], b: $this[kb] };
                    $this[kg] = 0.24; $this[kb] = 0.24; armorInfo.hits++; armorInfo.fields = kg + "/" + kb;
                  } else armorInfo.fields = "colour fields not found";
                }
              }
            } catch (e) { armorInfo.errors++; restore = restore || null; }
            try { return orig.apply(this, arguments); }
            finally { if (restore) { restore.o[restore.kg] = restore.g; restore.o[restore.kb] = restore.b; } }
          };
          wrapped.__redsteelArmor = true;
          H[k] = wrapped;
        });
        armorInfo.state = "hooked " + keys.length + " armour-draw function(s)";
      } catch (e) { armorInfo.state = "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    installArmorTint();

    /* ----- armour set bonus: all four Redsteel armour pieces worn = Resistance V (no damage from almost anything) + Regeneration III -----
       The armour already has +50 max health per piece, but Minecraft 1.8 caps what armour and enchantments can block (about 96%), so the last step to
       "10 times diamond" is the Resistance effect, applied once when the set is complete and removed when a piece comes off. The effects last
       1,000,000 seconds (so no chat spam every second) and are re-applied quietly every 10 minutes (milk would clear them). /forge bonus off
       turns it off; /forge heal fills the health bar (the new maximum is 420 while your health is still 20). UNVERIFIED: reading armorInventory. */
    var bonusOn = true, bonus = { active: false, at: 0, applied: 0, cleared: 0, read: "not read yet", names: "" };
    var ARMOR_SET = ["Redsteel Boots", "Redsteel Leggings", "Redsteel Chestplate", "Redsteel Helmet"];   /* armorInventory order: boots first */
    function wornSet() {
      try {
        var arr = ModAPI.player.inventory.armorInventory, names = [], ok = true, i, st, nm;
        if (!arr) return null;
        for (i = 0; i < 4; i++) {
          st = arr[i]; nm = "";
          if (st) { nm = kit.jstr(kit.wrap(st).getDisplayName()).replace(/\u00a7./g, ""); }
          names.push(nm || "-");
          if (nm !== ARMOR_SET[i]) ok = false;
        }
        bonus.names = names.join(" | ");
        return ok;
      } catch (e) { return null; }
    }
    function applyBonus(quiet) {
      try {
        sendCmd("/effect @p 11 1000000 4 true");
        sendCmd("/effect @p 10 1000000 2 true");
        sendCmd("/effect @p 13 1000000 0 true");
        if (!quiet) sendCmd("/effect @p 6 1 7");
        bonus.active = true; bonus.at = ticksIn; bonus.applied++;
        if (!quiet) say(S + "aRedsteel armour set complete: Resistance V (almost no damage), Regeneration III and Water Breathing. /forge bonus off turns this off.");
      } catch (e) { bonus.read = "could not send: " + String(e && e.message || e).slice(0, 50); }
    }
    function clearBonus(why) {
      try {
        sendCmd("/effect @p 11 0"); sendCmd("/effect @p 10 0"); sendCmd("/effect @p 13 0");
        bonus.active = false; bonus.cleared++;
        say(S + "7Redsteel set bonus off (" + why + ").");
      } catch (e) { bonus.read = "could not send: " + String(e && e.message || e).slice(0, 50); }
    }
    function armorTick() {
      var worn = wornSet();
      if (worn === null) { bonus.read = "cannot read armorInventory"; return; }
      bonus.read = "ok";
      var want = worn && bonusOn;
      if (want && !bonus.active) applyBonus(false);
      else if (!want && bonus.active) clearBonus(worn ? "you switched it off" : "a piece came off");
      else if (want && bonus.active && ticksIn - bonus.at >= 12000) applyBonus(true);
    }
    /* ----- held-tool bonus: Haste while a Redsteel Pickaxe, Axe, Shovel or Hoe is in your hand -----
       An iron pickaxe digs at speed 6; Haste 40 multiplies mining speed by 1 + 40 x 0.2 = 9, so 54: stone breaks in one tick (it needs 30 x hardness 1.5 = 45)
       and it is faster than a diamond pickaxe with Efficiency V (34).
       Applied a moment after you pick it up, removed 2 seconds after you put it away (so switching tools does not spam the chat), refreshed quietly
       every 10 minutes. /forge bonus off turns it off with the armour bonus. UNVERIFIED: reading the selected hotbar slot. */
    var HASTE_ON = "/effect @p 3 1000000 39 true", HASTE_OFF = "/effect @p 3 0";
    var haste = { active: false, lastHeld: 0, at: 0, applied: 0, cleared: 0, held: "" };
    function heldName() {
      try {
        var n = selectedSlot();
        if (n < 0) return null;
        var st = inv().mainInventory[n];
        if (!st) return "";
        return kit.jstr(kit.wrap(st).getDisplayName()).replace(/\u00a7./g, "");
      } catch (e) { return null; }
    }
    function heldTick() {
      var nm = heldName();
      if (nm === null) { haste.held = "cannot read the hotbar"; return; }
      haste.held = nm || "(empty)";
      var holding = /^Redsteel (Pickaxe|Axe|Shovel|Hoe)$/.test(nm) && bonusOn;
      if (holding) {
        haste.lastHeld = ticksIn;
        if (!haste.active) {
          try { sendCmd(HASTE_ON); haste.active = true; haste.at = ticksIn; haste.applied++; say(S + "a" + nm + " in hand: Haste on (it digs far faster)."); }
          catch (e) { haste.held = "could not send: " + String(e && e.message || e).slice(0, 50); }
        } else if (ticksIn - haste.at >= 12000) {
          try { sendCmd(HASTE_ON); haste.at = ticksIn; } catch (e) { /* ignore */ }
        }
      } else if (haste.active && (!bonusOn || ticksIn - haste.lastHeld >= 40)) {
        try { sendCmd(HASTE_OFF); haste.active = false; haste.cleared++; say(S + "7Haste off (no Redsteel tool in your hand)."); }
        catch (e) { haste.held = "could not send: " + String(e && e.message || e).slice(0, 50); }
      }
    }
    function bonusLine() {
      return "armour set bonus " + (bonusOn ? "on" : "off") + ", " + (bonus.active ? "ACTIVE" : "not active") + ", armour " + bonus.read + (bonus.names ? " [" + bonus.names + "]" : "") +
        ", applied " + bonus.applied + "x, removed " + bonus.cleared + "x; pickaxe Haste " + (haste.active ? "ACTIVE" : "not active") + " (hand: " + (haste.held || "?") + "), applied " + haste.applied + "x, removed " + haste.cleared + "x";
    }
    function registerClient() {
      if (reg.client && reg.client.ok) return;
      reg.tries++;
      try { reg.client = kit.registerAll(SPEC); reg.scrubbed += reg.client.scrubbed || 0; reg.clientErr = reg.client.ok ? "" : reg.client.errors.join("; "); }
      catch (e) { reg.client = null; reg.clientErr = String(e && e.message || e); }
    }
    var serverCode = "";
    function injectServer() {
      try {
        serverCode = serverSource(SPEC);
        var ds = ModAPI.dedicatedServer;
        if (!ds || typeof ds.appendCode !== "function") { reg.inject = "unavailable: ModAPI.dedicatedServer.appendCode is missing"; return; }
        if (ds._wasUsed) { reg.inject = "TOO LATE: the singleplayer server already started before this mod loaded (restart the page, load mods first)"; return; }
        ds.appendCode(serverCode);
        reg.inject = "queued (" + serverCode.length + " chars) for the server worker";
      } catch (e) { reg.inject = "FAILED: " + String(e && e.message || e); }
    }
    /** The worker may be rebuilt for every world and the Injector clears its list after each launch: queue the code again (UNVERIFIED private field). */
    function rearmServer() {
      try {
        var ds = ModAPI.dedicatedServer;
        if (ds && ds._wasUsed && Array.isArray(ds._data) && serverCode && ds._data.indexOf(serverCode) < 0) { ds._data.push(serverCode); reg.rearm++; }
      } catch (e) { /* not possible */ }
    }
    function recipesLine() {
      var c = reg.client, p = reg.probe;
      var cOk = !!(c && c.ok), sOk = p.state === "answered" && /recipes registered/.test(p.text);
      var cText = cOk ? "client " + c.total : "client NO (" + (reg.clientErr || "not tried").slice(0, 70) + ")";
      var sText = sOk ? "server yes" : p.state === "answered" ? "server NO (" + p.text.replace(/^.*check: /, "").slice(0, 70) + ")"
        : p.state === "noanswer" ? "server no answer" : p.state === "unknown" ? "server unknown (chat unreadable)" : "server not checked yet";
      return { text: "crafting recipes registered: " + (cOk && sOk ? "yes" : "no") + " (" + cText + ", " + sText + ")", yes: cOk && sOk };
    }
    var probeTicks = 0, probeDeadline = 0, probeWasIn = false;
    function startProbe() {
      reg.probe = { state: "waiting", text: "", worlds: reg.probe.worlds };
      probeDeadline = Date.now() + PROBE_WAIT_MS;
      try { sendCmd("/redsteelprobe"); } catch (e) { reg.probe.state = "noanswer"; }
    }
    function probeTick() {
      var p = reg.probe;
      if (p.state !== "waiting") return;
      var c = chatLines(40);
      if (c.lines) {
        for (var i = c.lines.length - 1; i >= 0; i--) {
          var at = c.lines[i].indexOf("Redsteel server check:");
          if (at >= 0 && ownLines.indexOf(c.lines[i]) < 0) { p.state = "answered"; p.text = c.lines[i].slice(at); break; }
        }
      }
      if (p.state === "waiting" && Date.now() > probeDeadline) p.state = c.lines ? "noanswer" : "unknown";
      if (p.state !== "waiting") {
        var l = recipesLine();
        say(S + (l.yes ? "a" : "c") + "Redsteel: " + l.text);
        say(S + "7" + (l.yes ? "Craft the ingot in a crafting table: 8 redstone blocks around 1 iron block. Type /forge for the rest."
          : "Crafting may not work. /forge still builds everything with commands. /forge report shows why."));
      }
    }

    // ----- inventory -----
    function stackCount(st) {
      var n = st.stackSize;
      if (typeof n !== "number") { try { n = st.getCorrective().stackSize; } catch (e) { n = 1; } }
      return typeof n === "number" ? n : 1;
    }
    var neededItems = [];
    RECIPES.forEach(function (r) { Object.keys(costOf(r)).forEach(function (k) { if (neededItems.indexOf(k) < 0) neededItems.push(k); }); });
    /** { ok, counts, err }: how many of each ingredient item the player carries (slots 0-35). */
    /** the damage value of a stack (lapis lazuli is dye with damage 4): getItemDamage(), else getMetadata(), else the field; -1 when none can be read (so it never counts as lapis) */
    function damageOf(st) {
      var v;
      try { v = st.getItemDamage(); } catch (e1) { v = undefined; }
      if (typeof v !== "number") { try { v = st.getMetadata(); } catch (e2) { v = undefined; } }
      if (typeof v !== "number") { try { v = st.itemDamage; } catch (e3) { v = undefined; } }
      return typeof v === "number" ? v : -1;
    }
    function readInventory() {
      var out = { ok: false, counts: {}, err: "" };
      try {
        var arr = ModAPI.player.inventory.mainInventory, ids = {};
        if (!arr) throw new Error("mainInventory is missing");
        neededItems.forEach(function (k) { out.counts[k] = 0; try { ids[k] = kit.itemRaw(itemNameOf(k)); } catch (e) { ids[k] = null; } });
        for (var i = 0; i < 36; i++) {
          var st = arr[i];
          if (!st) continue;
          var it = raw(st.getItem());
          neededItems.forEach(function (k) { if (ids[k] && it === ids[k] && (itemMetaOf(k) === null || damageOf(st) === itemMetaOf(k))) out.counts[k] += stackCount(st); });
        }
        out.ok = true;
      } catch (e) { out.err = String(e && e.message || e); }
      return out;
    }
    /** Is this stack a Redsteel Block (a Block of Redstone that carries the hidden marker tag)? Reads the tag; only if the tag cannot be read, the name decides. */
    function isMarked(st) {
      try { var t = st.getTagCompound(); return !!(t && t.hasKey(ModAPI.util.str(BLOCK_MARKER), 1)); }
      catch (e) { try { return /^Redsteel Block$/.test(kit.jstr(kit.wrap(st).getDisplayName()).replace(/\u00a7./g, "")); } catch (e2) { return false; } }
    }
    /** The Redsteel Blocks (carrying the marker tag) the player carries in slots 0-35: { now } built on red sandstone, { old } built on the Block of Redstone (v14); null if unreadable. */
    function markedCounts() {
      try {
        var arr = ModAPI.player.inventory.mainInventory, itNow = kit.itemRaw("red_sandstone"), itOld = kit.itemRaw(LEGACY_BLOCK), c = { now: 0, old: 0 }, i, st, it;
        if (!arr) return null;
        for (i = 0; i < 36; i++) {
          st = arr[i];
          if (!st) continue;
          it = raw(st.getItem());
          if (it !== itNow && it !== itOld) continue;
          if (!isMarked(st)) continue;
          if (it === itNow) c.now += stackCount(st); else c.old += stackCount(st);
        }
        return c;
      } catch (e) { return null; }
    }
    /** How many Redsteel Blocks the player carries in all, or -1 if the inventory cannot be read. */
    function markedBlocks() { var c = markedCounts(); return c ? c.now + c.old : -1; }
    function inv() { return ModAPI.player.inventory; }
    function selectedSlot() {
      var i = inv(), n = i.currentItem;
      if (typeof n !== "number") { try { n = i.getCorrective().currentItem; } catch (e) { n = -1; } }
      return typeof n === "number" && n >= 0 && n < 9 ? n : -1;
    }

    // ----- delivery path A: Creative slot packet -----
    function sendStackPacket(stack, slot) {
      return mstep("send slot packet", function () {
        var pc = ModAPI.mc.playerController;
        if (pc && typeof pc.sendSlotPacket === "function") { pc.sendSlotPacket(raw(stack), slot); return true; }
        var ctor = kit.classOf("net.minecraft.network.play.client.C10PacketCreativeInventoryAction").constructors.filter(function (f) { return f.length === 2; })[0];
        if (ctor && ModAPI.network && typeof ModAPI.network.addToSendQueue === "function") { ModAPI.network.addToSendQueue(ctor(slot, raw(stack))); return true; }
        throw new Error("playerController.sendSlotPacket and network.addToSendQueue are both missing");
      });
    }
    function isCreative() { try { return !!ModAPI.mc.playerController.isInCreativeMode(); } catch (e) { return false; } }
    /** 0 survival, 1 creative, 2 adventure, 3 spectator, or -1 if unknown. */
    function readGameMode() {
      var pc = ModAPI.mc.playerController;
      try { var id = pc.getCurrentGameType().getID(); if (typeof id === "number" && id >= 0 && id <= 3) return id; } catch (e) { /* next */ }
      try {
        if (pc.isInCreativeMode()) return 1;
        if (pc.isSpectatorMode()) return 3;
        var cap = ModAPI.player.capabilities, ae = cap.allowEdit;
        if (ae === undefined) ae = cap.getCorrective().allowEdit;
        if (ae !== undefined) return ae ? 0 : 2;
      } catch (e) { /* unknown */ }
      return -1;
    }
    var gameModeInfo = "not read yet";
    var expectItem = null;                                 // { slotIdx, base } the swap must have produced
    var jobEnv = {
      isCreative: isCreative,
      sendCmd: function (t) { sendCmd(t); },
      sendStack: function (st, slot) { try { return sendStackPacket(st, slot); } catch (e) { return false; } },
      verify: function () {
        if (!expectItem) return null;
        try {
          var s = ModAPI.player.inventory.mainInventory[expectItem.slotIdx];
          if (!s) return false;
          return raw(s.getItem()) === kit.itemRaw(expectItem.base);
        } catch (e) { return null; }
      }
    };
    function packetProbe() {
      var miss = [];
      try {
        var pc = ModAPI.mc.playerController;
        if (!pc || typeof pc.isInCreativeMode !== "function") miss.push("playerController.isInCreativeMode is missing");
        if (!pc || typeof pc.sendSlotPacket !== "function") {
          if (!(ModAPI.network && typeof ModAPI.network.addToSendQueue === "function")) miss.push("no way to send a slot packet");
        }
      } catch (e) { miss.push(String(e && e.message || e)); }
      return miss;
    }
    function tickJob() {
      if (!job) return;
      var j = job;
      try {
        stepJob(j, jobEnv);
        if (j.done) { job = null; j.cb(j.ok, j.msg); }
      } catch (e) {
        job = null;
        say(S + "cSwap failed: " + e + ". If you are stuck in Creative, type /gamemode " + j.prev + ".");
        try { j.cb(false, "error during the swap: " + e); } catch (e2) { /* ignore */ }
      }
    }

    /** Gives count of rec's product. cb(ok, path, detail). Path A first, then path B (/give). */
    function deliver(rec, count, cb) {
      function pathB(reason) {
        var g = giveCommand(rec, count);
        if (!g || !g.ok) { record({ product: rec.key, path: "B", cmd: g ? g.cmd : "", len: g ? g.len : 0, ok: false, note: "no valid /give command" }); cb(false, "B", "no valid /give command for " + rec.key); return; }
        try { sendCmd(g.cmd); } catch (e) { record({ product: rec.key, path: "B", cmd: g.cmd, len: g.len, ok: false, note: String(e) }); cb(false, "B", String(e)); return; }
        record({ product: rec.key, path: "B", cmd: g.cmd, len: g.len, ok: true, note: "A failed: " + reason });
        var lost = [];
        if (rec.key === "sword") lost.push("it uses a Sharpness 36 enchantment instead of the attack bonus (golden sword: red only with the Redsteel texture pack)");
        else if (rec.out.color) lost.push("its name is not red");
        if (rec.out.attrs) lost.push("no extra health, knockback or speed bonus and only the first enchantment (too long for one command)");
        if (g.dropped.length) lost.push("left out: " + g.dropped.join(", "));
        cb(true, "B", "Path A (creative packet) failed at: " + reason + " -> used path B (/give, " + g.len + " characters)" + (lost.length ? ": " + lost.join("; ") : "") + ".");
      }
      var miss = packetProbe();
      if (miss.length) { pathB("step 'creative packet' unavailable: " + miss[0]); return; }
      var stack, slotIdx;
      try {
        var held = [];
        for (var i = 0; i < 9; i++) held.push(!!inv().mainInventory[i]);
        slotIdx = pickGiveSlot(held, selectedSlot());
        if (slotIdx < 0) { pathB("hotbar is full"); return; }
        var def = {}; Object.keys(rec.out).forEach(function (k) { def[k] = rec.out[k]; });
        def.count = count;
        stack = kit.buildProduct(def);
      } catch (e) { pathB(String(e && e.message || e)); return; }
      var mode = isCreative() ? 1 : readGameMode();
      gameModeInfo = mode < 0 ? "unreadable" : String(mode);
      if (mode === 3) { cb(false, "A", "you are in Spectator mode: switch to Survival or Creative first."); return; }
      var note = "";
      if (mode < 0) { mode = 0; note = " (game mode could not be read, Survival restored)"; }
      expectItem = { slotIdx: slotIdx, base: rec.out.base };
      job = newJob(mode, 36 + slotIdx, stack);
      job.cb = function (ok, msg) {
        if (ok) { record({ product: rec.key, path: "A", cmd: "creative packet slot " + (36 + slotIdx), len: 0, ok: true, note: "hotbar " + (slotIdx + 1) }); cb(true, "A", "creative-packet path: red name, enchantments and attributes built in JavaScript. It is in hotbar slot " + (slotIdx + 1) + "."); }
        else pathB("creative path failed at: " + msg + note);
      };
    }

    // ----- /forge -----
    function listRecipes() {
      var have = readInventory();
      say(S + "6Redsteel recipes (craft them in a crafting table, or type /forge <name>):");
      RECIPES.forEach(function (r) {
        if (r.hidden) return;                                /* the same recipe in another shape */
        var c = costOf(r), parts = Object.keys(c).map(function (k) { return c[k] + " " + (k === INGOT_ITEM ? "ingot" : prettyItem(k)); });
        say(S + "7 " + r.key + ": " + parts.join(", ") + "  [" + r.rows.join("|").replace(/ /g, "_") + "]");
      });
      say(S + "7Redsteel Block: 9 ingots (a full 3x3). It is a block of smooth red sandstone (painted red in your hand): the redsteel portal in realm.js needs exactly these, plain redstone blocks do not work. /forge unblock [n] gives 9 ingots per block back.");
      say(S + "7Fermented Glowstone (slimeball + glowstone dust), Fermented Redstone (slimeball + redstone), Fermented Lapis (slimeball + lapis lazuli): each anywhere in the crafting grid, next to each other or not, or /forge fermented, /forge fermentedredstone, /forge fermentedlapis. With Brewing+: in a brewing stand Glowstone adds 16 levels per piece (stack them, a whole stack is used in one round, up to level 128: /brewstep changes the 16), Redstone makes its duration as long as the game can count (about 1,988 days); as the lapis in an enchanting table, Lapis sets the enchantments you get to 32767, and Sharpness, Smite and Bane of Arthropods to 2147483647 (a few are held back: /brewlimits off removes that).");
      say(S + "7Tools and bow: red, no enchantments (no shimmer). Holding a pickaxe, axe, shovel or hoe gives Haste. The bow shoots like any bow (Power would be an enchantment). Iron cannot mine obsidian.");
      say(S + "7Armour: iron model, no enchantments (no shimmer), +100 max health per piece (420 in all). All four worn = Resistance V + Regeneration III + Water Breathing. /forge bonus off, /forge heal.");
      say(S + "7You carry " + (have.ok ? (have.counts[INGOT_ITEM] || 0) + " nether brick/ingot item(s)" : "?? (inventory unreadable: " + have.err + ")") +
        ".  /forge free = skip costs, /forge report = copyable report.");
      if (free) say(S + "e/forge free is ON: nothing is taken.");
    }
    /* ----- /forge unblock: Redsteel Blocks -> 9 ingots each. ORDER MATTERS: the blocks are taken FIRST and the ingots are given only after the inventory shows the blocks are
       really gone (if /clear did nothing, giving ingots anyway would be a free-ingot glitch). If the ingots then cannot be given, the blocks are given back. ----- */
    var unblock = null;                                     /* { n, before, at, tries } while waiting for the blocks to leave the inventory */
    function giveBack(n) {
      deliver(findRecipe("block"), n, function (ok, path, detail) {
        say(ok ? S + "eGave the " + n + " Redsteel Block(s) back." : S + "cCould not give the blocks back either (" + detail + "). Type /forge free, then /forge block " + n + ", to get them back without paying again.");
      });
    }
    function giveIngotsFor(n, afterClear) {
      deliver(findRecipe("ingot"), 9 * n, function (ok, path, detail) {
        if (ok) { say(S + "a" + (9 * n) + " Redsteel Ingot(s) ready (" + path + "). " + detail + (afterClear ? "" : " (free mode: no block was taken)")); return; }
        say(S + "cCould not give the ingots (" + detail + ")." + (afterClear ? " Giving the block(s) back..." : ""));
        if (afterClear) giveBack(n);
      });
    }
    function startUnblock(args) {
      if (!inWorld()) { say(S + "cJoin a world first."); return; }
      if (job || unblock) { say(S + "cBusy: wait a moment."); return; }
      var n = 1;
      if (args[1] !== undefined) {
        n = parseInt(args[1], 10);
        if (!(n >= 1 && n <= 7)) { say(S + "cHow many? 1 to 7 (seven blocks are 63 ingots, one stack), for example /forge unblock 2"); return; }
      }
      if (free) { say(S + "7Free mode: giving the ingots without taking a block."); giveIngotsFor(n, false); return; }
      if ((isCreative() ? 1 : readGameMode()) === 3) { say(S + "cYou are in Spectator mode: switch to Survival or Creative first (nothing was taken)."); return; }     /* the ingots could not be given there */
      var cnt = markedCounts();
      if (!cnt) { say(S + "cCannot read your inventory, so I cannot look for Redsteel Blocks. Use /forge free to skip the check."); return; }
      var have = cnt.now + cnt.old;
      if (have < n) { say(S + "cYou carry " + have + " Redsteel Block(s), not " + n + ". A block you placed and broke again is a plain red sandstone block, which cannot be turned into ingots."); return; }
      var takeNow = Math.min(n, cnt.now), takeOld = n - takeNow;
      try {
        if (takeNow) sendCmd("/clear @p red_sandstone -1 " + takeNow + " {" + BLOCK_MARKER + ":1b}");
        if (takeOld) sendCmd("/clear @p " + LEGACY_BLOCK + " 0 " + takeOld + " {" + BLOCK_MARKER + ":1b}");          /* the old kind (v14) */
      } catch (e) { say(S + "cCould not take the block(s): " + (e && e.message || e)); return; }
      unblock = { n: n, before: have, at: ticksIn + 12, tries: 0 };
      say(S + "7Taking " + n + " Redsteel Block(s)...");
    }
    function unblockTick() {
      if (!unblock || ticksIn < unblock.at) return;
      var u = unblock, now = markedBlocks();
      if (now >= 0 && now <= u.before - u.n) { unblock = null; giveIngotsFor(u.n, true); return; }
      if (u.tries < 3) { u.tries++; u.at = ticksIn + 12; return; }          /* give the game a little more time to answer */
      unblock = null;
      say(S + "cThe game did not take the Redsteel Block(s) (they are still in your inventory), so I gave no ingots. Nothing changed.");
    }
    function forge(args) {
      var sub = String((args && args[0]) || "").toLowerCase();
      if (!sub) { listRecipes(); return; }
      if (sub === "report") { showReport(buildReport()); return; }
      if (sub === "version") {
        say(S + "aRedsteel " + VERSION + S + "7: crash guard " + reg.guard + "; old recipes repaired " + reg.scrubbed + "; older copy loaded: " + (reg.older ? S + "cYES (delete it in Mods)" : "no"));
        say(S + "7" + tintLine());
        say(S + "7" + bonusLine());
        return;
      }
      if (sub === "bonus") {
        var barg = String((args && args[1]) || "").toLowerCase();
        if (barg === "on" || barg === "off") bonusOn = barg === "on";
        say(S + "7" + bonusLine());
        say(S + "7Wearing all four Redsteel armour pieces gives Resistance V, Regeneration III and Water Breathing; holding a Redsteel pickaxe, axe, shovel or hoe gives Haste. Type /forge bonus off or /forge bonus on.");
        return;
      }
      if (sub === "heal") {
        if (!inWorld()) { say(S + "cJoin a world first."); return; }
        try { sendCmd("/effect @p 6 1 7"); say(S + "aHealed: your health bar is full again."); } catch (e) { say(S + "cCould not heal: " + (e && e.message || e)); }
        return;
      }
      if (sub === "tint") {
        var arg = String((args && args[1]) || "").toLowerCase();
        if (arg === "all") {
          tintAll = !tintAll; if (tintAll) tintOn = true;
          say(tintAll ? S + "eTEST: every item AND all worn armour is painted red now. Open your inventory and look at yourself in third person (F5): if EVERYTHING looks red, the red paint works. Type /forge tint all again to stop."
            : S + "aTest mode off: only the Redsteel items are painted.");
          return;
        }
        if (arg === "on" || arg === "off") tintOn = arg === "on";
        say(S + "7Red tint (paints the Redsteel Sword, Over Blade and Ingot red without a texture pack): " + (tintOn ? S + "aon" : S + "coff") + S + "7. Type /forge tint off, /forge tint on, or /forge tint all (test).");
        say(S + "7" + tintLine());
        return;
      }
      if (sub === "probe") { rearmServer(); startProbe(); say(S + "7Asking the server part..."); return; }
      if (sub === "free") {
        free = !free;
        say(free ? S + "c" + S + "lFREE MODE ON: /forge skips the ingredient check and takes nothing. Type /forge free again to stop."
          : S + "aFree mode off: /forge takes ingredients again.");
        return;
      }
      if (sub === "unblock") { startUnblock(args); return; }
      var rec = findRecipe(sub);
      if (!rec) { say(S + "cUnknown product: " + sub + ". Type /forge for the list."); return; }
      if (!inWorld()) { say(S + "cJoin a world first."); return; }
      if (job) { say(S + "cBusy: wait a moment."); return; }
      var n = 1;
      if ((rec.key === "ingot" || rec.key === "block") && args[1] !== undefined) {
        n = parseInt(args[1], 10);
        if (!(n >= 1 && n <= 64)) { say(S + "cHow many? 1 to 64, for example /forge " + rec.key + " 3"); return; }
      }
      var need = costTimes(rec, n);
      if (!free) {
        var have = readInventory();
        if (!have.ok) { say(S + "cCannot read your inventory (" + have.err + "), so I cannot check the cost. Use /forge free to skip the check."); return; }
        var miss = missingFor(need, have.counts);
        if (miss.length) { say(S + "cNot enough for " + n + " " + rec.out.name + ": " + miss.join("; ")); return; }
      }
      say(S + "7Forging " + (n > 1 ? n + " x " : "") + rec.out.name + "...");
      deliver(rec, n, function (ok, path, detail) {
        if (!ok) { say(S + "cFailed (" + path + "): " + detail + (free ? "" : " Nothing was taken.")); return; }
        if (!free) {
          try { clearCommands(need).forEach(function (c) { sendCmd(c); }); }
          catch (e) { say(S + "cGave the item but could not take the ingredients: " + e); return; }
        }
        say(S + "a" + rec.out.name + " ready (" + path + "). " + detail + (free ? " (free mode: nothing taken)" : ""));
      });
    }

    // ----- report panel (same pattern as villagetown.js showReport) -----
    function buildReport() {
      var o = [], now = new Date().toISOString().slice(0, 19);
      o.push("REDSTEEL REPORT " + VERSION + "  " + now);
      o.push("ARMOUR BONUS: " + bonusLine());
      o.push("RED TINT: " + tintLine());
      o.push(" draw signature seen: " + (tintInfo.sig || "(none yet)") + "   hooks wrapped: " + (tintInfo.hooked.join(", ") || "(none)"));
      try { o.push(" item-drawing hook names in this game: " + Object.keys(ModAPI.hooks.methods).filter(function (k) { return /_RenderItem_|_Item(Armor)?_getColorFromItemStack|_LayerArmorBase_/.test(k); }).join(", ")); } catch (e) { o.push(" item-drawing hook names: unreadable"); }
      o.push("CRASH GUARD (UUID hash): " + reg.guard + "   OLD RECIPES REPAIRED: " + reg.scrubbed + "   OLDER COPY LOADED: " + (reg.older ? "YES" : "no"));
      var c = reg.client;
      o.push("RECIPES: " + recipesLine().text);
      o.push(" client: " + (c ? "registered " + c.total + "/" + SPEC.length + ", added now " + c.added + ", list " + c.before + " -> " + c.after + ", via " + (c.route || "-") +
        (c.errors.length ? ", errors: " + c.errors.join("; ") : "") : "NOT registered: " + (reg.clientErr || "not tried")) + " (attempts " + reg.tries + ")");
      o.push(" server inject: " + reg.inject + "; re-queued after leaving a world: " + reg.rearm);
      o.push(" server probe: " + reg.probe.state + (reg.probe.text ? " - " + reg.probe.text : "") + " (worlds probed: " + reg.probe.worlds + ")");
      o.push("GAME MODE reading: " + gameModeInfo + (inWorld() ? "  (now: " + readGameMode() + ")" : ""));
      var inv0 = readInventory();
      o.push("INVENTORY reading: " + (inv0.ok ? "yes  " + Object.keys(inv0.counts).map(function (k) { return k + "=" + inv0.counts[k]; }).join(" ") : "NO (" + inv0.err + ")"));
      var cl = chatLines(10);
      o.push("CHAT reading: " + (cl.lines ? "yes (" + cl.how + ")" : "no"));
      o.push("FREE MODE: " + (free ? "ON" : "off"));
      o.push("API STEPS (OK count / FAILED count + last error):");
      Object.keys(steps).forEach(function (k) {
        var e = steps[k];
        o.push(" " + (e.fail ? "FAILED" : "OK    ") + " " + k + " ok=" + e.ok + " fail=" + e.fail + (e.fail ? "  " + e.err : ""));
      });
      o.push("LAST /forge RESULTS (path A = creative packet, B = /give):");
      if (!forgeLog.length) o.push(" none yet");
      forgeLog.forEach(function (r) { o.push(" " + r.product + " path " + r.path + " " + (r.ok ? "ok" : "FAILED") + " len " + r.len + " cmd: " + r.cmd + (r.note ? "  (" + r.note + ")" : "")); });
      o.push("COMMANDS SENT (newest last): " + (cmdSent.slice(-6).join(" || ") || "none"));
      var rep = gameReplies(10);
      o.push("GAME REPLY LINES (newest last): " + (rep === null ? "chat not readable" : rep.length ? rep.join(" | ") : "none"));
      return o.join("\n");
    }
    var reportKeyHooked = false;
    function closeReport() { var e = document.getElementById("rs-report"); if (e && e.parentNode) e.parentNode.removeChild(e); }
    function showReport(text) {
      try {
        closeReport();
        try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
        var ov = document.createElement("div"); ov.id = "rs-report";
        ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;font:12px monospace;color:#eee";
        var box = document.createElement("div");
        box.style.cssText = "background:#222;border:3px solid #888;width:min(820px,95vw);max-height:92vh;overflow:auto;padding:12px";
        var head = document.createElement("div");
        head.textContent = "Redsteel report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.";
        head.style.cssText = "color:#ffcc44;margin-bottom:6px";
        var pre = document.createElement("pre");
        pre.textContent = text; pre.style.cssText = "white-space:pre-wrap;word-break:break-all;user-select:text;-webkit-user-select:text;margin:6px 0;color:#eee";
        var btn = document.createElement("button"); btn.textContent = "Close"; btn.style.cssText = "font:inherit;padding:4px 12px;cursor:pointer";
        btn.addEventListener("click", closeReport);
        box.appendChild(head); box.appendChild(pre); box.appendChild(btn); ov.appendChild(box); document.body.appendChild(ov);
        if (!reportKeyHooked) {
          reportKeyHooked = true;
          window.addEventListener("keydown", function (e) { if (e.code === "Escape" && document.getElementById("rs-report")) { closeReport(); e.preventDefault(); e.stopPropagation(); } }, true);
        }
      } catch (err) { say(S + "cRedsteel: could not open the report panel (" + err + ")"); }
    }

    // ----- wiring -----
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var parts = m.slice(1).trim().split(/\s+/);
        if (parts[0].toLowerCase() !== "forge") return;
        ev.preventDefault = true;
        forge(parts.slice(1));
      } catch (e) { say(S + "cRedsteel error: " + e); }
    });

    var wasIn = false, ticksIn = 0, lastTry = 0;
    ModAPI.addEventListener("update", function () {
      try {
        var now = inWorld();
        if (!now) {
          if (wasIn) { rearmServer(); job = null; unblock = null; bonus.active = false; haste.active = false; if (reg.probe.state === "waiting") reg.probe.state = "idle"; }
          wasIn = false; ticksIn = 0; return;
        }
        if (!wasIn) { wasIn = true; ticksIn = 0; reg.probe.worlds++; reg.probe = { state: "idle", text: "", worlds: reg.probe.worlds }; }
        ticksIn++;
        if (ticksIn % 100 === 0 && reg.client && reg.client.ok) { try { reg.scrubbed += kit.scrubNew(); } catch (e) { /* ignore */ } }
        if (ticksIn % 20 === 0) { try { armorTick(); } catch (e) { /* never break the game loop */ } }
        if (ticksIn % 10 === 0) { try { heldTick(); } catch (e) { /* never break the game loop */ } }
        if (!reg.older) { try { reg.older = !!ModAPI.__redsteelDone; } catch (e) { /* ignore */ } }
        if (reg.older && !reg.olderTold && ticksIn === 60) {
          reg.olderTold = true;
          say(S + "cAn OLDER Redsteel mod is loaded too. I made its recipes safe, but please open Mods, click Delete next to the older redsteel entry (the one that is not ?v=15), and reload the page.");
        }
        if (!(reg.client && reg.client.ok) && reg.tries < 40 && ticksIn - lastTry >= 10) { lastTry = ticksIn; registerClient(); }
        if (ticksIn === PROBE_DELAY_TICKS) startProbe();
        probeTick();
        try { unblockTick(); } catch (e) { unblock = null; }
      } catch (e) { /* never break the game loop */ }
      try { tickJob(); } catch (e) { /* never break the game loop */ }
    });

    try { registerClient(); } catch (e) { /* retried in the update loop */ }
    injectServer();
    banner("Redsteel " + VERSION + " loaded. Type /forge", !reg.older);
    if (reg.older) banner("An OLDER Redsteel is loaded too: open Mods and Delete the older redsteel entry, then reload.", false);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Redsteel] failed to start", err);
    banner("Redsteel failed to start: " + err, false);
  }
})();
