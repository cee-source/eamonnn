/*
 * Warrior Diary - an EaglerForge (Injector build) mod. One file, no dependencies.
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL)
 *          or "Upload" (pick this file). Then start / re-enter a world.
 *
 * USE:  K = stats screen, J = abilities screen, Esc or the Close button = close.
 *       Chat commands (they are not sent to the server):
 *         /stats  /abilities  /quest  /ability <dash|heal|slam|rage>
 *         /potion <effect> <level 1-256> <minutes>      (needs cheats ON)
 *         /enchant <name> <level 1-32767>               (Creative mode only)
 *         /warrior   (help)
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
  function banner(text, good, tries) {
    try {
      if (typeof document === "undefined") return;
      if (!document.body) {
        if ((tries || 0) < 20) setTimeout(function () { banner(text, good, (tries || 0) + 1); }, 500);
        return;
      }
      var d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;" +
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
    { id: "rage", name: "Warrior Rage", level: 8, cd: 60, desc: "Strength and speed for 10 seconds." }
  ];

  // Reward items are made with the game's /give command (name + enchant tags).
  // Enchant ids: 0 protection, 2 feather falling, 16 sharpness, 17 smite.
  var REWARDS = {
    sword: { label: "Warrior's Edge", item: "iron_sword", ench: [[16, 3]] },
    shield: { label: "Village Shield", item: "shield", item18: "iron_helmet", label18: "Village Helmet", ench: [] },
    axe: { label: "Zombie Bane", item: "stone_axe", ench: [[17, 4]] },
    boots: { label: "Quick Boots", item: "leather_boots", ench: [[2, 4], [0, 2]] },
    // Iron sword (7 damage with the player's base 1) + Sharpness 15 (+8) = 15 damage per hit.
    redsteel: { label: "Redsteel Sword", item: "iron_sword", ench: [[16, 15]] }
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
    whyNot: whyNot, potionCommand: potionCommand, giveCommand: giveCommand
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
    ModAPI.meta.description("Levels, quests, abilities, /stats screen, /potion and /enchant. K = stats, J = abilities.");
    ModAPI.meta.credits("Eamonn");
  } catch (e) { /* metadata is optional */ }
  ModAPI.require("player");
  ModAPI.require("world");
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
    try { ok = runAbility(a); } catch (e) { ok = false; }
    if (!ok) { say(S + "c" + a.name + " did not work in this game version."); return; }
    cooldowns[a.id] = now + a.cd * 1000;
    say(S + "6" + a.name + "!");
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
      if (!a) { say("Usage: /ability <dash|heal|slam|rage>"); return; }
      useAbility(a);
    },
    potion: function (args) {
      var r = potionCommand(args);
      if (r.error) { say(S + "c" + r.error); return; }
      sendCmd(r.cmd);
      say(S + "aPotion effect sent (level " + r.level + ", " + r.secs + "s). Needs cheats ON.");
    },
    enchant: doEnchant,
    redsteel: function () { giveReward("redsteel"); },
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
      say(S + "7/potion <effect> <level> <minutes>, /enchant <name> <level>, /redsteel");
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
      var card = el("div", "c"), name = el("div", "", a.name + " - " + a.desc), info = el("div", "s");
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
      if (e.code !== "KeyK" && e.code !== "KeyJ") return;
      if (!inWorld() || gameScreenOpen()) return; // don't open while typing in chat or in a menu
      showScreen(e.code === "KeyK" ? "stats" : "abilities");
    }, true);
  }

  // ---------- game tick ----------
  ModAPI.addEventListener("update", function () {
    try {
      if (!inWorld()) { primed = false; return; }
      if (!state.welcomed) {
        state.welcomed = true;
        save();
        say(S + "6Dear Diary, I woke up with empty pockets. Nothing but my own two hands.");
        say(S + "7Press K for stats, J for abilities, or type /warrior.");
      }
      tickCount++;
      if (scanOn && tickCount % SCAN_EVERY === 0) scan();
    } catch (e) { /* never break the game loop */ }
  });
  banner("Warrior Diary v3 loaded. Start a world, then press K or J.", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Warrior Diary] failed to start", err);
    banner("Warrior Diary failed to start: " + err, false);
  }
})();
