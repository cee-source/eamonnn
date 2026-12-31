/*
 * Warrior Diary - an EaglerForge (Injector build) mod. One file, no dependencies.
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL)
 *          or "Upload" (pick this file). Then start / re-enter a world.
 *
 * USE:  K = stats screen, J = abilities screen, Esc or the Close button = close.
 *       Chat commands (they are not sent to the server):
 *         /stats  /abilities  /quest  /ability <dash|heal|slam|rage|over>
 *         /potion <effect> <level 1-256> <minutes>      (needs cheats ON)
 *         /enchant <name> <level 1-32767>               (Creative mode only)
 *         /redsteel   (red 15-damage sword; "/redsteel basic" = old command sword)
 *         /warrior   (help)
 *       G then H (within 1.5 s) = Over Blade: +90% damage for 10 s while you
 *       hold the Redsteel Sword (30 s cooldown). Both need cheats ON and use a
 *       very short switch to Creative mode.
 *       Kill zombies, skeletons, spiders, creepers: +10 XP each, quests chain.
 * Cheats must be ON for heal, rage, potions and quest-reward items (they use
 * the game's own /effect and /give commands). Progress is saved in this
 * browser's localStorage.
 */
(function () {
  "use strict";

  var S = "§"; // chat colour prefix
  var STORE_KEY = "warriorDiary.v1";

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

  // ---------- pure game data + logic (unit-testable, no ModAPI) ----------
  var QUESTS = [
    { name: "Defend the Village", kind: "zombie", amount: 5, xp: 60, reward: "sword",
      story: "Zombies are shuffling toward the houses. Stop them before sunrise!" },
    { name: "Bone Collector", kind: "skeleton", amount: 5, xp: 80, reward: "shield",
      story: "Skeletons are firing arrows from the hills. Take them down." },
    { name: "Spider Trouble", kind: "spider", amount: 5, xp: 100, reward: "axe",
      story: "Giant spiders are crawling over the roofs. Clear them out." },
    { name: "Creeper Menace", kind: "creeper", amount: 3, xp: 120, reward: "boots",
      story: "Something is hissing near the farm. Handle the creepers, carefully." }
  ];

  var ABILITIES = [
    { id: "dash", name: "Dash", level: 2, cd: 8, desc: "Lunge forward." },
    { id: "heal", name: "Heal Pulse", level: 3, cd: 30, desc: "Restore 8 health." },
    { id: "slam", name: "Ground Slam", level: 5, cd: 25, desc: "Hit every monster within 5 blocks." },
    { id: "rage", name: "Warrior Rage", level: 8, cd: 60, desc: "Strength and speed for 10 seconds." },
    { id: "over", name: "Over Blade", level: 1, cd: 30, key: "G, H",
      desc: "+90% damage for 10 seconds (hold the Redsteel Sword)." }
  ];

  // Red swords built in JavaScript (not /give: chat is cut at 100 chars and "\u00a7" kicks you from chat).
  // Player base damage is 1 and an attribute modifier with operation 0 just adds its Amount,
  // so 1 + 49 = 50 and 1 + 94 = 95 = 50 x 1.9 (+90%). UUID parts must be non-zero and
  // are stored as int tags (the game reads them with getLong, which accepts any number tag).
  var BLADE_BASE = 1, OVER_SECONDS = 10, CHORD_MS = 1500, JOB_TIMEOUT_TICKS = 60;
  var BLADES = {
    redsteel: { name: S + "cRedsteel Sword", modName: "Redsteel damage", amount: 49, most: 0x52454453, least: 0x5445454C },
    over: { name: S + "cOver Blade", modName: "Over Blade damage", amount: 94, most: 0x4F564552, least: 0x424C4144 }
  };

  // Reward items are made with the game's /give command (name + enchant tags).
  // Enchant ids: 0 protection, 2 feather falling, 16 sharpness, 17 smite.
  var REWARDS = {
    sword: { label: "Warrior's Edge", item: "iron_sword", ench: [[16, 3]] },
    shield: { label: "Village Shield", item: "shield", item18: "iron_helmet", label18: "Village Helmet", ench: [] },
    axe: { label: "Zombie Bane", item: "stone_axe", ench: [[17, 4]] },
    boots: { label: "Quick Boots", item: "leather_boots", ench: [[2, 4], [0, 2]] },
    // Golden sword (1.8: 4 + the player's base 1 = 5) + Sharpness 36 (1.8 gives 1.25 per level = +45) = 50 damage per hit. The Redsteel texture pack paints golden swords red.
    redsteel: { label: "Redsteel Sword", item: "golden_sword", ench: [[16, 36]] }
  };

  // Potion effect ids (same in 1.8 and 1.12).
  var EFFECTS = {
    speed: 1, slowness: 2, haste: 3, mining_fatigue: 4, strength: 5, instant_health: 6,
    instant_damage: 7, jump_boost: 8, nausea: 9, regeneration: 10, resistance: 11,
    fire_resistance: 12, water_breathing: 13, invisibility: 14, blindness: 15,
    night_vision: 16, hunger: 17, weakness: 18, poison: 19, wither: 20,
    health_boost: 21, absorption: 22, saturation: 23
  };

  function xpNeeded(level) { return 50 * level; }

  function newState() {
    return { level: 1, xp: 0, quest: 0, progress: 0, kills: 0, welcomed: false };
  }

  function sanitize(o) {
    var s = newState();
    if (o && typeof o === "object") {
      ["level", "xp", "quest", "progress", "kills"].forEach(function (k) {
        if (typeof o[k] === "number" && isFinite(o[k]) && o[k] >= 0) s[k] = Math.floor(o[k]);
      });
      s.welcomed = !!o.welcomed;
    }
    if (s.level < 1) s.level = 1;
    return s;
  }

  /** Adds xp, returns how many levels were gained. */
  function addXp(s, amount) {
    var gained = 0;
    s.xp += amount;
    while (s.xp >= xpNeeded(s.level)) {
      s.xp -= xpNeeded(s.level);
      s.level++;
      gained++;
    }
    return gained;
  }

  /**
   * A hostile mob died near the player. kind = zombie|skeleton|spider|creeper|other.
   * Mutates s, returns { msgs: [chat lines], healed: bool, reward: key|null }.
   */
  function recordKill(s, kind) {
    var out = { msgs: [], healed: false, reward: null };
    function lvl(g) {
      if (g > 0) { out.msgs.push(S + "6Level up! You are now level " + s.level + "."); out.healed = true; }
    }
    s.kills++;
    lvl(addXp(s, 10));
    if (s.quest >= QUESTS.length) return out;
    var q = QUESTS[s.quest];
    if (q.kind !== kind) return out;
    s.progress++;
    if (s.progress < q.amount) {
      out.msgs.push(S + "e" + q.name + ": " + s.progress + "/" + q.amount);
      return out;
    }
    s.quest++;
    s.progress = 0;
    out.reward = q.reward;
    out.msgs.push(S + "aQuest complete: " + q.name + "!");
    lvl(addXp(s, q.xp));
    if (s.quest >= QUESTS.length) {
      out.msgs.push(S + "6Dear Diary, the village is safe. I think I'm a real warrior now.");
    }
    return out;
  }

  function findAbility(word) {
    word = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
    for (var i = 0; i < ABILITIES.length; i++) {
      var a = ABILITIES[i];
      if (a.id === word || a.name.toLowerCase().replace(/[^a-z]/g, "") === word) return a;
    }
    return null;
  }

  function cooldownLeft(cds, id, now) {
    var end = cds[id] || 0;
    return Math.max(0, Math.ceil((end - now) / 1000));
  }

  /** Returns "" if the ability may be used, else the reason text. */
  function whyNot(s, cds, a, now) {
    if (s.level < a.level) return a.name + " unlocks at level " + a.level + ".";
    var left = cooldownLeft(cds, a.id, now);
    if (left > 0) return a.name + " is recharging: " + left + "s.";
    return "";
  }

  /** Builds the /effect command for /potion, or {error}. */
  function potionCommand(args) {
    if (args.length < 3) return { error: "Usage: /potion <effect> <level 1-256> <minutes>" };
    var name = String(args[0]).toLowerCase().replace(/[^a-z0-9_]/g, "");
    var id = /^\d+$/.test(name) ? parseInt(name, 10) : EFFECTS[name];
    var lvl = parseInt(args[1], 10), mins = parseFloat(args[2]);
    if (!id) return { error: "Unknown effect. Try: " + Object.keys(EFFECTS).join(", ") };
    if (!(lvl >= 1 && lvl <= 256)) return { error: "Level must be 1-256 (game limit: amplifier 255)." };
    if (!(mins > 0)) return { error: "Minutes must be more than 0." };
    var secs = Math.min(1000000, Math.max(1, Math.round(mins * 60))); // game limit: 1,000,000 s
    return { cmd: "/effect @p " + id + " " + secs + " " + (lvl - 1), secs: secs, level: lvl };
  }

  function giveCommand(key, is112) {
    var r = REWARDS[key];
    var item = (!is112 && r.item18) ? r.item18 : r.item;
    var label = (!is112 && r.label18) ? r.label18 : r.label;
    var ench = r.ench.map(function (e) { return "{id:" + e[0] + ",lvl:" + e[1] + "}"; }).join(",");
    var base = "/give @p " + item + " 1 0 {display:{Name:\"" + label + "\"}" + (ench ? ",ench:[" + ench + "]" : "");
    // 1.8 cuts chat/commands at 100 characters, so only add Unbreakable when it fits.
    var cmd = base + ",Unbreakable:1}";
    if (cmd.length > 100) cmd = base + "}";
    return { cmd: cmd, label: label };
  }

  // ---------- Over Blade / Redsteel pure logic (unit-testable) ----------
  function bladeDamage(def) { return BLADE_BASE + def.amount; }

  /** Key chord G then H within CHORD_MS. Returns true when H completes it. */
  function chordStep(st, code, now) {
    if (code === "KeyG") { st.g = now; return false; }
    if (code === "KeyH") {
      var ok = !!st.g && now - st.g >= 0 && now - st.g <= CHORD_MS;
      st.g = 0;
      return ok;
    }
    return false;
  }

  /** held: array of 9 booleans (true = slot occupied). Selected slot if empty, else first empty, else -1. */
  function pickGiveSlot(held, selected) {
    if (selected >= 0 && selected < 9 && !held[selected]) return selected;
    for (var i = 0; i < 9; i++) if (!held[i]) return i;
    return -1;
  }

  /** missing = list of reasons the packet path cannot work. Returns "packet" or "command". */
  function chooseRedsteelPath(missing) { return missing && missing.length ? "command" : "packet"; }

  function plainName(n) { return String(n || "").replace(/§./g, ""); }
  function isRedsteelName(n) { return plainName(n) === "Redsteel Sword"; }
  function isOverName(n) { return plainName(n) === "Over Blade"; }
  function containerSlot(invIndex) { return invIndex < 9 ? 36 + invIndex : invIndex; }

  function overActive(o, now) { return o.until > 0 && now < o.until; }
  function overDue(o, now) { return o.until > 0 && now >= o.until; }

  /**
   * A Creative-mode item swap, advanced one client tick at a time.
   * env: { isCreative(), sendCmd(text), sendStack(stack, slot) -> bool }.
   * j: { prev (game mode id to return to), slot, stack }. Sets j.done / j.ok / j.msg.
   */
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
        if (!j.seen) { j.seen = true; return j; } // one settle tick so the server has switched too
        j.phase = "send"; j.ticks = 0;
      } else if (j.ticks > JOB_TIMEOUT_TICKS) {
        jobFinish(j, false, "could not switch to Creative (cheats must be ON). Nothing was changed.");
      }
    } else if (j.phase === "send") {
      if (!env.sendStack(j.stack, j.slot)) j.failMsg = "the creative packet could not be sent.";
      j.phase = "settle"; j.ticks = 0;
    } else if (j.phase === "settle") {
      if (j.ticks < 3) return j; // packets are handled in order, a few ticks is plenty
      if (j.needRestore) {
        env.sendCmd("/gamemode " + j.prev);
        j.phase = "waitRestore"; j.ticks = 0;
      } else jobFinish(j, !j.failMsg, j.failMsg);
    } else if (j.phase === "waitRestore") {
      if (!env.isCreative()) jobFinish(j, !j.failMsg, j.failMsg);
      else if (j.ticks > JOB_TIMEOUT_TICKS) {
        jobFinish(j, !j.failMsg, (j.failMsg ? j.failMsg + " " : "") +
          "Could not switch back automatically: type /gamemode " + j.prev + ".");
      }
    }
    return j;
  }

  // ---------- persistence ----------
  var state = newState();
  function load() {
    try { state = sanitize(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { state = newState(); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage blocked: ignore */ }
  }

  var api = {
    QUESTS: QUESTS, ABILITIES: ABILITIES, xpNeeded: xpNeeded, newState: newState, sanitize: sanitize,
    addXp: addXp, recordKill: recordKill, findAbility: findAbility, cooldownLeft: cooldownLeft,
    whyNot: whyNot, potionCommand: potionCommand, giveCommand: giveCommand,
    BLADES: BLADES, bladeDamage: bladeDamage, chordStep: chordStep, pickGiveSlot: pickGiveSlot,
    chooseRedsteelPath: chooseRedsteelPath, isRedsteelName: isRedsteelName, isOverName: isOverName,
    containerSlot: containerSlot, overActive: overActive, overDue: overDue, newJob: newJob, stepJob: stepJob,
    OVER_SECONDS: OVER_SECONDS, CHORD_MS: CHORD_MS
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  // ---------- everything below needs the real EaglerForge Injector ModAPI ----------
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.reflect || !ModAPI.util) {
    var why = typeof ModAPI === "undefined"
      ? "this game has no ModAPI"
      : "ModAPI found, flavour: " + String(ModAPI.flavour) + ", reflect: " + typeof ModAPI.reflect + ", util: " + typeof ModAPI.util;
    if (typeof console !== "undefined") console.log("[Warrior Diary] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Warrior Diary loaded but cannot run here: " + why, false);
    return;
  }

  try {

  try {
    ModAPI.meta.title("Warrior Diary");
    ModAPI.meta.description("Levels, quests, abilities, /stats, /potion, /enchant, red /redsteel sword. K = stats, J = abilities, G then H = Over Blade.");
    ModAPI.meta.credits("Eamonn");
  } catch (e) { /* metadata is optional */ }
  ModAPI.require("player");
  ModAPI.require("world");
  try { ModAPI.require("network"); } catch (e) { /* only used by the optional second packet route */ }
  load();

  var is112 = !!ModAPI.is_1_12;
  var cooldowns = {};

  function say(text) {
    try { ModAPI.displayToChat(text); } catch (e) { /* not in a world */ }
  }
  function sendCmd(text) {
    ModAPI.player.sendChatMessage(ModAPI.util.str(text));
  }
  function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
  function inWorld() { return !!(ModAPI.player && ModAPI.world); }


  // ----- red swords: ItemStack + NBT built in JavaScript, sent as a Creative-mode slot packet -----
  // Source facts (vanilla 1.8.8 MCP sources + Injector postinit.js): proxies call methods with the raw
  // `this`, so every argument must be raw (getRef()) and every string a Java string (ModAPI.util.str).
  // Whether each method survived TeaVM tree shaking in THIS client is UNVERIFIED: every step is checked.
  var job = null;
  var over = { until: 0, fails: 0 };
  var chord = { g: 0 };
  var entryChecked = false;

  function jstr(x) {
    try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; }
  }
  function need(obj, name, what) {
    if (!obj || typeof obj[name] !== "function") throw new Error((what || "object") + "." + name + " is missing in this client");
    return obj[name].bind(obj);
  }
  function classOf(id) {
    var c = ModAPI.reflect.getClassById(id);
    if (!c) throw new Error(id.split(".").pop() + " class not found");
    return c;
  }
  function wrapNew(raw0, what) {
    if (!raw0) throw new Error("could not construct " + what);
    return ModAPI.util.wrap(raw0) || raw0;
  }
  function newNbt(id) {
    var c = classOf(id), ctors = c.constructors || [];
    var f = ctors.filter(function (x) { return x.length === 0; })[0] || ctors[0];
    if (!f) throw new Error(id.split(".").pop() + " has no usable constructor");
    return wrapNew(f(), id.split(".").pop());
  }
  function newStack(itemName) {
    var item = ModAPI.items && ModAPI.items[itemName];
    if (!item) throw new Error("item " + itemName + " not found");
    var itemRaw = raw(item), cls = classOf("net.minecraft.item.ItemStack"), tries = [];
    try { var g = cls.getConstructorByArgs("itemIn", "amount", "meta"); if (g) tries.push(g); } catch (e) { /* next */ }
    (cls.constructors || []).forEach(function (f) { if (f.length === 3 && tries.indexOf(f) < 0) tries.push(f); });
    for (var i = 0; i < tries.length; i++) {
      try {
        var st = wrapNew(tries[i](itemRaw, 1, 0), "ItemStack");
        // ItemStack has Block and Item constructors with the same shape: keep the one that holds our item.
        if (raw(st.getItem()) === itemRaw) return st;
      } catch (e) { /* try the next constructor */ }
    }
    throw new Error("no ItemStack(Item,int,int) constructor worked");
  }
  function setS(tag, k, v) { need(tag, "setString", "NBTTagCompound")(ModAPI.util.str(k), ModAPI.util.str(v)); }
  function setI(tag, k, v) { need(tag, "setInteger", "NBTTagCompound")(ModAPI.util.str(k), v); }
  function setD(tag, k, v) { need(tag, "setDouble", "NBTTagCompound")(ModAPI.util.str(k), v); }
  function setB(tag, k, v) { need(tag, "setByte", "NBTTagCompound")(ModAPI.util.str(k), v); }
  function setT(tag, k, v) { need(tag, "setTag", "NBTTagCompound")(ModAPI.util.str(k), raw(v)); }

  /** Redsteel golden sword (the texture pack makes it red): display name, one generic.attackDamage modifier, Unbreakable, HideFlags 2. */
  function buildBlade(def) {
    var stack = newStack("golden_sword");
    var tag = newNbt("net.minecraft.nbt.NBTTagCompound");
    var disp = newNbt("net.minecraft.nbt.NBTTagCompound");
    setS(disp, "Name", def.name);
    setT(tag, "display", disp);
    var mod = newNbt("net.minecraft.nbt.NBTTagCompound");
    setS(mod, "AttributeName", "generic.attackDamage");
    setS(mod, "Name", def.modName);
    setD(mod, "Amount", def.amount);
    setI(mod, "Operation", 0);
    setI(mod, "UUIDMost", def.most);
    setI(mod, "UUIDLeast", def.least);
    var list = newNbt("net.minecraft.nbt.NBTTagList");
    need(list, "appendTag", "NBTTagList")(raw(mod));
    setT(tag, "AttributeModifiers", list);
    setB(tag, "Unbreakable", 1);
    setI(tag, "HideFlags", 2); // hides the attribute text (the damage line) in the tooltip
    need(stack, "setTagCompound", "ItemStack")(raw(tag));
    return stack;
  }

  function sendStackPacket(stack, slot) {
    var pc = ModAPI.mc.playerController;
    if (pc && typeof pc.sendSlotPacket === "function") { pc.sendSlotPacket(raw(stack), slot); return true; }
    try { // second route: queue C10PacketCreativeInventoryAction on the network handler (UNVERIFIED)
      var ctor = classOf("net.minecraft.network.play.client.C10PacketCreativeInventoryAction").constructors
        .filter(function (f) { return f.length === 2; })[0];
      if (ctor && ModAPI.network && typeof ModAPI.network.addToSendQueue === "function") {
        ModAPI.network.addToSendQueue(ctor(slot, raw(stack)));
        return true;
      }
    } catch (e) { /* not available */ }
    return false;
  }
  function isCreative() {
    try { return !!ModAPI.mc.playerController.isInCreativeMode(); } catch (e) { return false; }
  }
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
  /** Reasons the packet path cannot work here (empty list = worth trying). */
  function probePacketPath() {
    var miss = [];
    try {
      var pc = ModAPI.mc.playerController;
      if (!pc || typeof pc.isInCreativeMode !== "function") miss.push("playerController.isInCreativeMode is missing");
      if (!pc || typeof pc.sendSlotPacket !== "function") {
        if (!(ModAPI.network && typeof ModAPI.network.addToSendQueue === "function")) miss.push("no way to send a slot packet");
      }
      ["net.minecraft.item.ItemStack", "net.minecraft.nbt.NBTTagCompound", "net.minecraft.nbt.NBTTagList"].forEach(function (id) {
        if (!ModAPI.reflect.getClassById(id)) miss.push(id.split(".").pop() + " class not found");
      });
    } catch (e) { miss.push(String(e && e.message || e)); }
    return miss;
  }

  // ----- inventory helpers -----
  function inv() { return ModAPI.player.inventory; }
  function selectedSlot() {
    var i = inv(), n = i.currentItem;
    if (typeof n !== "number") { try { n = i.getCorrective().currentItem; } catch (e) { n = -1; } }
    return typeof n === "number" && n >= 0 && n < 9 ? n : -1;
  }
  function nameAt(index) {
    try { var st = inv().mainInventory[index]; return st ? jstr(st.getDisplayName()) : ""; } catch (e) { return ""; }
  }
  function findByName(pred, from, to) {
    for (var i = from; i < to; i++) { var n = nameAt(i); if (n && pred(n)) return i; }
    return -1;
  }

  // ----- the one running Creative swap -----
  var jobEnv = { isCreative: isCreative, sendCmd: function (t) { sendCmd(t); }, sendStack: function (st, slot) {
    try { return sendStackPacket(st, slot); } catch (e) { return false; } } };

  /** The stack is already built. Runs cb(ok, message) later; returns false (after calling cb) if it cannot start. */
  function startSwap(stack, slot, cb) {
    var mode = isCreative() ? 1 : readGameMode(), note = "";
    if (mode === 3) { cb(false, "you are in Spectator mode: switch to Survival or Creative first."); return false; }
    if (mode < 0) { mode = 0; note = " (your game mode could not be read, so Survival is restored)"; }
    job = newJob(mode, slot, stack);
    job.cb = function (ok, msg) { cb(ok, (msg || "") + (ok ? "" : note)); };
    return true;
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
      try { j.cb(false, "error during the swap"); } catch (e2) { /* ignore */ }
    }
  }

  // ----- /redsteel -----
  function commandSword(why) {
    say(S + "e" + (why ? "Red sword path unavailable (" + why + "). " : "") +
      "Used the command sword instead: golden sword + Sharpness 36 (red only with the Redsteel texture pack).");
    giveReward("redsteel");
  }
  function giveRedSword() {
    if (job) { say(S + "cBusy: wait a moment."); return; }
    var miss = probePacketPath();
    if (chooseRedsteelPath(miss) === "command") { commandSword(miss[0]); return; }
    var stack, slotIdx;
    try {
      var held = [];
      for (var i = 0; i < 9; i++) held.push(!!inv().mainInventory[i]);
      slotIdx = pickGiveSlot(held, selectedSlot());
      if (slotIdx < 0) { commandSword("hotbar is full"); return; }
      stack = buildBlade(BLADES.redsteel);
    } catch (e) { commandSword(String(e && e.message || e)); return; }
    var started = startSwap(stack, 36 + slotIdx, function (ok, msg) {
      if (ok) say(S + "aRedsteel Sword given (creative-packet path): red, " + bladeDamage(BLADES.redsteel) +
        " damage, no enchantments. It is in hotbar slot " + (slotIdx + 1) + ".");
      else commandSword(msg);
    });
    if (started) say(S + "7Building the Redsteel Sword (brief Creative switch)...");
  }

  // ----- Over Blade -----
  function overStart() {
    if (job) return "Busy: wait a moment.";
    var now = Date.now();
    if (overActive(over, now)) return "Over Blade is already active.";
    var sel = selectedSlot();
    if (sel < 0 || !isRedsteelName(nameAt(sel))) {
      return "Hold the Redsteel Sword in your selected hotbar slot first (type /redsteel).";
    }
    var miss = probePacketPath(), stack;
    if (miss.length) return "Over Blade needs the creative-packet item path, which is unavailable here: " + miss[0] +
      ". (Strength is not used: it gives +130%, not +90%.)";
    try { stack = buildBlade(BLADES.over); } catch (e) {
      return "Over Blade could not build its item (" + (e && e.message || e) + "). Strength is not used: it gives +130%, not +90%.";
    }
    var started = startSwap(stack, 36 + sel, function (ok, msg) {
      if (ok) {
        over.until = Date.now() + OVER_SECONDS * 1000; over.fails = 0;
        say(S + "cOver Blade! " + S + "6" + bladeDamage(BLADES.over) + " damage for " + OVER_SECONDS + " seconds.");
      } else {
        cooldowns.over = 0;
        say(S + "cOver Blade failed: " + msg);
      }
      refreshScreen();
    });
    return started ? true : null; // null = already reported, no cooldown
  }
  /** Turns the Over Blade back into the Redsteel Sword (wherever it is in the inventory). */
  function overRestore(quiet) {
    if (job) return false;
    var idx = findByName(isOverName, 0, 36);
    if (idx < 0) { over.until = 0; if (!quiet) say(S + "7No Over Blade in your inventory."); return false; }
    var miss = probePacketPath(), stack;
    try { if (miss.length) throw new Error(miss[0]); stack = buildBlade(BLADES.redsteel); } catch (e) {
      over.until = 0; say(S + "cOver Blade could not be turned back: " + (e && e.message || e) + ". Type /redsteel for a new sword."); return false;
    }
    startSwap(stack, containerSlot(idx), function (ok, msg) {
      if (ok) { over.until = 0; over.fails = 0; say(S + "7Over Blade ended: Redsteel Sword restored (" + bladeDamage(BLADES.redsteel) + " damage)."); }
      else if (++over.fails >= 3) { over.until = 0; say(S + "cCould not restore the Redsteel Sword: " + msg + " Type /redsteel restore to retry."); }
      else over.until = Date.now() + 3000; // try again shortly
    });
    return true;
  }
  function overTick() {
    var now = Date.now();
    if (!entryChecked) { // an Over Blade left over from an earlier session (left the world mid-effect)
      entryChecked = true;
      if (over.until === 0 && findByName(isOverName, 0, 36) >= 0) { say(S + "7Found a leftover Over Blade."); over.until = now; }
    }
    if (overDue(over, now) && !job) overRestore(false);
  }

  // ----- mob detection -----
  var classCache = {};
  function isA(id, obj) {
    try {
      if (!(id in classCache)) {
        try { classCache[id] = ModAPI.reflect.getClassById(id) || null; } catch (e) { classCache[id] = null; }
      }
      var c = classCache[id];
      return !!(c && c.instanceOf(obj));
    } catch (e) { return false; }
  }
  var M = "net.minecraft.entity.monster.";
  function kindOf(ent) {
    var o = raw(ent);
    if (isA(M + "EntityCreeper", o)) return "creeper";
    if (isA(M + "EntitySpider", o)) return isA(M + "EntityCaveSpider", o) ? "other" : "spider";
    if (isA(M + "EntitySkeleton", o)) return "skeleton";
    if (isA(M + "EntityZombie", o)) return isA(M + "EntityPigZombie", o) ? "other" : "zombie";
    if (isA(M + "IMob", o)) return "other";
    return null;
  }
  function nearPlayer(ent, blocks) {
    try { return ent.getDistanceSqToEntity(raw(ModAPI.player)) <= blocks * blocks; } catch (e) { return true; }
  }

  // ----- kills (no kill event exists: we watch for hostile mobs reaching 0 health) -----
  var deadSeen = {}, primed = false, tickCount = 0;
  var scanOn = true;      // /warrior scan off  turns kill counting off (lag test)
  var SCAN_EVERY = 10;    // ticks between scans (10 = twice a second)
  var SCAN_RANGE = 10;    // only look at things this close to the player
  var SCAN_MAX = 500;     // never walk more than this many entities in one scan
  function scan() {
    var list = ModAPI.world.loadedEntityList;
    var size = list.size(), alive = {};
    // New entities are added at the END of the list, so look at the newest ones first.
    for (var i = size - 1; i >= Math.max(0, size - SCAN_MAX); i--) {
      var e = list.get(i);
      if (!nearPlayer(e, SCAN_RANGE)) continue;
      var k = kindOf(e);
      if (!k) continue;
      var id = e.getEntityId();
      alive[id] = true;
      var hp = e.getHealth();
      if (hp <= 0 && !deadSeen[id]) {
        deadSeen[id] = true;
        if (primed && nearPlayer(e, 6)) onKill(k);
      }
    }
    for (var key in deadSeen) if (!alive[key]) delete deadSeen[key];
    primed = true;
  }

  function onKill(kind) {
    var res = recordKill(state, kind);
    res.msgs.forEach(say);
    if (res.reward) giveReward(res.reward);
    if (res.healed) { try { sendCmd("/effect @p 6 1 5"); } catch (e) { /* ignore */ } }
    save();
    refreshScreen();
  }

  function giveReward(key) {
    try {
      var g = giveCommand(key, is112);
      sendCmd(g.cmd);
      say(S + "aReward: " + g.label + S + "7 (needs cheats ON)");
    } catch (e) { say(S + "cCould not give the reward."); }
  }

  // ----- abilities -----
  function runAbility(a) {
    var p = ModAPI.player;
    if (a.id === "dash") {
      // docs (quirks): TeaVM may add numeric suffixes to field names; a "corrective" proxy handles that
      var cp = typeof p.getCorrective === "function" ? p.getCorrective() : p;
      var yaw = typeof cp.rotationYaw === "number" ? cp.rotationYaw : cp.yaw;
      if (typeof yaw !== "number") return false;
      var r = yaw * Math.PI / 180;
      cp.motionX = -Math.sin(r) * 1.8;
      cp.motionZ = Math.cos(r) * 1.8;
      cp.motionY = Math.max(cp.motionY || 0, 0.3);
      return true;
    }
    if (a.id === "over") return overStart();
    if (a.id === "heal") { sendCmd("/effect @p 6 1 1"); return true; }
    if (a.id === "rage") { sendCmd("/effect @p 5 10 1"); sendCmd("/effect @p 1 10 1"); return true; }
    if (a.id === "slam") {
      var list = ModAPI.world.loadedEntityList, n = list.size(), hit = 0;
      for (var i = 0; i < n; i++) {
        var e = list.get(i);
        if (kindOf(e) && e.getHealth() > 0 && nearPlayer(e, 5)) {
          ModAPI.mc.playerController.attackEntity(raw(p), raw(e));
          hit++;
        }
      }
      say(S + "7Slam hit " + hit + " monster" + (hit === 1 ? "" : "s") + ".");
      return true;
    }
    return false;
  }

  function useAbility(a) {
    if (!inWorld()) return;
    var now = Date.now();
    var why = whyNot(state, cooldowns, a, now);
    if (why) { say(S + "c" + why); refreshScreen(); return; }
    var ok = false;
    try { ok = runAbility(a); } catch (e) { ok = false; say(S + "c" + a.name + " error: " + e); }
    if (typeof ok === "string") { say(S + "c" + ok); return; }
    if (ok === null) return; // reported already, no cooldown
    if (!ok) { say(S + "c" + a.name + " did not work in this game version."); return; }
    cooldowns[a.id] = now + a.cd * 1000;
    if (a.id !== "over") say(S + "6" + a.name + "!");
    refreshScreen();
  }

  // ----- chat commands -----
  function questLines() {
    if (state.quest >= QUESTS.length) { say(S + "6You finished every quest. More coming soon!"); return; }
    var q = QUESTS[state.quest], r = REWARDS[q.reward];
    say(S + "6Quest: " + q.name);
    say(S + "7" + q.story);
    say(S + "eKill " + q.amount + " " + q.kind + "s (" + state.progress + "/" + q.amount + ")");
    say(S + "7Reward: " + ((!is112 && r.label18) || r.label));
  }

  function statsLine() {
    say(S + "6Level " + state.level + " warrior  XP " + state.xp + "/" + xpNeeded(state.level) +
      S + "7  (kills: " + state.kills + ")");
  }

  function doEnchant(args) {
    if (args.length < 2) { say("Usage: /enchant <name> <level 1-32767>"); listEnchants(); return; }
    var lvl = parseInt(args[1], 10);
    if (!(lvl >= 1 && lvl <= 32767)) { say(S + "cLevel must be 1-32767."); return; }
    var ench = findEnchant(args[0]);
    if (!ench) { say(S + "cUnknown enchantment."); listEnchants(); return; }
    var pc = ModAPI.mc.playerController;
    if (!pc.isInCreativeMode()) {
      say(S + "cSwitch to Creative mode first: the game only lets Creative mode change your items.");
      return;
    }
    var stack = ModAPI.player.inventory.getCurrentItem();
    if (!stack) { say(S + "cHold an item first."); return; }
    stack.addEnchantment(raw(ench), lvl);
    pc.sendSlotPacket(raw(stack), 36 + ModAPI.player.inventory.currentItem);
    say(S + "aApplied " + args[0] + " " + lvl + " to your held item.");
  }
  function enchantNames() {
    var out = [];
    try {
      Object.keys(ModAPI.enchantments).forEach(function (k) {
        var v = ModAPI.enchantments[k];
        if (v && typeof v.getMaxLevel === "function") out.push(k);
      });
    } catch (e) { /* none */ }
    return out;
  }
  function findEnchant(name) {
    var want = String(name).toLowerCase().replace(/[^a-z]/g, "");
    var names = enchantNames();
    for (var i = 0; i < names.length; i++) {
      if (names[i].toLowerCase() === want) return ModAPI.enchantments[names[i]];
    }
    return null;
  }
  function listEnchants() { say(S + "7Enchantments: " + enchantNames().join(", ")); }

  var COMMANDS = {
    stats: function () { statsLine(); showScreen("stats"); },
    abilities: function () { showScreen("abilities"); },
    quest: function () { questLines(); },
    ability: function (args) {
      var a = findAbility(args[0]);
      if (!a) { say("Usage: /ability <dash|heal|slam|rage|over>"); return; }
      useAbility(a);
    },
    potion: function (args) {
      var r = potionCommand(args);
      if (r.error) { say(S + "c" + r.error); return; }
      sendCmd(r.cmd);
      say(S + "aPotion effect sent (level " + r.level + ", " + r.secs + "s). Needs cheats ON.");
    },
    enchant: doEnchant,
    redsteel: function (args) {
      var sub = String((args && args[0]) || "").toLowerCase();
      if (sub === "basic") {
        say(S + "7Command sword: golden sword + Sharpness 36 (red only with the Redsteel texture pack).");
        giveReward("redsteel");
      } else if (sub === "restore") overRestore(false);
      else giveRedSword();
    },
    warrior: function (args) {
      if (args && String(args[0]).toLowerCase() === "scan") {
        var want = String(args[1] || "").toLowerCase();
        if (want === "on") scanOn = true;
        else if (want === "off") scanOn = false;
        else scanOn = !scanOn;
        say(S + "6Kill counting is now " + (scanOn ? "ON" : "OFF") + ".");
        return;
      }
      say(S + "6Warrior Diary: " + S + "7K stats, J abilities. /stats /abilities /quest /ability <name>");
      say(S + "7/potion <effect> <level> <minutes>, /enchant <name> <level>");
      say(S + "7/redsteel (red sword), /redsteel basic, G then H = Over Blade");
      say(S + "7Lag? Try /warrior scan off");
    }
  };

  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = ev && ev.message;
      if (typeof m !== "string" || m.charAt(0) !== "/") return;
      var parts = m.slice(1).trim().split(/\s+/);
      var name = parts[0].toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(COMMANDS, name)) return;
      var fn = COMMANDS[name];
      ev.preventDefault = true;
      fn(parts.slice(1));
    } catch (e) { say(S + "cWarrior Diary error: " + e); }
  });

  // ---------- HTML overlay screens (the API has no GUI-screen drawing) ----------
  var overlay = null, current = null, refreshFn = null, timer = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function ensureStyle() {
    if (document.getElementById("wd-style")) return;
    var st = el("style");
    st.id = "wd-style";
    st.textContent =
      "#wd-ov{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:14px/1.4 monospace;color:#eee}" +
      "#wd-ov .p{background:#2b2b2b;border:3px solid #777;box-shadow:0 0 0 3px #000;width:min(440px,92vw);max-height:90vh;overflow:auto;padding:14px}" +
      "#wd-ov h2{margin:0 0 8px;color:#ffaa00;font-size:18px}#wd-ov .s{color:#aaa}" +
      "#wd-ov .bar{height:14px;background:#111;border:1px solid #555;margin:4px 0 8px}#wd-ov .bar i{display:block;height:100%;background:#55ff55}" +
      "#wd-ov .c{border:1px solid #555;padding:8px;margin:6px 0;background:#1d1d1d}" +
      "#wd-ov button{font:inherit;color:#fff;background:#555;border:2px solid #999;padding:4px 10px;cursor:pointer}" +
      "#wd-ov button:disabled{color:#888;cursor:default}#wd-ov button:hover:not(:disabled){background:#6b6bd0}" +
      "#wd-ov .x{float:right}";
    document.head.appendChild(st);
  }

  function buildStats(box) {
    var title = el("h2"), xpl = el("div"), barw = el("div", "bar"), bar = el("i"), kills = el("div", "s");
    barw.appendChild(bar);
    var qbox = el("div", "c"), unl = el("div", "c");
    box.appendChild(title); box.appendChild(xpl); box.appendChild(barw); box.appendChild(kills);
    box.appendChild(qbox); box.appendChild(unl);
    return function () {
      title.textContent = "Level " + state.level + " Warrior";
      var need = xpNeeded(state.level);
      xpl.textContent = "XP " + state.xp + " / " + need;
      bar.style.width = Math.min(100, Math.floor(100 * state.xp / need)) + "%";
      kills.textContent = "Monsters defeated: " + state.kills;
      qbox.textContent = "";
      if (state.quest >= QUESTS.length) {
        qbox.appendChild(el("div", "", "All quests finished. The village is safe!"));
      } else {
        var q = QUESTS[state.quest], r = REWARDS[q.reward];
        qbox.appendChild(el("div", "", "Quest: " + q.name));
        qbox.appendChild(el("div", "s", q.story));
        qbox.appendChild(el("div", "", "Kill " + q.amount + " " + q.kind + "s: " + state.progress + "/" + q.amount));
        qbox.appendChild(el("div", "s", "Reward: " + ((!is112 && r.label18) || r.label) + " + " + q.xp + " XP"));
      }
      unl.textContent = "";
      ABILITIES.forEach(function (a) {
        unl.appendChild(el("div", state.level >= a.level ? "" : "s",
          (state.level >= a.level ? "[unlocked] " : "[level " + a.level + "] ") + a.name));
      });
    };
  }

  function buildAbilities(box) {
    box.appendChild(el("h2", "", "Abilities"));
    var rows = ABILITIES.map(function (a) {
      var card = el("div", "c"), name = el("div", "", a.name + " - " + a.desc + (a.key ? "  [key: " + a.key + "]" : "")), info = el("div", "s");
      var btn = el("button", "", "Use");
      btn.addEventListener("click", function () { useAbility(a); });
      card.appendChild(name); card.appendChild(info); card.appendChild(btn);
      box.appendChild(card);
      return { a: a, info: info, btn: btn };
    });
    return function () {
      var now = Date.now();
      rows.forEach(function (r) {
        var left = cooldownLeft(cooldowns, r.a.id, now);
        if (state.level < r.a.level) { r.info.textContent = "Unlocks at level " + r.a.level; r.btn.disabled = true; }
        else if (left > 0) { r.info.textContent = "Recharging: " + left + "s"; r.btn.disabled = true; }
        else { r.info.textContent = "Ready (cooldown " + r.a.cd + "s)"; r.btn.disabled = false; }
      });
    };
  }

  function showScreen(which) {
    if (typeof document === "undefined") return;
    hideScreen();
    ensureStyle();
    overlay = el("div");
    overlay.id = "wd-ov";
    var box = el("div", "p"), close = el("button", "x", "Close (Esc)");
    close.addEventListener("click", hideScreen);
    box.appendChild(close);
    overlay.appendChild(box);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) hideScreen(); });
    refreshFn = which === "stats" ? buildStats(box) : buildAbilities(box);
    current = which;
    document.body.appendChild(overlay);
    refreshFn();
    timer = setInterval(refreshScreen, 300);
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
  }
  function hideScreen() {
    if (timer) { clearInterval(timer); timer = 0; }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null; current = null; refreshFn = null;
  }
  function refreshScreen() { if (refreshFn) refreshFn(); }

  function gameScreenOpen() {
    try { return !!ModAPI.mc.currentScreen; } catch (e) { return false; }
  }

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", function (e) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (overlay) {
        if (e.code === "Escape") { hideScreen(); e.preventDefault(); e.stopPropagation(); }
        else if (e.code === "KeyK") { if (current === "stats") hideScreen(); else showScreen("stats"); }
        else if (e.code === "KeyJ") { if (current === "abilities") hideScreen(); else showScreen("abilities"); }
        return;
      }
      if (e.code === "KeyG" || e.code === "KeyH") { // Over Blade chord: G, then H within 1.5 s
        if (!inWorld() || gameScreenOpen()) { chord.g = 0; return; }
        try { if (chordStep(chord, e.code, Date.now())) useAbility(findAbility("over")); } catch (err) { say(S + "cOver Blade key error: " + err); }
        return;
      }
      if (e.code !== "KeyK" && e.code !== "KeyJ") return;
      if (!inWorld() || gameScreenOpen()) return; // don't open while typing in chat or in a menu
      showScreen(e.code === "KeyK" ? "stats" : "abilities");
    }, true);
  }

  // ---------- game tick ----------
  ModAPI.addEventListener("update", function () {
    try {
      if (!inWorld()) { primed = false; job = null; entryChecked = false; chord.g = 0; return; }
      if (!state.welcomed) {
        state.welcomed = true;
        save();
        say(S + "6Dear Diary, I woke up with empty pockets. Nothing but my own two hands.");
        say(S + "7Press K for stats, J for abilities, or type /warrior.");
      }
      tickCount++;
      if (scanOn && tickCount % SCAN_EVERY === 0) scan();
    } catch (e) { /* never break the game loop */ }
    try { tickJob(); overTick(); } catch (e) { /* never break the game loop */ }
  });
  banner("Warrior Diary v6 loaded. K = stats, J = abilities, G then H = Over Blade.", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Warrior Diary] failed to start", err);
    banner("Warrior Diary failed to start: " + err, false);
  }
})();
