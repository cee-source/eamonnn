/*
 * Book 1 Story Mod v2 - an EaglerForge (Injector build) mod. One file, no dependencies.
 * Increment 1: story diary, school rank board, vocation start screen, named cast.
 * Increment 2 (build-order items 4-8): Leaf trading test, Steve combat class, Monster Box, mining test, Jello + finale.
 * Story text is original wording based on fan-wiki notes (book-notes/diary-1-notes.md).
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL, ending ?v=2)
 *          or "Upload". Then start / re-enter a SINGLEPLAYER world with cheats ON.
 *
 * USE:  B = rank board (Esc or Close button closes it).
 *       /diary [next]   story intro + today's entry; "next" advances the story day by one
 *       /rank [test]    open the rank board; "test" = take a school test (+points, once per story day)
 *       /vocation [farmer|crafter|miner|warrior]   show / pick your vocation
 *       /cast [clear|clearall]   summon / remove the named villagers
 *       /book1 [finale]   checklist of all 8 build-order items (finale replays the ending when 4-8 are done)
 *       /leaf  /talk  /offer <number>        trading test with Leaf (haggle: win = a deal below the fair price in 6 rounds)
 *       /class [start|status]  /urf          combat class with Steve: kill 5 "Practice Zombie"s
 *       /monsterbox [build|spawn <mob>|clear]   N = spawn the next mob type when within 10 blocks of the box
 *       /mine [start|status]  /report        5-minute mining test (30 cobblestone + 5 iron ore), Max's sabotage
 *       /jello                               spare the tiny slime for 60 seconds
 *
 * UNVERIFIED (could not be confirmed against 1.8 or this client; everything is wrapped so a miss only prints a message):
 *   - entity API on loadedEntityList items: getCustomNameTag(), getHealth(), getEntityId(), getDistanceSqToEntity()
 *     (the last three follow warrior-diary.js; getCustomNameTag is plain vanilla 1.8 but may be tree-shaken)
 *   - ModAPI.player.getHealth() for the death check; the respawn beat fires when health goes <=0 then >0
 *   - inventory read: ModAPI.player.inventory.mainInventory[i].getDisplayName() and .stackSize (names "Cobblestone", "Iron Ore")
 *   - /fill ... glass 0 hollow, /kill @e[type=T,x=,y=,z=,r=6], /effect @p 11 10 1 (11 = Resistance), /clear @p diamond_pickaxe,
 *     /give @p diamond_pickaxe 1 0 {ench:[{id:32,lvl:2}]}, /summon Slime ~ ~ ~ {CustomName:"Jello",Size:0}: written from the 1.8
 *     command syntax as I know it. A web search confirmed /summon NBT (CustomName, NoAI, Size) in general but NOT the 1.8-specific
 *     selector syntax (r=) or the hollow keyword. Test in game.
 *   - practice zombies burn in daylight and could "die" that way, which would be counted as a kill.
 *   - the section sign is only used in displayToChat text, never in a sent command.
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
  // One-word names only: 1.8 splits a command on spaces and has no quoting, so name=The Mayor can never match.
  var CAST = ["Stump", "Max", "Razberry", "Steve", "Mike", "Leaf", "Urf", "TheMayor"];
  var RING = [[3, 0], [3, 3], [0, 3], [-3, 3], [-3, 0], [-3, -3], [0, -3], [3, -3]];
  function off(n) { return n === 0 ? "~" : "~" + n; }
  function summonCmd(name, i) {
    var p = RING[i % RING.length];
    return "/summon Villager " + off(p[0]) + " ~ " + off(p[1]) + " {CustomName:\"" + name + "\",CustomNameVisible:1b,NoAI:1b}";
  }
  // r=16 keeps /cast clear from removing the same-named villagers that /villagetown builds far away.
  function killCmd(name) { return "/kill @e[type=Villager,name=" + name + ",r=16]"; }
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
    return { v: 2, introSeen: false, vocation: "", perks: {}, points: 0, days: 0, lastWorld: -1,
      lastTestDay: 0, announcedBeat: -1, readBeats: {}, warriorTrack: false, castDone: false,
      trade: { done: false, tries: 0, lossDay: 0 }, cls: { done: false, urf: 0 },
      box: { built: false, x: 0, y: 0, z: 0, spawned: 0, next: 0 },
      mine: { done: false }, jello: { done: false }, finaleShown: false, deaths: 0 };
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
    // v2 fields: an old v1 save simply lacks them and keeps the defaults
    var t = o.trade, c = o.cls, b = o.box, m = o.mine, j = o.jello;
    if (t && typeof t === "object") {
      s.trade.done = t.done === true;
      if ((n = nonNeg(t.tries, 100000)) !== null) s.trade.tries = n;
      if ((n = nonNeg(t.lossDay, 100000)) !== null) s.trade.lossDay = n;
    }
    if (c && typeof c === "object") {
      s.cls.done = c.done === true;
      if ((n = nonNeg(c.urf, 100000)) !== null) s.cls.urf = n;
    }
    if (b && typeof b === "object") {
      s.box.built = b.built === true;
      ["x", "y", "z"].forEach(function (k) {
        if (typeof b[k] === "number" && isFinite(b[k]) && Math.abs(b[k]) < 30000000) s.box[k] = Math.floor(b[k]);
      });
      if ((n = nonNeg(b.spawned, 100000)) !== null) s.box.spawned = n;
      if ((n = nonNeg(b.next, 100000)) !== null) s.box.next = n % 5;
      if (!s.box.built) s.box.spawned = 0;
    }
    if (m && typeof m === "object") s.mine.done = m.done === true;
    if (j && typeof j === "object") s.jello.done = j.done === true;
    s.finaleShown = o.finaleShown === true;
    if ((n = nonNeg(o.deaths, 100000)) !== null) s.deaths = n;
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

  // ================= build-order items 4-8: pure logic (no game access; unit-tested in node) =================
  function addPoints(s, n) { s.points = Math.max(0, Math.min(100000, s.points + n)); }

  // ----- 4. trading test: haggling with Leaf -----
  /** Small deterministic generator (mulberry32). Same seed = same sequence. */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var HAGGLE_ROUNDS = 6, HAGGLE_MAX_OFFER = 200;
  var TRADE_WIN = 15, TRADE_LOSS = 5;
  /** Hidden fair price 40..100; hidden bottom price 8..18 lower. A deal in [bottom, fair) wins. */
  function makeHaggle(seed) {
    var r = rng(seed), fair = 40 + Math.floor(r() * 61), gap = 8 + Math.floor(r() * 11);
    return { fair: fair, bottom: fair - gap, round: 0, max: HAGGLE_ROUNDS, over: false, won: false, deal: 0 };
  }
  function haggleSeed(s) { return storyDay(s) * 7919 + s.trade.tries * 104729 + 12345; }
  /** One offer. kind: bad (not counted), low, almost, high, almosthigh, deal. */
  function haggleOffer(h, n) {
    n = Math.floor(Number(n));
    if (h.over) return { kind: "over", over: true, won: h.won, left: 0 };
    if (!isFinite(n) || n < 1 || n > HAGGLE_MAX_OFFER) return { kind: "bad", over: false, won: false, left: h.max - h.round };
    h.round++;
    var kind;
    if (n >= h.bottom && n < h.fair) { kind = "deal"; h.over = true; h.won = true; h.deal = n; }
    else if (n < h.bottom) kind = h.bottom - n <= 3 ? "almost" : "low";
    else kind = n - h.fair <= 3 ? "almosthigh" : "high";
    if (!h.over && h.round >= h.max) h.over = true;
    return { kind: kind, over: h.over, won: h.won, left: h.max - h.round };
  }
  /** Can the player start (or restart) the haggling? */
  function tradeCanStart(s) {
    if (s.trade.done) return { ok: false, msg: "You already won the trading test. Leaf is still grumbling about it." };
    if (s.trade.lossDay === storyDay(s) && s.trade.lossDay > 0) return { ok: false, msg: "Leaf is done with you for today. Come back on the next story day (/diary next)." };
    return { ok: true };
  }
  function tradeFinish(s, won) {
    if (won) { s.trade.done = true; addPoints(s, TRADE_WIN); return TRADE_WIN; }
    s.trade.lossDay = storyDay(s); addPoints(s, -TRADE_LOSS); return -TRADE_LOSS;
  }

  // ----- 5. combat class -----
  var CLASS_KILLS = 5, CLASS_POINTS = 20, CLASS_NAME = "Practice Zombie", CLASS_SPAWN_GAP = 3000;
  var CLASS_ZOMBIE = '/summon Zombie ~4 ~ ~ {CustomName:"' + CLASS_NAME + '"}';
  function newClassSession() { return { active: true, kills: 0, counted: {}, spawned: 0, nextSpawnAt: 0 }; }
  /** seen = [{id, hp}] of named practice zombies near the player. Returns the number of NEW kills. */
  function classObserve(sess, seen) {
    var add = 0;
    seen.forEach(function (z) {
      if (z.hp <= 0 && !sess.counted[z.id]) { sess.counted[z.id] = true; sess.kills++; add++; }
    });
    return add;
  }
  /** True when the next practice zombie should be summoned (one at a time). */
  function classNeedSpawn(sess, seen, now) {
    if (!sess.active || sess.kills >= CLASS_KILLS || now < sess.nextSpawnAt) return false;
    for (var i = 0; i < seen.length; i++) if (seen[i].hp > 0) return false;
    return true;
  }
  function classMarkSpawn(sess, now) { sess.spawned++; sess.nextSpawnAt = now + CLASS_SPAWN_GAP; }
  function classFinish(s, sess) {
    if (!sess.active || sess.kills < CLASS_KILLS || s.cls.done) return false;
    s.cls.done = true; sess.active = false; addPoints(s, CLASS_POINTS); return true;
  }
  var URF_LINES = [
    "Urf waves a stick: 'Observe! The trick is to hit the zombie before it hits you.' The zombie hits him first.",
    "Urf: 'My combat score is a secret.' (It is 7. The whole village knows.)",
    "Urf: 'Run away, but with style. That is advanced warrior technique.'",
    "Urf hides behind a fence post: 'Tactical retreat! I am teaching by example.'"
  ];
  function urfLine(n) { return URF_LINES[Math.abs(Math.floor(n) || 0) % URF_LINES.length]; }

  // ----- respawn beat -----
  function newDeathWatch() { return { dead: false }; }
  /** Feed the player's health. Returns true exactly once per death, when health is back above 0. */
  function deathObserve(d, hp) {
    if (typeof hp !== "number" || !isFinite(hp)) return false;
    if (hp <= 0) { d.dead = true; return false; }
    if (d.dead) { d.dead = false; return true; }
    return false;
  }
  var RESPAWN_CMD = "/effect @p 11 10 1"; // 11 = Resistance, 10 s, level 2

  // ----- 6. Monster Box -----
  var BOX_TYPES = ["zombie", "skeleton", "spider", "creeper", "slime"];
  var BOX_ENTITY = { zombie: "Zombie", skeleton: "Skeleton", spider: "Spider", creeper: "Creeper", slime: "Slime" };
  var BOX_NEAR = 10, BOX_POINTS = 10;
  /** The box is 7 wide (x), 7 deep (z), 5 high; x0,y0,z0 = player's block. Glass shell, stone floor + stone base ring, door gap facing the player. */
  function boxBuildCmds(x0, y0, z0) {
    var x1 = x0 + 2, x2 = x0 + 8, z1 = z0 - 3, z2 = z0 + 3, ya = y0 - 1, yb = y0 + 3;
    return [
      "/fill " + x1 + " " + ya + " " + z1 + " " + x2 + " " + yb + " " + z2 + " glass 0 hollow",
      "/fill " + x1 + " " + ya + " " + z1 + " " + x2 + " " + ya + " " + z2 + " stone",
      "/fill " + x1 + " " + y0 + " " + z1 + " " + x2 + " " + y0 + " " + z1 + " stone", // base ring: 4 walls, one block high
      "/fill " + x1 + " " + y0 + " " + z2 + " " + x2 + " " + y0 + " " + z2 + " stone",
      "/fill " + x1 + " " + y0 + " " + z1 + " " + x1 + " " + y0 + " " + z2 + " stone",
      "/fill " + x2 + " " + y0 + " " + z1 + " " + x2 + " " + y0 + " " + z2 + " stone",
      "/setblock " + x1 + " " + y0 + " " + z0 + " air",
      "/setblock " + x1 + " " + (y0 + 1) + " " + z0 + " air"
    ];
  }
  function boxCenter(b) { return { x: b.x + 5, y: b.y, z: b.z }; }
  function boxSpawnCmd(type, b) {
    var c = boxCenter(b), e = BOX_ENTITY[type];
    if (!e) return "";
    return "/summon " + e + " " + (c.x + 0.5) + " " + c.y + " " + (c.z + 0.5);
  }
  function boxClearCmds(b) {
    var c = boxCenter(b);
    return BOX_TYPES.map(function (t) {
      return "/kill @e[type=" + BOX_ENTITY[t] + ",x=" + c.x + ",y=" + c.y + ",z=" + c.z + ",r=6]";
    });
  }
  function boxIsNear(b, p) {
    if (!b.built || !p) return false;
    var c = boxCenter(b), dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z;
    return dx * dx + dy * dy + dz * dz <= BOX_NEAR * BOX_NEAR;
  }
  /** Next mob type in turn (or the named one). Returns { type } or { error }. */
  function boxPick(b, word) {
    if (!b.built) return { error: "No Monster Box yet. Type /monsterbox build." };
    var t;
    if (word) {
      t = String(word).toLowerCase();
      if (BOX_TYPES.indexOf(t) < 0) return { error: "Mob types: " + BOX_TYPES.join(", ") + "." };
    } else { t = BOX_TYPES[b.next % BOX_TYPES.length]; b.next = (b.next + 1) % BOX_TYPES.length; }
    return { type: t };
  }
  function boxSpawned(s) {
    s.box.spawned++;
    if (s.box.spawned === 1) { addPoints(s, BOX_POINTS); return BOX_POINTS; }
    return 0;
  }

  // ----- 7. mining test -----
  var MINE_MS = 300000, MINE_COBBLE = 30, MINE_IRON = 5;
  var MINE_WIN = 25, MINE_REPORT = 10, MINE_CHEAT = 8;
  var MINE_PICK = '/give @p diamond_pickaxe 1 0 {ench:[{id:32,lvl:2}]}';
  var MINE_CLEAR = "/clear @p diamond_pickaxe";
  /** counts = {cob, iron} read from the inventory right now. Only increases after this moment count. */
  function newMine(counts, now) {
    return { active: true, startedAt: now, last: { cob: counts.cob, iron: counts.iron }, gained: { cob: 0, iron: 0 }, reported: false };
  }
  function mineObserve(m, counts, now) {
    if (!m.active) return "idle";
    ["cob", "iron"].forEach(function (k) {
      if (counts[k] > m.last[k]) m.gained[k] += counts[k] - m.last[k];
      m.last[k] = counts[k];
    });
    if (m.gained.cob >= MINE_COBBLE && m.gained.iron >= MINE_IRON) return "success";
    if (now - m.startedAt >= MINE_MS) return "timeout";
    return "running";
  }
  function mineLeftSec(m, now) { return Math.max(0, Math.ceil((MINE_MS - (now - m.startedAt)) / 1000)); }
  function mineReport(s, m) {
    if (!m.active) return { ok: false, msg: "There is no mining test running." };
    if (m.reported) return { ok: false, msg: "You already reported Max." };
    m.reported = true; addPoints(s, MINE_REPORT);
    return { ok: true, points: MINE_REPORT };
  }
  /** Ends the test. result: "success" | "timeout". Returns the net point change. */
  function mineFinish(s, m, result) {
    var before = s.points;
    m.active = false;
    if (result === "success") { s.mine.done = true; addPoints(s, MINE_WIN); }
    if (!m.reported) addPoints(s, -MINE_CHEAT);
    return s.points - before;
  }

  // ----- 8. Jello -----
  var JELLO_MS = 60000, JELLO_POINTS = 15, JELLO_CMD = '/summon Slime ~ ~ ~ {CustomName:"Jello",Size:0}', JELLO_REWARD = "/give @p slime_ball 5";
  function newJello(now) { return { active: true, startedAt: now, seen: false }; }
  /** found = null (no Jello near) or { hp }. Returns wait | success | lost. */
  function jelloObserve(j, found, now) {
    if (!j.active) return "idle";
    if (found && found.hp <= 0) return "lost";
    if (found) j.seen = true;
    if (now - j.startedAt >= JELLO_MS) return found ? "success" : "lost";
    return "wait";
  }
  function jelloFinish(s, j, result) {
    j.active = false;
    if (result === "success" && !s.jello.done) { s.jello.done = true; addPoints(s, JELLO_POINTS); return JELLO_POINTS; }
    return 0;
  }

  // ----- checklist and finale -----
  function checklist(s) {
    return [
      { n: 1, label: "Story diary", done: s.introSeen || Object.keys(s.readBeats).length > 0 },
      { n: 2, label: "School rank (took a test)", done: s.lastTestDay > 0 },
      { n: 3, label: "Named cast", done: s.castDone },
      { n: 4, label: "Trading test with Leaf", done: s.trade.done },
      { n: 5, label: "Combat class with Steve", done: s.cls.done },
      { n: 6, label: "Monster Box", done: s.box.built && s.box.spawned > 0 },
      { n: 7, label: "Mining test", done: s.mine.done },
      { n: 8, label: "Jello", done: s.jello.done }
    ];
  }
  function questsDone(s) { return s.trade.done && s.cls.done && s.box.built && s.box.spawned > 0 && s.mine.done && s.jello.done; }
  function finaleReady(s) { return questsDone(s) && !s.finaleShown; }
  /** Plain-text finale lines. Also unlocks the warrior track when the player is in the top five. */
  function finaleLines(s) {
    var d = storyDay(s);
    checkTrack(s);
    var rows = rankBoard(s.points, d), r = playerRank(s.points, d), out = [];
    out.push("BOOK 1 FINALE: final standing, story day " + d + ".");
    rows.slice(0, TOP_N + 1).forEach(function (x) { out.push("#" + x.rank + " " + x.name + " - " + x.score); });
    out.push("You finished rank " + r + " of " + rows.length + " with " + s.points + " points.");
    if (r <= TOP_N) {
      out.push("Top " + TOP_N + "! The warrior track is yours, and the Warrior vocation is unlocked. Type /vocation warrior.");
    } else {
      out.push("Not in the top " + TOP_N + " yet, so the Warrior vocation stays locked. Take more tests (/rank test) and try again.");
    }
    out.push("That night, a strange noise comes from inside the Monster Box. Something in there is knocking back...");
    out.push("Book 1 is complete.");
    return out;
  }


  var api = {
    BEATS: BEATS, NPCS: NPCS, VOCATIONS: VOCATIONS, CAST: CAST, BOOK_DAYS: BOOK_DAYS, TOP_N: TOP_N, MAX_CMD: MAX_CMD,
    newState: newState, sanitize: sanitize, clampDay: clampDay, beatForDay: beatForDay, storyDay: storyDay,
    applyWorldDay: applyWorldDay, simScore: simScore, rankBoard: rankBoard, playerRank: playerRank, inTopFive: inTopFive,
    testPoints: testPoints, chooseVocation: chooseVocation, takeTest: takeTest, checkTrack: checkTrack,
    findVocation: findVocation, summonCmd: summonCmd, killCmd: killCmd, castSummonCmds: castSummonCmds,
    castKillCmds: castKillCmds, KILL_NEAR: KILL_NEAR, cmdProblem: cmdProblem, STORE_KEY: STORE_KEY,
    rng: rng, makeHaggle: makeHaggle, haggleSeed: haggleSeed, haggleOffer: haggleOffer, tradeCanStart: tradeCanStart,
    tradeFinish: tradeFinish, newClassSession: newClassSession, classObserve: classObserve, classNeedSpawn: classNeedSpawn,
    classMarkSpawn: classMarkSpawn, classFinish: classFinish, CLASS_ZOMBIE: CLASS_ZOMBIE, CLASS_KILLS: CLASS_KILLS,
    urfLine: urfLine, newDeathWatch: newDeathWatch, deathObserve: deathObserve, RESPAWN_CMD: RESPAWN_CMD,
    BOX_TYPES: BOX_TYPES, boxBuildCmds: boxBuildCmds, boxSpawnCmd: boxSpawnCmd, boxClearCmds: boxClearCmds, boxIsNear: boxIsNear,
    boxPick: boxPick, boxSpawned: boxSpawned, newMine: newMine, mineObserve: mineObserve, mineReport: mineReport,
    mineFinish: mineFinish, mineLeftSec: mineLeftSec, MINE_PICK: MINE_PICK, MINE_CLEAR: MINE_CLEAR, newJello: newJello,
    jelloObserve: jelloObserve, jelloFinish: jelloFinish, JELLO_CMD: JELLO_CMD, JELLO_REWARD: JELLO_REWARD,
    checklist: checklist, questsDone: questsDone, finaleReady: finaleReady, finaleLines: finaleLines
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
    ModAPI.meta.description("Diary of an 8-Bit Warrior book 1: diary, rank board (B), vocations, cast, trading, combat class, Monster Box (N), mining test, Jello. /book1");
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
      say(S + "7Removing the named villagers (cheats must be ON). Only villagers within 16 blocks are removed; /cast clearall removes every villager within 12 blocks.");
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
    book1: function (args) {
      if (args && String(args[0]).toLowerCase() === "finale") {
        if (questsDone(state)) showFinale(); else say(S + "cThe finale needs items 4 to 8 done first.");
      } else showChecklist();
    },
    talk: doTalk, leaf: doLeaf, offer: doOffer, "class": doClass, urf: doUrf,
    monsterbox: doBox, mine: doMine, report: doReport, jello: doJello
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


  // ---------- items 4-8: game glue ----------
  function raw(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
  function jstr(x) {
    try { if (x == null) return ""; var r = raw(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; }
  }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  // Player position: ModAPI.player.posX/posY/posZ (same as villagetown.js, VERIFIED there from the Injector VClip tutorial).
  function pos() {
    try {
      var pl = ModAPI.player;
      if (!pl) return null;
      var x = num(pl.posX), y = num(pl.posY), z = num(pl.posZ);
      if (x === null || y === null || z === null) {
        var cp = typeof pl.getCorrective === "function" ? pl.getCorrective() : null;
        if (!cp) return null;
        x = num(cp.posX); y = num(cp.posY); z = num(cp.posZ);
        if (x === null || y === null || z === null) return null;
      }
      return { x: x, y: y, z: z };
    } catch (e) { return null; }
  }
  function nearPlayer(ent, blocks) {
    try { return ent.getDistanceSqToEntity(raw(ModAPI.player)) <= blocks * blocks; } catch (e) { return true; }
  }
  function distSq(ent) { try { return ent.getDistanceSqToEntity(raw(ModAPI.player)); } catch (e) { return 0; } }
  function entName(e) { try { return typeof e.getCustomNameTag === "function" ? jstr(e.getCustomNameTag()) : ""; } catch (x) { return ""; } }
  var SCAN_MAX = 300; // never walk more than this many entities
  /** Newest entities first, range-limited, only the given custom names. */
  function scanNamed(names, range) {
    var out = [];
    try {
      var list = ModAPI.world.loadedEntityList, size = list.size();
      for (var i = size - 1; i >= Math.max(0, size - SCAN_MAX); i--) {
        var e = list.get(i);
        if (!nearPlayer(e, range)) continue;
        var nm = entName(e);
        if (!nm || names.indexOf(nm) < 0) continue;
        var hp = e.getHealth();
        out.push({ name: nm, id: e.getEntityId(), hp: typeof hp === "number" ? hp : 1, d2: distSq(e) });
      }
    } catch (e2) { /* entity API missing: nothing found */ }
    return out;
  }
  function nearestNamed(name, range) {
    var l = scanNamed([name], range).filter(function (z) { return z.hp > 0; });
    l.sort(function (a, b) { return a.d2 - b.d2; });
    return l.length ? l[0] : null;
  }
  function nowMs() { return Date.now(); }
  function reward(cmds) { enqueue(cmds); }

  function checkFinale() {
    if (finaleReady(state)) { showFinale(); }
  }
  function showFinale() {
    var lines = finaleLines(state);
    state.finaleShown = true;
    lines.forEach(function (l, i) {
      var col = i === 0 ? S + "6" : (i >= lines.length - 2 ? S + "d" : S + "f");
      say(col + l);
    });
    afterPoints();
  }

  // ----- /book1 checklist -----
  function showChecklist() {
    var cl = checklist(state), n = cl.filter(function (c) { return c.done; }).length;
    say(S + "6Book 1 progress: " + n + " of 8 done");
    cl.forEach(function (c) { say((c.done ? S + "a[done] " : S + "7[    ] ") + c.n + ". " + c.label); });
    say(S + "7Keys: B rank board, N Monster Box mob. Commands: /diary /rank /vocation /cast /talk /leaf /offer /class /urf /monsterbox /mine /report /jello");
  }

  // ----- 4. trading test -----
  var haggle = null;
  function doLeaf() {
    say(S + "7Summoning Leaf the blacksmith next to you (cheats must be ON).");
    enqueue([summonCmd("Leaf", 5)]);
  }
  function doTalk() {
    pollDay();
    if (haggle && !haggle.over) { haggleStatus(); return; }
    var chk = tradeCanStart(state);
    if (!chk.ok) { say(S + "c" + chk.msg); return; }
    var leaf = nearestNamed("Leaf", 6);
    if (!leaf) {
      if (!state.castDone) { say(S + "7No Leaf here yet, so I summon him. Type /talk again in a moment."); doLeaf(); }
      else say(S + "cLeaf is not within 6 blocks. Walk up to him, or type /leaf to summon just him.");
      return;
    }
    haggle = makeHaggle(haggleSeed(state));
    state.trade.tries++;
    save();
    say(S + "6Leaf" + S + "f: A bundle of iron ingots, hm? Let's see if you can talk me into a fair deal.");
    say(S + "7Haggle with /offer <number> (1 to " + HAGGLE_MAX_OFFER + " emeralds). You have " + HAGGLE_ROUNDS + " rounds. Close a deal below the fair price to win.");
  }
  function haggleStatus() {
    say(S + "7Haggling: " + (haggle.max - haggle.round) + " round" + (haggle.max - haggle.round === 1 ? "" : "s") + " left. Use /offer <number>.");
  }
  var HAGGLE_REPLY = {
    low: "Ha! That would not even cover the coal. Higher.",
    almost: "Hmm... you are close. Just a little bit more.",
    high: "That is far too much! Do you want to give me your whole purse?",
    almosthigh: "Almost... but you are overpaying me now. Go a bit lower."
  };
  function doOffer(args) {
    if (!haggle) { say(S + "cNo haggling going on. Stand next to Leaf and type /talk."); return; }
    var r = haggleOffer(haggle, args && args[0]);
    if (r.kind === "bad") { say(S + "cType a whole number from 1 to " + HAGGLE_MAX_OFFER + ", like /offer 60."); return; }
    if (r.kind === "over") { say(S + "7That haggle is over. Type /talk to try again when allowed."); return; }
    if (r.kind === "deal") {
      say(S + "6Leaf" + S + "f: " + haggle.deal + " emeralds? ...Fine. Done. You drive a hard bargain, kid.");
      var pts = tradeFinish(state, true);
      say(S + "aTrading test passed! +" + pts + " points and about 50 iron ingots.");
      reward(["/give @p iron_ingot 50"]);
      haggle = null;
      afterPoints(); checkFinale();
      return;
    }
    say(S + "6Leaf" + S + "f: " + HAGGLE_REPLY[r.kind]);
    if (r.over) {
      var p2 = tradeFinish(state, false);
      say(S + "cLeaf ends the haggle. Test failed: " + p2 + " points. Try again on the next story day (/diary next).");
      haggle = null;
      afterPoints();
    } else say(S + "7" + r.left + " round" + (r.left === 1 ? "" : "s") + " left.");
  }

  // ----- 5. combat class -----
  var cls = null, lastClassSeen = [];
  function doClass(args) {
    var sub = String((args && args[0]) || "").toLowerCase();
    if (sub === "status") {
      if (state.cls.done) say(S + "aCombat class: passed.");
      else if (cls && cls.active) say(S + "7Combat class: " + cls.kills + " of " + CLASS_KILLS + " practice zombies down.");
      else say(S + "7Combat class not started. Type /class start.");
      return;
    }
    if (sub !== "start") { say(S + "7/class start  /class status  /urf"); return; }
    if (state.cls.done) { say(S + "aYou already passed Steve's class."); return; }
    var steve = nearestNamed("Steve", 12);
    if (!steve) { enqueue([summonCmd("Steve", 3)]); say(S + "7Steve was not here, so I summon him."); }
    say(S + "6Steve" + S + "f: Sit down, Runt. First rule of fighting: have a sword. Second rule: do not die.");
    enqueue(["/give @p wooden_sword 1", "/give @p stick 1"]);
    say(S + "7Practice zombies come one at a time. Defeat " + CLASS_KILLS + " to pass. Daylight may burn them (UNVERIFIED if that counts).");
    cls = newClassSession();
    lastClassSeen = [];
  }
  function doUrf() {
    say(S + "6Urf" + S + "f: " + urfLine(state.cls.urf));
    state.cls.urf++; save();
  }
  function pollClass() {
    if (!cls || !cls.active) return;
    var seen = scanNamed([CLASS_NAME], 16), now = nowMs();
    var add = classObserve(cls, seen);
    if (add) say(S + "7Practice zombie down: " + cls.kills + " of " + CLASS_KILLS + ".");
    if (classFinish(state, cls)) {
      say(S + "6Steve" + S + "f: Not bad for a kid with one eyebrow. Class passed!");
      say(S + "aCombat class passed: +" + CLASS_POINTS + " points.");
      afterPoints(); checkFinale();
      return;
    }
    if (classNeedSpawn(cls, seen, now)) {
      classMarkSpawn(cls, now);
      try { sendCmd(CLASS_ZOMBIE); } catch (e) { say(S + "cCould not spawn a practice zombie: " + (e && e.message || e)); }
    }
  }

  // ----- respawn beat -----
  var deathWatch = newDeathWatch();
  function pollDeath() {
    var hp;
    try { hp = ModAPI.player.getHealth(); } catch (e) { return; }
    if (deathObserve(deathWatch, hp)) {
      state.deaths++; save();
      say(S + "6You respawned without your stuff, just like Steve did in the diary." + S + "7 A short Resistance effect helps.");
      try { sendCmd(RESPAWN_CMD); } catch (e2) { /* cheats off */ }
    }
  }

  // ----- 6. Monster Box -----
  function doBox(args) {
    var sub = String((args && args[0]) || "").toLowerCase();
    if (sub === "build") {
      var p = pos();
      if (!p) { say(S + "cCannot read your position, so the box cannot be placed."); return; }
      var b = state.box;
      b.x = Math.floor(p.x); b.y = Math.floor(p.y); b.z = Math.floor(p.z); b.built = true; b.spawned = 0;
      say(S + "7Building a 7x5x7 glass-and-stone box next to you (east side, door gap faces you). Cheats must be ON; loaded chunks only.");
      say(S + "f\"Dear Diary, I built a Monster Box so class can have real monsters. What could go wrong?\"");
      enqueue(boxBuildCmds(b.x, b.y, b.z));
      save();
      return;
    }
    if (sub === "spawn") { spawnBoxMob(args[1]); return; }
    if (sub === "clear") {
      if (!state.box.built) { say(S + "cNo Monster Box yet."); return; }
      say(S + "7Removing mobs near the box (kill selectors, cheats must be ON).");
      enqueue(boxClearCmds(state.box));
      return;
    }
    say(S + "7/monsterbox build | spawn [zombie|skeleton|spider|creeper|slime] | clear   (N key = next mob when within " + BOX_NEAR + " blocks)");
  }
  function spawnBoxMob(word) {
    var pk = boxPick(state.box, word);
    if (pk.error) { say(S + "c" + pk.error); return; }
    enqueue([boxSpawnCmd(pk.type, state.box)]);
    say(S + "7A " + pk.type + " appears in the Monster Box." + (pk.type === "creeper" ? S + "e Careful: a creeper can blow a hole in the glass." : ""));
    var pts = boxSpawned(state);
    if (pts) {
      say(S + "f\"Dear Diary, the Monster Box works! Class will never be boring again.\"");
      say(S + "a+" + pts + " points for your first box mob.");
      afterPoints(); checkFinale();
    } else save();
  }
  function boxKey() {
    if (!inWorld() || gameScreenOpen()) return;
    var p = pos();
    if (!boxIsNear(state.box, p)) { say(S + "7N: stand within " + BOX_NEAR + " blocks of the Monster Box (/monsterbox build)."); return; }
    spawnBoxMob();
  }

  // ----- 7. mining test -----
  var mine = null, mineNextPoll = 0, mineNextNote = 0;
  function readCounts() {
    var c = { cob: 0, iron: 0 };
    try {
      var arr = ModAPI.player.inventory.mainInventory;
      for (var i = 0; i < 36; i++) {
        var st = arr[i];
        if (!st) continue;
        var nm = jstr(st.getDisplayName()).toLowerCase();
        var key = nm === "cobblestone" ? "cob" : nm === "iron ore" ? "iron" : "";
        if (!key) continue;
        var n = st.stackSize;
        if (typeof n !== "number") { try { n = st.getCorrective().stackSize; } catch (e) { n = 1; } }
        c[key] += typeof n === "number" ? n : 1;
      }
    } catch (e2) { /* inventory API missing */ }
    return c;
  }
  function doMine(args) {
    var sub = String((args && args[0]) || "").toLowerCase();
    if (sub === "status") {
      if (state.mine.done) say(S + "aMining test: passed.");
      else if (mine && mine.active) {
        say(S + "7Mining test: cobblestone " + mine.gained.cob + "/" + MINE_COBBLE + ", iron ore " + mine.gained.iron + "/" + MINE_IRON +
          ", " + mineLeftSec(mine, nowMs()) + " s left." + (mine.reported ? "" : " (Max's pickaxe is not reported: /report)"));
      } else say(S + "7Mining test not running. Type /mine start.");
      return;
    }
    if (sub !== "start") { say(S + "7/mine start  /mine status  /report"); return; }
    if (state.mine.done) { say(S + "aYou already passed the mining test."); return; }
    if (mine && mine.active) { doMine(["status"]); return; }
    mine = newMine(readCounts(), nowMs());
    mineNextPoll = 0; mineNextNote = nowMs() + 60000;
    say(S + "6Mining test!" + S + "7 Mine " + MINE_COBBLE + " cobblestone and " + MINE_IRON + " iron ore in 5 minutes. Bring your own pickaxe (stone or better for iron).");
    say(S + "6Max" + S + "f: Oh look, a free pickaxe in your bag. Totally my doing. Tee hee.");
    say(S + "e...that is cheating. Report it with /report, or keep it and take a rank penalty.");
    enqueue([MINE_PICK]);
  }
  function doReport() {
    if (!mine) { say(S + "cThere is no mining test running."); return; }
    var r = mineReport(state, mine);
    if (!r.ok) { say(S + "c" + r.msg); return; }
    enqueue([MINE_CLEAR]);
    say(S + "aYou told the teacher about Max's pickaxe. +" + r.points + " points. The pickaxe is removed.");
    afterPoints();
  }
  function pollMine() {
    if (!mine || !mine.active) return;
    var now = nowMs();
    if (now < mineNextPoll) return;
    mineNextPoll = now + 1000;
    var res = mineObserve(mine, readCounts(), now);
    if (res === "running") {
      if (now >= mineNextNote) { mineNextNote = now + 60000; doMine(["status"]); }
      return;
    }
    var net = mineFinish(state, mine, res);
    if (res === "success") say(S + "aMining test passed! " + S + "7Net points: " + (net >= 0 ? "+" : "") + net + (mine.reported ? "" : " (includes -" + MINE_CHEAT + " for keeping the planted pickaxe)") + ".");
    else say(S + "cTime is up. Mining test failed (" + mine.gained.cob + " cobblestone, " + mine.gained.iron + " iron ore). Type /mine start to try again." + (mine.reported ? "" : " Rank penalty for the pickaxe: -" + MINE_CHEAT + "."));
    afterPoints(); checkFinale();
  }

  // ----- 8. Jello -----
  var jello = null, jelloNextPoll = 0;
  function doJello() {
    if (state.jello.done) { say(S + "aYou already spared Jello."); return; }
    if (jello && jello.active) { say(S + "7Jello is waiting. Keep it alive and stay within 16 blocks."); return; }
    enqueue([JELLO_CMD]);
    jello = newJello(nowMs());
    jelloNextPoll = 0;
    say(S + "7A tiny slime wobbles out of the Monster Box's shadow. It looks hostile, but it only wants a friend.");
    say(S + "6Spare Jello for 60 seconds (do not hit it, keep it within 16 blocks).");
  }
  function pollJello() {
    if (!jello || !jello.active) return;
    var now = nowMs();
    if (now < jelloNextPoll) return;
    jelloNextPoll = now + 1000;
    var list = scanNamed(["Jello"], 16), found = list.length ? { hp: list[0].hp } : null;
    if (now - jello.startedAt < 3000 && !found) return; // give the summon a moment to appear
    var res = jelloObserve(jello, found, now);
    if (res === "wait") return;
    jelloFinish(state, jello, res);
    if (res === "success") {
      say(S + "aJello survived! It bounces happily." + S + "7 +" + JELLO_POINTS + " points and some slime balls.");
      reward([JELLO_REWARD]);
      afterPoints(); checkFinale();
    } else {
      say(S + "cJello is lost (gone, dead, or too far). Type /jello to try again.");
    }
  }

  function pollQuests() {
    pollDeath(); pollClass(); pollMine(); pollJello();
  }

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
    var info = el("div", "s"), list = el("div"), track = el("div", "c"), prog = el("div", "c");
    var test = el("button", "", "Take a school test");
    test.addEventListener("click", doTest);
    box.appendChild(info); box.appendChild(list); box.appendChild(track); box.appendChild(prog); box.appendChild(test);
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
      var cl = checklist(state);
      prog.textContent = "Book 1: " + cl.filter(function (c) { return c.done; }).length + "/8 done  " +
        cl.map(function (c) { return c.n + (c.done ? "+" : "-"); }).join(" ") + "  (/book1 for details)";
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
      if (e.code === "KeyN") { boxKey(); return; }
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
      if (tickCount % 10 === 0) pollQuests();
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
  banner("Book 1 story mod v2 loaded", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Book 1] failed to start", err);
    banner("Book 1 story mod failed to start: " + (err && err.message || err), false);
  }
})();
