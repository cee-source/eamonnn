/*
 * Sky Realm v3 - an EaglerForge (Injector build) mod. One file, no dependencies, no network, no eval.
 *
 * WHAT IT ADDS: a "realm" in the sky, reached through a gate. You build a Sky Gate where you stand; the mod builds floating grass islands 32 blocks above it
 * (a main island with trees, animals, a loot chest and a return gate, plus two small islands joined by straight plank bridges). Stand in the gate for a second:
 * you are taken up. Stand in the return gate up there: you are taken back to the ground. If you fall off an island you are caught and put back.
 *
 * COMMANDS (typed in chat, never sent to the server):
 *   /realm build         build a SMALL Sky Gate and realm where you stand (stand on open ground, stay in the middle of the gate until it says it is done)
 *   /realm build big     a bigger realm (size follows your render distance). Heavier: only if the small one ran smoothly.
 *   /realm go / home     go up to the realm of the nearest gate / back down to the ground
 *   /realm stop          stop a build that is running (it can be finished later with /realm build next to the gate)
 *   /realm list, status, forget (the nearest gate), feedback on (restore the command messages in chat)
 *
 * WHY v2 (v1 froze the game completely): putting blocks high above the ground makes Minecraft recompute the light in every column under them, and that cost
 * grows with (the length of the island's edge) x (its height above the ground). v1 floated 126 blocks up with long bridges. v2 floats 32 blocks up, is smaller
 * by default, has 1-wide bridges and square layers, waits longer after every big command, and holds back while the game is running slowly or has just stalled.
 *
 * WHY v3 (v2 built only part of the realm for a tester): v2 paused the build if you stepped more than 3 blocks from the middle of the gate, held it for as long as the game
 * kept hitching, and made the gate work only when EVERYTHING was built. v3 lets you wander up to 10 blocks, slows down on a slow game instead of stopping, never holds a
 * command longer than 8 seconds, makes the gate usable as soon as the main island and the return gate exist, and shows a progress line at the top of the screen.
 *
 * HONEST LIMITS (Minecraft 1.8 + a JavaScript mod):
 *  - This is NOT a real new dimension (own sky, fog, terrain rules): a mod cannot add one in this game version. It is an area of the same world, in the sky.
 *  - Everything is built from ordinary game commands of at most 100 characters. They need cheats ON. UNVERIFIED in the real game: every command's effect and the speed.
 *  - Build it on open ground, away from your village: the islands cast a shadow, and monsters can spawn in the dark under them.
 */
(function () {
  "use strict";

  var VERSION = "v3";
  var S = String.fromCharCode(167);
  var MAX_CMD = 100;
  var RISE = 32;                                           /* the grass of the main island is this many blocks above the floor of the ground gate */
  var GATE_TICKS = 20, COOLDOWN_TICKS = 100, CATCH_PAUSE_TICKS = 30;
  var WAIT_HEAVY_MS = 2000, WAIT_MEDIUM_MS = 700, WAIT_LIGHT_MS = 330;      /* real time to wait after a command that touches >= 100 / >= 30 / fewer blocks */
  var EMA_SLOW_MS = 90, STALL_MS = 400, CALM_MS = 3000;    /* the game runs slowly above 90 ms between updates on average (the waits then get 3 or 6 times longer); a gap over 400 ms is a stall: wait 3 s */
  var MAX_HOLD_MS = 8000;                                  /* a command is never held back for more than this beyond its normal time, however much the game hitches */
  var NEAR_MIN = 10;                                       /* you may wander this far from the middle of the gate while it builds (the land within 32 blocks of you is always loaded) */
  var HUD_DONE_MS = 10000;
  var GATES_KEY = "realm.gates2", FLAG_KEY = "realm.feedbackOff";

  /* ---------------------------------------------------------------- pure part: the layout and the commands (exported for tests) ---------- */
  /** Sizes. "small" (the default) does not depend on the render distance; "big" grows with it (2 = the smallest the game allows). safe = blocks around you that are certainly loaded. */
  function scaleFor(chunks, size) {
    var rd = typeof chunks === "number" && chunks >= 2 ? Math.min(Math.floor(chunks), 12) : 2, medium = rd === 3, tiny = rd <= 2;
    if (size !== "big") return { rd: rd, size: "small", safe: rd * 16 - 14, main: 6, satCount: 2, satDist: 12, satR: 2, trees: 2, animals: 3 };
    return { rd: rd, size: "big", safe: rd * 16 - 14, main: tiny ? 8 : medium ? 10 : 12, satCount: 3, satDist: tiny ? 14 : medium ? 20 : 24, satR: tiny ? 3 : medium ? 4 : 5, trees: 3, animals: 5 };
  }
  /** How far from the realm centre (horizontally) the farthest block of the layout can be. */
  function extentOf(sc) { return Math.max(sc.main + 1, sc.satDist + sc.satR + 1); }

  function fill(x1, y1, z1, x2, y2, z2, block, extra) {
    return "/fill " + Math.min(x1, x2) + " " + Math.min(y1, y2) + " " + Math.min(z1, z2) + " " + Math.max(x1, x2) + " " + Math.max(y1, y2) + " " + Math.max(z1, z2) + " " + block + (extra ? " " + extra : "");
  }
  function setb(x, y, z, block) { return "/setblock " + x + " " + y + " " + z + " " + block; }

  /** A floating island: a square of grass, a square of dirt below it (the four corners of both are cut), then a stepped pyramid of stone below. cy = the y of the grass.
   *  Every layer is ONE /fill: the top layer is placed first, so the columns get their final height at once (placing it last would redo the light work for every level). */
  function islandCommands(cx, cy, cz, r) {
    var c = [], k, rk, depth = Math.max(1, Math.min(5, r - 1));
    c.push(fill(cx - r, cy, cz - r, cx + r, cy, cz + r, "grass"));
    c.push(fill(cx - r, cy - 1, cz - r, cx + r, cy - 1, cz + r, "dirt"));
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (d) { c.push(fill(cx + d[0] * r, cy - 1, cz + d[1] * r, cx + d[0] * r, cy, cz + d[1] * r, "air")); });
    for (k = 1; k <= depth; k++) { rk = Math.max(1, r - k); c.push(fill(cx - rk, cy - 1 - k, cz - rk, cx + rk, cy - 1 - k, cz + rk, k % 2 ? "stone" : "cobblestone")); }
    return c;
  }
  /** An oak tree standing on the grass block at (x, y, z). The leaves are placed with "keep" so the trunk stays. */
  function treeCommands(x, y, z) {
    return [fill(x, y + 1, z, x, y + 4, z, "log"), fill(x - 2, y + 3, z - 2, x + 2, y + 4, z + 2, "leaves", "4 keep"), fill(x - 1, y + 5, z - 1, x + 1, y + 5, z + 1, "leaves", "4 keep")];
  }
  /** A gate: two quartz pillars, a lintel, glowstone on top, a stone-brick floor with sea lanterns. The OPENING is the 3 x 3 gap at x = gx, z = gz-1..gz+1, y = gy..gy+2
   *  (you walk through along the x axis). gy is the height of the first block of air above the floor. */
  function gateCommands(gx, gy, gz) {
    return [fill(gx - 1, gy, gz - 2, gx + 1, gy + 5, gz + 2, "air"),                               /* clear the space (also cuts away hills and trees in front of it) */
      fill(gx - 2, gy - 1, gz - 3, gx + 2, gy - 1, gz + 3, "stonebrick"),
      fill(gx, gy, gz - 2, gx, gy + 2, gz - 2, "quartz_block", "2"), fill(gx, gy, gz + 2, gx, gy + 2, gz + 2, "quartz_block", "2"),
      fill(gx, gy + 3, gz - 2, gx, gy + 3, gz + 2, "quartz_block", "1"),
      setb(gx, gy + 4, gz - 2, "glowstone"), setb(gx, gy + 4, gz, "glowstone"), setb(gx, gy + 4, gz + 2, "glowstone"),
      setb(gx - 2, gy - 1, gz - 3, "sea_lantern"), setb(gx + 2, gy - 1, gz - 3, "sea_lantern"), setb(gx - 2, gy - 1, gz + 3, "sea_lantern"), setb(gx + 2, gy - 1, gz + 3, "sea_lantern")];
  }
  /** Where the return gate stands in the realm of a gate at (cx, cz) whose grass is at height ry, and where you arrive. */
  function realmReturnGate(cx, cz, ry) { return { x: cx - 4, y: ry + 1, z: cz }; }
  function arrivalPoint(cx, cz, ry) { return { x: cx + 1, y: ry + 2, z: cz }; }
  /** A teleport to the middle of a block position (x, z are block numbers; the centre of block -201 is -200.5, so this must be arithmetic, not "text + .5"). */
  function tpCommand(pt) { return "/tp @p " + (pt.x + 0.5) + " " + pt.y + " " + (pt.z + 0.5); }
  /** Where you stand when you come back down: on the floor of the ground gate, two blocks east of its opening (feet at the gate's own height). */
  function homePoint(g) { return { x: g.x + 2, y: g.y, z: g.z }; }

  /** The small islands: one to the north and one to the south (their centres are 4 blocks east of the main island's, so the bridges miss the trees), and, for the big
   *  realm, one to the east. Each is joined to the main island by a STRAIGHT one-block-wide bridge from a (inside the main island) to b (inside the small island); lamp = a
   *  cell on the far side. */
  function satellitesOf(cx, cz, sc) {
    var out = [], r = sc.main, D = sc.satDist, R = sc.satR, bx = cx + 4;
    [-1, 1].forEach(function (s) { out.push({ x: bx, z: cz + s * D, r: R, a: { x: bx, z: cz + s * (r - 2) }, b: { x: bx, z: cz + s * (D - R + 1) }, lamp: { x: bx, z: cz + s * (D + R - 1) } }); });
    if (sc.satCount > 2) out.push({ x: cx + D, z: cz, r: R, a: { x: cx + r - 2, z: cz }, b: { x: cx + D - R + 1, z: cz }, lamp: { x: cx + D + R - 1, z: cz } });
    return out;
  }
  /** All the commands of the realm above a gate at (cx, cz), grass at height ry. */
  function realmCommands(cx, cz, sc, ry) {
    var c = [], y = ry, r = sc.main, add = function (l) { l.forEach(function (x) { c.push(x); }); }, tz = r - 2, tx = sc.size === "big" ? cx + 1 : cx + 2;
    add(islandCommands(cx, y, cz, r));
    var rg = realmReturnGate(cx, cz, ry); add(gateCommands(rg.x, rg.y, rg.z));
    /* trees on the north and south sides (never in the way of the gate on the west or of the bridges on the east) */
    add(treeCommands(tx, y, cz - tz)); add(treeCommands(tx, y, cz + tz)); if (sc.trees > 2) add(treeCommands(cx - 1, y, cz + 5));
    /* two lamp posts (light level 15 keeps monsters from spawning on the island) */
    [[5, -5], [5, 5]].forEach(function (d) { c.push(fill(cx + d[0], y + 1, cz + d[1], cx + d[0], y + 3, cz + d[1], "fence")); c.push(setb(cx + d[0], y + 4, cz + d[1], "glowstone")); });
    /* a loot chest and some animals */
    c.push(setb(cx - 1, y + 1, cz - 3, "chest 3"));
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.0 diamond 5");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.1 golden_apple 3");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.2 emerald 8");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.3 ender_pearl 4");
    ["Sheep", "Sheep", "Chicken", "Chicken", "Cow"].slice(0, sc.animals).forEach(function (n, k) { c.push("/summon " + n + " " + (cx + 3 + (k % 3) + 0.5) + " " + (y + 1) + " " + (cz - 2 + k + 0.5) + " {PersistenceRequired:1b}"); });
    /* the small islands, joined to the main island by one-block-wide plank bridges */
    satellitesOf(cx, cz, sc).forEach(function (m) {
      add(islandCommands(m.x, y, m.z, m.r));
      c.push(fill(m.lamp.x, y + 1, m.lamp.z, m.lamp.x, y + 3, m.lamp.z, "fence")); c.push(setb(m.lamp.x, y + 4, m.lamp.z, "glowstone"));
      c.push(fill(m.a.x, y, m.a.z, m.b.x, y, m.b.z, "planks"));
    });
    return c;
  }
  /** Everything for one /realm build at the player's block (px, py, pz). size: "small" (default) or "big". */
  function buildPlan(px, py, pz, chunks, size) {
    var sc = scaleFor(chunks, size), ry = py + RISE, cmds = gateCommands(px, py, pz).concat(realmCommands(px, pz, sc, ry)), rg = realmReturnGate(px, pz, ry);
    /* the first readyCount commands (ground gate, main island, return gate) are all it takes for the gate to work */
    var ready = gateCommands(px, py, pz).length + islandCommands(px, ry, pz, sc.main).length + gateCommands(rg.x, rg.y, rg.z).length;
    return { gate: { x: px, y: py, z: pz }, ry: ry, scale: sc, commands: cmds, readyCount: ready };
  }
  function batch(cmds) { return ["/gamerule sendCommandFeedback false"].concat(cmds, ["/gamerule sendCommandFeedback true"]); }
  function checkCommands(list) {
    list.forEach(function (c) {
      if (c.length > MAX_CMD) throw new Error("command too long (" + c.length + "): " + c);
      if (c.indexOf(S) >= 0) throw new Error("section sign in a command: " + c);
    });
    return list;
  }
  /** The box of blocks a command touches (null for commands without coordinates). */
  function cmdBox(cmd) {
    var t = cmd.split(" "), n = function (i) { return Number(t[i]); }, b;
    if (t[0] === "/fill") b = { x0: n(1), y0: n(2), z0: n(3), x1: n(4), y1: n(5), z1: n(6) };
    else if (t[0] === "/setblock") b = { x0: n(1), y0: n(2), z0: n(3), x1: n(1), y1: n(2), z1: n(3) };
    else if (t[0] === "/replaceitem" && t[1] === "block") b = { x0: n(2), y0: n(3), z0: n(4), x1: n(2), y1: n(3), z1: n(4) };
    else if (t[0] === "/summon") b = { x0: n(2), y0: n(3), z0: n(4), x1: n(2), y1: n(3), z1: n(4) };
    else return null;
    return b;
  }
  /** How many blocks a command changes (1 for anything that is not a /fill). */
  function blocksOf(cmd) {
    if (cmd.indexOf("/fill ") !== 0) return 1;
    var b = cmdBox(cmd);
    return b ? (Math.abs(b.x1 - b.x0) + 1) * (Math.abs(b.y1 - b.y0) + 1) * (Math.abs(b.z1 - b.z0) + 1) : 1;
  }
  /** How long (ms of real time) to wait after sending a command before the next one: the big fills are what makes the game stall, so they get the longest pause. */
  function waitFor(cmd) { var n = blocksOf(cmd); return n >= 100 ? WAIT_HEAVY_MS : n >= 30 ? WAIT_MEDIUM_MS : WAIT_LIGHT_MS; }
  /** Is a position inside the opening of a gate (gx, gy, gz)? The opening is x = gx, z = gz-1..gz+1 (three blocks), feet from gy to gy+2. */
  function inOpening(g, px, py, pz) { return Math.abs(px - (g.x + 0.5)) <= 0.85 && pz >= g.z - 1 && pz < g.z + 2 && py >= g.y - 0.3 && py < g.y + 2.6; }

  var api = { scaleFor: scaleFor, extentOf: extentOf, islandCommands: islandCommands, treeCommands: treeCommands, gateCommands: gateCommands, realmCommands: realmCommands, buildPlan: buildPlan,
    batch: batch, checkCommands: checkCommands, cmdBox: cmdBox, blocksOf: blocksOf, waitFor: waitFor, inOpening: inOpening, realmReturnGate: realmReturnGate, arrivalPoint: arrivalPoint,
    homePoint: homePoint, tpCommand: tpCommand, satellitesOf: satellitesOf, RISE: RISE, VERSION: VERSION };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  /* ---------------------------------------------------------------- on-screen status box ---------- */
  function banner(text, good, tries) {
    try {
      if (typeof document === "undefined") return;
      if (!document.body) { if ((tries || 0) < 20) setTimeout(function () { banner(text, good, (tries || 0) + 1); }, 500); return; }
      var d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = "position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;font:14px monospace;color:#fff;" +
        "border:2px solid #000;max-width:90vw;pointer-events:none;background:" + (good ? "#2e7d32" : "#b71c1c");
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { /* ignore */ }
  }

  /* ---------------------------------------------------------------- everything below needs the real EaglerForge Injector ModAPI ---------- */
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.util) {
    var why = typeof ModAPI === "undefined" ? "this game has no ModAPI" : "ModAPI found, flavour: " + String(ModAPI.flavour);
    if (typeof console !== "undefined") console.log("[Realm] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Sky Realm loaded but cannot run here: " + why, false);
    return;
  }

  try {
    try { ModAPI.meta.title("Sky Realm"); ModAPI.meta.description("Floating sky islands reached through a gate. Type /realm."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    /* ModAPI.player and ModAPI.world only exist after a mod asks for them */
    try { ModAPI.require("player"); } catch (e) { /* optional */ }
    try { ModAPI.require("world"); } catch (e) { /* optional */ }

    var st = { gates: [], queue: [], building: null, ticks: 0, wasIn: false, sent: 0, feedbackOff: false, inGate: 0, armed: false, cooldown: 0, inRealm: null, paused: false,
      inRealmTicks: 0, belowTicks: 0, lastHint: -1000, catchCd: 0, nextAt: 0, calmUntil: 0, ema: 50, lastMs: 0, stalls: 0, noteAt: 0, hudEl: null, hudText: "", hudUntil: 0 };
    function store(k, v) { try { if (v === undefined) return typeof localStorage !== "undefined" ? localStorage.getItem(k) : null; if (typeof localStorage !== "undefined") { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } } catch (e) { /* no storage */ } return null; }
    function loadGates() {
      try {
        var a = JSON.parse(store(GATES_KEY) || "[]"), out = [];
        if (Array.isArray(a)) a.forEach(function (g) {
          if (g && typeof g.x === "number" && typeof g.y === "number" && typeof g.z === "number" && isFinite(g.x + g.y + g.z) && out.length < 30) {
            var y = Math.floor(g.y);
            out.push({ x: Math.floor(g.x), y: y, z: Math.floor(g.z), built: !!g.built, ready: !!g.built || !!g.ready, rd: typeof g.rd === "number" ? g.rd : 2, size: g.size === "big" ? "big" : "small",
              ry: typeof g.ry === "number" && isFinite(g.ry) ? Math.floor(g.ry) : y + RISE });
          }
        });
        return out;
      } catch (e) { return []; }
    }
    function saveGates() { store(GATES_KEY, JSON.stringify(st.gates)); }
    st.gates = loadGates();

    function inWorld() { return !!(ModAPI.player && ModAPI.world); }
    function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    function posf() {
      try { var p = ModAPI.player, x = num(p.posX), y = num(p.posY), z = num(p.posZ); return x === null || y === null || z === null ? null : { x: x, y: y, z: z }; } catch (e) { return null; }
    }
    function sendCmd(text) {
      if (text.length > MAX_CMD || text.indexOf(S) >= 0) throw new Error("refused: " + text.slice(0, 50));
      ModAPI.player.sendChatMessage(ModAPI.util.str(text));
    }
    function renderChunks() {
      try {
        var gs = ModAPI.mc.gameSettings, v = gs.renderDistanceChunks;
        if (typeof v !== "number" && typeof gs.getCorrective === "function") v = gs.getCorrective().renderDistanceChunks;
        return typeof v === "number" && v >= 2 && v <= 32 ? v : null;
      } catch (e) { return null; }
    }
    function nearestGate(p, maxDist) {
      var best = null, bd = 1e9;
      st.gates.forEach(function (g) { var d = Math.hypot(p.x - g.x, p.z - g.z); if (d < bd && d <= (maxDist || 1e9)) { bd = d; best = g; } });
      return best;
    }
    /** The progress line at the top of the screen (below the green version box). null = remove it. Only touches the page when the text changes. */
    function hud(text, color, until) {
      try {
        if (typeof document === "undefined" || !document.body) return;
        if (until !== undefined) st.hudUntil = until;
        if (!text) {
          if (st.hudEl) { st.hudEl.style.display = "none"; if (st.hudEl.parentNode) st.hudEl.parentNode.removeChild(st.hudEl); }
          st.hudEl = null; st.hudText = ""; st.hudUntil = 0; return;
        }
        if (!st.hudEl) {
          var d = document.createElement("div");
          d.style.cssText = "position:fixed;top:46px;left:50%;transform:translateX(-50%);z-index:2147483646;padding:6px 12px;font:13px monospace;color:#fff;border:2px solid #000;max-width:90vw;pointer-events:none;background:#37474f";
          document.body.appendChild(d); st.hudEl = d; st.hudText = "";
        }
        if (st.hudText !== text) { st.hudText = text; st.hudEl.textContent = text; st.hudEl.style.background = color || "#37474f"; }
      } catch (e) { /* ignore */ }
    }
    function endFeedback() { if (st.feedbackOff) { st.feedbackOff = false; store(FLAG_KEY, null); } }

    function startBuild(size) {
      var p = posf();
      if (!inWorld() || !p) { say(S + "cJoin a world first (I cannot read your position)."); return; }
      if (st.building || st.queue.length) { say(S + "cA realm is already being built. Wait until it is done (or type /realm stop)."); return; }
      var px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
      if (py > 120 || py < 5) { say(S + "cBuild the gate on the ground (you are at height " + py + "; it must be between 5 and 120, because the realm floats " + RISE + " blocks above it)."); return; }
      var near = nearestGate({ x: px, z: pz }, 12);
      if (near && near.built) { say(S + "cThere is already a Sky Gate " + Math.round(Math.hypot(px - near.x, pz - near.z)) + " blocks from here. Use /realm go."); return; }
      if (near) { px = near.x; py = near.y; pz = near.z; }                        /* an unfinished one: finish it where it is */
      var plan = buildPlan(px, py, pz, renderChunks(), size), list = plan.commands, cmds, ms = 0;
      if (near) list = list.filter(function (c) { return c.indexOf("/summon ") !== 0; });        /* the animals of the first attempt may already be there */
      try { cmds = checkCommands(batch(list)); } catch (e) { say(S + "cCould not prepare the build: " + e); return; }
      cmds.forEach(function (c) { ms += waitFor(c); });
      var gate = near || { x: px, y: py, z: pz };
      gate.built = false; gate.ready = !!gate.ready; gate.rd = plan.scale.rd; gate.size = plan.scale.size; gate.ry = plan.ry;
      if (!near) st.gates.push(gate);
      saveGates();
      st.building = { gate: gate, total: cmds.length, done: 0, readyIdx: 1 + plan.readyCount, extent: extentOf(plan.scale), safe: plan.scale.safe };
      cmds.forEach(function (c) { st.queue.push(c); });
      st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0;
      hud("Sky Realm: building 0/" + cmds.length, "#37474f", 0);
      say(S + "b" + (near ? "Finishing the " : "Building a ") + plan.scale.size + " Sky Gate and realm (" + cmds.length + " commands, about " + Math.ceil(ms / 1000) + " seconds). " + S + "eStay in the middle of the gate until it says it is done. " +
        S + "7The game may stutter now and then (it re-lights the sky); I wait for it to calm down between steps. This needs cheats ON." + (renderChunks() === null ? " (I cannot read your render distance, so I count it as the smallest.)" : ""));
    }
    function goUp(g) {
      var a = arrivalPoint(g.x, g.z, g.ry);
      try { sendCmd(tpCommand(a)); st.inRealm = g; st.inRealmTicks = 0; st.belowTicks = 0; st.catchCd = 40; st.cooldown = COOLDOWN_TICKS; st.inGate = 0; say(S + "bWelcome to the Sky Realm. The gate back is on the west side of the big island."); }
      catch (e) { say(S + "cCould not teleport: " + e); }
    }
    function goDown(g) {
      var h = homePoint(g);
      try { sendCmd(tpCommand(h)); st.inRealm = null; st.inRealmTicks = 0; st.belowTicks = 0; st.cooldown = COOLDOWN_TICKS; st.inGate = 0; say(S + "7Back on the ground."); }
      catch (e) { say(S + "cCould not teleport: " + e); }
    }
    function statusLines() {
      var p = posf(), slow = st.ema > EMA_SLOW_MS;
      return [S + "6Sky Realm " + VERSION + S + "7: " + st.gates.length + " gate(s) known" + (st.building ? ", BUILDING: " + st.queue.length + " commands left" + (st.paused ? " (paused: stay near the gate)" : "") : "") +
        (st.inRealm ? ", you are in the realm" : "") + ", sent " + st.sent + " commands",
        S + "7render distance: " + (renderChunks() === null ? "unknown (counted as 2 chunks)" : renderChunks() + " chunks") + ". Game speed: " + (slow ? S + "cslow" + S + "7" : "fine") + " (" + Math.round(st.ema) + " ms per update, " + st.stalls + " stall(s) seen)"]
        .concat(st.gates.map(function (g, i) { return S + "7  gate " + (i + 1) + ": x " + g.x + ", y " + g.y + ", z " + g.z + (g.built ? "" : g.ready ? " (works, but is not finished: stand next to it and type /realm build)" : " (NOT finished: stand next to it and type /realm build)") + (p ? ", " + Math.round(Math.hypot(p.x - g.x, p.z - g.z)) + " blocks away" : ""); }));
    }
    function handle(args) {
      var sub = String(args[0] || "").toLowerCase(), p = posf();
      if (!sub || sub === "help") { say(S + "bSky Realm: /realm build (a small realm where you stand), /realm build big, /realm go, /realm home, /realm stop, /realm list, /realm forget, /realm status"); statusLines().forEach(say); return; }
      if (sub === "status" || sub === "list") { statusLines().forEach(say); return; }
      if (sub === "build") { startBuild(String(args[1] || "").toLowerCase() === "big" ? "big" : "small"); return; }
      if (sub === "stop") {
        if (!st.building && !st.queue.length) { say(S + "7Nothing is being built."); return; }
        st.queue = []; st.building = null; st.paused = false; hud(null);
        try { sendCmd("/gamerule sendCommandFeedback true"); endFeedback(); } catch (e) { /* ignore */ }
        say(S + "eStopped. The gate is saved as unfinished: stand next to it and type /realm build to finish it.");
        return;
      }
      if (sub === "go" || sub === "home") {
        if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
        if (sub === "go") { var g = nearestGate(p, 400); if (!g || !g.ready) { say(S + "cNo working Sky Gate near you. Build one with /realm build."); return; } goUp(g); }
        else { var h = st.inRealm || nearestGate(p, 400); if (!h || !h.ready) { say(S + "cI don't know a gate near you."); return; } goDown(h); }
        return;
      }
      if (sub === "forget") {
        var f = p ? nearestGate(p, 60) : null;
        if (!f) { say(S + "cNo gate within 60 blocks."); return; }
        if (st.building && st.building.gate === f) { st.queue = []; st.building = null; st.paused = false; hud(null); }
        st.gates.splice(st.gates.indexOf(f), 1); saveGates(); say(S + "7Forgot that gate (the blocks stay in the world).");
        return;
      }
      if (sub === "feedback") {
        try { sendCmd("/gamerule sendCommandFeedback true"); endFeedback(); say(S + "aCommand feedback is back on."); } catch (e) { say(S + "cCould not send: " + e); }
        return;
      }
      say(S + "7Unknown: /realm " + sub + ". Try /realm help");
    }

    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var parts = m.slice(1).trim().split(/\s+/);
        if (parts[0].toLowerCase() !== "realm") return;
        ev.preventDefault = true;
        handle(parts.slice(1));
      } catch (e) { say(S + "cSky Realm error: " + e); }
    });

    ModAPI.addEventListener("update", function () {
      try {
        if (!inWorld()) { st.wasIn = false; st.ticks = 0; st.queue = []; st.building = null; st.inRealm = null; st.lastMs = 0; hud(null); return; }
        var now = Date.now();
        if (!st.wasIn) {
          st.wasIn = true; st.ticks = 0; st.queue = []; st.building = null; st.inGate = 0; st.cooldown = 60; st.armed = false; st.inRealm = null; st.inRealmTicks = 0; st.belowTicks = 0;
          st.lastMs = 0; st.ema = 50; st.calmUntil = 0; st.nextAt = 0; st.stalls = 0; hud(null);
          st.gates = loadGates();                                               /* an unfinished gate is kept: it can be finished with /realm build next to it */
          if (store(FLAG_KEY) === "1") { try { sendCmd("/gamerule sendCommandFeedback true"); } catch (e) { /* ignore */ } store(FLAG_KEY, null); st.feedbackOff = false; }
          var un = st.gates.filter(function (g) { return !g.built; })[0];
          if (un) say(S + "eAn unfinished Sky Realm was found at x " + un.x + ", z " + un.z + ". Stand next to its gate and type /realm build to finish it (or /realm forget).");
        }
        st.ticks++;
        /* how fast is the game? the average time between two updates (about 50 ms when it keeps up). A long gap = the game stalled: wait for it to calm down. */
        if (st.lastMs) {
          var gap = Math.min(now - st.lastMs, 3000);
          st.ema = st.ema * 0.9 + gap * 0.1;
          if (gap > STALL_MS) { st.calmUntil = now + CALM_MS; st.stalls++; }
        }
        st.lastMs = now;
        var p = posf();
        /* ---- building: only while you are within NEAR_MIN blocks of the middle (the land around you is loaded); one command at a time, waiting after each according to its size
                (3 or 6 times longer while the game is slow), and holding back for 3 seconds after a stall, but never for more than MAX_HOLD_MS beyond its time ---- */
        if (st.building) {
          var b = st.building, g0 = b.gate, near = p && Math.hypot(p.x - (g0.x + 0.5), p.z - (g0.z + 0.5)) <= Math.max(NEAR_MIN, b.safe - b.extent);
          if (!near && !st.paused) { st.paused = true; say(S + "eThe build is paused: go back to the middle of the gate (the game only builds on land it has loaded)."); }
          if (near && st.paused) { st.paused = false; say(S + "aBuilding again."); }
          var holding = false;
          if (!st.paused && st.queue.length) {
            var slow = st.ema > EMA_SLOW_MS, calm = now < st.calmUntil, factor = st.ema > 200 ? 6 : slow ? 3 : 1;
            if (now >= st.nextAt && (!calm || now - st.nextAt > MAX_HOLD_MS)) {
              var cmd = st.queue.shift();
              b.done++;
              try { sendCmd(cmd); st.sent++; } catch (e) { say(S + "cSky Realm: " + e); }
              st.nextAt = now + waitFor(cmd) * factor;
              if (!g0.ready && b.done >= b.readyIdx) {               /* the ground gate, the main island and the return gate exist: the gate works now */
                g0.ready = true; saveGates(); st.armed = false;
                say(S + "aThe gate works now! Step out of it and back in, and hold still, to go up. " + S + "7The trees, the chest and the small islands are still being built: stay near the gate.");
              }
            } else if (slow || calm) {
              holding = true;
              if (now - st.noteAt > 20000) { st.noteAt = now; say(S + "7Waiting for the game to catch up (" + st.queue.length + " commands left)..."); }
            }
          }
          if (!st.queue.length) {
            g0.built = true; g0.ready = true; saveGates(); st.building = null; st.paused = false; st.armed = false;     /* you may still be standing in the gate: it arms when you step out */
            endFeedback();
            say(S + "aThe Sky Gate is ready! Step out of it, then walk back in and hold still for a second.");
            hud("Sky Realm ready! Step out of the gate, then walk back in and hold still.", "#2e7d32", now + HUD_DONE_MS);
          } else if (st.paused) hud("Sky Realm: PAUSED - go back to the middle of the gate (" + b.done + "/" + b.total + ")", "#b71c1c");
          else if (holding) hud("Sky Realm: waiting for the game to catch up (" + b.done + "/" + b.total + ")", "#e65100");
          else hud("Sky Realm: building " + b.done + "/" + b.total + (g0.ready ? " (the gate already works)" : ""), "#37474f");
        } else if (st.hudUntil && now > st.hudUntil) hud(null);
        if (!p) return;
        if (st.cooldown > 0) st.cooldown--;
        if (st.catchCd > 0) st.catchCd--;
        /* ---- the gates on the ground and the return gate in the realm ---- */
        var inAny = null, up = false;
        st.gates.forEach(function (g) {
          if (!g.ready) return;
          if (inOpening(g, p.x, p.y, p.z)) { inAny = g; up = true; }
          else { var rg = realmReturnGate(g.x, g.z, g.ry); if (inOpening(rg, p.x, p.y, p.z)) { inAny = g; up = false; } }
        });
        if (inAny) {
          if (st.cooldown <= 0 && st.armed) {
            st.inGate++;
            if (st.inGate === 1 && st.ticks - st.lastHint > 200) { st.lastHint = st.ticks; say(S + "7Hold still in the gate for a second..."); }
            if (st.inGate >= GATE_TICKS) { st.inGate = 0; if (up) goUp(inAny); else goDown(inAny); }
          }
        } else { st.inGate = 0; if (!st.armed && st.cooldown <= 0) st.armed = true; }
        /* ---- falling off the realm: catch the player and put them back on the main island. "In the realm" = at least half a second at island height (or sent up by a gate);
                it ends 2 seconds after leaving that height, so someone walking on the ground under the realm is never pulled back up. ---- */
        var near2 = st.gates.filter(function (g) { return g.ready && Math.abs(p.x - g.x) <= 50 && Math.abs(p.z - g.z) <= 50; })[0];
        if (near2) {
          var ry = near2.ry;
          if (p.y >= ry - 3 && p.y <= ry + 40) { st.belowTicks = 0; st.inRealmTicks++; if (st.inRealmTicks >= 10) st.inRealm = near2; }
          else {
            st.inRealmTicks = 0;
            if (st.inRealm === near2) {
              st.belowTicks++;
              if (st.belowTicks > 40) st.inRealm = null;
              else if (st.catchCd <= 0 && p.y < ry - 8 && p.y > ry - 45) {
                /* its own short pause (1.5 s): on a slow game the teleport takes a few ticks to arrive and must not be sent again every tick meanwhile; short because this is the
                   safety net: someone who walks off again right away must be caught again (the fall from here is deadly) */
                st.catchCd = CATCH_PAUSE_TICKS;
                try { sendCmd(tpCommand(arrivalPoint(near2.x, near2.z, ry))); sendCmd("/effect @p 11 10 4 true"); say(S + "eYou fell off an island: caught and put back on the main island."); } catch (e) { /* ignore */ }
              }
            }
          }
        } else { st.inRealmTicks = 0; st.belowTicks = 0; st.inRealm = null; }
      } catch (e) { /* never break the game loop */ }
    });

    banner("Sky Realm " + VERSION + " loaded. Stand on open ground and type /realm build", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Realm] failed to start", err);
    banner("Sky Realm failed to start: " + err, false);
  }
})();
