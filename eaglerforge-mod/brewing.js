/*
 * Brewing+ v1 - an EaglerForge mod for EaglercraftX 1.8.8.
 *
 * GLOWSTONE DUST MAKES A POTION ONE LEVEL STRONGER EVERY TIME, WITHOUT A LIMIT.
 *   In a brewing stand one glowstone dust on a potion makes it level II, the next one level III, then IV, V ... (up to level 128: the game keeps the level in one byte).
 *   Two dust in the ingredient slot are two brewing rounds (20 seconds each): the first makes level II, the second level III. Three dust: level IV. And so on.
 *   The duration stays what it was (vanilla halves it for level II). Splash potions stay splash potions, the colour stays, a line "Level N" is added to the tooltip.
 *   A potion without an effect (a water bottle, an awkward potion, a mundane or thick one) is NOT touched: glowstone does what it always did to those.
 *
 * HOW (researched in the Redsteel mod, which does the same for crafting recipes): brewing is done by the singleplayer SERVER, which runs in a separate worker. ModAPI.dedicatedServer.appendCode(code)
 *   puts code into that worker before it starts. There the mod wraps the game's own TileEntityBrewingStand.canBrew and TileEntityBrewingStand.brewPotions (through ModAPI.hooks.methods):
 *   canBrew says yes when glowstone dust is in the ingredient slot and a potion with an effect is in a bottle slot; brewPotions lets the game do its own work first (other slots, the dust it uses) and
 *   then raises the level of each effect potion by writing the effects into the potion as "CustomPotionEffects" (that is how the game stores any custom potion: Id, Amplifier, Duration).
 *   The game decides what an ingredient does from the potion's damage value alone, so the damage value gets the game's own "level II" bit: the game then sees nothing left to change.
 *   If anything goes wrong in the mod's own code, the game's own brewing runs as if the mod were not there.
 *   UNVERIFIED in the real game: the hook names (TileEntityBrewingStand.canBrew / brewPotions, found by name), the item names (potion, glowstone_dust), static call PotionHelper.getPotionEffects.
 *   /brewing says what was found.
 *
 * Levels above IV: the game has no words for them ("potion.potency.4" would show); a hook on StatCollector.translateToLocal turns those into numerals (V, VI, ... CXXVIII).
 *
 * COMMANDS (typed in chat):
 *   /brewing     says whether the server part was queued, and asks it what it hooked (the answer appears in the chat)
 *
 * It sends no commands, reads no files, never touches the network.
 */
(function () {
  "use strict";

  var S = "\u00a7";
  var VERSION = "v1";
  var MAX_AMP = 127;                       /* a potion effect's amplifier is a BYTE in the game's data: level 128 is the top */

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
      if (G.__brewPlus1) return;
      var st = G.__brewPlus1 = { state: "waiting", hooked: [], keys: "", err: "", brewed: 0, upgrades: 0, maxed: 0, loreErr: "", last: "" };
      var MAXAMP = spec.maxAmp;
      function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
      function wrap(o) { try { return ModAPI.util.wrap(o) || o; } catch (e) { return o; } }
      function str(s) { var f = ModAPI.util.str || ModAPI.util.string; return f(s); }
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
      function itemRaw(name) { var it = ModAPI.items && ModAPI.items[name]; if (!it) throw new Error("item " + name + " not found"); return raw(it); }
      function isItem(stack, name) { return !!stack && raw(stack.getItem()) === itemRaw(name); }
      function slot(stand, i) { var s = need(stand, "getStackInSlot")(i); return s ? wrap(s) : null; }

      /* The effects of a potion: [{ id, amp, dur, tag }] (tag = the NBT compound when they are custom effects), or null when it has none (a water bottle ...). */
      function effectsOf(stack) {
        var tag = null, out = [], list, i, n, c, meta, ph, g, e;
        try { if (stack.hasTagCompound()) tag = wrap(stack.getTagCompound()); } catch (e1) { tag = null; }
        if (tag) {
          try {
            if (tag.hasKey(str("CustomPotionEffects"), 9)) {
              list = wrap(tag.getTagList(str("CustomPotionEffects"), 10)); n = list.tagCount();
              for (i = 0; i < n; i++) {
                c = wrap(list.getCompoundTagAt(i));
                out.push({ id: c.getByte(str("Id")), amp: c.getByte(str("Amplifier")), dur: c.getInteger(str("Duration")), tag: c });
              }
              if (out.length) return out;
            }
          } catch (e2) { out = []; }
        }
        meta = stack.getMetadata();
        ph = classOf("net.minecraft.potion.PotionHelper");
        g = ph.staticMethods && ph.staticMethods.getPotionEffects;
        if (!g || typeof g.method !== "function") throw new Error("PotionHelper.getPotionEffects is missing");
        list = g.method(meta, 0);
        if (!list) return null;
        list = wrap(list); n = list.size();
        for (i = 0; i < n; i++) { e = wrap(list.get(i)); out.push({ id: e.getPotionID(), amp: e.getAmplifier(), dur: e.getDuration(), tag: null }); }
        return out.length ? out : null;
      }
      /* The bottle slots whose potion glowstone can raise: a potion with at least one effect, none of them at the top level. */
      function upgradable(stand) {
        var ing = slot(stand, 3), out = [], i, s, ef, j, top;
        if (!ing || count(ing) <= 0 || !isItem(ing, "glowstone_dust")) return out;
        for (i = 0; i < 3; i++) {
          s = slot(stand, i);
          if (!s || !isItem(s, "potion")) continue;
          ef = effectsOf(s);
          if (!ef) continue;
          top = false;
          for (j = 0; j < ef.length; j++) if (ef[j].amp >= MAXAMP || ef[j].amp < 0) top = true;
          if (top) { st.maxed++; continue; }
          out.push(i);
        }
        return out;
      }
      /* One level up: every effect of the potion gets Amplifier + 1 (written as custom effects), the metadata (colour, splash) stays. */
      function raise(stack) {
        var ef = effectsOf(stack), level = 0, tag, list, c, j, disp, lore;
        if (!ef) return 0;
        if (ef[0].tag) {
          for (j = 0; j < ef.length; j++) { ef[j].tag.setByte(str("Amplifier"), ef[j].amp + 1); level = Math.max(level, ef[j].amp + 2); }
        } else {
          list = newNbt("net.minecraft.nbt.NBTTagList");
          for (j = 0; j < ef.length; j++) {
            c = newNbt("net.minecraft.nbt.NBTTagCompound");
            c.setByte(str("Id"), ef[j].id); c.setByte(str("Amplifier"), ef[j].amp + 1); c.setInteger(str("Duration"), ef[j].dur); c.setByte(str("Ambient"), 0);
            list.appendTag(raw(c));
            level = Math.max(level, ef[j].amp + 2);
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

      var origCan = null, origBrew = null;
      function canBrew(self) {
        var r = origCan.apply(this, arguments);
        if (r) return r;
        try { if (upgradable(wrap(self)).length) return typeof r === "boolean" ? true : 1; } catch (e) { st.err = String(e && e.message || e).slice(0, 80); }
        return r;
      }
      function brewPotions(self) {
        var stand, mine = [], metas = {}, ing, before, after, i, s, level, m0, target, last = "";
        try { stand = wrap(self); mine = upgradable(stand); } catch (e) { st.err = String(e && e.message || e).slice(0, 80); mine = []; }
        if (!mine.length) return origBrew.apply(this, arguments);
        try {
          ing = slot(stand, 3); before = count(ing);
          for (i = 0; i < mine.length; i++) metas[mine[i]] = slot(stand, mine[i]).getMetadata();
        } catch (e4) { st.err = String(e4 && e4.message || e4).slice(0, 80); return origBrew.apply(this, arguments); }
        var r = origBrew.apply(this, arguments);              /* the game's own round: other slots, and one dust if it changed anything */
        try {
          for (i = 0; i < mine.length; i++) {
            s = slot(stand, mine[i]);
            if (!s) continue;
            m0 = metas[mine[i]];
            /* The game decides brewing from the damage value alone (it ignores the custom effects). Its own "level II" marker is bit 32: with that set on a potion that has a game effect (and is not
               an extended one) the game sees nothing left to change, so it never raises this potion a second time by its own rules, and the level goes up once, here. */
            target = ((m0 % 16) !== 0 && Math.floor(m0 / 64) % 2 === 0) ? (Math.floor(m0 / 32) % 2 === 1 ? m0 : m0 + 32) : m0;
            if (s.getMetadata() !== m0) s.setItemDamage(m0);                /* the game may have made its own level II just now: the effects are read from the potion as it was */
            level = raise(s);
            if (target !== m0) s.setItemDamage(target);
            st.upgrades++; last = "slot " + mine[i] + " -> level " + level;
          }
          ing = slot(stand, 3); after = ing ? count(ing) : 0;
          if (ing && after >= before) {                       /* the game did not use a dust (nothing of its own to change): this round uses one */
            ing.splitStack(1);
            if (count(ing) <= 0) need(stand, "setInventorySlotContents")(3, null);
          }
          st.brewed++; st.last = last;
        } catch (e5) { st.err = String(e5 && e5.message || e5).slice(0, 80); }
        return r;
      }
      var hookIt = function (H, suffix, make) {
        var keys = Object.keys(H).filter(function (k) { return typeof H[k] === "function" && k.length >= suffix.length && k.slice(k.length - suffix.length) === suffix; });
        keys.forEach(function (k) {
          var orig = H[k];
          if (orig.__brewPlus1) return;
          var w = make(orig);
          w.__brewPlus1 = true;
          H[k] = w; st.hooked.push(k);
        });
        return keys.length;
      };
      var attempt = function () {
        if (st.state === "done") return;
        try {
          var H = ModAPI.hooks && ModAPI.hooks.methods;
          if (!H) throw new Error("no hook table");
          var a = hookIt(H, "_TileEntityBrewingStand_canBrew", function (o) { origCan = o; return canBrew; });
          var b = hookIt(H, "_TileEntityBrewingStand_brewPotions", function (o) { origBrew = o; return brewPotions; });
          if (a && b && origCan && origBrew) st.state = "done";
          else { st.state = "failed"; st.err = "not found: " + (a ? "" : "canBrew ") + (b ? "" : "brewPotions"); st.keys = Object.keys(H).filter(function (k) { return k.indexOf("BrewingStand") >= 0; }).slice(0, 8).join(", "); }
        } catch (e6) { st.state = "failed"; st.err = String(e6 && e6.message || e6).slice(0, 100); }
      };
      ModAPI.addEventListener("bootstrap", attempt);
      ModAPI.addEventListener("serverstart", attempt);
      ModAPI.addEventListener("processcommand", function (ev) {
        try {
          var cmd = String(ev && ev.command || "").toLowerCase().trim();
          if (cmd.charAt(0) === "/") cmd = cmd.slice(1);
          if (cmd !== "brewcheck") return;
          if (st.state !== "done") attempt();
          var text = "Brewing+ server check: " + (st.state === "done" ? "hooked " + st.hooked.join(", ") : "NOT hooked (" + st.err + (st.keys ? "; brewing stand keys: " + st.keys : "") + ")") +
            "; rounds with glowstone " + st.brewed + ", potions raised " + st.upgrades + ", already at the top " + st.maxed + (st.err && st.state === "done" ? "; last problem: " + st.err : "") +
            (st.loreErr ? "; tooltip line: " + st.loreErr : "") + (st.last ? "; last: " + st.last : "");
          var mk = ModAPI.util.string || ModAPI.util.str;
          var comp = ModAPI.reflect.getClassById("net.minecraft.util.ChatComponentText").constructors[0](mk(text));
          ev.sender.addChatMessage(comp);
          ev.preventDefault = true;
        } catch (e7) { /* no reply: the client says "no answer" */ }
      });
      attempt();
    } catch (e8) { try { console.log("[Brewing+] server code failed: " + e8); } catch (e9) { /* ignore */ } }
  }
  /** The text that goes into the worker. */
  function serverSource() { return "(" + brewServerMain.toString() + ")(" + JSON.stringify({ maxAmp: MAX_AMP }) + ")"; }

  var api = { roman: roman, brewServerMain: brewServerMain, serverSource: serverSource, VERSION: VERSION, MAX_AMP: MAX_AMP };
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
      if (window.__brewPlusRunning) { banner("Brewing+ is loaded TWICE (" + window.__brewPlusRunning + " is already running, and this is " + VERSION + "): delete one of the two entries in Mods and reload. This copy did not start.", false); return; }
      window.__brewPlusRunning = VERSION;
    }
    try { ModAPI.meta.title("Brewing+"); ModAPI.meta.description("Glowstone dust raises a potion one level in a brewing stand, without a limit."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    function jstr(x) { try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    var info = { inject: "not tried", rearm: 0, potency: "not tried", potencyHits: 0, potencyHooked: [], asked: 0 };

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

    var wasIn = false;
    ModAPI.addEventListener("update", function () {
      try {
        var inw = !!(ModAPI.player && ModAPI.world);
        if (!inw && wasIn) rearmServer();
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
        say(S + "6Brewing+ " + VERSION + S + "7: glowstone dust in a brewing stand raises a potion one level each round (II, III, IV ... up to 128); two dust = two rounds.");
        say(S + "7Server part: " + info.inject + (info.rearm ? " (queued again " + info.rearm + "x)" : "") + ". Level numerals: " + info.potency + (info.potencyHits ? " (used " + info.potencyHits + "x)" : "") + ".");
        say(S + "7Asking the server what it hooked (the answer follows in the chat; if nothing follows, the server part is not running)...");
        info.asked++;
        ModAPI.player.sendChatMessage(ModAPI.util.str("/brewcheck"));
      } catch (e) { say(S + "cBrewing+: " + e); }
    });
    banner("Brewing+ " + VERSION + " loaded. Glowstone dust raises a potion one level in a brewing stand.", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Brewing+] failed to start", err);
    banner("Brewing+ failed to start: " + err, false);
  }
})();
