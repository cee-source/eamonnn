/*
 * Book 1 Story Mod - an EaglerForge (Injector build) mod. One file, no dependencies.
 * Increment 1: story diary, school rank board, vocation start screen, named cast.
 * Story text is original wording based on fan-wiki notes (book-notes/diary-1-notes.md).
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL, ending ?v=1)
 *          or "Upload". Then start / re-enter a SINGLEPLAYER world with cheats ON.
 *
 * USE:  B = rank board (Esc or Close button closes it).
 *       /diary [next]   story intro + today's entry; "next" advances the story day by one
 *       /rank [test]    open the rank board; "test" = take a school test (+points, once per story day)
 *       /vocation [farmer|crafter|miner|warrior]   show / pick your vocation
 *       /cast [clear|clearall]   summon / remove the named villagers
 *       /book1   help
 * Cheats must be ON for vocation perks and /cast (they use the game's own /give, /effect,
 * /summon and /kill commands). Progress is saved in this browser's localStorage.
 */
(function () {
  "use strict";

  var S = "§"; // chat colour prefix: ONLY for ModAPI.displayToChat text, never in a sent command
  var STORE_KEY = "diaryBook1.v1";
  var BOOK_DAYS = 46;     // the wiki says book 1 spans 46 days
  var TICKS_PER_DAY = 24000;
  var MAX_CMD = 100;      // the game cuts every command at 100 characters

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

  // ---------- story data (original wording) ----------
  var INTRO = [
    "Villagetown, a big walled village. You are Runt, twelve years old, with a green stare and one eyebrow.",
    "At school every villager must pick a vocation: farmer, crafter or miner.",
    "You secretly want to be a warrior. Only the five best students of the year get that training."
  ];

  // Beats are the three summary parts in the notes (the wiki has no chapter list). Days are inclusive.
  var BEATS = [
    { id: "A", from: 1, to: 15, title: "A diary, a school, bad test results",
      entry: "Dear Diary, today I turned twelve and school starts tomorrow. Stump swears the tests are easy. " +
        "Then we sat the first ones and the whole class sank like a stone. Max and Razberry smirked. " +
        "I will do better. I have to." },
    { id: "B", from: 16, to: 30, title: "Steve and Mike become teachers",
      entry: "Dear Diary, raiders hit Steve and Mike and the mobs got Steve, but he woke up in his bed, stuff-less. " +
        "They came to Villagetown. I asked the Mayor and the Elders to hire them as combat teachers, " +
        "since Urf could not win a fight against a sleepy zombie. They said yes!" },
    { id: "C", from: 31, to: 46, title: "The golem and the Monster Box",
      entry: "Dear Diary, Steve and Mike quit to cook food from their old world, and Steve even built an iron golem " +
        "to craft for him. It just stands there, because it has no crafting score. So I built a Monster Box " +
        "for class. Tonight something is knocking from inside it." }
  ];

  function clampDay(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) return 1;
    return n > BOOK_DAYS ? BOOK_DAYS : n;
  }
  function beatForDay(day) {
    day = clampDay(day);
    for (var i = 0; i < BEATS.length; i++) if (day >= BEATS[i].from && day <= BEATS[i].to) return i;
    return BEATS.length - 1;
  }

  // ---------- school rank ----------
  // Simulated scores: base + floor(day * rate). Deterministic, rise slowly. Fillers are made-up neutral
  // names so that a top five exists with only four named students.
  var NPCS = [
    { name: "Max", base: 40, rate: 1.2, filler: false },
    { name: "Razberry", base: 34, rate: 1.0, filler: false },
    { name: "Stump", base: 28, rate: 0.7, filler: false },
    { name: "Student 5", base: 30, rate: 0.8, filler: true },
    { name: "Student 6", base: 26, rate: 0.6, filler: true },
    { name: "Student 7", base: 20, rate: 0.5, filler: true },
    { name: "Student 8", base: 16, rate: 0.4, filler: true }
  ];
  var PLAYER_NAME = "Runt (you)";
  var TOP_N = 5;

  function simScore(npc, day) { return npc.base + Math.floor(clampDay(day) * npc.rate); }

  /** Sorted board: score desc, the player wins ties, then name. Ranks are 1..n. */
  function rankBoard(playerPoints, day) {
    var rows = [{ name: PLAYER_NAME, score: Math.max(0, Math.floor(playerPoints) || 0), player: true, filler: false }];
    NPCS.forEach(function (n) { rows.push({ name: n.name, score: simScore(n, day), player: false, filler: n.filler }); });
    rows.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      if (a.player !== b.player) return a.player ? -1 : 1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    return rows;
  }
  function playerRank(playerPoints, day) {
    var b = rankBoard(playerPoints, day);
    for (var i = 0; i < b.length; i++) if (b[i].player) return b[i].rank;
    return b.length;
  }
  function inTopFive(playerPoints, day) { return playerRank(playerPoints, day) <= TOP_N; }

  /** Points for a school test on a story day (8..12, fixed by the day). */
  function testPoints(day) { return 8 + (clampDay(day) % 5); }

  // ---------- vocations ----------
  // Every command here is checked to be <= 100 characters by the tests and again at send time.
  var VOCATIONS = [
    { id: "farmer", label: "Farmer", desc: "Bread and an iron hoe.",
      cmds: ["/give @p bread 10", "/give @p iron_hoe 1"] },
    { id: "crafter", label: "Crafter", desc: "A crafting table, planks and 5 iron ingots.",
      cmds: ["/give @p crafting_table 1", "/give @p planks 16", "/give @p iron_ingot 5"] },
    { id: "miner", label: "Miner", desc: "Stone pickaxe, torches, 5 minutes of weak Haste.",
      cmds: ["/give @p stone_pickaxe 1", "/give @p torch 16", "/effect @p 3 300 0"] },
    { id: "warrior", label: "Warrior", desc: "Wooden sword and leather tunic. Needs the warrior track (top 5).",
      locked: true, cmds: ["/give @p wooden_sword 1", "/give @p leather_chestplate 1"] }
  ];
  function findVocation(word) {
    word = String(word || "").toLowerCase().replace(/[^a-z]/g, "");
    for (var i = 0; i < VOCATIONS.length; i++) if (VOCATIONS[i].id === word) return VOCATIONS[i];
    return null;
  }

  // ---------- named cast ----------
  var CAST = ["Stump", "Max", "Razberry", "Steve", "Mike", "Leaf", "Urf", "The Mayor"];
  var RING = [[3, 0], [3, 3], [0, 3], [-3, 3], [-3, 0], [-3, -3], [0, -3], [3, -3]];
  function off(n) { return n === 0 ? "~" : "~" + n; }
  function summonCmd(name, i) {
    var p = RING[i % RING.length];
    return "/summon Villager " + off(p[0]) + " ~ " + off(p[1]) + " {CustomName:\"" + name + "\",CustomNameVisible:1b,NoAI:1b}";
  }
  function killCmd(name) { return "/kill @e[type=Villager,name=" + name + "]"; }
  var KILL_NEAR = "/kill @e[type=Villager,r=12]"; // fallback: every villager within 12 blocks (also non-cast ones)
  function castSummonCmds() { return CAST.map(summonCmd); }
  function castKillCmds() { return CAST.map(killCmd); }

  /** Returns "" when the text is safe to send as a command/chat line, else the reason. */
  function cmdProblem(text) {
    if (typeof text !== "string" || !text) return "empty command";
    if (text.length > MAX_CMD) return "command is " + text.length + " characters (limit " + MAX_CMD + ")";
    if (text.indexOf("§") >= 0) return "command contains the section sign";
    return "";
  }

  // ---------- state ----------
  function newState() {
    return { v: 1, introSeen: false, vocation: "", perks: {}, points: 0, days: 0, lastWorld: -1,
      lastTestDay: 0, announcedBeat: -1, readBeats: {}, warriorTrack: false, castDone: false };
  }
  function nonNeg(x, max) {
    return typeof x === "number" && isFinite(x) && x >= 0 ? Math.min(max, Math.floor(x)) : null;
  }
  function sanitize(o) {
    var s = newState();
    if (!o || typeof o !== "object") return s;
    var n;
    if ((n = nonNeg(o.points, 100000)) !== null) s.points = n;
    if ((n = nonNeg(o.days, 100000)) !== null) s.days = n;
    if ((n = nonNeg(o.lastTestDay, 100000)) !== null) s.lastTestDay = n;
    if (typeof o.lastWorld === "number" && isFinite(o.lastWorld) && o.lastWorld >= -1) s.lastWorld = Math.min(10000000, Math.floor(o.lastWorld));
    if (typeof o.announcedBeat === "number" && o.announcedBeat >= -1 && o.announcedBeat < BEATS.length) s.announcedBeat = Math.floor(o.announcedBeat);
    s.introSeen = o.introSeen === true;
    s.warriorTrack = o.warriorTrack === true;
    s.castDone = o.castDone === true;
    if (typeof o.vocation === "string" && findVocation(o.vocation)) s.vocation = o.vocation;
    VOCATIONS.forEach(function (v) { if (o.perks && o.perks[v.id] === true) s.perks[v.id] = true; });
    BEATS.forEach(function (b) { if (o.readBeats && o.readBeats[b.id] === true) s.readBeats[b.id] = true; });
    if (s.vocation === "warrior" && !s.warriorTrack) s.vocation = ""; // cannot hold a locked vocation
    return s;
  }
  function storyDay(s) { return clampDay(1 + s.days); }

  /** Feed the world day number (or null if unreadable). Adds elapsed days; never goes backwards. */
  function applyWorldDay(s, w) {
    if (typeof w !== "number" || !isFinite(w) || w < 0) return false;
    if (s.lastWorld >= 0 && w > s.lastWorld) s.days = Math.min(100000, s.days + (w - s.lastWorld));
    s.lastWorld = w;
    return true;
  }

  /** Choose a vocation. Returns { ok, msg, cmds }. Does not send anything. */
  function chooseVocation(s, id) {
    var v = findVocation(id);
    if (!v) return { ok: false, msg: "Pick one of: farmer, crafter, miner, warrior." };
    if (v.id === "warrior" && !s.warriorTrack) return { ok: false, msg: "Warrior is locked until you reach the top " + TOP_N + " (warrior track)." };
    s.vocation = v.id;
    var cmds = [];
    if (!s.perks[v.id]) {
      s.perks[v.id] = true;
      cmds = v.cmds.slice();
      if (v.id !== "warrior") s.points += 5; // choosing a trade counts as a school activity
    }
    return { ok: true, msg: v.label, cmds: cmds, first: cmds.length > 0 };
  }

  /** Awards points for a school test. Returns { ok, msg }. */
  function takeTest(s) {
    var day = storyDay(s);
    if (s.lastTestDay === day) return { ok: false, msg: "You already sat a test today (story day " + day + "). Try again on the next day." };
    var p = testPoints(day);
    s.lastTestDay = day;
    s.points += p;
    return { ok: true, msg: "Test done: +" + p + " points.", points: p };
  }

  /** Marks the warrior track as unlocked when the rule holds. Returns true when newly unlocked. */
  function checkTrack(s) {
    if (!s.warriorTrack && inTopFive(s.points, storyDay(s))) { s.warriorTrack = true; return true; }
    return false;
  }

  var api = {
    BEATS: BEATS, NPCS: NPCS, VOCATIONS: VOCATIONS, CAST: CAST, BOOK_DAYS: BOOK_DAYS, TOP_N: TOP_N, MAX_CMD: MAX_CMD,
    newState: newState, sanitize: sanitize, clampDay: clampDay, beatForDay: beatForDay, storyDay: storyDay,
    applyWorldDay: applyWorldDay, simScore: simScore, rankBoard: rankBoard, playerRank: playerRank, inTopFive: inTopFive,
    testPoints: testPoints, chooseVocation: chooseVocation, takeTest: takeTest, checkTrack: checkTrack,
    findVocation: findVocation, summonCmd: summonCmd, killCmd: killCmd, castSummonCmds: castSummonCmds,
    castKillCmds: castKillCmds, KILL_NEAR: KILL_NEAR, cmdProblem: cmdProblem, STORE_KEY: STORE_KEY
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  // ---------- everything below needs the real EaglerForge Injector ModAPI ----------
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.reflect || !ModAPI.util) {
    var why = typeof ModAPI === "undefined"
      ? "this game has no ModAPI"
      : "ModAPI found, flavour: " + String(ModAPI.flavour) + ", reflect: " + typeof ModAPI.reflect + ", util: " + typeof ModAPI.util;
    if (typeof console !== "undefined") console.log("[Book 1] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Book 1 story mod cannot run here: " + why, false);
    return;
  }

  try {

  try {
    ModAPI.meta.title("Book 1 Story Mod");
    ModAPI.meta.description("Diary of an 8-Bit Warrior book 1: story diary, school rank (B), vocations, named cast.");
    ModAPI.meta.credits("Eamonn");
  } catch (e) { /* metadata is optional */ }
  ModAPI.require("player");
  ModAPI.require("world");

  var state = newState();
  function load() {
    try { state = sanitize(JSON.parse(localStorage.getItem(STORE_KEY))); } catch (e) { state = newState(); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* storage blocked: ignore */ }
  }
  load();

  function say(text) {
    try { ModAPI.displayToChat(text); } catch (e) { /* not in a world */ }
  }
  function sendCmd(text) {
    var bad = cmdProblem(text);
    if (bad) throw new Error(bad);
    ModAPI.player.sendChatMessage(ModAPI.util.str(text));
  }
  function inWorld() { return !!(ModAPI.player && ModAPI.world); }
  function gameScreenOpen() {
    try { return !!ModAPI.mc.currentScreen; } catch (e) { return false; }
  }

  // Commands are sent one at a time, a few ticks apart, so a laggy client is not flooded.
  var queue = [], queueWait = 0, QUEUE_GAP = 6;
  function enqueue(cmds) { cmds.forEach(function (c) { queue.push(c); }); }
  function tickQueue() {
    if (!queue.length) return;
    if (queueWait > 0) { queueWait--; return; }
    var c = queue.shift();
    queueWait = QUEUE_GAP;
    try { sendCmd(c); } catch (e) { say(S + "cCould not send a command: " + (e && e.message || e)); }
  }

  // ----- day source -----
  // UNVERIFIED: World.getWorldTime() / getTotalWorldTime() exist in vanilla 1.8, but this client is
  // TeaVM-compiled and may have dropped them. The docs say ModAPI.world is a WorldClient; they do not
  // list a time method. So each call is tried and a failure just means "manual counter".
  var dayMode = "counter"; // "world" once a world day was read
  function readWorldDay() {
    var w = ModAPI.world, names = ["getWorldTime", "getTotalWorldTime"];
    if (!w) return null;
    for (var i = 0; i < names.length; i++) {
      try {
        if (typeof w[names[i]] !== "function") continue;
        var t = Number(w[names[i]]());
        if (isFinite(t) && t >= 0) return Math.floor(t / TICKS_PER_DAY);
      } catch (e) { /* try the next one */ }
    }
    return null;
  }
  function pollDay() {
    var w = null;
    try { w = readWorldDay(); } catch (e) { w = null; }
    if (applyWorldDay(state, w)) { dayMode = "world"; return true; }
    dayMode = "counter";
    return false;
  }

  // ----- story -----
  function dayLine() {
    var d = storyDay(state), b = BEATS[beatForDay(d)];
    return S + "6Story day " + d + " of " + BOOK_DAYS + S + "7  (part " + b.id + ": " + b.title + ")";
  }
  function showEntry(withIntro) {
    pollDay();
    if (withIntro) INTRO.forEach(function (l) { say(S + "7" + l); });
    var bi = beatForDay(storyDay(state)), b = BEATS[bi];
    say(dayLine());
    say(S + "f" + b.entry);
    say(S + "8Day source: " + (dayMode === "world" ? "world clock (days since you started)" : "manual counter, use /diary next") +
      (dayMode === "world" ? "; /diary next skips a day" : ""));
    state.announcedBeat = bi;
    if (!state.readBeats[b.id]) {
      state.readBeats[b.id] = true;
      state.points += 3;
      say(S + "a+3 school points for writing up part " + b.id + ".");
    }
    afterPoints();
  }
  function afterPoints() {
    if (checkTrack(state)) {
      say(S + "6You are in the top " + TOP_N + "! " + S + "aWarrior track unlocked." + S + "7 Type /vocation warrior to choose it.");
    }
    save();
    refreshScreen();
  }
  function advanceDay() {
    var before = storyDay(state);
    state.days = Math.min(100000, state.days + 1);
    var d = storyDay(state);
    if (d === before && before >= BOOK_DAYS) say(S + "eThe diary has reached its last day (" + BOOK_DAYS + ").");
    showEntry(false);
  }

  // ----- chat commands -----
  function rankLines() {
    pollDay();
    var d = storyDay(state), rows = rankBoard(state.points, d), r = playerRank(state.points, d);
    say(S + "6School rank " + r + " of " + rows.length + S + "7, " + state.points + " points, story day " + d + ".");
    say(state.warriorTrack ? S + "aWarrior track: unlocked." : S + "7Warrior track: locked (reach rank " + TOP_N + " or better).");
  }
  function doTest() {
    pollDay();
    var r = takeTest(state);
    say(r.ok ? S + "a" + r.msg : S + "c" + r.msg);
    afterPoints();
    if (r.ok) rankLines();
  }
  function doVocation(args) {
    if (!args || !args[0]) {
      say(S + "6Vocation: " + S + "f" + (state.vocation ? findVocation(state.vocation).label : "not chosen yet"));
      if (!state.vocation) showVocationScreen(); else say(S + "7/vocation warrior works once the warrior track is unlocked.");
      return;
    }
    var r = chooseVocation(state, args[0]);
    if (!r.ok) { say(S + "c" + r.msg); return; }
    say(S + "aYou are now a " + r.msg + "." + S + "7 Perks use /give and /effect: cheats must be ON.");
    if (!r.first) say(S + "7(You already received this vocation's perk once.)");
    enqueue(r.cmds);
    hideScreen();
    afterPoints();
  }
  function doCast(args) {
    var sub = String((args && args[0]) || "").toLowerCase();
    if (sub === "clear") {
      say(S + "7Removing the named villagers (cheats must be ON). Names with a space may not match: see /cast clearall.");
      enqueue(castKillCmds());
      return;
    }
    if (sub === "clearall") {
      say(S + "eRemoving EVERY villager within 12 blocks of you.");
      enqueue([KILL_NEAR]);
      return;
    }
    say(S + "7Summoning " + CAST.join(", ") + " around you (cheats must be ON). They stand still and show their names.");
    enqueue(castSummonCmds());
    if (!state.castDone) { state.castDone = true; state.points += 2; afterPoints(); }
  }
  function doHelp() {
    say(S + "6Book 1 story mod: " + S + "7B = rank board.");
    say(S + "7/diary [next]  /rank [test]  /vocation [name]  /cast [clear|clearall]");
  }

  var COMMANDS = {
    diary: function (args) {
      if (args && String(args[0]).toLowerCase() === "next") advanceDay();
      else { showEntry(true); if (!state.introSeen) { state.introSeen = true; save(); } }
    },
    rank: function (args) {
      if (args && String(args[0]).toLowerCase() === "test") { doTest(); return; }
      rankLines(); showScreen("rank");
    },
    vocation: doVocation,
    cast: doCast,
    book1: doHelp
  };

  ModAPI.addEventListener("sendchatmessage", function (ev) {
    try {
      var m = ev && ev.message;
      if (typeof m !== "string" || m.charAt(0) !== "/") return;
      var parts = m.slice(1).trim().split(/\s+/);
      var name = parts[0].toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(COMMANDS, name)) return;
      ev.preventDefault = true;
      COMMANDS[name](parts.slice(1));
    } catch (e) { say(S + "cBook 1 error: " + (e && e.message || e)); }
  });

  // ---------- HTML overlay screens (textContent only) ----------
  var overlay = null, current = null, refreshFn = null, timer = 0;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function ensureStyle() {
    if (document.getElementById("b1-style")) return;
    var st = el("style");
    st.id = "b1-style";
    st.textContent =
      "#b1-ov{position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font:14px/1.4 monospace;color:#eee}" +
      "#b1-ov .p{background:#2b2b2b;border:3px solid #777;box-shadow:0 0 0 3px #000;width:min(460px,92vw);max-height:90vh;overflow:auto;padding:14px}" +
      "#b1-ov h2{margin:0 0 8px;color:#ffaa00;font-size:18px}#b1-ov .s{color:#aaa}" +
      "#b1-ov .c{border:1px solid #555;padding:6px 8px;margin:4px 0;background:#1d1d1d}" +
      "#b1-ov .me{border-color:#ffaa00;color:#ffdd88}#b1-ov .top{border-left:4px solid #55ff55}" +
      "#b1-ov button{font:inherit;color:#fff;background:#555;border:2px solid #999;padding:4px 10px;cursor:pointer;margin:2px 4px 2px 0}" +
      "#b1-ov button:disabled{color:#888;cursor:default}#b1-ov button:hover:not(:disabled){background:#6b6bd0}" +
      "#b1-ov .x{float:right}";
    document.head.appendChild(st);
  }

  function buildRank(box) {
    box.appendChild(el("h2", "", "School rank board"));
    var info = el("div", "s"), list = el("div"), track = el("div", "c");
    var test = el("button", "", "Take a school test");
    test.addEventListener("click", doTest);
    box.appendChild(info); box.appendChild(list); box.appendChild(track); box.appendChild(test);
    box.appendChild(el("div", "s", "Student 5-8 are made-up fillers so a top five exists. Other scores are simulated."));
    return function () {
      var d = storyDay(state), rows = rankBoard(state.points, d);
      info.textContent = "Story day " + d + " of " + BOOK_DAYS + "  |  your points: " + state.points;
      list.textContent = "";
      rows.forEach(function (r) {
        var cls = "c" + (r.player ? " me" : "") + (r.rank <= TOP_N ? " top" : "");
        list.appendChild(el("div", cls, "#" + r.rank + "  " + r.name + (r.filler ? " (filler)" : "") + "  -  " + r.score));
      });
      track.textContent = state.warriorTrack
        ? "Warrior track: UNLOCKED"
        : "Warrior track: locked. Reach rank " + TOP_N + " or better.";
    };
  }

  function buildVocation(box) {
    box.appendChild(el("h2", "", "Choose your vocation"));
    box.appendChild(el("div", "s", "Runt, what will you be? Perks come from /give and /effect: cheats must be ON."));
    var rows = VOCATIONS.map(function (v) {
      var card = el("div", "c"), name = el("div", "", v.label + " - " + v.desc), btn = el("button", "", "Choose " + v.label);
      btn.addEventListener("click", function () { doVocation([v.id]); });
      card.appendChild(name); card.appendChild(btn);
      box.appendChild(card);
      return { v: v, btn: btn, name: name };
    });
    return function () {
      rows.forEach(function (r) {
        var locked = r.v.id === "warrior" && !state.warriorTrack;
        r.btn.disabled = locked;
        r.btn.textContent = locked ? "Locked (top " + TOP_N + " needed)" : "Choose " + r.v.label;
      });
    };
  }

  function showScreen(which) {
    if (typeof document === "undefined") return;
    hideScreen();
    ensureStyle();
    overlay = el("div");
    overlay.id = "b1-ov";
    var box = el("div", "p"), close = el("button", "x", "Close (Esc)");
    close.addEventListener("click", hideScreen);
    box.appendChild(close);
    overlay.appendChild(box);
    overlay.addEventListener("mousedown", function (e) { if (e.target === overlay) hideScreen(); });
    refreshFn = which === "rank" ? buildRank(box) : buildVocation(box);
    current = which;
    document.body.appendChild(overlay);
    refreshFn();
    timer = setInterval(refreshScreen, 1000);
    try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
  }
  function showVocationScreen() { showScreen("vocation"); }
  function hideScreen() {
    if (timer) { clearInterval(timer); timer = 0; }
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null; current = null; refreshFn = null;
  }
  function refreshScreen() { try { if (refreshFn) refreshFn(); } catch (e) { /* ignore */ } }

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", function (e) {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (overlay) {
        if (e.code === "Escape") { hideScreen(); e.preventDefault(); e.stopPropagation(); }
        else if (e.code === "KeyB" && current === "rank") hideScreen();
        return;
      }
      if (e.code !== "KeyB") return;
      if (!inWorld() || gameScreenOpen()) return; // not while typing in chat or in a menu
      pollDay();
      showScreen("rank");
    }, true);
  }

  // ---------- game tick ----------
  var tickCount = 0, startedAt = 0, vocationShown = false;
  ModAPI.addEventListener("update", function () {
    try {
      if (!inWorld()) { startedAt = 0; return; }
      tickCount++;
      if (!startedAt) startedAt = tickCount;
      tickQueue();
      if (tickCount - startedAt === 40 && !state.introSeen) { // ~2 s after entering the world
        state.introSeen = true;
        INTRO.forEach(function (l) { say(S + "7" + l); });
        say(S + "7Type /book1 for help. B = rank board.");
        save();
      }
      if (!vocationShown && !state.vocation && tickCount - startedAt === 80 && !gameScreenOpen()) {
        vocationShown = true;
        showVocationScreen();
      }
      if (tickCount % 100 === 0) { // every ~5 s: day, story beat, warrior track
        pollDay();
        var bi = beatForDay(storyDay(state));
        if (bi !== state.announcedBeat) {
          if (state.announcedBeat >= 0) { say(S + "6A new part of the diary begins."); showEntry(false); }
          else state.announcedBeat = bi;
        }
        if (checkTrack(state)) afterPoints();
        else save();
      }
    } catch (e) { /* never break the game loop */ }
  });
  banner("Book 1 story mod loaded", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Book 1] failed to start", err);
    banner("Book 1 story mod failed to start: " + (err && err.message || err), false);
  }
})();
