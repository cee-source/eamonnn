/*
 * Brewing+ v13 - an EaglerForge mod for EaglercraftX 1.8.8.
 * v10 = v9 without the one dollar sign that v9's server text had (in /brewstep's digit check). The real-game helper ran the dollar-free file: Leaping I + 3 Fermented Glowstone gives level 49 after one round. The
 * v9 file with the dollar sign was the one that did nothing for the user. The text that goes into the worker must contain no dollar sign (a test enforces it).
 *
 * GLOWSTONE DUST MAKES A POTION ONE LEVEL STRONGER EVERY TIME, WITHOUT A LIMIT.
 *   In a brewing stand the game itself makes level II with the first dust. Every further dust makes the potion one level stronger: III, IV, V ... up to level 128 (the game keeps the level in one byte).
 *   One round is 20 seconds, like every brewing round. Two dust in the ingredient slot are two rounds (II, then III), three dust are three rounds (IV), and so on.
 *   The duration stays what it was. Splash potions stay splash potions, the colour stays, and a line "Level N" is added to the tooltip.
 *   A potion without an effect (a water bottle, an awkward, mundane or thick potion) is NOT touched: glowstone does what it always did to those.
 *
 * FERMENTED GLOWSTONE: a slimeball and a glowstone dust in the crafting grid make Fermented Glowstone (Redsteel v16 adds that recipe: a SUGAR item with a name and the hidden tag FermentedGlowstone, painted lime).
 *   In the ingredient slot of a brewing stand it does what a glowstone dust does, but each piece adds FERM_STEP (16) levels instead of one, and a whole STACK is used in one 20-second round: as many pieces as the
 *   bottle that needs the most of them needs to reach the top (the rest stay in the slot), every effect of every bottle raised by the levels of the pieces used, never above the top. So Fermented Glowstone STACKS:
 *   8 pieces take a level I potion to level 128, and a potion that is at level 100 only needs 2. /brewstep <1-127> changes what a piece adds (per world), /brewstep max = 127 makes one piece enough (the old rule
 *   of v5-v8: one piece, straight to the top), /brewstep default = 16. A potion that is already at the top is left alone.
 *   Why level 128 and not 1000: the game keeps a potion effect's level in ONE BYTE (in the item data and in the network packets), so 127 (= level 128) is the most a potion can say. Instant Health and Instant
 *   Damage stop at level 29: above that the game's own arithmetic (4 or 6 shifted left by the level) overflows to zero and they would heal or hurt for nothing.
 *   Sugar is the ingredient the game's own brewing leaves alone on a potion that has an effect (it only changes an AWKWARD potion), so the game does not use it up first. (An awkward potion in the same
 *   stand would make the game turn it into a swiftness potion with the fermented sugar: keep awkward potions out of the stand.)
 *
 * FERMENTED REDSTONE (slimeball + redstone, from Redsteel): in the ingredient slot of a brewing stand it sets the DURATION of every effect to the longest the game can count (2,147,483,647 ticks, about 1,988 days,
 *   shown as 1789569:42), one round, one used. The level is not touched, so with Fermented Glowstone (the level) a potion can be level 128 for years. Instant Health and Instant Damage keep their duration of 1:
 *   that is what makes them instant. (A potion's LEVEL cannot go past 128: the game keeps it in one byte, in the item AND in the packet that tells your screen about the effect, so a level of 1000 would arrive
 *   on your screen as a negative number and break jumping and mining. The duration is a whole number, so it has room.)
 * FERMENTED LAPIS (slimeball + lapis lazuli, from Redsteel): a lapis lazuli with a hidden tag. Put it in the lapis slot of an ENCHANTING TABLE (it counts as lapis, one to three are used) and enchant as usual: the
 *   enchantments you get are set as high as the game can read: an enchantment level is stored as a short, so 32767. Sharpness, Smite and Bane of Arthropods go further, to 2,147,483,647: the real level is kept in
 *   a whole-number tag (LvlBig) next to the short (which stays at 32767, so a game without the hook below still reads a big, valid level), and the damage hook (below) adds the difference. While the LIMITS are ON
 *   (the default) a few enchantments are held back where more would break things: Looting and Fortune stop at 100, Knockback and Punch at 20, Blast Protection at 6, Lure and Luck of the Sea at 3, and the
 *   one-level ones (Aqua Affinity, Silk Touch, Flame, Infinity) stay at 1. /brewlimits off removes the limits (and some of those can freeze the game). Enchanted books too (without LvlBig).
 *   How: the mod wraps the PUBLIC ContainerEnchantment.enchantItem in the server (found by the end of its name): it looks at the lapis slot BEFORE the game's own enchanting, lets the game enchant, and only if that
 *   worked and the lapis was fermented, raises the enchantments of the item (or the stored ones of a book). VERIFIED in the real game (the user got level 1000 with v6).
 *   The big levels (v7): the server wraps the public EnchantmentHelper.getModifierForCreature (the game's name for it may be func_152377_a: both are looked for), the game's own damage bonus for an attack, and adds
 *   (LvlBig - short) x the worth of one level (Enchantment.calcDamageByCreature(1, kind)) for every damage enchantment of the held item. The CLIENT shows the real number: while the game builds an item's tooltip
 *   (ItemStack.getTooltipImpl, which is hooked only to remember the stack) the translation of "enchantment.level.32767" becomes the LvlBig of the matching enchantment. UNVERIFIED in the real game: both hook names,
 *   Enchantment.getEnchantmentById, calcDamageByCreature. If the damage hook is not found nothing is written to LvlBig and Sharpness is a plain 32767; /brewcheck says which.
 *
 * ANY LEVEL (v12): /brewlevel sets the level of what you hold, to any number you type. A potion in your hand: /brewlevel 1000 (every effect), /brewlevel 1000 30 (and 30 minutes), an item with
 *   enchantments: /brewlevel 1000000000000 (every enchantment) or one enchantment: /brewlevel sharpness 1000000000000 (added when the item does not have it). It is a command of the server part (processcommand),
 *   it changes the stack in your hand and the game syncs it. WHAT THE GAME CAN DO WITH THE NUMBER: a potion effect's level is a whole number on the server but ONE BYTE in the item and in the packet that tells your
 *   screen about it, so the item keeps Amplifier (at most 127) and AmplifierBig (the real whole number, up to 2,147,483,646 = the biggest the game can add 1 to), and when you DRINK the potion the mod hooks
 *   ItemPotion.onItemUseFinish and adds the same effect again with the big whole number (the game's addPotionEffect keeps the bigger one): Strength, Speed, Slowness, Weakness, Health Boost, Absorption,
 *   Regeneration, Resistance, Poison, Wither ... get it. NOT: haste, mining fatigue and jump boost (your own screen works those out from the byte: they stop at 128), instant health and damage (the game's
 *   arithmetic overflows above 29), thrown (splash) potions. An enchantment level can be any number up to 1e300: the item keeps the short (at most 32767) that the game reads and LvlBig (a double); Sharpness,
 *   Smite and Bane of Arthropods use the whole number for their damage (v7's hook on EnchantmentHelper func_152377_a); every other enchantment is shown with the number but works as 32767 at most (its formulas
 *   would overflow or throw above that: Protection, Efficiency ... saturate long before). The risky ones (Looting, Fortune, Knockback, Punch, Blast Protection, Lure, Luck of the Sea and the one-level ones) are
 *   held back by /brewlimits while it is ON.
 *
 * THE STAND TALKS (v13): the real-game helper could not reproduce "a Fermented stand does nothing", so the stand now says by itself in the chat (to every player, only for Fermented ingredients, only when it
 *   changes) when a round starts, when it is done, why it will not start (nothing to raise, with the bottles; an ingredient that is named or tagged like a Fermented one but is not; an error), /brewtalk off
 *   silences it. STRENGTH: the game caps the player's attack damage at 2048 (generic.attackDamage is a RangedAttribute): liftCaps() lifts that one cap in the worker (measured: level 999,999 hits for 2,600,002).
 *   /brewing report reads the chat through the wrapper's own chatLines (getCorrective() hands out a raw object: measured).
 *
 * STACKING (v8): in the base game the enchanting table refuses an item that is already enchanted (ItemStack.isItemEnchantable is false for it, so the table offers nothing). Now it offers, and what it adds goes on top:
 *   new enchantments are added; the same enchantment gets its levels ADDED UP (never above the ceiling: the limits' caps while /brewlimits is ON, 32767, or for Sharpness / Smite / Bane of Arthropods 2,147,483,647
 *   when the damage hook is in place). HOW: the game's isItemEnchantable is tiny and probably compiled away (no hook), so instead ContainerEnchantment.onCraftMatrixChanged (the method that works out the offers: a
 *   public override, so it is in the hook table) is wrapped, in the server AND in the page (the screen has its own copy that would zero the offers): while it runs, the item in the table is handed over WITHOUT its
 *   tag (setTagCompound(null)) and the very same tag object is put back in a finally (tried twice, reported if it fails). The game's detectAndSendChanges, which tells the player's screen what is in the table
 *   and is called from inside it, gets the real tag back for its duration, so the screen never sees the bare item. The enchanting itself is the game's own: ContainerEnchantment.enchantItem adds the table's
 *   enchantments to the list (ItemStack.addEnchantment appends without looking, so an enchantment can be in the list twice) and the existing wrapper then merges the repeats into one entry each. A book that is
 *   already enchanted stays refused (the game's ItemEnchantedBook.isItemEnchantable is always false). /brewstack on|off turns it on and off (per world; ON when a world starts). UNVERIFIED in the real game:
 *   the hook names ..._ContainerEnchantment_onCraftMatrixChanged / _detectAndSendChanges, Container.getSlot on the screen's container, that the screen's offers really are refreshed by the server. /brewcheck
 *   (line 2) and /brewing (the screen's half) say which of them were found.
 *
 * WHY v2: v1 hooked the game's own canBrew and brewPotions. In a real game that stopped at the game's own level II and nothing more (cause not confirmed: those two methods are PRIVATE in the game's source,
 *   and a private method is probably never reached through the hook table). v2 does not touch them.
 *
 * HOW: brewing is done by the singleplayer SERVER, which runs in a separate worker. ModAPI.dedicatedServer.appendCode(code) puts code into that worker before it starts (the same way redsteel.js registers its recipes).
 *   There the mod wraps the PUBLIC TileEntityBrewingStand.update through ModAPI.hooks.methods (found by the end of its name). The game's own update runs first, always. Then, for the stand that was just updated:
 *     - if the ingredient is glowstone dust, the game itself is NOT brewing (brewTime, getField(0), is 0: the game found nothing to do) and a bottle holds a potion with an effect, a timer of 400 ticks runs for that stand
 *       (the brewing arrow shows it: setField(0, ...), which the game resets every tick by itself; on the tick when the timer starts, the bottles change or a round ends the arrow is left alone so the game can start a brew of its own);
 *     - when the timer ends, every such potion is raised by one level (the effects are written as "CustomPotionEffects": Id, Amplifier + 1, the same Duration) and ONE dust is used.
 *   Nothing is ever hooked that the game uses to decide what a brew does, so the game's own brewing (and hoppers, and every other ingredient) is untouched; if anything in the mod's own code fails, nothing happens to the items.
 *   How the effects of a normal potion are read is decided by a self-test (regeneration 8193 must give effect 10 amplifier 0, 8225 amplifier 1), among: PotionHelper.getPotionEffects(meta, 0), ItemPotion.getEffects1(meta), ItemPotion.getEffects(meta).
 *   Items are recognised by the game's item objects, or by their unlocalized names (item.potion, item.yellowDust) when the objects cannot be compared.
 *   UNVERIFIED in the real game: the hook name (TileEntityBrewingStand.update), the NBT methods in the worker, the three ways of reading the effects. /brewing and /brewcheck say exactly which step failed.
 *
 * MEASURED IN THE REAL GAME (a helper ran v2 there; eaglerforge-mod/realgame/BREWING-REPORT.md): v2 had TWO bugs. (1) The game already hands out WRAPPED objects, and ModAPI.util.wrap() of a wrapped object gives
 *   back an object without methods ("stack.getUnlocalizedName is not a function"): wrap() now leaves wrapped objects alone. (2) see below (getPotionID). The update hook is found and called for every stand (24,020 calls for 8 stands in 130 s); the game's own first level II, thick
 *   potions, extended potions and splash potions all happen as in the base game; PotionHelper.getPotionEffects(meta, 0) works and returns the effects, but a PotionEffect there has NO getPotionID() (the compiler drops
 *   methods nothing calls: v2 asked for it and gave up), only the fields potionID, amplifier, duration; ItemPotion.getEffects and getEffects1 do not exist; the items are recognised by their unlocalized names.
 *   v4 has both fixes (v3 had only the second one and still stopped at level II in the real game): wrap() leaves wrapped objects alone, and a number is read from the fields first and the methods as a second way, for
 *   the effects and for the potion's damage value.
 *
 * Levels above IV: the game has no words for them ("potion.potency.4" would show); a hook on StatCollector.translateToLocal turns those into numerals (V, VI, ... CXXVIII).
 *
 * NO COMMAND NEEDED TO SEE IF IT WORKS: five seconds after you join a world the mod asks its server part by itself and one line appears in the chat: green "Brewing+ is ready: it watches every brewing
 *   stand", or red "Brewing+ is NOT ready ...". (If the server part is not running at all, the game says "Unknown command" instead.) A second copy of Brewing+ in your Mods list (for example an older version
 *   that was never deleted) used to be refused with a red box that is gone after 12 seconds, while the OLD copy kept running (v2 stops at level II): now the refused copy says so in the chat as well.
 *
 * COMMANDS (typed in chat):
 *   /brewing     says whether the server part was queued, and asks it what it found (the answer is four lines in the chat)
 *   /brewlimits [on|off]   the safety limits on a few enchantments (server part)
 *   /brewstack  [on|off]   whether an enchanted item can go back into the enchanting table (server part)
 *
 * A hook's argument is RAW and what the game's methods return is already WRAPPED: only a raw object may be passed to ModAPI.util.wrap (the page's cw() and the server's wrap() both leave wrapped objects alone).
 *
 * It sends no commands, reads no files, never touches the network.
 */
(function () {
  "use strict";

  var S = "\u00a7";
  var VERSION = "v13";
  var MAX_AMP = 127;                       /* a potion effect's amplifier is a BYTE in the game's data: level 128 is the top */
  var ROUND_TICKS = 400;                   /* a brewing round, as in the game: 20 seconds */
  var DURATION_MAX = 2147483647;           /* Fermented Redstone: the biggest whole number the game can count, 2,147,483,647 ticks = about 1,988 days (shown as 1789569:42) */
  var FERM_STEP = 16;                      /* Fermented Glowstone: the levels each piece adds to a potion (8 pieces reach level 128 from level 1); /brewstep changes it per world */
  var SHORT_MAX = 32767;                   /* Fermented Lapis: an enchantment level is stored as a SHORT in the game: 32767 is the most the game's own save format and readers take */
  var BIG_LEVEL = 2147483647;              /* Sharpness, Smite and Bane of Arthropods can go further: the real level is kept in a whole-number tag (LvlBig) next to the short, and the damage is worked out from it */

  /* ---------------------------------------------------------------- pure helpers (exported for tests) ---------- */
  /** 1 -> I, 4 -> IV, 128 -> CXXVIII. */
  function roman(n) {
    var given = n;
    n = Math.floor(n);
    if (!(n >= 1 && n <= 3999)) return String(given);
    var t = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]], o = "", i;
    for (i = 0; i < t.length; i++) while (n >= t[i][0]) { o += t[i][1]; n -= t[i][0]; }
    return o;
  }

  /* ---------------------------------------------------------------- the server part ----------
   * This function is turned into text (toString) and put into the server worker: it can use NOTHING from outside itself except what it is given, and its text must not contain
   * a backslash, a backtick, two slashes in a row or a section sign (the Injector pastes it into the worker's source). Block comments are fine. */
  function brewServerMain(spec) {
    try {
      var G = typeof globalThis !== "undefined" ? globalThis : self;
      if (G.__brewPlus13) return;
      var st = G.__brewPlus13 = { state: "waiting", hooked: [], keys: "", err: "", updates: 0, stands: 0, rounds: 0, fermented: 0, raised: 0, maxed: 0, enchState: "not tried", enchHooked: [], enchKeys: "", enchCalls: 0, enchBoosted: 0, enchLast: "", enchErr: "", bigState: "not tried", bigHooked: [], bigKeys: "", bigCalls: 0, bigApplied: 0, bigErr: "", limits: true, talk: true, talkErr: "", capText: "not tried", capDone: false, potState: "not tried", potHooked: [], potKeys: "", potCalls: 0, potApplied: 0, potErr: "", lvlSet: 0, lvlErr: "", why: "", whyNot: "", step: spec.step || 16, fermPieces: 0, stack: true, stackState: "not tried", stackHooked: [], stackSend: [], stackKeys: "", stackSeen: 0, stackMerged: 0, stackErr: "", loreErr: "", last: "", scan: "", route: "", routeErr: "", itemRoute: "", noField: 0, fieldErr: "" };
      var MAXAMP = spec.maxAmp, ROUND = spec.round, DURMAX = spec.durMax, SHORTMAX = spec.shortMax, BIGLV = spec.bigLevel, SUFFIX = "_TileEntityBrewingStand_update", ESUFFIX = "_ContainerEnchantment_enchantItem", BSUFFIXES = ["_EnchantmentHelper_getModifierForCreature", "_EnchantmentHelper_func_152377_a"], CSUFFIX = "_ContainerEnchantment_onCraftMatrixChanged", DSUFFIX = "_ContainerEnchantment_detectAndSendChanges";
      var BIGMAX = 1e300, POTMAX = 2147483646, CLIENTFX = [3, 4, 8], PSUFFIX = "_ItemPotion_onItemUseFinish";
      var states = new WeakMap(), step = "", SECX = String.fromCharCode(167);
      function at(name) { step = name; }
      function msg(e) { return String(e && e.message || e).slice(0, 100); }
      function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
      /* MEASURED in the real game: the game already hands out WRAPPED objects (stand.getStackInSlot(i), list.get(i), stack.getTagCompound() ...), and ModAPI.util.wrap() of a wrapped object gives back an object
         WITHOUT methods (the error is: stack.getUnlocalizedName is not a function). A wrapped object has getRef(), a raw one has not: only raw ones are wrapped. */
      function wrap(o) { try { if (o && typeof o.getRef === "function") return o; return ModAPI.util.wrap(o) || o; } catch (e) { return o; } }
      function str(s) { var f = ModAPI.util.str || ModAPI.util.string; return f(s); }
      function jstr(x) { try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
      function need(obj, name) { if (!obj || typeof obj[name] !== "function") throw new Error(name + " is missing"); return obj[name].bind(obj); }
      function classOf(id) { var c = ModAPI.reflect.getClassById(id); if (!c) throw new Error(id.split(".").pop() + " class not found"); return c; }
      function newObj(id, argc) {
        var c = classOf(id), f = (c.constructors || []).filter(function (x) { return x.length === argc; })[0];
        if (!f) throw new Error(id.split(".").pop() + " has no " + argc + "-argument constructor");
        return f;
      }
      function newNbt(id) { var o = newObj(id, 0)(); if (!o) throw new Error("could not construct " + id.split(".").pop()); return wrap(o); }
      function count(stack) {
        var n = stack.stackSize;
        if (typeof n !== "number") { try { n = stack.getCorrective().stackSize; } catch (e) { n = 1; } }
        return typeof n === "number" ? n : 1;
      }

      /* --- what is in a bottle or the ingredient slot --- */
      var itemCache = {};
      function itemOf(name) {
        if (itemCache[name]) return itemCache[name];
        var it = ModAPI.items && ModAPI.items[name], r = it ? raw(it) : null;
        if (r) itemCache[name] = r;
        return r;
      }
      /* the game's item objects when both can be had, else the unlocalized names */
      function isItem(stack, name, unloc) {
        var want, have = null, u;
        if (!stack) return false;
        want = itemOf(name);
        try { have = raw(stack.getItem()); } catch (e) { have = null; }
        if (want && have) { if (!st.itemRoute) st.itemRoute = "item objects"; return have === want; }
        u = jstr(stack.getUnlocalizedName());
        if (!u) throw new Error("cannot tell whether a stack is " + name);
        st.itemRoute = "unlocalized names";
        return u === unloc;
      }
      function slot(stand, i) { var s = need(stand, "getStackInSlot")(i); return s ? wrap(s) : null; }
      /* One short line about a stack, for /brewcheck and the report: its name, how many, its damage value, and the tags that matter with their TYPE (a marker that is there but is not a byte is not seen by the mod). */
      var TAGKEYS = ["FermentedGlowstone", "FermentedRedstone", "FermentedLapis", "display", "ench", "CustomPotionEffects"];
      var TAGTYPES = [[1, "byte"], [2, "short"], [3, "int"], [4, "long"], [5, "float"], [6, "double"], [8, "string"], [9, "list"], [10, "compound"]];
      function tagKind(tag, key) {
        var i;
        for (i = 0; i < TAGTYPES.length; i++) if (tag.hasKey(str(key), TAGTYPES[i][0])) return TAGTYPES[i][1];
        return "";
      }
      function describe(stack) {
        var u = "?", n = "?", m = "?", tag, marks = [], i, kind, has = false;
        if (!stack) return "empty";
        try { u = jstr(stack.getUnlocalizedName()); } catch (e1) { u = "no name"; }
        try { n = count(stack); } catch (e2) { n = "?"; }
        try { m = metaOf(stack); } catch (e3) { m = "?"; }
        try {
          if (stack.hasTagCompound()) {
            has = true; tag = wrap(stack.getTagCompound());
            for (i = 0; i < TAGKEYS.length; i++) { kind = tagKind(tag, TAGKEYS[i]); if (kind) marks.push(TAGKEYS[i] + ":" + kind); }
          }
        } catch (e4) { marks.push("tag unreadable"); }
        return u + " x" + n + " dmg " + m + (marks.length ? " tag{" + marks.join(",") + "}" : has ? " tag{no known keys}" : " no tag");
      }

      /* --- the effects of a potion --- */
      /* A number from a wrapped game object: the plain field first, then the method. MEASURED in the real game: PotionEffect has NO getPotionID there (the compiler drops the methods nothing calls), but its fields
         potionID, amplifier and duration read fine; the same may hold for other methods, so every read here has a second way. */
      function numOf(o, field, method, what) {
        var v;
        try { v = o[field]; } catch (e1) { v = undefined; }
        if (typeof v === "number") return v;
        try { v = o[method](); } catch (e2) { v = undefined; }
        if (typeof v === "number") return v;
        throw new Error("cannot read " + what);
      }
      function metaOf(stack) {
        var v;
        try { v = stack.getMetadata(); } catch (e1) { v = undefined; }
        if (typeof v === "number") return v;
        try { v = stack.getItemDamage(); } catch (e2) { v = undefined; }
        if (typeof v === "number") return v;
        try { v = stack.itemDamage; } catch (e3) { v = undefined; }
        if (typeof v === "number") return v;
        throw new Error("cannot read a potion's damage value");
      }
      function listOf(list) {
        var out = [], n, i, e;
        if (!list) return null;
        list = wrap(list); n = list.size();
        for (i = 0; i < n; i++) {
          e = wrap(list.get(i));
          out.push({ id: numOf(e, "potionID", "getPotionID", "a potion effect's id"), amp: numOf(e, "amplifier", "getAmplifier", "a potion effect's level"), dur: numOf(e, "duration", "getDuration", "a potion effect's duration") });
        }
        return out;
      }
      var reader = null;
      /* the first of the ways to read a normal potion's effects that passes the self-test (regeneration 8193 = effect 10, amplifier 0; 8225 = amplifier 1) */
      function chooseReader() {
        var cands, k, errs = [], a, b, ok;
        if (reader) return reader;
        cands = [
          ["PotionHelper.getPotionEffects(meta, 0)", function (meta) {
            var c = classOf("net.minecraft.potion.PotionHelper"), g = c.staticMethods && c.staticMethods.getPotionEffects;
            if (!g || typeof g.method !== "function") throw new Error("not a static method here");
            return g.method(meta, 0);
          }],
          ["ItemPotion.getEffects1(meta)", function (meta) { return need(wrap(raw(ModAPI.items.potion)), "getEffects1")(meta); }],
          ["ItemPotion.getEffects(meta)", function (meta) { return need(wrap(raw(ModAPI.items.potion)), "getEffects")(meta); }]
        ];
        for (k = 0; k < cands.length; k++) {
          try {
            a = listOf(cands[k][1](8193)); b = listOf(cands[k][1](8225));
            ok = a && b && a.length === 1 && b.length === 1 && a[0].id === 10 && a[0].amp === 0 && b[0].id === 10 && b[0].amp === 1;
            if (ok) { reader = cands[k][1]; st.route = cands[k][0]; st.routeErr = ""; return reader; }
            errs.push(cands[k][0] + ": wrong answer " + JSON.stringify(a) + " and " + JSON.stringify(b));
          } catch (e) { errs.push(cands[k][0] + ": " + String(e && e.message || e).slice(0, 60)); }
        }
        st.routeErr = errs.join(" | ").slice(0, 300);
        throw new Error("no way to read a potion's effects (" + st.routeErr + ")");
      }
      /* The highest amplifier an effect can usefully have. The game stores it in one byte (127 = level 128). Instant Health (id 6) and Instant Damage (id 7) work it out as 4 or 6 shifted left by the amplifier,
         and an int overflows: from amplifier 29 on they heal or hurt for NOTHING, so those two stop at 28 (level 29). */
      function instant(id) { return id === 6 || id === 7; }
      function topOf(id) { return instant(id) ? 28 : MAXAMP; }
      /* What the ingredient slot holds: "glow" = glowstone dust (one level up), "fglow" = Fermented Glowstone (every effect to the top level), "fred" = Fermented Redstone (every effect for the longest time),
         "" = anything else. The fermented ones are sugar with a hidden byte tag; plain sugar, or sugar with another tag, is nothing. */
      function kindOf(stack) {
        var tag;
        if (isItem(stack, "glowstone_dust", "item.yellowDust")) return "glow";
        if (!isItem(stack, "sugar", "item.sugar")) return "";
        try { tag = wrap(stack.getTagCompound()); } catch (e) { return ""; }
        if (!tag) return "";
        if (tag.hasKey(str("FermentedGlowstone"), 1)) return "fglow";
        if (tag.hasKey(str("FermentedRedstone"), 1)) return "fred";
        return "";
      }
      /* [{ id, amp, dur, tag }] (tag = the NBT compound when they are custom effects), or null when the potion has none (a water bottle ...) */
      function effectsOf(stack) {
        var tag = null, out = [], list, i, n, c, got;
        at("reading a potion's NBT");
        try { if (stack.hasTagCompound()) tag = wrap(stack.getTagCompound()); } catch (e1) { tag = null; }
        if (tag && tag.hasKey(str("CustomPotionEffects"), 9)) {
          list = wrap(tag.getTagList(str("CustomPotionEffects"), 10)); n = list.tagCount();
          for (i = 0; i < n; i++) {
            c = wrap(list.getCompoundTagAt(i));
            out.push({ id: c.getByte(str("Id")), amp: c.getByte(str("Amplifier")), dur: c.getInteger(str("Duration")), tag: c });
          }
          if (out.length) return out;
        }
        at("reading a potion's effects");
        got = listOf(chooseReader()(metaOf(stack)));
        return got && got.length ? got : null;
      }
      /* The bottle slots whose potion this ingredient can change: a potion with at least one effect; for glowstone none of them at the top level, for Fermented Redstone at least one that is not an
         instant effect and not yet at the longest time. */
      function upgradable(stand, kind) {
        var out = [], i, s, ef, j, top, desc = [], maxed = 0;
        for (i = 0; i < 3; i++) {
          s = slot(stand, i);
          if (!s) { desc.push("empty"); continue; }
          if (!isItem(s, "potion", "item.potion")) { desc.push("not a potion (" + describe(s) + ")"); continue; }
          ef = effectsOf(s);
          desc.push(metaOf(s) + ":" + (ef ? ef.map(function (x) { return x.id + "/" + x.amp; }).join(",") : "no effect"));
          if (!ef) continue;
          top = false;
          if (kind === "fred") { top = true; for (j = 0; j < ef.length; j++) if (!instant(ef[j].id) && ef[j].dur < DURMAX) top = false; }
          else for (j = 0; j < ef.length; j++) if (ef[j].amp >= topOf(ef[j].id) || ef[j].amp < 0) top = true;
          if (top) { maxed++; continue; }
          out.push(i);
        }
        st.maxed = maxed;
        st.scan = "bottles " + desc.join(" | ");
        return out;
      }
      /* The new level of an effect: one more (glowstone), add more (Fermented Glowstone: the levels of all the pieces used in the round, never above the top), or the same (Fermented Redstone changes the time, not the level). */
      function ampFor(e, kind, add) { return kind === "fglow" ? Math.min(e.amp + add, topOf(e.id)) : kind === "glow" ? Math.min(e.amp + 1, topOf(e.id)) : e.amp; }
      /* The new duration: the longest for Fermented Redstone, except for an instant effect (a duration of 1 is what makes it instant: a long one would heal or hurt on every tick), else unchanged. */
      function durFor(e, kind) { return kind === "fred" && !instant(e.id) ? Math.max(e.dur, DURMAX) : e.dur; }
      /* Changes the potion as the ingredient says (written as custom effects); returns the level it has now. */
      function raise(stack, kind, add) {
        var ef = effectsOf(stack), level = 0, tag, list, c, j, disp, lore, na;
        if (!ef) return 0;
        at("raising a potion");
        if (ef[0].tag) {
          for (j = 0; j < ef.length; j++) { na = ampFor(ef[j], kind, add); ef[j].tag.setByte(str("Amplifier"), na); if (kind === "fred") ef[j].tag.setInteger(str("Duration"), durFor(ef[j], kind)); level = Math.max(level, na + 1); }
        } else {
          list = newNbt("net.minecraft.nbt.NBTTagList");
          for (j = 0; j < ef.length; j++) {
            na = ampFor(ef[j], kind, add);
            c = newNbt("net.minecraft.nbt.NBTTagCompound");
            c.setByte(str("Id"), ef[j].id); c.setByte(str("Amplifier"), na); c.setInteger(str("Duration"), durFor(ef[j], kind)); c.setByte(str("Ambient"), 0);
            list.appendTag(raw(c));
            level = Math.max(level, na + 1);
          }
          if (stack.hasTagCompound()) tag = wrap(stack.getTagCompound()); else { tag = newNbt("net.minecraft.nbt.NBTTagCompound"); stack.setTagCompound(raw(tag)); }
          tag.setTag(str("CustomPotionEffects"), raw(list));
        }
        try {                                                   /* the tooltip line; if it cannot be written the potion is still raised */
          tag = wrap(stack.getTagCompound());
          if (tag.hasKey(str("display"), 10)) disp = wrap(tag.getCompoundTag(str("display"))); else { disp = newNbt("net.minecraft.nbt.NBTTagCompound"); tag.setTag(str("display"), raw(disp)); }
          lore = newNbt("net.minecraft.nbt.NBTTagList");
          lore.appendTag(raw(newObj("net.minecraft.nbt.NBTTagString", 1)(str("Level " + level))));
          disp.setTag(str("Lore"), raw(lore));
        } catch (e3) { st.loreErr = String(e3 && e3.message || e3).slice(0, 60); }
        return level;
      }

      /* --- one round --- */
      /* How many Fermented Glowstone one round uses: as many as the bottle that needs the most of them needs to reach the top (st.step levels each), never more than the slot holds, at least one. The rest stay. */
      function piecesFor(stacks, have) {
        var i, j, ef, most = 1, want;
        for (i = 0; i < stacks.length; i++) {
          ef = effectsOf(stacks[i]);
          if (!ef) continue;
          for (j = 0; j < ef.length; j++) { want = Math.ceil((topOf(ef[j].id) - ef[j].amp) / st.step); if (want > most) most = want; }
        }
        return Math.max(1, Math.min(have, most));
      }
      function doRound(stand, ing, mine, kind) {
        var i, s, level, stacks = [], last = "", used = 1, add = 1;
        at("a round: reading the bottles");
        for (i = 0; i < mine.length; i++) stacks.push(slot(stand, mine[i]));
        if (kind === "fglow") { at("a round: counting the fermented glowstone"); used = piecesFor(stacks, count(ing)); add = used * st.step; }
        at("a round: raising the potions");
        for (i = 0; i < mine.length; i++) {
          s = stacks[i];
          level = raise(s, kind, add);
          markLevel2(s);          /* the game's own "level II" marker, so that its brewing never spends a dust on this potion by itself */
          st.raised++; last += (last ? ", " : "") + "slot " + mine[i] + " now level " + level + (kind === "fglow" ? " (fermented glowstone: " + used + " used, +" + add + ")" : kind === "fred" ? " (fermented redstone: longest duration)" : "");
        }
        at("a round: using the dust");
        ing.splitStack(used);
        if (kind === "fglow") st.fermPieces += used;
        if (count(ing) <= 0) need(stand, "setInventorySlotContents")(3, null);
        try { stand.markDirty(); } catch (e) { /* the potions are changed already */ }
        st.rounds++; if (kind === "fglow" || kind === "fred") st.fermented++; st.last = last;
      }
      function showProgress(stand, n) {
        if (st.noField) return;
        try { need(stand, "setField")(0, Math.max(2, ROUND - n)); }
        catch (e) { st.noField = 1; st.fieldErr = String(e && e.message || e).slice(0, 60); }
      }
      function halt(T) { T.on = false; T.n = 0; T.sig = ""; }
      /* what the mod does for one stand, once per tick, after the game's own update (a stand that is doing nothing is looked at every 10th tick only) */
      /* --- the voice: the stand says in the chat, by itself, what it is doing or why it will not start (only for Fermented ingredients, only when it changes, /brewtalk off silences it) ---
         The mod's replies to commands go to whoever typed them; this goes to every player of the world. The same words are not repeated within two minutes (2400 updates). */
      function tellPlayers(text) {
        var list = ModAPI.server.serverConfigManager.playerEntityList, n = list.size(), i, mk = ModAPI.util.string || ModAPI.util.str, cc = classOf("net.minecraft.util.ChatComponentText");
        for (i = 0; i < n; i++) wrap(list.get(i)).addChatMessage(cc.constructors[0](mk(text)));
      }
      function talk(T, text) {
        if (!st.talk) return;
        if (T.told === text && st.updates - T.toldAt < 2400) return;
        T.told = text; T.toldAt = st.updates;
        try { tellPlayers(SECX + "7Brewing+: " + text); } catch (e) { st.talkErr = msg(e); }
      }
      function kindName(kind) { return kind === "fglow" ? "Fermented Glowstone" : kind === "fred" ? "Fermented Redstone" : "glowstone dust"; }
      /* an item that is named or tagged like a Fermented ingredient but that the mod does not take for one: a Fermented name on sugar or lapis, or a marker tag of the wrong type */
      function looksOurs(stack) {
        var tag, d, nm = "", i, k;
        try {                                                   /* only a hint for the chat: it never raises an error of its own */
          if (!(isItem(stack, "sugar", "item.sugar") || isItem(stack, "dye", "item.dyePowder.blue"))) return false;
          if (!stack.hasTagCompound()) return false;
          tag = wrap(stack.getTagCompound());
          for (i = 0; i < 2; i++) { k = tagKind(tag, TAGKEYS[i]); if (k && k !== "byte") return true; }
          if (tag.hasKey(str("display"), 10)) { d = wrap(tag.getCompoundTag(str("display"))); if (d.hasKey(str("Name"), 8)) nm = jstr(d.getString(str("Name"))); }
          return nm.indexOf("Fermented") >= 0;
        } catch (e) { return false; }
      }
      function driver(self) {
        var T = states.get(self), stand, ing, bt, mine, sig, fresh, kind = "";
        if (!T) { T = { stand: null, idle: 0, n: 0, sig: "", on: false, cool: 0 }; states.set(self, T); st.stands++; }
        if (T.cool > 0) { T.cool--; return; }
        if (!T.on) { T.idle++; if (T.idle % 10 !== 0) return; }
        try {
          at("reading the stand");
          if (!T.stand) T.stand = wrap(self);
          stand = T.stand;
          ing = slot(stand, 3);
          if (!ing || count(ing) <= 0) { st.whyNot = "the ingredient slot is empty"; halt(T); return; }
          kind = kindOf(ing);
          if (!kind) {
            st.whyNot = "the ingredient is not one of ours: " + describe(ing);
            if (looksOurs(ing)) talk(T, "the item in this stand is named or tagged like a Fermented ingredient, but the mod does not take it for one (" + describe(ing) + "). Make it again in a crafting table, or with /forge fermented.");
            halt(T); return;
          }
          at("reading the brewing time");
          bt = need(stand, "getField")(0);
          if (bt > 0) { st.why = "the game is brewing by itself (brewTime " + bt + ")"; halt(T); return; }                     /* the game is brewing something itself: not ours */
          mine = upgradable(stand, kind);
          if (!mine.length) {
            st.why = "nothing to raise with " + kind + ": " + st.scan;
            if (kind !== "glow") talk(T, kindName(kind) + " is in this stand, but there is nothing to raise (" + st.scan + "). Put a potion that has an effect in a bottle slot: a water bottle or an awkward potion has none, and a potion that is already at the top cannot rise.");
            halt(T); return;
          }
          sig = kind + ":" + mine.map(function (k) { return k + ":" + metaOf(slot(stand, k)); }).join("|");
          fresh = !T.on || sig !== T.sig;
          if (fresh) {
            st.why = "round running: " + kind + " (" + describe(ing) + ") on bottle(s) " + mine.join("+");
            if (kind !== "glow") talk(T, kindName(kind) + " x" + count(ing) + " started on bottle(s) " + mine.join("+") + ": ready in 20 seconds.");
          }
          if (T.on && sig !== T.sig) T.n = 0;                  /* the bottles were changed: start over, as the game does */
          T.on = true; T.sig = sig; T.n++;
          /* The arrow is NOT written on a fresh tick (the timer just started, the bottles changed, or a round just ended). The game starts a brew of its own only when brewTime is 0 at the start of its
             update, and the arrow would keep that from ever being so (a stand whose last ingredient was another one even resets it again and again): this free tick lets the game start a brew it can do. */
          if (T.n >= ROUND) { doRound(stand, ing, mine, kind); T.n = 0; T.sig = ""; st.why = "a round is done: " + st.last; if (kind !== "glow") talk(T, "done: " + st.last + "."); }
          else if (!fresh) showProgress(stand, T.n);
        } catch (e) {
          st.err = step + ": " + String(e && e.message || e).slice(0, 100);
          talk(T, "a stand could not be handled: " + st.err);
          T.cool = 40; halt(T);
        }
      }
      /* --- the enchanting table: Fermented Lapis in its lapis slot sets what you get to a huge level (an enchantment level is a SHORT, so unlike a potion's level 1000 really can be stored) --- */
      /* the stack in a slot of an open container (slot 0 = the item, slot 1 = the lapis, in an enchanting table), wrapped, or null */
      function cstack(c, i) {
        var sl = need(c, "getSlot")(i), s;
        if (!sl) return null;
        sl = wrap(sl); s = need(sl, "getStack")();
        return s ? wrap(s) : null;
      }
      /* lapis lazuli (a dye) that carries the hidden tag: the dye must be the blue one, the tag must be there */
      function isFermentedLapis(stack) {
        var tag;
        if (!stack || count(stack) <= 0) return false;
        if (!isItem(stack, "dye", "item.dyePowder.blue") || metaOf(stack) !== 4) return false;                   /* lapis lazuli is dye with damage 4 */
        try { tag = wrap(stack.getTagCompound()); } catch (e) { return false; }
        return !!(tag && tag.hasKey(str("FermentedLapis"), 1));
      }
      /* The level an enchantment gets (ids of the 1.8 game). Most go to SHORTMAX (32767, the biggest level the game's own readers take). While the limits are ON (the default; /brewlimits off removes them) some are held
         back, because more would break things: Aqua Affinity (6), Silk Touch (33), Flame (50) and Infinity (51) have one level; Luck of the Sea (61) and Lure (62) stop at 3 (a larger Lure can make fishing fail);
         Blast Protection (3) at 6 (above that an explosion pulls you in instead of pushing you away); Looting (21) and Fortune (35) at 100 (32767 would drop tens of thousands of items at a time); Knockback (19)
         and Punch (49) at 20 (more throws things so far that the game freezes working out where they land). */
      function riskCap(id) {
        if (id === 6 || id === 33 || id === 50 || id === 51) return 1;
        if (id === 61 || id === 62) return 3;
        if (id === 3) return 6;
        if (id === 21 || id === 35) return 100;
        if (id === 19 || id === 49) return 20;
        return 0;
      }
      /* the level Fermented Lapis gives: the limits' cap for the risky ones while they are ON, else the biggest short */
      function enchCap(id) { return st.limits && riskCap(id) ? riskCap(id) : SHORTMAX; }
      /* the most /brewlevel and stacking accept: any number (up to BIGMAX, so that it stays a number) unless the limits hold the risky ones back */
      function levelLimit(id) { return st.limits && riskCap(id) ? riskCap(id) : BIGMAX; }
      /* the three damage enchantments (Sharpness 16, Smite 17, Bane of Arthropods 18) can be bigger than a short: the damage is plain multiplication, so the number can be as big as a whole number */
      function isDamageEnch(id) { return id >= 16 && id <= 18; }
      /* sets every enchantment of the stack (the list "ench" of an item, "StoredEnchantments" of a book) to its cap, never lower than it was; returns how many. On an item (not a book) the damage enchantments also
         get LvlBig, the real level, when the hook that makes use of it is in place (otherwise the number would be a lie). */
      function boostEnchants(item) {
        var tag, n = 0, keys = ["ench", "StoredEnchantments"], k, list, cnt, i, c, id, lv, old;
        if (!item || !item.hasTagCompound()) return 0;
        tag = wrap(item.getTagCompound());
        for (k = 0; k < keys.length; k++) {
          if (!tag.hasKey(str(keys[k]), 9)) continue;
          list = wrap(tag.getTagList(str(keys[k]), 10)); cnt = list.tagCount();
          for (i = 0; i < cnt; i++) {
            c = wrap(list.getCompoundTagAt(i)); id = c.getShort(str("id")); lv = Math.max(c.getShort(str("lvl")), enchCap(id));
            c.setShort(str("lvl"), lv); n++;
            if (k === 0 && st.bigState === "done" && isDamageEnch(id)) {
              old = c.hasKey(str("LvlBig"), 99) ? c.getDouble(str("LvlBig")) : 0;
              c.setDouble(str("LvlBig"), Math.max(old, BIGLV));
            }
          }
        }
        return n;
      }
      /* The damage that the real level adds to what the game worked out from the short: for every damage enchantment with a LvlBig, (LvlBig - short) times what one level is worth against this kind of creature
         (the game's own Enchantment.calcDamageByCreature(1, kind): 1.25 for Sharpness, 2.5 for Smite against the undead and Bane of Arthropods against spiders, 0 otherwise). */
      var enchClass = null;
      function enchObj(id) {
        if (!enchClass) enchClass = classOf("net.minecraft.enchantment.Enchantment");
        return wrap(need(enchClass.staticMethods.getEnchantmentById, "method")(id));
      }
      function bigExtra(stack, kind) {
        var s, tag, list, cnt, i, c, id, big, lv, extra = 0;
        if (!stack) return 0;
        s = wrap(stack);
        if (!s.hasTagCompound()) return 0;
        tag = wrap(s.getTagCompound());
        if (!tag.hasKey(str("ench"), 9)) return 0;
        list = wrap(tag.getTagList(str("ench"), 10)); cnt = list.tagCount();
        for (i = 0; i < cnt; i++) {
          c = wrap(list.getCompoundTagAt(i)); id = c.getShort(str("id"));
          if (!isDamageEnch(id) || !c.hasKey(str("LvlBig"), 99)) continue;
          big = c.getDouble(str("LvlBig")); lv = c.getShort(str("lvl"));
          if (big <= lv) continue;
          extra += (big - lv) * need(enchObj(id), "calcDamageByCreature")(1, kind);
        }
        return extra;
      }
      var hookBig = function (H) {
        var keys = Object.keys(H).filter(function (k) {
          var j;
          if (typeof H[k] !== "function") return false;
          for (j = 0; j < BSUFFIXES.length; j++) if (k.length >= BSUFFIXES[j].length && k.slice(k.length - BSUFFIXES[j].length) === BSUFFIXES[j]) return true;
          return false;
        });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w = function (stack, kind) {
            var r = orig.apply(this, arguments), x = 0;         /* the game's own damage bonus, first, always */
            st.bigCalls++;
            try { at("big levels: the damage bonus"); x = bigExtra(stack, kind); if (x) st.bigApplied++; } catch (e) { st.bigErr = step + ": " + msg(e); x = 0; }
            return x ? r + x : r;
          };
          w.__brewPlus13 = true;
          H[k] = w; st.bigHooked.push(k);
        });
        return keys.length;
      };
      /* --- stacking: an item that is already enchanted can go back into the enchanting table --- */
      /* The game refuses an item that has the list "ench" (ItemStack.isItemEnchantable is false for it), so the table offers nothing for it. While the game works out what the table offers
         (ContainerEnchantment.onCraftMatrixChanged) the item is handed over WITHOUT its tag, and the very same tag is put back in a finally, whatever happens. In between the game tells the player's screen about the slot
         (detectAndSendChanges): that call gets the tag back for its duration, so the screen never sees the bare item. cur = { item, rawTag } while the item is bare. */
      var cur = null;
      function giveBack(h) {
        try { h.item.setTagCompound(h.rawTag); } catch (e) { try { h.item.setTagCompound(h.rawTag); } catch (e2) { st.stackErr = "stacking: could not put the tag back: " + msg(e2); } }
      }
      /* the tag ceiling of one enchantment when levels are added up: the limits' own cap, or for the damage enchantments the big number when the hook that uses it is in place */
      function stackCeiling(id) { return isDamageEnch(id) && st.bigState !== "done" ? Math.min(SHORTMAX, levelLimit(id)) : levelLimit(id); }
      /* The table adds its new enchantments to the list "ench" without looking at what is there, so after it has been used on an enchanted item the same enchantment can be in the list twice. One entry per
         enchantment is made of them, with the levels added up (never above the ceiling), in the order of first appearance. Returns how many enchantments the item has now, or 0 when nothing was repeated. */
      function mergeEnchants(item) {
        var tag, list, cnt, i, c, id, lv, big, eff, order = [], seen = {}, merged = false, nl, k, e, level, nc;
        if (!item || !item.hasTagCompound()) return 0;
        tag = wrap(item.getTagCompound());
        if (!tag.hasKey(str("ench"), 9)) return 0;
        list = wrap(tag.getTagList(str("ench"), 10)); cnt = list.tagCount();
        for (i = 0; i < cnt; i++) {
          c = wrap(list.getCompoundTagAt(i)); id = c.getShort(str("id")); lv = c.getShort(str("lvl"));
          big = c.hasKey(str("LvlBig"), 99) ? c.getDouble(str("LvlBig")) : 0;
          eff = Math.max(lv, big);
          if (seen[id] === undefined) { seen[id] = order.length; order.push({ id: id, eff: eff }); } else { order[seen[id]].eff += eff; merged = true; }
        }
        if (!merged) return 0;
        nl = newNbt("net.minecraft.nbt.NBTTagList");
        for (k = 0; k < order.length; k++) {
          e = order[k]; level = Math.min(e.eff, stackCeiling(e.id));
          nc = newNbt("net.minecraft.nbt.NBTTagCompound"); nc.setShort(str("id"), e.id); nc.setShort(str("lvl"), Math.min(level, SHORTMAX));
          if (level > SHORTMAX) nc.setDouble(str("LvlBig"), level);
          nl.appendTag(raw(nc));
        }
        tag.setTag(str("ench"), raw(nl));
        return order.length;
      }
      var hookStack = function (H) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= CSUFFIX.length && k.slice(k.length - CSUFFIX.length) === CSUFFIX; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w = function (self) {
            var held = null, item, tag, r;
            if (cur || !st.stack) return orig.apply(this, arguments);
            try {
              at("stacking: looking at the item in the table");
              item = cstack(wrap(self), 0);
              if (item && item.hasTagCompound()) {
                tag = wrap(item.getTagCompound());
                if (tag.hasKey(str("ench"), 9)) { held = { item: item, rawTag: raw(tag) }; item.setTagCompound(null); st.stackSeen++; }
              }
            } catch (e) { st.stackErr = step + ": " + msg(e); if (held) { giveBack(held); held = null; } }
            cur = held;
            try { r = orig.apply(this, arguments); }
            finally { cur = null; if (held) giveBack(held); }
            return r;
          };
          w.__brewPlus13 = true;
          H[k] = w; st.stackHooked.push(k);
        });
        Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= DSUFFIX.length && k.slice(k.length - DSUFFIX.length) === DSUFFIX; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w2 = function (self) {
            var h = cur;
            if (!h) return orig.apply(this, arguments);
            giveBack(h);                                         /* the screen is told about the real item */
            try { return orig.apply(this, arguments); }
            finally { try { h.item.setTagCompound(null); } catch (e) { /* the tag stays on: the game has done its check by now, and the outer call puts it back anyway */ } }
          };
          w2.__brewPlus13 = true;
          H[k] = w2; st.stackSend.push(k);
        });
        return keys.length;
      };
      var hookEnch = function (H) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= ESUFFIX.length && k.slice(k.length - ESUFFIX.length) === ESUFFIX; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w = function (self) {
            var paid = false, r, c = null, n;
            st.enchCalls++;
            try { at("enchanting: reading the lapis slot"); c = wrap(self); paid = isFermentedLapis(cstack(c, 1)); } catch (e) { st.enchErr = step + ": " + msg(e); paid = false; }
            r = orig.apply(this, arguments);                    /* the game's own enchanting, first, always */
            try { if (r && st.stack) { at("stacking: adding the levels up"); if (mergeEnchants(cstack(c, 0))) st.stackMerged++; } } catch (e3) { st.stackErr = step + ": " + msg(e3); }
            try {
              if (paid && r) { at("enchanting: raising the enchantments"); n = boostEnchants(cstack(c, 0)); st.enchBoosted += n; st.enchLast = n + " enchantment(s) raised"; }
            } catch (e2) { st.enchErr = step + ": " + msg(e2); }
            return r;
          };
          w.__brewPlus13 = true;
          H[k] = w; st.enchHooked.push(k);
        });
        return keys.length;
      };
      /* --- big potions: a DRUNK potion whose effect has AmplifierBig (a level above 128) gets that level on the player, on the server ---
         The game keeps a potion effect's level in one byte in the item (Amplifier, at most 127) and in the packet that tells the player's screen about the effect. The effect on the SERVER is an ordinary whole number
         though, and the strength of most effects (Strength, Speed, Health Boost, Absorption, Regeneration, Resistance ...) is worked out there. So after the game has drunk the potion (with the byte), the same
         effect is added again with the big whole number: the game's own addPotionEffect then keeps the bigger one. Not for the effects that the player's own screen works out from the byte (haste, mining fatigue,
         jump boost: they stop at 128), not for instant health and damage (they overflow), not for thrown potions. */
      function applyBigEffects(stack, player) {
        var s0, tag, list, cnt, i, c, id, big, dur, eff, n = 0, pl;
        if (!stack) return 0;
        s0 = wrap(stack);
        if (!s0.hasTagCompound()) return 0;
        tag = wrap(s0.getTagCompound());
        if (!tag.hasKey(str("CustomPotionEffects"), 9)) return 0;
        list = wrap(tag.getTagList(str("CustomPotionEffects"), 10)); cnt = list.tagCount();
        pl = wrap(player);
        for (i = 0; i < cnt; i++) {
          c = wrap(list.getCompoundTagAt(i));
          if (!c.hasKey(str("AmplifierBig"), 3)) continue;
          big = c.getInteger(str("AmplifierBig")); id = c.getByte(str("Id")); dur = c.getInteger(str("Duration"));
          if (!(big > MAXAMP) || big > POTMAX || instant(id) || CLIENTFX.indexOf(id) >= 0) continue;
          eff = newObj("net.minecraft.potion.PotionEffect", 3)(id, dur, big);
          need(pl, "addPotionEffect")(raw(eff));
          n++;
        }
        return n;
      }
      /* The game's own cap on the player's attack damage: generic.attackDamage is a RangedAttribute whose maximum is 2048, so a Strength potion of level 999,999 still hit for 2048 (MEASURED in the real game). The
         maximum is a plain field of that one attribute object; with it lifted the same potion hits for 2,600,002 (2 base + 2.6 per level, strength is a multiplier here). Only this attribute: the others have caps that
         protect the game (Health Boost above 1024 would make the screen draw millions of hearts, Speed above 1024 outruns the loading of the world). The field's name begins with a dollar sign in the compiled
         game: the sign is made from its character code because this text must not contain one. */
      function liftCaps() {
        var S0 = classOf("net.minecraft.entity.SharedMonsterAttributes"), a = S0.staticVariables && S0.staticVariables.attackDamage, ra, key = String.fromCharCode(36) + "maximumValue";
        if (!a) throw new Error("SharedMonsterAttributes.attackDamage is missing");
        ra = a.getRef ? a.getRef() : a;
        if (typeof ra[key] !== "number") throw new Error("attackDamage has no maximumValue");
        if (ra[key] < BIGMAX) ra[key] = BIGMAX;
        return "attackDamage";
      }
      var hookPotion = function (H) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= PSUFFIX.length && k.slice(k.length - PSUFFIX.length) === PSUFFIX; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w = function (self, stack, world, player) {
            var r = orig.apply(this, arguments);                /* the game's own drinking, first, always */
            st.potCalls++;
            try { at("big potions: the effects"); st.potApplied += applyBigEffects(stack, player); } catch (e) { st.potErr = step + ": " + msg(e); }
            return r;
          };
          w.__brewPlus13 = true;
          H[k] = w; st.potHooked.push(k);
        });
        return keys.length;
      };
      var hookIt = function (H) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= SUFFIX.length && k.slice(k.length - SUFFIX.length) === SUFFIX; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus13) return;
          var w = function (self) {
            var r = orig.apply(this, arguments);                /* the game's own update, first, always */
            st.updates++;
            try { driver(self); } catch (e) { st.err = "driver: " + String(e && e.message || e).slice(0, 80); }
            return r;
          };
          w.__brewPlus13 = true;
          H[k] = w; st.hooked.push(k);
        });
        return keys.length;
      };
      var attempt = function () {
        if (st.state === "done" && st.enchState === "done" && st.bigState === "done" && st.stackState === "done" && st.potState === "done") return;
        try {
          var H = ModAPI.hooks && ModAPI.hooks.methods;
          if (!H) throw new Error("no hook table");
          if (st.state !== "done") {
            if (hookIt(H)) st.state = "done";
            else { st.state = "failed"; st.err = "not found: a hook ending in " + SUFFIX; st.keys = Object.keys(H).filter(function (k) { return k.indexOf("BrewingStand") >= 0; }).slice(0, 10).join(", "); }
          }
          if (st.enchState !== "done") {
            if (hookEnch(H)) st.enchState = "done";
            else { st.enchState = "failed"; st.enchKeys = Object.keys(H).filter(function (k) { return k.indexOf("Enchantment") >= 0 && k.indexOf("Container") >= 0; }).slice(0, 8).join(", "); }
          }
          if (st.bigState !== "done") {
            if (hookBig(H)) st.bigState = "done";
            else { st.bigState = "failed"; st.bigKeys = Object.keys(H).filter(function (k) { return k.indexOf("EnchantmentHelper") >= 0; }).slice(0, 12).join(", "); }
          }
          if (st.potState !== "done") {
            if (hookPotion(H)) st.potState = "done";
            else { st.potState = "failed"; st.potKeys = Object.keys(H).filter(function (k) { return k.indexOf("ItemPotion") >= 0; }).slice(0, 10).join(", "); }
          }
          if (!st.capDone) {
            st.capDone = true;
            try { st.capText = "lifted " + liftCaps(); } catch (e9) { st.capText = "NOT lifted (" + msg(e9) + ")"; }
          }
          if (st.stackState !== "done") {
            if (hookStack(H)) st.stackState = "done";
            else { st.stackState = "failed"; st.stackKeys = Object.keys(H).filter(function (k) { return k.indexOf("ContainerEnchantment") >= 0; }).slice(0, 10).join(", "); }
          }
        } catch (e6) { st.state = "failed"; st.err = String(e6 && e6.message || e6).slice(0, 100); }
      };
      ModAPI.addEventListener("bootstrap", attempt);
      ModAPI.addEventListener("serverstart", attempt);
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), lines, mk, i, comp, SEC = String.fromCharCode(167), parts;
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ");
          if (parts[0] !== "brewcheck" || parts.length > 2 || (parts.length === 2 && parts[1] !== "short")) return;
          if (st.state !== "done" || st.enchState !== "done" || st.bigState !== "done" || st.stackState !== "done" || st.potState !== "done") attempt();
          lines = parts[1] === "short" ? [st.state === "done" ? SEC + "aBrewing+ is ready: it watches every brewing stand." + (st.err ? SEC + "e (last problem: " + st.err + ")" : "") + (st.enchState === "done" ? "" : SEC + "e (the enchanting table was not found: Fermented Lapis will not work)") + (st.bigState === "done" ? "" : SEC + "e (the damage hook was not found: Sharpness stops at 32767)") + (st.stackState === "done" ? "" : SEC + "e (the enchanting table update was not found: stacking will not work)") + (st.potState === "done" ? "" : SEC + "e (the potion-drinking method was not found: potions stop at level 128)") : SEC + "cBrewing+ is NOT ready: " + st.err + ". Type /brewing and tell Claude what it says."] : [
            "Brewing+ server check: " + (st.state === "done" ? "hooked " + st.hooked.join(", ") : "NOT hooked (" + st.err + "; brewing stand keys: " + (st.keys || "none") + ")"),
            "update calls " + st.updates + " (stands seen " + st.stands + "), rounds " + st.rounds + " (" + st.fermented + " fermented), potions raised " + st.raised + ", potions at the top in the last scan " + st.maxed + "; enchanting table: " + (st.enchState === "done" ? "hooked (" + st.enchCalls + " enchantings seen, " + st.enchBoosted + " enchantments raised" + (st.enchErr ? ", last problem: " + st.enchErr : "") + ")" : "NOT hooked (keys: " + (st.enchKeys || "none") + ")") + "; big levels: " + (st.bigState === "done" ? "hooked (" + st.bigCalls + " attacks seen, " + st.bigApplied + " with a big bonus" + (st.bigErr ? ", last problem: " + st.bigErr : "") + ")" : "NOT hooked (EnchantmentHelper keys: " + (st.bigKeys || "none") + ")") + "; big potions: " + (st.potState === "done" ? "hooked (" + st.potCalls + " drunk, " + st.potApplied + " raised" + (st.potErr ? ", last problem: " + st.potErr : "") + ")" : "NOT hooked (ItemPotion keys: " + (st.potKeys || "none") + ")") + "; attack damage cap: " + st.capText + "; Fermented Glowstone +" + st.step + " each (" + st.fermPieces + " used)" + "; limits " + (st.limits ? "ON" : "OFF") + "; stacking " + (st.stack ? "ON" : "OFF") + ": " + (st.stackState === "done" ? "hooked (" + st.stackSeen + " enchanted items offered, " + st.stackMerged + " merges" + (st.stackSend.length ? "" : ", no screen hook: the item may flicker") + (st.stackErr ? ", last problem: " + st.stackErr : "") + ")" : "NOT hooked (ContainerEnchantment keys: " + (st.stackKeys || "none") + ")"),
            "effects read via " + (st.route || ("NOTHING YET" + (st.routeErr ? " (" + st.routeErr + ")" : ""))) + "; items recognised by " + (st.itemRoute || "nothing yet"),
            (st.scan ? "last scan: " + st.scan : "no stand with glowstone in it seen yet") + (st.last ? "; last round: " + st.last : "") + "; stand with our ingredient: " + (st.why || "none seen") + "; other stand: " + (st.whyNot || "none seen") + (st.err && st.state === "done" ? "; last problem: " + st.err : "") +
              (st.loreErr ? "; tooltip line: " + st.loreErr : "") + (st.noField ? "; progress arrow: " + st.fieldErr : "")
          ];
          mk = ModAPI.util.string || ModAPI.util.str;
          for (i = 0; i < lines.length; i++) {
            comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(lines[i]));
            ev.sender.addChatMessage(comp);
          }
          ev.preventDefault = true;
        } catch (e7) { /* no reply: the client says "no answer" */ }
      });
      /* /brewtalk [on|off]: whether a stand with a Fermented ingredient says in the chat what it is doing (started, done, why it will not start). ON by default; a new world starts ON. */
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), parts, SEC = String.fromCharCode(167), line, mk, comp;
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ");
          if (parts[0] !== "brewtalk" || parts.length > 2 || (parts.length === 2 && parts[1] !== "on" && parts[1] !== "off")) return;
          if (parts.length === 2) st.talk = parts[1] === "on";
          line = st.talk ?
            SEC + "aBrewing+ talks: a stand with Fermented Glowstone or Fermented Redstone says here when a round starts, when it is done, and why it will not start. Type /brewtalk off to silence it." :
            SEC + "eBrewing+ is quiet: stands do not say anything. Type /brewtalk on to hear them again.";
          mk = ModAPI.util.string || ModAPI.util.str;
          comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(line));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e15) { /* no reply */ }
      });
      /* a word that is only digits (a loop, not a regular expression: a dollar sign would be the only one in the text that goes into the worker) */
      function allDigits(a) {
        var i;
        if (!a.length) return false;
        for (i = 0; i < a.length; i++) if (a.charAt(i) < "0" || a.charAt(i) > "9") return false;
        return true;
      }
      /* /brewstep [number|max|default]: the levels each Fermented Glowstone adds. 1 to 127 (a potion's level stops at 128: amplifier 127); max = 127, so that one piece takes any potion to the top; default = 16.
         It counts for every round that ends afterwards. The state lives in this server worker: a new world starts with the default. */
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), parts, SEC = String.fromCharCode(167), line, mk, comp, n, arg;
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ");
          if (parts[0] !== "brewstep" || parts.length > 2) return;
          arg = parts[1];
          if (arg !== undefined) {
            n = arg === "max" ? MAXAMP : arg === "default" ? (spec.step || 16) : (allDigits(arg) ? parseInt(arg, 10) : 0);
            if (n >= 1 && n <= MAXAMP) st.step = n; else n = 0;
          }
          line = arg !== undefined && !n ?
            SEC + "cUse /brewstep followed by a number from 1 to " + MAXAMP + ", or max, or default. Now each Fermented Glowstone adds " + st.step + " levels." :
            SEC + "aEach Fermented Glowstone adds " + st.step + " levels to a potion (a potion's level stops at 128). Put a whole stack in the brewing stand: one round uses as many as the potion needs. /brewstep with a number from 1 to " + MAXAMP + " changes it, /brewstep max makes one piece take any potion to level 128, /brewstep default sets " + (spec.step || 16) + ".";
          mk = ModAPI.util.string || ModAPI.util.str;
          comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(line));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e12) { /* no reply */ }
      });
      /* /brewlimits [on|off]: the safety limits on a few enchantments (see enchCap). It counts for the next enchanting. The state lives in this server worker: a new world starts with the limits ON. */
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), parts, SEC = String.fromCharCode(167), line, mk, comp;
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ");
          if (parts[0] !== "brewlimits" || parts.length > 2 || (parts.length === 2 && parts[1] !== "on" && parts[1] !== "off")) return;
          if (parts.length === 2) st.limits = parts[1] === "on";
          line = st.limits ?
            SEC + "eEnchantment limits are ON: Looting and Fortune stop at 100, Knockback and Punch at 20, Blast Protection at 6, Lure and Luck of the Sea at 3, Silk Touch, Infinity, Flame and Aqua Affinity at 1. Everything else gets 32767, and Sharpness, Smite and Bane of Arthropods " + BIGLV + ". Type /brewlimits off to remove the limits." :
            SEC + "cEnchantment limits are OFF: the next enchanting gives EVERY enchantment 32767 (Sharpness, Smite and Bane of Arthropods " + BIGLV + "). Some of these can freeze the game (a Knockback of 32767 throws things across the world). Type /brewlimits on to put the limits back.";
          mk = ModAPI.util.string || ModAPI.util.str;
          comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(line));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e10) { /* no reply */ }
      });
      /* /brewstack [on|off]: whether an enchanted item can go back into the enchanting table. Per world: a new world starts with it ON. */
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), parts, SEC = String.fromCharCode(167), line, mk, comp;
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ");
          if (parts[0] !== "brewstack" || parts.length > 2 || (parts.length === 2 && parts[1] !== "on" && parts[1] !== "off")) return;
          if (parts.length === 2) st.stack = parts[1] === "on";
          if (st.stackState !== "done") attempt();
          line = st.stackState !== "done" ?
            SEC + "cStacking is NOT available: the game's enchanting table method was not found (keys: " + (st.stackKeys || "none") + "), so an enchanted item is still refused by the table." :
            st.stack ?
            SEC + "aStacking is ON: an item that is already enchanted can go back into the enchanting table, and what you get is added on top: new enchantments are added, the same enchantment gets its levels added up (never above the limits: /brewlimits). An enchanted book still cannot be enchanted again. Type /brewstack off to turn it off." :
            SEC + "eStacking is OFF: the enchanting table works as in the base game and refuses an item that is already enchanted. Type /brewstack on to turn it on.";
          mk = ModAPI.util.string || ModAPI.util.str;
          comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(line));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e11) { /* no reply */ }
      });
      /* --- /brewlevel: set ANY level on the potion or the enchantments in your hand ---
         /brewlevel <number>                   every effect of the potion in your hand, or every enchantment of the item in your hand
         /brewlevel <number> <minutes>         a potion: and how long it lasts (max = as long as the game can count)
         /brewlevel <enchantment> <number>     one enchantment of the item in your hand (added when it is not there yet)
         A potion level can be any whole number up to 2,147,483,647 (the game adds 1 to a whole number: 2,147,483,646 is the last that works); the effects are worked out on the server for every effect but
         haste, mining fatigue, jump boost (they stop at 128) and instant health and damage (29). An enchantment level can be any number up to 1e300: the item keeps the short (at most 32767) the game reads and the
         real number in LvlBig; Sharpness, Smite and Bane of Arthropods use the whole number for their damage (the damage hook), every other enchantment works as 32767 at most (the number is shown, not used). */
      var ENAMES = { protection: 0, fireprotection: 1, featherfalling: 2, blastprotection: 3, projectileprotection: 4, respiration: 5, aquaaffinity: 6, thorns: 7, depthstrider: 8,
        sharpness: 16, smite: 17, baneofarthropods: 18, bane: 18, knockback: 19, fireaspect: 20, looting: 21, efficiency: 32, silktouch: 33, unbreaking: 34, fortune: 35,
        power: 48, punch: 49, flame: 50, infinity: 51, luckofthesea: 61, luck: 61, lure: 62 };
      function normName(w) {
        var o = "", i, ch;
        for (i = 0; i < w.length; i++) { ch = w.charAt(i); if (ch !== "_" && ch !== "-") o += ch; }
        return o;
      }
      function isCount(w) { return !!w && w.length <= 300 && allDigits(w) && Number(w) >= 1; }
      function heldOf(sender) {
        var h = null;
        try { h = need(wrap(sender), "getHeldItem")(); } catch (e) { h = null; }
        return h ? wrap(h) : null;
      }
      function tell(ev, lines) {
        var mk = ModAPI.util.string || ModAPI.util.str, i, cc = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText");
        for (i = 0; i < lines.length; i++) ev.sender.addChatMessage(cc.constructors[0](mk(lines[i])));
      }
      /* The game decides what an ingredient does from the potion's damage value alone and ignores the custom effects. Its own "level II" marker is bit 32: with it set (and the potion not an extended one) the
         game finds nothing left to change, so its own brewing never spends a dust on this potion by itself. */
      function markLevel2(s0) {
        var m0 = metaOf(s0), target = ((m0 % 16) !== 0 && Math.floor(m0 / 64) % 2 === 0) ? (Math.floor(m0 / 32) % 2 === 1 ? m0 : m0 + 32) : m0;
        if (target !== m0) s0.setItemDamage(target);
      }
      /* sets one enchantment of an item; returns { level: what it got, note } */
      function setEnchantLevel(item, id, level) {
        var tag, list, cnt, i, c, found = null, lim = stackCeiling(id), applied = level, note = "";
        if (level > lim) {
          applied = lim;
          note = riskCap(id) && st.limits && lim === riskCap(id) ? "held back at " + lim + " by the limits (/brewlimits off removes them; it can freeze the game)" : "the damage hook was not found: it works as " + lim;
        }
        if (item.hasTagCompound()) tag = wrap(item.getTagCompound()); else { tag = newNbt("net.minecraft.nbt.NBTTagCompound"); item.setTagCompound(raw(tag)); }
        if (tag.hasKey(str("ench"), 9)) list = wrap(tag.getTagList(str("ench"), 10)); else { list = newNbt("net.minecraft.nbt.NBTTagList"); tag.setTag(str("ench"), raw(list)); }
        cnt = list.tagCount();
        for (i = 0; i < cnt; i++) { c = wrap(list.getCompoundTagAt(i)); if (c.getShort(str("id")) === id) { found = c; break; } }
        if (!found) { found = newNbt("net.minecraft.nbt.NBTTagCompound"); found.setShort(str("id"), id); list.appendTag(raw(found)); }
        found.setShort(str("lvl"), Math.min(applied, SHORTMAX));
        if (applied > SHORTMAX || found.hasKey(str("LvlBig"), 99)) found.setDouble(str("LvlBig"), applied);
        return { level: applied, note: note };
      }
      /* every enchantment the item has; returns { count, notes } */
      function setAllEnchants(item, level) {
        var tag, list, cnt, i, ids = [], r, notes = [];
        if (!item.hasTagCompound()) return { count: 0, notes: notes };
        tag = wrap(item.getTagCompound());
        if (!tag.hasKey(str("ench"), 9)) return { count: 0, notes: notes };
        list = wrap(tag.getTagList(str("ench"), 10)); cnt = list.tagCount();
        for (i = 0; i < cnt; i++) ids.push(wrap(list.getCompoundTagAt(i)).getShort(str("id")));
        for (i = 0; i < ids.length; i++) { r = setEnchantLevel(item, ids[i], level); if (r.note && notes.indexOf(r.note) < 0) notes.push(r.note); }
        return { count: ids.length, notes: notes };
      }
      /* the potion in your hand: every effect to the level (and for how long); returns { level, notes } or null when it has no effects */
      function setPotionLevel(stack, level, minutes) {
        var ef = effectsOf(stack), list, c, j, amp, cap, d, tag, top = 0, notes = [], splash, hasClientFx = false, hasInstant = false, big = st.potState === "done";
        if (!ef) return null;
        splash = Math.floor(metaOf(stack) / 16384) % 2 === 1;
        list = newNbt("net.minecraft.nbt.NBTTagList");
        for (j = 0; j < ef.length; j++) {
          if (instant(ef[j].id)) { cap = 28; hasInstant = true; }
          else if (!big || splash) cap = MAXAMP;
          else if (CLIENTFX.indexOf(ef[j].id) >= 0) { cap = MAXAMP; hasClientFx = true; }
          else cap = POTMAX;
          amp = Math.min(level - 1, cap);
          d = instant(ef[j].id) || !minutes ? ef[j].dur : Math.min(minutes * 1200, DURMAX);
          c = newNbt("net.minecraft.nbt.NBTTagCompound");
          c.setByte(str("Id"), ef[j].id); c.setByte(str("Amplifier"), Math.min(amp, MAXAMP)); c.setInteger(str("Duration"), d); c.setByte(str("Ambient"), 0);
          if (amp > MAXAMP) c.setInteger(str("AmplifierBig"), amp);
          list.appendTag(raw(c));
          if (amp + 1 > top) top = amp + 1;
        }
        if (stack.hasTagCompound()) tag = wrap(stack.getTagCompound()); else { tag = newNbt("net.minecraft.nbt.NBTTagCompound"); stack.setTagCompound(raw(tag)); }
        tag.setTag(str("CustomPotionEffects"), raw(list));
        try {
          var disp, lore;
          if (tag.hasKey(str("display"), 10)) disp = wrap(tag.getCompoundTag(str("display"))); else { disp = newNbt("net.minecraft.nbt.NBTTagCompound"); tag.setTag(str("display"), raw(disp)); }
          lore = newNbt("net.minecraft.nbt.NBTTagList");
          lore.appendTag(raw(newObj("net.minecraft.nbt.NBTTagString", 1)(str("Level " + top))));
          disp.setTag(str("Lore"), raw(lore));
        } catch (e3) { st.loreErr = String(e3 && e3.message || e3).slice(0, 60); }
        markLevel2(stack);
        if (level - 1 > MAXAMP && (!big || splash)) notes.push(splash ? "a thrown (splash) potion stops at level 128: drink a normal potion for more" : "the potion-drinking method was not found, so a potion stops at level 128");
        if (level - 1 > POTMAX) notes.push("a potion level stops at " + (POTMAX + 1) + ", the biggest whole number the game can add 1 to");
        if (hasClientFx && level - 1 > MAXAMP && big && !splash) notes.push("haste, mining fatigue and jump boost stop at level 128: your screen works those out from one byte");
        if (hasInstant && level > 29) notes.push("instant health and damage stop at level 29: above that the game's arithmetic gives 0");
        if (big && !splash && level > 250) for (j = 0; j < ef.length; j++) if (ef[j].id === 21 || ef[j].id === 1) { notes.push("Health Boost and Speed are capped by the game at 1024 (Health Boost is there at about level 250): more would freeze your game"); break; }
        return { level: top, notes: notes };
      }
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim(), parts, SEC = String.fromCharCode(167), held, first, second, level, id, r, lines, minutes = 0, i, w, names = [];
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          parts = cmd.split(" ").filter(function (x) { return x.length > 0; });
          if (parts[0] !== "brewlevel") return;
          ev.preventDefault = true;
          first = parts[1]; second = parts[2];
          for (w in ENAMES) if (ENAMES.hasOwnProperty(w)) names.push(w);
          if (parts.length < 2 || parts.length > 3) {
            tell(ev, [SEC + "e/brewlevel sets ANY level on what you hold: /brewlevel 1000 (a potion: every effect; an enchanted item: every enchantment), /brewlevel 1000 30 (a potion, lasting 30 minutes; max = as long as the game can count), /brewlevel sharpness 1000000000000 (one enchantment, added when it is not there). Enchantments: " + names.join(", ") + "."]);
            return;
          }
          held = heldOf(ev.sender);
          if (!held) { tell(ev, [SEC + "cHold the potion or the item in your hand first (nothing is in your hand)."]); return; }
          if (isCount(first)) {
            level = Number(first);
            if (second !== undefined) minutes = second === "max" ? DURMAX / 1200 : (isCount(second) ? Number(second) : -1);
            if (minutes < 0) { tell(ev, [SEC + "cThe second number is how many minutes the potion lasts (or max). Example: /brewlevel 1000 30"]); return; }
            if (isItem(held, "potion", "item.potion")) {
              r = setPotionLevel(held, level, minutes);
              if (!r) { tell(ev, [SEC + "cThat potion has no effects to raise (a water bottle or an awkward potion): use a potion with an effect."]); return; }
              st.lvlSet++;
              tell(ev, [SEC + "aYour potion is now level " + r.level + (minutes ? ", lasting " + (second === "max" ? "as long as the game can count" : minutes + " minute(s)") : "") + "." + (r.notes.length ? SEC + "e Note: " + r.notes.join("; ") + "." : "")]);
              return;
            }
            if (second !== undefined) { tell(ev, [SEC + "cA number of minutes only goes with a potion in your hand."]); return; }
            r = setAllEnchants(held, level);
            if (!r.count) { tell(ev, [SEC + "cYour hand holds neither a potion nor an enchanted item. Name the enchantment instead: /brewlevel sharpness " + first]); return; }
            st.lvlSet++;
            tell(ev, [SEC + "aEvery enchantment on your item (" + r.count + ") is now level " + first + "." + (r.notes.length ? SEC + "e Note: " + r.notes.join("; ") + "." : "") + SEC + "7 Sharpness, Smite and Bane of Arthropods use the whole number for their damage; every other enchantment works as level 32767 at most (the number is shown, not used)."]);
            return;
          }
          id = ENAMES[normName(first)];
          if (id === undefined || !isCount(second)) {
            tell(ev, [SEC + "cUse /brewlevel <enchantment> <number>, for example /brewlevel sharpness 1000000000000. Enchantments: " + names.join(", ") + ". Or /brewlevel <number> for a potion or for every enchantment on the item."]);
            return;
          }
          r = setEnchantLevel(held, id, Number(second));
          st.lvlSet++;
          tell(ev, [SEC + "a" + first + " on your item is now level " + (r.level === Number(second) ? second : r.level) + "." + (r.note ? SEC + "e Note: " + r.note + "." : "") + (isDamageEnch(id) ? "" : SEC + "7 This enchantment works as level " + Math.min(r.level, SHORTMAX) + " at most (the number is shown, not used); only Sharpness, Smite and Bane of Arthropods use the whole number.")]);
        } catch (e13) {
          st.lvlErr = step + ": " + msg(e13);
          try { tell(ev, [String.fromCharCode(167) + "c/brewlevel failed: " + msg(e13)]); } catch (e14) { /* no reply */ }
        }
      });
      attempt();
    } catch (e8) { try { console.log("[Brewing+] server code failed: " + e8); } catch (e9) { /* ignore */ } }
  }
  /** The text that goes into the worker. */
  function serverSource() { return "(" + brewServerMain.toString() + ")(" + JSON.stringify({ maxAmp: MAX_AMP, round: ROUND_TICKS, durMax: DURATION_MAX, shortMax: SHORT_MAX, bigLevel: BIG_LEVEL, step: FERM_STEP }) + ")"; }

  var api = { roman: roman, brewServerMain: brewServerMain, serverSource: serverSource, VERSION: VERSION, MAX_AMP: MAX_AMP, ROUND_TICKS: ROUND_TICKS, DURATION_MAX: DURATION_MAX, SHORT_MAX: SHORT_MAX, BIG_LEVEL: BIG_LEVEL, FERM_STEP: FERM_STEP };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  /* ---------------------------------------------------------------- the client part ---------- */
  /** Each mod's box takes the next row down (8, 46, 84 ... px), so every mod's name and version can be read at once, and a mod that is loaded twice shows up twice. */
  function bannerTop() { try { if (typeof window === "undefined") return 8; var n = (window.__eamBanners || 0) + 1; window.__eamBanners = n; return 8 + (n - 1) * 38; } catch (e) { return 8; } }
  function banner(text, good, tries) {
    try {
      if (typeof document === "undefined") return;
      if (!document.body) { if ((tries || 0) < 20) setTimeout(function () { banner(text, good, (tries || 0) + 1); }, 500); return; }
      var d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = "position:fixed;top:" + bannerTop() + "px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;font:14px monospace;color:#fff;" +
        "border:2px solid #000;max-width:90vw;pointer-events:none;background:" + (good ? "#2e7d32" : "#b71c1c");
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { /* ignore */ }
  }
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.util) {
    var why = typeof ModAPI === "undefined" ? "this game has no ModAPI" : "ModAPI found, flavour: " + String(ModAPI.flavour);
    if (typeof console !== "undefined") console.log("[Brewing+] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Brewing+ cannot run here: " + why, false);
    return;
  }
  try {
    if (typeof window !== "undefined") {
      if (window.__brewPlusRunning) {
        var older = String(window.__brewPlusRunning), shown = false;
        banner("Brewing+ is loaded TWICE (" + older + " is already running, and this is " + VERSION + "): in Mods delete the OLD Brewing+ entry (the one whose link does not end in ?v=13) and reload. This copy did not start.", false);
        try { ModAPI.require("player"); } catch (e1) { /* optional */ }
        try { ModAPI.require("world"); } catch (e2) { /* optional */ }
        ModAPI.addEventListener("update", function () {                    /* the box is gone after 12 seconds: say it in the chat, once, when you are in a world */
          try {
            if (shown || !(ModAPI.player && ModAPI.world)) return;
            shown = true;
            ModAPI.displayToChat(S + "cBrewing+ " + VERSION + " did NOT start: Brewing+ " + older + " is also in your Mods list and runs instead, so potions will not go past level II. In Mods click Clear All Mods, add your mods again with their newest links, and reload.");
          } catch (e3) { /* ignore */ }
        });
        return;
      }
      window.__brewPlusRunning = VERSION;
    }
    try { ModAPI.meta.title("Brewing+"); ModAPI.meta.description("Glowstone dust raises a potion one level in a brewing stand; /brewlevel sets any level on what you hold."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    function jstr(x) { try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    var info = { inject: "not tried", rearm: 0, potency: "not tried", potencyHits: 0, potencyHooked: [], tip: "not tried", tipHooked: [], bigShown: 0, stackGui: "not tried", stackGuiHooked: [], stackGuiSeen: 0, stackGuiErr: "", asked: 0, autoAsked: 0 };

    /* the server part: queued before the singleplayer server starts, queued again for every new world (the Injector clears its list at each launch) */
    var serverCode = "";
    function injectServer() {
      try {
        serverCode = serverSource();
        var ds = ModAPI.dedicatedServer;
        if (!ds || typeof ds.appendCode !== "function") { info.inject = "unavailable: ModAPI.dedicatedServer.appendCode is missing"; return; }
        if (ds._wasUsed) { info.inject = "TOO LATE: the singleplayer server already started before this mod loaded (reload the page; mods load first)"; return; }
        ds.appendCode(serverCode);
        info.inject = "queued (" + serverCode.length + " chars) for the server worker";
      } catch (e) { info.inject = "FAILED: " + String(e && e.message || e); }
    }
    function rearmServer() {
      try {
        var ds = ModAPI.dedicatedServer;
        if (ds && ds._wasUsed && Array.isArray(ds._data) && serverCode && ds._data.indexOf(serverCode) < 0) { ds._data.push(serverCode); info.rearm++; }
      } catch (e) { /* not possible */ }
    }
    injectServer();

    /* The REAL level of a damage enchantment (Sharpness, Smite, Bane of Arthropods) that is bigger than the short the game keeps: LvlBig. While the game builds an item's tooltip (tipStack, set by the hook on
       ItemStack.getTooltipImpl) it asks for the words "enchantment.level.32767" once for every enchantment of the item whose short level is 32767, in the order of the list: the n-th such question is answered by
       the LvlBig of the n-th such entry (or not at all, when that entry has none: it really is 32767). */
    var tipStack = null, tipIdx = 0;
    /* MEASURED in the real game: what the game hands out is already WRAPPED, and ModAPI.util.wrap() of a wrapped object gives back one without methods. So only a raw object (a hook's argument) is wrapped. */
    function cw(o) { try { if (o && typeof o.getRef === "function") return o; return ModAPI.util.wrap(o) || o; } catch (e) { return o; } }
    function bigLevelOf(stack, n) {
      var s = cw(stack), tag, list, cnt, i, c, seen = 0, key = "ench";
      if (!s || !s.hasTagCompound()) return 0;
      tag = cw(s.getTagCompound());
      if (!tag.hasKey(ModAPI.util.str(key), 9)) return 0;
      list = cw(tag.getTagList(ModAPI.util.str(key), 10)); cnt = list.tagCount();
      for (i = 0; i < cnt; i++) {
        c = cw(list.getCompoundTagAt(i));
        if (c.getShort(ModAPI.util.str("lvl")) !== 32767) continue;
        if (seen++ === n) return c.hasKey(ModAPI.util.str("LvlBig"), 99) ? c.getDouble(ModAPI.util.str("LvlBig")) : 0;
      }
      return 0;
    }
    function installTooltip() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { info.tip = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_ItemStack_getTooltipImpl$/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__brewTip) return;
          var wrapped = function (self) {
            var prev = tipStack, prevIdx = tipIdx;
            tipStack = self; tipIdx = 0;                         /* only remembers which stack is being described; the game's own tooltip is what is returned */
            try { return orig.apply(this, arguments); } finally { tipStack = prev; tipIdx = prevIdx; }
          };
          wrapped.__brewTip = true;
          H[k] = wrapped; info.tipHooked.push(k);
        });
        info.tip = info.tipHooked.length ? "hooked " + info.tipHooked.join(", ") : "not found (no ItemStack.getTooltipImpl in the hook table): a big Sharpness shows as 32767";
      } catch (e) { info.tip = "failed: " + String(e && e.message || e).slice(0, 60); }
    }

    /* Stacking, the screen's half. The enchanting table's screen keeps its own copy of what the table offers, and its own onCraftMatrixChanged zeroes it as soon as the item in the table is enchanted. So here the item
       is handed over without its tag for the length of that call too (the same tag is put back in a finally): the screen then never zeroes what the server says the table offers. */
    function installStackGui() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { info.stackGui = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_ContainerEnchantment_onCraftMatrixChanged$/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__brewStack) return;
          var wrapped = function (self) {
            var item = null, rawTag = null, tag, sl, got;
            try {
              sl = cw(self).getSlot(0);
              got = sl ? cw(sl).getStack() : null;
              item = got ? cw(got) : null;
              if (item && item.hasTagCompound()) {
                tag = cw(item.getTagCompound());
                if (tag.hasKey(ModAPI.util.str("ench"), 9)) { rawTag = tag.getRef(); item.setTagCompound(null); info.stackGuiSeen++; }
              }
            } catch (e) { info.stackGuiErr = String(e && e.message || e).slice(0, 60); if (rawTag && item) { try { item.setTagCompound(rawTag); } catch (e1) { /* nothing more to do */ } } rawTag = null; }
            try { return orig.apply(this, arguments); }
            finally { if (rawTag) { try { item.setTagCompound(rawTag); } catch (e2) { try { item.setTagCompound(rawTag); } catch (e3) { info.stackGuiErr = "could not put the tag back: " + String(e3 && e3.message || e3).slice(0, 40); } } } }
          };
          wrapped.__brewStack = true;
          H[k] = wrapped; info.stackGuiHooked.push(k);
        });
        info.stackGui = info.stackGuiHooked.length ? "hooked " + info.stackGuiHooked.join(", ") : "not found (no ContainerEnchantment.onCraftMatrixChanged in the hook table): the table screen may show no buttons for an enchanted item";
      } catch (e) { info.stackGui = "failed: " + String(e && e.message || e).slice(0, 60); }
    }

    /* Levels above IV: the game's own words stop at IV, so "potion.potency.4" would show. When the game gives a key back unchanged, a numeral takes its place. */
    function installPotency() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { info.potency = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_StatCollector_translateToLocal$/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPotency) return;
          var wrapped = function () {
            var r = orig.apply(this, arguments), i, m, big;
            try {
              for (i = 0; i < arguments.length; i++) {
                if (arguments[i] === r && r != null) {                /* the game found no words for this key and returned the key itself */
                  m = /^(potion\.potency|enchantment\.level)\.(\d+)$/.exec(jstr(r));
                  if (m && m[1] === "potion.potency" && +m[2] >= 1) { info.potencyHits++; return ModAPI.util.str(roman(+m[2] + 1)); }
                  if (m && m[1] === "enchantment.level" && +m[2] >= 1) {
                    info.potencyHits++;
                    if (+m[2] === 32767 && tipStack) {
                      try { big = bigLevelOf(tipStack, tipIdx++); } catch (e2) { big = 0; }          /* an unreadable tag: the plain number, as for any other level */
                      if (big > 32767) { info.bigShown++; return ModAPI.util.str(String(big)); }
                    }
                    return ModAPI.util.str(+m[2] <= 10 ? roman(+m[2]) : String(+m[2]));
                  }      /* the game has words for 1 to 10; 11 and up are shown as plain numbers */
                  break;
                }
              }
            } catch (e) { /* the game's own answer */ }
            return r;
          };
          wrapped.__brewPotency = true;
          H[k] = wrapped; info.potencyHooked.push(k);
        });
        info.potency = info.potencyHooked.length ? "hooked " + info.potencyHooked.join(", ") : "not found (no StatCollector.translateToLocal in the hook table): levels above IV show as potion.potency.N";
      } catch (e) { info.potency = "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    installTooltip();
    installStackGui();
    installPotency();

    /* ---- the report panel: what the page knows plus the server's answer to /brewcheck (read back from the chat), as text to select, copy and paste (the chat itself cannot be copied) ---- */
    function plain(t) { return String(t).replace(/\u00a7./g, ""); }
    function compText(comp) { try { return plain(jstr(ModAPI.util.wrap(raw(comp)).getUnformattedText())); } catch (e) { return ""; } }
    /* the chat lines, oldest first, or null when they cannot be read (the same fields that redsteel.js and villagetown.js read) */
    function chatLinesAll(max) {
      try {
        var gui = ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI), lines = gui.chatLines, cg, n, out = [], i, cl, t;
        /* MEASURED in the real game: the wrapper's own chatLines is a usable list; gui.getCorrective() hands out the RAW object (cg.chatLines.size is not a function), so it is only the second way */
        if (!lines || typeof lines.size !== "function") {
          cg = typeof gui.getCorrective === "function" ? gui.getCorrective() : gui;
          lines = cw(cg && cg.chatLines);
        }
        n = lines.size();
        for (i = 0; i < n && i < max; i++) {
          cl = lines.get(i); t = "";
          try { t = compText(cl.getChatComponent()); } catch (e1) { t = ""; }
          out.push(t);
        }
        return out.reverse();
      } catch (e) { return null; }
    }
    function buildReport() {
      var o = [], lines, ua = "?";
      try { ua = navigator.userAgent; } catch (e) { ua = "?"; }
      o.push("BREWING+ REPORT " + VERSION + "  " + new Date().toISOString().slice(0, 19));
      o.push("BROWSER: " + ua);
      o.push("SERVER PART: " + info.inject + (info.rearm ? " (queued again " + info.rearm + "x)" : ""));
      o.push("LEVEL NUMERALS: " + info.potency + " (used " + info.potencyHits + "x)");
      o.push("TOOLTIP: " + info.tip + " (shown " + info.bigShown + "x)");
      o.push("STACKING SCREEN: " + info.stackGui + (info.stackGuiErr ? " (last problem: " + info.stackGuiErr + ")" : "") + " (used " + info.stackGuiSeen + "x)");
      lines = chatLinesAll(16);
      o.push("CHAT, oldest first (the server's answer to /brewcheck is the four lines that start at 'Brewing+ server check'):");
      if (!lines) o.push("  (the chat could not be read here: type /brewcheck and read line 4 to Claude)");
      else lines.forEach(function (t) { o.push("  | " + t); });
      return o.join("\n");
    }
    var reportKeyHooked = false;
    function closeReport() { var e = document.getElementById("bp-report"); if (e && e.parentNode) e.parentNode.removeChild(e); }
    function showReport(text) {
      try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e0) { /* ignore */ }
      closeReport();
      var ov = document.createElement("div"); ov.id = "bp-report";
      ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;font:12px monospace;color:#eee";
      var box = document.createElement("div");
      box.style.cssText = "background:#222;border:3px solid #888;width:min(820px,95vw);max-height:92vh;overflow:auto;padding:12px";
      var head = document.createElement("div");
      head.textContent = "Brewing+ report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.";
      head.style.cssText = "color:#ffcc44;margin-bottom:6px";
      var pre = document.createElement("pre");
      pre.textContent = text; pre.style.cssText = "white-space:pre-wrap;word-break:break-all;user-select:text;-webkit-user-select:text;margin:6px 0;color:#eee";
      var btn = document.createElement("button"); btn.textContent = "Close"; btn.style.cssText = "font:inherit;padding:4px 12px;cursor:pointer";
      btn.addEventListener("click", closeReport);
      box.appendChild(head); box.appendChild(pre); box.appendChild(btn); ov.appendChild(box); document.body.appendChild(ov);
      if (!reportKeyHooked) {
        reportKeyHooked = true;
        window.addEventListener("keydown", function (e) { if (e.code === "Escape" && document.getElementById("bp-report")) { closeReport(); e.preventDefault(); e.stopPropagation(); } }, true);
      }
    }
    function startReport() {
      say(S + "7Brewing+: asking the server and building the report: it opens in 2 seconds. Click inside it, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes it.");
      try { ModAPI.player.sendChatMessage(ModAPI.util.str("/brewcheck")); info.asked++; } catch (e) { /* not in a world: the report says what the page knows */ }
      setTimeout(function () { try { showReport(buildReport()); } catch (e) { say(S + "cBrewing+: could not open the report: " + e); } }, 2000);
    }

    var wasIn = false, ticks = 0, checkAt = -1;
    ModAPI.addEventListener("update", function () {
      try {
        ticks++;
        var inw = !!(ModAPI.player && ModAPI.world);
        if (!inw && wasIn) rearmServer();
        if (inw && !wasIn) checkAt = ticks + 100;                          /* 5 seconds after you join a world: ask the server part whether it is ready (one line in the chat, no command to type) */
        if (!inw) checkAt = -1;
        if (inw && checkAt > 0 && ticks >= checkAt) { checkAt = -1; info.autoAsked++; ModAPI.player.sendChatMessage(ModAPI.util.str("/brewcheck short")); }
        wasIn = inw;
      } catch (e) { /* never break the game loop */ }
    });
    try { ModAPI.require("player"); } catch (e) { /* optional */ }
    try { ModAPI.require("world"); } catch (e) { /* optional */ }
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var words = m.slice(1).trim().split(/\s+/);
        if (words[0].toLowerCase() !== "brewing") return;
        ev.preventDefault = true;
        if ((words[1] || "").toLowerCase() === "report") { startReport(); return; }
        say(S + "6Brewing+ " + VERSION + S + "7: the game makes level II with the first glowstone dust, every further dust in a brewing stand makes the potion one level stronger (III, IV ... up to 128), 20 seconds a round. Fermented Glowstone (a slimeball + a glowstone dust, needs Redsteel) adds 16 levels per piece, a whole stack in one round, up to level 128: the game cannot store more than that in a potion (/brewstep changes the 16). Fermented Redstone (slimeball + redstone) makes every effect last as long as the game can count (about 1,988 days). Fermented Lapis (slimeball + lapis lazuli) as the lapis in an enchanting table sets the enchantments you get to 32767, and Sharpness, Smite and Bane of Arthropods to 2147483647 (a few are held back while the limits are ON: /brewlimits). An enchanted item can go back into the enchanting table: the new enchantments are added on top (/brewstack).");
        say(S + "7Server part: " + info.inject + (info.rearm ? " (queued again " + info.rearm + "x)" : "") + ". Level numerals: " + info.potency + (info.potencyHits ? " (used " + info.potencyHits + "x)" : "") + ".");
        say(S + "7Commands: /brewing (this; /brewing report opens text to copy), /brewcheck (what the server found), /brewlevel (ANY level on what you hold), /brewstep (levels per Fermented Glowstone), /brewtalk (stands say what they do), /brewlimits (enchantment limits), /brewstack (stacking in the enchanting table).");
        say(S + "7Big enchantment numbers on the tooltip: " + info.tip + (info.bigShown ? " (shown " + info.bigShown + "x)" : "") + ".");
        say(S + "7Stacking in the enchanting table screen: " + info.stackGui + (info.stackGuiSeen ? " (used " + info.stackGuiSeen + "x)" : "") + (info.stackGuiErr ? " (last problem: " + info.stackGuiErr + ")" : "") + ".");
        say(S + "7Asking the server what it found (four lines follow in the chat; if you see \"Unknown command\" or nothing follows, the server part is not running: in Mods click Clear All Mods, add your mods again, reload)...");
        info.asked++;
        ModAPI.player.sendChatMessage(ModAPI.util.str("/brewcheck"));
      } catch (e) { say(S + "cBrewing+: " + e); }
    });
    banner("Brewing+ " + VERSION + " loaded. Glowstone dust raises a potion one level in a brewing stand; Fermented Glowstone adds " + FERM_STEP + " levels each (stack them, up to level 128), Fermented Redstone makes it last as long as the game can count, Fermented Lapis in an enchanting table gives huge enchantment levels, and enchantments stack: an enchanted item can go back into the table. Type /brewlevel to set ANY level on the potion or enchanted item in your hand.", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Brewing+] failed to start", err);
    banner("Brewing+ failed to start: " + err, false);
  }
})();
