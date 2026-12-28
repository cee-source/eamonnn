/*
 * Brewing+ v5 - an EaglerForge mod for EaglercraftX 1.8.8.
 *
 * GLOWSTONE DUST MAKES A POTION ONE LEVEL STRONGER EVERY TIME, WITHOUT A LIMIT.
 *   In a brewing stand the game itself makes level II with the first dust. Every further dust makes the potion one level stronger: III, IV, V ... up to level 128 (the game keeps the level in one byte).
 *   One round is 20 seconds, like every brewing round. Two dust in the ingredient slot are two rounds (II, then III), three dust are three rounds (IV), and so on.
 *   The duration stays what it was. Splash potions stay splash potions, the colour stays, and a line "Level N" is added to the tooltip.
 *   A potion without an effect (a water bottle, an awkward, mundane or thick potion) is NOT touched: glowstone does what it always did to those.
 *
 * FERMENTED GLOWSTONE: a slimeball and a glowstone dust in the crafting grid make Fermented Glowstone (Redsteel v16 adds that recipe: a SUGAR item with a name and the hidden tag FermentedGlowstone, painted lime).
 *   In the ingredient slot of a brewing stand it does what a glowstone dust does, but in ONE 20-second round it sets every effect of every potion in the stand to the highest level a potion can carry.
 *   Why level 128 and not 1000: the game keeps a potion effect's level in ONE BYTE (in the item data and in the network packets), so 127 (= level 128) is the most a potion can say. Instant Health and Instant
 *   Damage stop at level 29: above that the game's own arithmetic (4 or 6 shifted left by the level) overflows to zero and they would heal or hurt for nothing.
 *   Sugar is the ingredient the game's own brewing leaves alone on a potion that has an effect (it only changes an AWKWARD potion), so the game does not use it up first. (An awkward potion in the same
 *   stand would make the game turn it into a swiftness potion with the fermented sugar: keep awkward potions out of the stand.)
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
 *
 * It sends no commands, reads no files, never touches the network.
 */
(function () {
  "use strict";

  var S = "\u00a7";
  var VERSION = "v5";
  var MAX_AMP = 127;                       /* a potion effect's amplifier is a BYTE in the game's data: level 128 is the top */
  var ROUND_TICKS = 400;                   /* a brewing round, as in the game: 20 seconds */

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
      if (G.__brewPlus5) return;
      var st = G.__brewPlus5 = { state: "waiting", hooked: [], keys: "", err: "", updates: 0, stands: 0, rounds: 0, fermented: 0, raised: 0, maxed: 0, loreErr: "", last: "", scan: "", route: "", routeErr: "", itemRoute: "", noField: 0, fieldErr: "" };
      var MAXAMP = spec.maxAmp, ROUND = spec.round, SUFFIX = "_TileEntityBrewingStand_update", FERM = "FermentedGlowstone";
      var states = new WeakMap(), step = "";
      function at(name) { step = name; }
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
      function topOf(id) { return id === 6 || id === 7 ? 28 : MAXAMP; }
      /* is this the ingredient made from a slimeball and a glowstone dust (a sugar with the hidden marker tag)? */
      function isFermented(stack) {
        var tag;
        if (!isItem(stack, "sugar", "item.sugar")) return false;
        try { tag = wrap(stack.getTagCompound()); } catch (e) { return false; }
        return !!(tag && tag.hasKey(str(FERM), 1));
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
      /* The bottle slots whose potion glowstone can raise: a potion with at least one effect, none of them at the top level. */
      function upgradable(stand) {
        var out = [], i, s, ef, j, top, desc = [], maxed = 0;
        for (i = 0; i < 3; i++) {
          s = slot(stand, i);
          if (!s) { desc.push("empty"); continue; }
          if (!isItem(s, "potion", "item.potion")) { desc.push("not a potion"); continue; }
          ef = effectsOf(s);
          desc.push(metaOf(s) + ":" + (ef ? ef.map(function (x) { return x.id + "/" + x.amp; }).join(",") : "no effect"));
          if (!ef) continue;
          top = false;
          for (j = 0; j < ef.length; j++) if (ef[j].amp >= topOf(ef[j].id) || ef[j].amp < 0) top = true;
          if (top) { maxed++; continue; }
          out.push(i);
        }
        st.maxed = maxed;
        st.scan = "bottles " + desc.join(" | ");
        return out;
      }
      /* One level up (every effect of the potion gets Amplifier + 1), or with the fermented ingredient straight to the top (written as custom effects); returns the new level. */
      function raise(stack, toTop) {
        var ef = effectsOf(stack), level = 0, tag, list, c, j, disp, lore, na;
        if (!ef) return 0;
        at("raising a potion");
        if (ef[0].tag) {
          for (j = 0; j < ef.length; j++) { na = toTop ? topOf(ef[j].id) : Math.min(ef[j].amp + 1, topOf(ef[j].id)); ef[j].tag.setByte(str("Amplifier"), na); level = Math.max(level, na + 1); }
        } else {
          list = newNbt("net.minecraft.nbt.NBTTagList");
          for (j = 0; j < ef.length; j++) {
            na = toTop ? topOf(ef[j].id) : Math.min(ef[j].amp + 1, topOf(ef[j].id));
            c = newNbt("net.minecraft.nbt.NBTTagCompound");
            c.setByte(str("Id"), ef[j].id); c.setByte(str("Amplifier"), na); c.setInteger(str("Duration"), ef[j].dur); c.setByte(str("Ambient"), 0);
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
      function doRound(stand, ing, mine, ferm) {
        var i, s, m0, target, level, stacks = [], last = "";
        at("a round: reading the bottles");
        for (i = 0; i < mine.length; i++) stacks.push(slot(stand, mine[i]));
        at("a round: raising the potions");
        for (i = 0; i < mine.length; i++) {
          s = stacks[i]; m0 = metaOf(s);
          /* The game decides what an ingredient does from the potion's damage value alone and ignores the custom effects. Its own "level II" marker is bit 32: with it set (and the potion not an extended one)
             the game finds nothing left to change, so its own brewing never spends a dust on this potion by itself. */
          target = ((m0 % 16) !== 0 && Math.floor(m0 / 64) % 2 === 0) ? (Math.floor(m0 / 32) % 2 === 1 ? m0 : m0 + 32) : m0;
          level = raise(s, ferm);
          if (target !== m0) s.setItemDamage(target);
          st.raised++; last += (last ? ", " : "") + "slot " + mine[i] + " now level " + level + (ferm ? " (fermented)" : "");
        }
        at("a round: using one dust");
        ing.splitStack(1);
        if (count(ing) <= 0) need(stand, "setInventorySlotContents")(3, null);
        try { stand.markDirty(); } catch (e) { /* the potions are changed already */ }
        st.rounds++; if (ferm) st.fermented++; st.last = last;
      }
      function showProgress(stand, n) {
        if (st.noField) return;
        try { need(stand, "setField")(0, Math.max(2, ROUND - n)); }
        catch (e) { st.noField = 1; st.fieldErr = String(e && e.message || e).slice(0, 60); }
      }
      function halt(T) { T.on = false; T.n = 0; T.sig = ""; }
      /* what the mod does for one stand, once per tick, after the game's own update (a stand that is doing nothing is looked at every 10th tick only) */
      function driver(self) {
        var T = states.get(self), stand, ing, bt, mine, sig, fresh, ferm = false;
        if (!T) { T = { stand: null, idle: 0, n: 0, sig: "", on: false, cool: 0 }; states.set(self, T); st.stands++; }
        if (T.cool > 0) { T.cool--; return; }
        if (!T.on) { T.idle++; if (T.idle % 10 !== 0) return; }
        try {
          at("reading the stand");
          if (!T.stand) T.stand = wrap(self);
          stand = T.stand;
          ing = slot(stand, 3);
          if (!ing || count(ing) <= 0) { halt(T); return; }
          if (!isItem(ing, "glowstone_dust", "item.yellowDust")) { ferm = isFermented(ing); if (!ferm) { halt(T); return; } }
          at("reading the brewing time");
          bt = need(stand, "getField")(0);
          if (bt > 0) { halt(T); return; }                     /* the game is brewing something itself: not ours */
          mine = upgradable(stand);
          if (!mine.length) { halt(T); return; }
          sig = (ferm ? "F" : "G") + mine.map(function (k) { return k + ":" + metaOf(slot(stand, k)); }).join("|");
          fresh = !T.on || sig !== T.sig;
          if (T.on && sig !== T.sig) T.n = 0;                  /* the bottles were changed: start over, as the game does */
          T.on = true; T.sig = sig; T.n++;
          /* The arrow is NOT written on a fresh tick (the timer just started, the bottles changed, or a round just ended). The game starts a brew of its own only when brewTime is 0 at the start of its
             update, and the arrow would keep that from ever being so (a stand whose last ingredient was another one even resets it again and again): this free tick lets the game start a brew it can do. */
          if (T.n >= ROUND) { doRound(stand, ing, mine, ferm); T.n = 0; T.sig = ""; }
          else if (!fresh) showProgress(stand, T.n);
        } catch (e) {
          st.err = step + ": " + String(e && e.message || e).slice(0, 100);
          T.cool = 40; halt(T);
        }
      }
      var hookIt = function (H) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= SUFFIX.length && k.slice(k.length - SUFFIX.length) === SUFFIX; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus5) return;
          var w = function (self) {
            var r = orig.apply(this, arguments);                /* the game's own update, first, always */
            st.updates++;
            try { driver(self); } catch (e) { st.err = "driver: " + String(e && e.message || e).slice(0, 80); }
            return r;
          };
          w.__brewPlus5 = true;
          H[k] = w; st.hooked.push(k);
        });
        return keys.length;
      };
      var attempt = function () {
        if (st.state === "done") return;
        try {
          var H = ModAPI.hooks && ModAPI.hooks.methods;
          if (!H) throw new Error("no hook table");
          if (hookIt(H)) st.state = "done";
          else { st.state = "failed"; st.err = "not found: a hook ending in " + SUFFIX; st.keys = Object.keys(H).filter(function (k) { return k.indexOf("BrewingStand") >= 0; }).slice(0, 10).join(", "); }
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
          if (st.state !== "done") attempt();
          lines = parts[1] === "short" ? [st.state === "done" ? SEC + "aBrewing+ is ready: it watches every brewing stand." + (st.err ? SEC + "e (last problem: " + st.err + ")" : "") : SEC + "cBrewing+ is NOT ready: " + st.err + ". Type /brewing and tell Claude what it says."] : [
            "Brewing+ server check: " + (st.state === "done" ? "hooked " + st.hooked.join(", ") : "NOT hooked (" + st.err + "; brewing stand keys: " + (st.keys || "none") + ")"),
            "update calls " + st.updates + " (stands seen " + st.stands + "), rounds " + st.rounds + " (" + st.fermented + " fermented), potions raised " + st.raised + ", potions at the top in the last scan " + st.maxed,
            "effects read via " + (st.route || ("NOTHING YET" + (st.routeErr ? " (" + st.routeErr + ")" : ""))) + "; items recognised by " + (st.itemRoute || "nothing yet"),
            (st.scan ? "last scan: " + st.scan : "no stand with glowstone in it seen yet") + (st.last ? "; last round: " + st.last : "") + (st.err && st.state === "done" ? "; last problem: " + st.err : "") +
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
      attempt();
    } catch (e8) { try { console.log("[Brewing+] server code failed: " + e8); } catch (e9) { /* ignore */ } }
  }
  /** The text that goes into the worker. */
  function serverSource() { return "(" + brewServerMain.toString() + ")(" + JSON.stringify({ maxAmp: MAX_AMP, round: ROUND_TICKS }) + ")"; }

  var api = { roman: roman, brewServerMain: brewServerMain, serverSource: serverSource, VERSION: VERSION, MAX_AMP: MAX_AMP, ROUND_TICKS: ROUND_TICKS };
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
        banner("Brewing+ is loaded TWICE (" + older + " is already running, and this is " + VERSION + "): in Mods delete the OLD Brewing+ entry (the one whose link does not end in ?v=5) and reload. This copy did not start.", false);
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
    try { ModAPI.meta.title("Brewing+"); ModAPI.meta.description("Glowstone dust raises a potion one level in a brewing stand, without a limit."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    function jstr(x) { try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    var info = { inject: "not tried", rearm: 0, potency: "not tried", potencyHits: 0, potencyHooked: [], asked: 0, autoAsked: 0 };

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

    /* Levels above IV: the game's own words stop at IV, so "potion.potency.4" would show. When the game gives a key back unchanged, a numeral takes its place. */
    function installPotency() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { info.potency = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_StatCollector_translateToLocal$/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPotency) return;
          var wrapped = function () {
            var r = orig.apply(this, arguments), i, m;
            try {
              for (i = 0; i < arguments.length; i++) {
                if (arguments[i] === r && r != null) {                /* the game found no words for this key and returned the key itself */
                  m = /^potion\.potency\.(\d+)$/.exec(jstr(r));
                  if (m && +m[1] >= 1) { info.potencyHits++; return ModAPI.util.str(roman(+m[1] + 1)); }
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
    installPotency();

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
        if (m.slice(1).trim().split(/\s+/)[0].toLowerCase() !== "brewing") return;
        ev.preventDefault = true;
        say(S + "6Brewing+ " + VERSION + S + "7: the game makes level II with the first glowstone dust, every further dust in a brewing stand makes the potion one level stronger (III, IV ... up to 128), 20 seconds a round. Fermented Glowstone (a slimeball + a glowstone dust, needs Redsteel) sets the potion to level 128 in one round: the game cannot store more than that in a potion.");
        say(S + "7Server part: " + info.inject + (info.rearm ? " (queued again " + info.rearm + "x)" : "") + ". Level numerals: " + info.potency + (info.potencyHits ? " (used " + info.potencyHits + "x)" : "") + ".");
        say(S + "7Asking the server what it found (four lines follow in the chat; if you see \"Unknown command\" or nothing follows, the server part is not running: in Mods click Clear All Mods, add your mods again, reload)...");
        info.asked++;
        ModAPI.player.sendChatMessage(ModAPI.util.str("/brewcheck"));
      } catch (e) { say(S + "cBrewing+: " + e); }
    });
    banner("Brewing+ " + VERSION + " loaded. Glowstone dust raises a potion one level in a brewing stand; Fermented Glowstone sets it to level 128.", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Brewing+] failed to start", err);
    banner("Brewing+ failed to start: " + err, false);
  }
})();
