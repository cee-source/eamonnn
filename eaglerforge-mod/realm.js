/*
 * Sky Realm v4 - an EaglerForge (Injector build) mod. One file, no dependencies, no network, no eval.
 *
 * WHAT IT ADDS: a "realm" in the sky, reached through a gate, with a PARKOUR COURSE of floating islands.
 *   You build a Sky Gate where you stand; the mod builds a main island 32 blocks above it (trees, lamps, animals, a loot chest, a return gate). From its east edge a
 *   course of small islands leads away: you JUMP from one to the next (sprint = Ctrl + W, jump = Space). Every 8th island is a CHECKPOINT (a gold block), the last
 *   one is the FINISH (an emerald block and a chest). If you fall you are caught and put back at your last checkpoint.
 *   The course is built AS YOU GO: only the islands near you exist; the next ones appear ahead of you while you jump. That is why it can be long (up to 200 islands)
 *   without the game having to light up a huge floating structure in one go (v1 froze the game that way).
 *
 * COMMANDS (typed in chat, never sent to the server):
 *   /realm build [n]     build a Sky Gate and realm where you stand (stay in the middle of the gate until it says it is done); a course of n islands (8-200, default 40)
 *   /realm parkour [n]   add a parkour course to the nearest finished gate that has none (a realm built by v3)
 *   /realm go / home     go up to the main island / back down to the ground
 *   /realm cp            go to your last checkpoint
 *   /realm stop          stop a build that is running (finish it later with /realm build next to the gate)
 *   /realm list, status, forget (the nearest gate), feedback on (restore the command messages in chat)
 *
 * HOW THE JUMPS ARE MADE POSSIBLE: Minecraft 1.8's sprint-jump is simulated (jumpReach below: its numbers match the vanilla jump, apex 1.2522 blocks). The gap between two
 * islands is at most 85% of what a sprint-jump can cross: 3 empty blocks only after a run-up (an island at least 3 long) on flat or downhill ground, otherwise 1-2
 * (1 from a standstill when the next island is 1 higher). Two islands always overlap sideways, so a straight jump exists.
 *
 * HONEST LIMITS (Minecraft 1.8 + a JavaScript mod):
 *  - This is NOT a real new dimension (own sky, fog, terrain rules): a mod cannot add one in this game version. It is an area of the same world, in the sky.
 *  - Everything is built from ordinary game commands of at most 100 characters. They need cheats ON. UNVERIFIED in the real game: every command's effect, the speed,
 *    and whether the jumps feel right (the numbers come from a simulation of the vanilla physics, not from your game).
 *  - Build it on open ground, away from your village: the islands cast a shadow, and monsters can spawn in the dark under them.
 */
(function () {
  "use strict";

  var VERSION = "v4";
  var S = String.fromCharCode(167);
  var MAX_CMD = 100;
  var RISE = 32;                                           /* the grass of the main island is this many blocks above the floor of the ground gate */
  var MAIN_R = 6;                                          /* the main island is (2 x 6 + 1) blocks wide */
  var GATE_TICKS = 20, COOLDOWN_TICKS = 100, CATCH_PAUSE_TICKS = 30, FALL_DROP = 7;
  var WAIT_HEAVY_MS = 2000, WAIT_MEDIUM_MS = 700, WAIT_LIGHT_MS = 330;      /* real time to wait after a command that touches >= 100 / >= 30 / fewer blocks */
  var EMA_SLOW_MS = 90, STALL_MS = 400, CALM_MS = 3000;    /* slow above 90 ms between updates on average (the waits then get 3 or 6 times longer); a gap over 400 ms is a stall: wait 3 s */
  var MAX_HOLD_MS = 8000;                                  /* a command is never held back for more than this beyond its normal time, however much the game hitches */
  var NEAR_MIN = 10;                                       /* you may wander this far from the middle of the gate while the first part builds */
  var HUD_DONE_MS = 10000;
  var INIT_R = 16;                                         /* course islands whose centre is this close to the gate belong to the first build */
  var LOAD_R = 22, PAUSE_R = 26;                           /* the course is built ahead only within LOAD_R of you; a build pauses when you are farther than PAUSE_R from what it builds (the land within 32 blocks of you is loaded) */
  var AHEAD = 6;                                           /* islands built ahead of the one you stand on, at most */
  var CP_EVERY = 8, LEN_DEFAULT = 40, LEN_MIN = 8, LEN_MAX = 200, ZMAX = 30, Y_LO = -3, Y_HI = 10;
  var GATES_KEY = "realm.gates2", FLAG_KEY = "realm.feedbackOff";

  /* ---------------------------------------------------------------- pure part: physics, the course, the commands (exported for tests) ---------- */
  function scaleFor(chunks) {
    var rd = typeof chunks === "number" && chunks >= 2 ? Math.min(Math.floor(chunks), 12) : 2;
    return { rd: rd, safe: rd * 16 - 14 };
  }
  function fill(x1, y1, z1, x2, y2, z2, block, extra) {
    return "/fill " + Math.min(x1, x2) + " " + Math.min(y1, y2) + " " + Math.min(z1, z2) + " " + Math.max(x1, x2) + " " + Math.max(y1, y2) + " " + Math.max(z1, z2) + " " + block + (extra ? " " + extra : "");
  }
  function setb(x, y, z, block) { return "/setblock " + x + " " + y + " " + z + " " + block; }

  /** The Minecraft 1.8 sprint-jump along one axis. Returns where the player's CENTRE is, in blocks from the takeoff edge, at the start of the tick in which the feet come down
   *  through a surface dy blocks above (negative: below) the one they jumped from. Minecraft resolves the vertical move first, using the position BEFORE that tick's horizontal
   *  move, so that is the position that decides whether the player lands. mode "run" = at full sprint speed already, "stand" = starting from rest. 0 = cannot reach that height.
   *  Numbers from the game's code: jump 0.42, gravity 0.08 with drag 0.98, ground acceleration 0.13 (sprinting) and drag 0.546, sprint-jump boost 0.2, air acceleration 0.026, air drag 0.91. */
  function jumpReach(dy, mode) {
    var x = 0, y = 0, vx = mode === "run" ? 0.13 * 0.546 / (1 - 0.546) : 0, vy = 0.42, t, yn;
    vx += 0.2 + 0.13; x += vx; y += vy; vx *= 0.546; vy = (vy - 0.08) * 0.98;      /* tick 0: the jump itself, still on the ground */
    for (t = 1; t < 80; t++) {
      vx += 0.026; yn = y + vy;
      if (vy < 0 && y >= dy && yn <= dy) return x;
      x += vx; y = yn; vx *= 0.91; vy = (vy - 0.08) * 0.98;
    }
    return 0;
  }
  /** The largest gap (empty blocks between two islands) a player can cross comfortably: the box of the player is 0.3 either side of the centre, and only 85% of the reach is counted on. */
  function maxGap(dy, run) {
    var t = jumpReach(dy, run ? "run" : "stand"), g = 0;
    while (g < 4 && 0.85 * t >= (g + 1) - 0.3) g++;
    return g;
  }
  var GAPS = {};
  [-1, 0, 1].forEach(function (dy) { [0, 1].forEach(function (run) { GAPS[dy + "," + run] = Math.min(3, maxGap(dy, run)); }); });
  function gapLimit(dy, run) { var v = GAPS[Math.max(-1, Math.min(1, dy)) + "," + (run ? 1 : 0)]; return dy > 1 ? 0 : v; }

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function seedOf(x, y, z) { return (Math.imul(x | 0, 73856093) ^ Math.imul(z | 0, 19349663) ^ Math.imul(y | 0, 83492791)) >>> 0 || 1; }

  var ZONES = [["grass", "dirt"], ["sandstone", "sandstone"], ["stonebrick", "stone"], ["red_sandstone", "red_sandstone"], ["hardened_clay", "hardened_clay"], ["prismarine", "prismarine"]];
  function dimsFor(kind, hard, rnd) {
    if (kind === "cp") return { w: 5, d: 5 };
    if (kind === "finish") return { w: 7, d: 7 };
    var u = rnd(), one = 0.04 + 0.16 * hard, two = one + 0.2 + 0.2 * hard, obl = two + 0.2;
    if (u < one) return { w: 1, d: 1 };
    if (u < two) return { w: 2, d: 2 };
    if (u < obl) return rnd() < 0.5 ? { w: 2, d: 3 } : { w: 3, d: 2 };
    return { w: 3, d: 3 };
  }
  /** The rectangle of the next island: gap G beyond island A in direction h (0 east, 1 north = -z, 2 south = +z), w x d blocks, shifted sideways by s but ALWAYS overlapping A sideways. */
  function placeRect(A, h, G, w, d, s) {
    var B = {}, mid, lo, hi;
    if (h === 0) {
      B.x0 = A.x1 + G + 1; B.x1 = B.x0 + w - 1;
      mid = Math.floor((A.z0 + A.z1) / 2) - Math.floor((d - 1) / 2) + s; lo = A.z0 - (d - 1); hi = A.z1;
      B.z0 = Math.max(lo, Math.min(hi, mid)); B.z1 = B.z0 + d - 1;
    } else {
      if (h === 1) { B.z1 = A.z0 - G - 1; B.z0 = B.z1 - d + 1; } else { B.z0 = A.z1 + G + 1; B.z1 = B.z0 + d - 1; }
      mid = Math.floor((A.x0 + A.x1) / 2) - Math.floor((w - 1) / 2) + s; lo = A.x0 - (w - 1); hi = A.x1;
      B.x0 = Math.max(lo, Math.min(hi, mid)); B.x1 = B.x0 + w - 1;
    }
    return B;
  }
  function okRect(C, A, all, margin, cz) {
    if (C.z0 < cz - ZMAX || C.z1 > cz + ZMAX) return false;
    for (var j = 0; j < all.length; j++) {
      var R = all[j];
      if (R === A) continue;
      if (C.x0 <= R.x1 + margin && C.x1 >= R.x0 - margin && C.z0 <= R.z1 + margin && C.z1 >= R.z0 - margin) return false;
    }
    return true;
  }
  /** The parkour course above a gate whose main island is centred on (cx, cz) with its grass at height ry: len islands, the same every time for the same seed.
   *  Island: { i, kind: "pad"|"cp"|"finish", x0, x1, z0, z1 (block coordinates, inclusive), y (the top blocks), zone, gap, heading }. Index 0 is the main island and is not in the list. */
  function courseOf(cx, cz, ry, seed, len) {
    var rnd = mulberry32(seed), out = [], main = { x0: cx - MAIN_R, x1: cx + MAIN_R, z0: cz - MAIN_R, z1: cz + MAIN_R, y: ry, kind: "main", i: 0 };
    var all = [main], A = main, heading = 0, run = 0, seg = 3 + Math.floor(rnd() * 3), i, kind, hard, B, tries, h, margin, u, dy, y, real, dm, along, land, gmax, G, s, C, fallback;
    for (i = 1; i <= len; i++) {
      kind = i === len ? "finish" : i % CP_EVERY === 0 ? "cp" : "pad"; hard = Math.min(1, i / 40); B = null; tries = 0; fallback = false; G = 1; h = 0;
      while (!B && tries < 60) {
        tries++; h = tries > 40 ? 0 : heading; margin = tries > 30 ? 1 : 2;
        u = rnd(); dy = u < 0.55 ? 0 : u < 0.8 ? 1 : -1;
        y = Math.max(ry + Y_LO, Math.min(ry + Y_HI, A.y + dy)); real = y - A.y;
        dm = dimsFor(kind, hard, rnd); along = h === 0 ? A.x1 - A.x0 + 1 : A.z1 - A.z0 + 1; land = h === 0 ? dm.w : dm.d;
        gmax = gapLimit(real, along >= 3);
        if ((land < 2 || i <= 3) && gmax > 2) gmax = 2;                                           /* a 1-wide landing, and the first three jumps, are never longer than 2 */
        if (gmax < 1) continue;
        u = rnd(); G = Math.max(1, Math.min(gmax, u < 0.3 - 0.15 * hard ? 1 : u < 0.92 - 0.17 * hard ? 2 : 3));
        s = Math.floor(rnd() * 3) - 1;
        C = placeRect(A, h, G, dm.w, dm.d, s); C.y = y;
        if (okRect(C, A, all, margin, cz)) B = C;
      }
      if (!B) { dm = kind === "cp" ? { w: 5, d: 5 } : kind === "finish" ? { w: 7, d: 7 } : { w: 3, d: 3 }; B = placeRect(A, 0, 1, dm.w, dm.d, 0); B.y = A.y; G = 1; h = 0; fallback = true; }   /* the emergency placement: a gap of 1, the same height, the right size */
      B.i = i; B.kind = kind; B.zone = Math.floor((i - 1) / 8) % ZONES.length; B.gap = G; B.heading = h; if (fallback) B.fallback = true;
      out.push(B); all.push(B); A = B;
      run++;                                                                                     /* turn after a few islands: east -> north or south -> east */
      if (run >= seg) {
        run = 0;
        if (heading === 0) { var zc = (B.z0 + B.z1) / 2; heading = zc > cz + 8 ? 1 : zc < cz - 8 ? 2 : (rnd() < 0.5 ? 1 : 2); seg = 2 + Math.floor(rnd() * 3); }
        else { heading = 0; seg = 3 + Math.floor(rnd() * 3); }
      }
    }
    return out;
  }
  function centreOf(k) { return { x: (k.x0 + k.x1 + 1) / 2, z: (k.z0 + k.z1 + 1) / 2 }; }
  function courseBounds(cx, cz, isl) {
    var b = { x0: cx - MAIN_R, x1: cx + MAIN_R, z0: cz - MAIN_R, z1: cz + MAIN_R };
    isl.forEach(function (k) { b.x0 = Math.min(b.x0, k.x0); b.x1 = Math.max(b.x1, k.x1); b.z0 = Math.min(b.z0, k.z0); b.z1 = Math.max(b.z1, k.z1); });
    return b;
  }
  /** The commands of one course island: the top, a layer of stone under it, and a glowstone below (light keeps monsters from spawning on it). */
  function courseIslandCommands(k) {
    var c = [], y = k.y, w = k.x1 - k.x0 + 1, d = k.z1 - k.z0 + 1, mx = Math.floor((k.x0 + k.x1) / 2), mz = Math.floor((k.z0 + k.z1) / 2), zone = ZONES[k.zone % ZONES.length];
    var top = k.kind === "cp" ? "stonebrick" : k.kind === "finish" ? "quartz_block" : zone[0], under = k.kind === "pad" ? zone[1] : "stone";
    c.push(fill(k.x0, y, k.z0, k.x1, y, k.z1, top));
    if (w >= 3 && d >= 3) c.push(fill(k.x0 + 1, y - 1, k.z0 + 1, k.x1 - 1, y - 1, k.z1 - 1, under)); else c.push(setb(mx, y - 1, mz, under));
    c.push(setb(mx, y - 2, mz, "glowstone"));
    if (k.kind === "cp") c.push(setb(mx, y, mz, "gold_block"));
    if (k.kind === "finish") {
      c.push(setb(mx, y, mz, "emerald_block"));
      [[k.x0, k.z0], [k.x1, k.z0], [k.x0, k.z1], [k.x1, k.z1]].forEach(function (q) { c.push(setb(q[0], y, q[1], "sea_lantern")); });
      c.push(setb(mx + 2, y + 1, mz, "chest 3"));
      c.push("/replaceitem block " + (mx + 2) + " " + (y + 1) + " " + mz + " slot.container.0 diamond 16");
      c.push("/replaceitem block " + (mx + 2) + " " + (y + 1) + " " + mz + " slot.container.1 emerald 16");
      c.push("/replaceitem block " + (mx + 2) + " " + (y + 1) + " " + mz + " slot.container.2 golden_apple 8");
    }
    return c;
  }

  /** The main island: a grass square, a dirt square under it (corners cut), then a stepped pyramid of stone. Every layer is ONE /fill and the top is placed first. */
  function islandCommands(cx, cy, cz, r) {
    var c = [], k, rk, depth = Math.max(1, Math.min(5, r - 1));
    c.push(fill(cx - r, cy, cz - r, cx + r, cy, cz + r, "grass"));
    c.push(fill(cx - r, cy - 1, cz - r, cx + r, cy - 1, cz + r, "dirt"));
    [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (d) { c.push(fill(cx + d[0] * r, cy - 1, cz + d[1] * r, cx + d[0] * r, cy, cz + d[1] * r, "air")); });
    for (k = 1; k <= depth; k++) { rk = Math.max(1, r - k); c.push(fill(cx - rk, cy - 1 - k, cz - rk, cx + rk, cy - 1 - k, cz + rk, k % 2 ? "stone" : "cobblestone")); }
    return c;
  }
  function treeCommands(x, y, z) {
    return [fill(x, y + 1, z, x, y + 4, z, "log"), fill(x - 2, y + 3, z - 2, x + 2, y + 4, z + 2, "leaves", "4 keep"), fill(x - 1, y + 5, z - 1, x + 1, y + 5, z + 1, "leaves", "4 keep")];
  }
  /** A gate: two quartz pillars, a lintel, glowstone on top, a stone-brick floor with sea lanterns. The OPENING is the 3 x 3 gap at x = gx, z = gz-1..gz+1, y = gy..gy+2. */
  function gateCommands(gx, gy, gz) {
    return [fill(gx - 1, gy, gz - 2, gx + 1, gy + 5, gz + 2, "air"),
      fill(gx - 2, gy - 1, gz - 3, gx + 2, gy - 1, gz + 3, "stonebrick"),
      fill(gx, gy, gz - 2, gx, gy + 2, gz - 2, "quartz_block", "2"), fill(gx, gy, gz + 2, gx, gy + 2, gz + 2, "quartz_block", "2"),
      fill(gx, gy + 3, gz - 2, gx, gy + 3, gz + 2, "quartz_block", "1"),
      setb(gx, gy + 4, gz - 2, "glowstone"), setb(gx, gy + 4, gz, "glowstone"), setb(gx, gy + 4, gz + 2, "glowstone"),
      setb(gx - 2, gy - 1, gz - 3, "sea_lantern"), setb(gx + 2, gy - 1, gz - 3, "sea_lantern"), setb(gx - 2, gy - 1, gz + 3, "sea_lantern"), setb(gx + 2, gy - 1, gz + 3, "sea_lantern")];
  }
  function realmReturnGate(cx, cz, ry) { return { x: cx - 4, y: ry + 1, z: cz }; }
  function arrivalPoint(cx, cz, ry) { return { x: cx + 1, y: ry + 2, z: cz }; }
  /** A teleport to the middle of a block position (x, z are block numbers; the centre of block -201 is -200.5, so this must be arithmetic, not "text + .5"). */
  function tpCommand(pt) { return "/tp @p " + (pt.x + 0.5) + " " + pt.y + " " + (pt.z + 0.5); }
  function homePoint(g) { return { x: g.x + 2, y: g.y, z: g.z }; }
  /** Where a fall puts you back: the checkpoint island (its middle block, one block above the surface so that you drop onto it) or, before the first checkpoint, the main island. */
  function checkpointPoint(g, isl) {
    if (!g.cp || !isl[g.cp - 1]) return { x: g.x + 1, y: g.ry + 2, z: g.z, top: g.ry };
    var k = isl[g.cp - 1];
    return { x: Math.floor((k.x0 + k.x1) / 2), y: k.y + 2, z: Math.floor((k.z0 + k.z1) / 2), top: k.y };
  }

  /** The main island and what stands on it (the first 35 commands of a build, with the ground gate, are all the gate needs to work). */
  function realmCommands(cx, cz, ry) {
    var c = [], y = ry, add = function (l) { l.forEach(function (x) { c.push(x); }); }, tz = MAIN_R - 2;
    add(islandCommands(cx, y, cz, MAIN_R));
    var rg = realmReturnGate(cx, cz, ry); add(gateCommands(rg.x, rg.y, rg.z));
    add(treeCommands(cx + 2, y, cz - tz)); add(treeCommands(cx + 2, y, cz + tz));
    [[5, -5], [5, 5]].forEach(function (d) { c.push(fill(cx + d[0], y + 1, cz + d[1], cx + d[0], y + 3, cz + d[1], "fence")); c.push(setb(cx + d[0], y + 4, cz + d[1], "glowstone")); });
    c.push(setb(cx - 1, y + 1, cz - 3, "chest 3"));
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.0 diamond 5");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.1 golden_apple 3");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.2 emerald 8");
    c.push("/replaceitem block " + (cx - 1) + " " + (y + 1) + " " + (cz - 3) + " slot.container.3 ender_pearl 4");
    ["Sheep", "Sheep", "Chicken"].forEach(function (n, k) { c.push("/summon " + n + " " + (cx + 3 + k + 0.5) + " " + (y + 1) + " " + (cz - 2 - k + 0.5) + " {PersistenceRequired:1b}"); });
    return c;
  }
  function cmdBox(cmd) {
    var t = cmd.split(" "), n = function (i) { return Number(t[i]); }, b;
    if (t[0] === "/fill") b = { x0: n(1), y0: n(2), z0: n(3), x1: n(4), y1: n(5), z1: n(6) };
    else if (t[0] === "/setblock") b = { x0: n(1), y0: n(2), z0: n(3), x1: n(1), y1: n(2), z1: n(3) };
    else if (t[0] === "/replaceitem" && t[1] === "block") b = { x0: n(2), y0: n(3), z0: n(4), x1: n(2), y1: n(3), z1: n(4) };
    else if (t[0] === "/summon") b = { x0: n(2), y0: n(3), z0: n(4), x1: n(2), y1: n(3), z1: n(4) };
    else return null;
    return b;
  }
  /** Everything for one /realm build at the player's block (px, py, pz): the ground gate, the main island with the return gate, and the course islands close enough to belong to the first build. */
  function buildPlan(px, py, pz, chunks, len, seed) {
    var sc = scaleFor(chunks), ry = py + RISE, ground = gateCommands(px, py, pz), cmds = ground.concat(realmCommands(px, pz, ry)), rg = realmReturnGate(px, pz, ry);
    var ready = ground.length + islandCommands(px, ry, pz, MAIN_R).length + gateCommands(rg.x, rg.y, rg.z).length, n = 0, isl = len > 0 ? courseOf(px, pz, ry, seed, len) : [], ext = 0;
    while (n < isl.length) {
      var c = centreOf(isl[n]);
      if (Math.max(Math.abs(c.x - (px + 0.5)), Math.abs(c.z - (pz + 0.5))) > INIT_R) break;
      courseIslandCommands(isl[n]).forEach(function (x) { cmds.push(x); }); n++;
    }
    cmds.forEach(function (x) { var b = cmdBox(x); if (b) ext = Math.max(ext, Math.abs(b.x0 - px), Math.abs(b.x1 - px), Math.abs(b.z0 - pz), Math.abs(b.z1 - pz)); });
    return { gate: { x: px, y: py, z: pz }, ry: ry, scale: sc, commands: cmds, readyCount: ready, courseN: n, len: len, seed: seed, extent: ext };
  }
  function batch(cmds) { return ["/gamerule sendCommandFeedback false"].concat(cmds, ["/gamerule sendCommandFeedback true"]); }
  function checkCommands(list) {
    list.forEach(function (c) {
      if (c.length > MAX_CMD) throw new Error("command too long (" + c.length + "): " + c);
      if (c.indexOf(S) >= 0) throw new Error("section sign in a command: " + c);
    });
    return list;
  }
  function blocksOf(cmd) {
    if (cmd.indexOf("/fill ") !== 0) return 1;
    var b = cmdBox(cmd);
    return b ? (Math.abs(b.x1 - b.x0) + 1) * (Math.abs(b.y1 - b.y0) + 1) * (Math.abs(b.z1 - b.z0) + 1) : 1;
  }
  /** How long (ms of real time) to wait after sending a command before the next one: the big fills are what makes the game stall, so they get the longest pause. */
  function waitFor(cmd) { var n = blocksOf(cmd); return n >= 100 ? WAIT_HEAVY_MS : n >= 30 ? WAIT_MEDIUM_MS : WAIT_LIGHT_MS; }
  /** Is a position inside the opening of a gate (gx, gy, gz)? The opening is x = gx, z = gz-1..gz+1 (three blocks), feet from gy to gy+2. */
  function inOpening(g, px, py, pz) { return Math.abs(px - (g.x + 0.5)) <= 0.85 && pz >= g.z - 1 && pz < g.z + 2 && py >= g.y - 0.3 && py < g.y + 2.6; }
  function parseLen(arg) {
    if (arg === undefined || arg === "") return LEN_DEFAULT;
    if (String(arg).toLowerCase() === "big") return 80;
    var n = parseInt(arg, 10);
    return isFinite(n) ? Math.max(LEN_MIN, Math.min(LEN_MAX, n)) : LEN_DEFAULT;
  }

  var api = { scaleFor: scaleFor, jumpReach: jumpReach, maxGap: maxGap, gapLimit: gapLimit, mulberry32: mulberry32, seedOf: seedOf, courseOf: courseOf, centreOf: centreOf, courseBounds: courseBounds,
    courseIslandCommands: courseIslandCommands, islandCommands: islandCommands, treeCommands: treeCommands, gateCommands: gateCommands, realmCommands: realmCommands, buildPlan: buildPlan,
    batch: batch, checkCommands: checkCommands, cmdBox: cmdBox, blocksOf: blocksOf, waitFor: waitFor, inOpening: inOpening, realmReturnGate: realmReturnGate, arrivalPoint: arrivalPoint,
    homePoint: homePoint, checkpointPoint: checkpointPoint, tpCommand: tpCommand, parseLen: parseLen, RISE: RISE, MAIN_R: MAIN_R, CP_EVERY: CP_EVERY, ZMAX: ZMAX, Y_LO: Y_LO, Y_HI: Y_HI, INIT_R: INIT_R,
    LOAD_R: LOAD_R, PAUSE_R: PAUSE_R, AHEAD: AHEAD, ZONES: ZONES, VERSION: VERSION };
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
    try { ModAPI.meta.title("Sky Realm"); ModAPI.meta.description("Floating sky islands with a parkour course, reached through a gate. Type /realm."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    /* ModAPI.player and ModAPI.world only exist after a mod asks for them */
    try { ModAPI.require("player"); } catch (e) { /* optional */ }
    try { ModAPI.require("world"); } catch (e) { /* optional */ }

    var st = { gates: [], queue: [], building: null, ticks: 0, wasIn: false, sent: 0, feedbackOff: false, inGate: 0, armed: false, cooldown: 0, inRealm: null, paused: false,
      inRealmTicks: 0, belowTicks: 0, lastHint: -1000, catchCd: 0, nextAt: 0, calmUntil: 0, ema: 50, lastMs: 0, stalls: 0, noteAt: 0, hudEl: null, hudText: "", hudUntil: 0,
      lastTop: 0, falls: 0, hudPlay: false };
    function store(k, v) { try { if (v === undefined) return typeof localStorage !== "undefined" ? localStorage.getItem(k) : null; if (typeof localStorage !== "undefined") { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } } catch (e) { /* no storage */ } return null; }
    function int(v, lo, hi, dflt) { return typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : dflt; }
    function loadGates() {
      try {
        var a = JSON.parse(store(GATES_KEY) || "[]"), out = [];
        if (Array.isArray(a)) a.forEach(function (g) {
          if (g && typeof g.x === "number" && typeof g.y === "number" && typeof g.z === "number" && isFinite(g.x + g.y + g.z) && out.length < 30) {
            var y = Math.floor(g.y), len = int(g.len, 0, LEN_MAX, 0);
            var best = int(g.best, 0, len, 0), cp = int(g.cp, 0, len, 0);
            if (cp % CP_EVERY !== 0 || cp >= len || cp > best) cp = 0;                  /* a checkpoint is every 8th island, never the last one, and one you have reached */
            out.push({ x: Math.floor(g.x), y: y, z: Math.floor(g.z), built: !!g.built, ready: !!g.built || !!g.ready, rd: typeof g.rd === "number" ? g.rd : 2,
              ry: typeof g.ry === "number" && isFinite(g.ry) ? Math.floor(g.ry) : y + RISE, len: len, seed: int(g.seed, 0, 4294967295, 0), n: int(g.n, 0, len, 0),
              cp: cp, best: best, fin: !!g.fin && len > 0 && best === len });
          }
        });
        return out;
      } catch (e) { return []; }
    }
    function saveGates() { store(GATES_KEY, JSON.stringify(st.gates)); }
    st.gates = loadGates();

    var courseCache = {}, courseKeys = 0;
    function courseFor(g) {
      if (!g.len) return [];
      var key = [g.x, g.z, g.ry, g.seed, g.len].join(",");
      if (!courseCache[key]) { if (courseKeys > 6) { courseCache = {}; courseKeys = 0; } courseCache[key] = courseOf(g.x, g.z, g.ry, g.seed, g.len); courseKeys++; }
      return courseCache[key];
    }
    function boundsOf(g) { return g.len ? courseBounds(g.x, g.z, courseFor(g)) : { x0: g.x - 20, x1: g.x + 20, z0: g.z - 20, z1: g.z + 20 }; }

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
          st.hudEl = null; st.hudText = ""; st.hudUntil = 0; st.hudPlay = false; return;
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
    function cpCount(g) { return Math.floor(g.len / CP_EVERY) - (g.len % CP_EVERY === 0 ? 1 : 0); }   /* the last island is the finish, not a checkpoint */

    function startBuild(arg) {
      var p = posf();
      if (!inWorld() || !p) { say(S + "cJoin a world first (I cannot read your position)."); return; }
      if (st.building || st.queue.length) { say(S + "cA realm is already being built. Wait until it is done (or type /realm stop)."); return; }
      var px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
      if (py > 120 || py < 5) { say(S + "cBuild the gate on the ground (you are at height " + py + "; it must be between 5 and 120, because the realm floats " + RISE + " blocks above it)."); return; }
      var near = nearestGate({ x: px, z: pz }, 12);
      if (near && near.built) { say(S + "cThere is already a Sky Gate " + Math.round(Math.hypot(px - near.x, pz - near.z)) + " blocks from here. Use /realm go." + (near.len ? "" : " It has no parkour yet: type /realm parkour to add one.")); return; }
      var len = near && near.len ? near.len : parseLen(arg), seed;
      if (near) { px = near.x; py = near.y; pz = near.z; }                        /* an unfinished one: finish it where it is */
      seed = near && near.seed ? near.seed : seedOf(px, py, pz);
      var plan = buildPlan(px, py, pz, renderChunks(), len, seed), list = plan.commands, cmds, ms = 0;
      if (near) list = list.filter(function (c) { return c.indexOf("/summon ") !== 0; });        /* the animals of the first attempt may already be there */
      try { cmds = checkCommands(batch(list)); } catch (e) { say(S + "cCould not prepare the build: " + e); return; }
      cmds.forEach(function (c) { ms += waitFor(c); });
      var gate = near || { x: px, y: py, z: pz, ready: false };
      gate.built = false; gate.rd = plan.scale.rd; gate.ry = plan.ry; gate.len = len; gate.seed = seed; gate.n = 0; gate.cp = 0; gate.best = 0; gate.fin = false;
      if (!near) st.gates.push(gate);
      saveGates();
      st.building = { gate: gate, kind: "init", total: cmds.length, done: 0, readyIdx: 1 + plan.readyCount, courseN: plan.courseN,
        pts: [{ x: px + 0.5, z: pz + 0.5 }], maxDist: Math.max(NEAR_MIN, plan.scale.safe - plan.extent) };
      cmds.forEach(function (c) { st.queue.push(c); });
      st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0;
      hud("Sky Realm: building 0/" + cmds.length, "#37474f", 0);
      say(S + "b" + (near ? "Finishing the " : "Building a ") + "Sky Gate and realm with a parkour of " + len + " islands (" + cmds.length + " commands for the first part, about " + Math.ceil(ms / 1000) + " seconds). " +
        S + "eStay in the middle of the gate until it says it is done. " + S + "7The game may stutter now and then (it re-lights the sky). The rest of the course is built while you jump along it. This needs cheats ON." +
        (renderChunks() === null ? " (I cannot read your render distance, so I count it as the smallest.)" : ""));
    }
    function goUp(g) {
      var a = arrivalPoint(g.x, g.z, g.ry);
      try {
        sendCmd(tpCommand(a)); st.inRealm = g; st.inRealmTicks = 0; st.belowTicks = 0; st.catchCd = 40; st.cooldown = COOLDOWN_TICKS; st.inGate = 0; st.lastTop = g.ry + 1;
        say(S + "bWelcome to the Sky Realm. The gate back is on the west side of the big island.");
        if (g.len) say(S + "6Parkour: " + S + "7jump from island to island along the east edge (sprint = Ctrl + W, jump = Space). New islands appear ahead of you. Every " + CP_EVERY + "th island is a checkpoint (gold block); if you fall you are put back at the last one. /realm cp takes you there.");
      } catch (e) { say(S + "cCould not teleport: " + e); }
    }
    function goDown(g) {
      var h = homePoint(g);
      try { sendCmd(tpCommand(h)); st.inRealm = null; st.inRealmTicks = 0; st.belowTicks = 0; st.cooldown = COOLDOWN_TICKS; st.inGate = 0; say(S + "7Back on the ground."); }
      catch (e) { say(S + "cCould not teleport: " + e); }
    }
    function goCheckpoint(g, why) {
      var t = checkpointPoint(g, courseFor(g));
      try { sendCmd(tpCommand(t)); st.inRealm = g; st.inRealmTicks = 0; st.belowTicks = 0; st.catchCd = 40; st.lastTop = t.top + 1; return t; }
      catch (e) { say(S + "cCould not teleport: " + e); return null; }
    }
    function statusLines() {
      var p = posf(), slow = st.ema > EMA_SLOW_MS;
      return [S + "6Sky Realm " + VERSION + S + "7: " + st.gates.length + " gate(s) known" + (st.building ? ", BUILDING: " + st.queue.length + " commands left" + (st.paused ? " (paused: stay near what is being built)" : "") : "") +
        (st.inRealm ? ", you are in the realm" : "") + ", sent " + st.sent + " commands",
        S + "7render distance: " + (renderChunks() === null ? "unknown (counted as 2 chunks)" : renderChunks() + " chunks") + ". Game speed: " + (slow ? S + "cslow" + S + "7" : "fine") + " (" + Math.round(st.ema) + " ms per update, " + st.stalls + " stall(s) seen)"]
        .concat(st.gates.map(function (g, i) {
          return S + "7  gate " + (i + 1) + ": x " + g.x + ", y " + g.y + ", z " + g.z + (g.built ? "" : g.ready ? " (works, but is not finished: stand next to it and type /realm build)" : " (NOT finished: stand next to it and type /realm build)") +
            (g.len ? "; parkour: island " + g.best + "/" + g.len + ", built to " + g.n + ", checkpoint " + (g.cp ? Math.floor(g.cp / CP_EVERY) + "/" + cpCount(g) : "none yet") + (g.fin ? ", FINISHED" : "") : "; no parkour (/realm parkour adds one)") +
            (p ? ", " + Math.round(Math.hypot(p.x - g.x, p.z - g.z)) + " blocks away" : "");
        }));
    }
    function handle(args) {
      var sub = String(args[0] || "").toLowerCase(), p = posf();
      if (!sub || sub === "help") { say(S + "bSky Realm: /realm build [islands] (a gate and a parkour where you stand), /realm go, /realm cp (your checkpoint), /realm home, /realm stop, /realm parkour [islands], /realm list, /realm forget, /realm status"); statusLines().forEach(say); return; }
      if (sub === "status" || sub === "list") { statusLines().forEach(say); return; }
      if (sub === "build") { startBuild(args[1]); return; }
      if (sub === "parkour") {
        if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
        var pg = nearestGate(p, 400);
        if (!pg || !pg.built) { say(S + "cNo finished Sky Gate near you."); return; }
        if (pg.len) { say(S + "cThat gate already has a parkour (island " + pg.best + "/" + pg.len + ")."); return; }
        pg.len = parseLen(args[1]); pg.seed = seedOf(pg.x, pg.y, pg.z); pg.n = 0; pg.cp = 0; pg.best = 0; pg.fin = false; saveGates();
        say(S + "aA parkour of " + pg.len + " islands was added to that gate. Go up with /realm go: the islands appear ahead of you as you jump east from the big island.");
        return;
      }
      if (sub === "stop") {
        if (!st.building && !st.queue.length) { say(S + "7Nothing is being built."); return; }
        st.queue = []; st.building = null; st.paused = false; hud(null);
        try { sendCmd("/gamerule sendCommandFeedback true"); endFeedback(); } catch (e) { /* ignore */ }
        say(S + "eStopped. A gate that was not finished is saved as unfinished: stand next to it and type /realm build to finish it.");
        return;
      }
      if (sub === "go" || sub === "home" || sub === "cp") {
        if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
        if (sub === "go") { var g = nearestGate(p, 400); if (!g || !g.ready) { say(S + "cNo working Sky Gate near you. Build one with /realm build."); return; } goUp(g); }
        else if (sub === "cp") {
          var c = st.inRealm || nearestGate(p, 400);
          if (!c || !c.ready) { say(S + "cNo working Sky Gate near you."); return; }
          var t = goCheckpoint(c);
          if (t) say(c.cp ? S + "bBack at checkpoint " + Math.floor(c.cp / CP_EVERY) + " (island " + c.cp + ")." : S + "bBack on the big island (no checkpoint yet).");
        } else { var h = st.inRealm || nearestGate(p, 400); if (!h || !h.ready) { say(S + "cI don't know a gate near you."); return; } goDown(h); }
        return;
      }
      if (sub === "forget") {
        var f = p ? nearestGate(p, 60) : null;
        if (!f) { say(S + "cNo gate within 60 blocks."); return; }
        if (st.building && st.building.gate === f) { st.queue = []; st.building = null; st.paused = false; hud(null); }
        if (st.inRealm === f) st.inRealm = null;
        st.gates.splice(st.gates.indexOf(f), 1); saveGates(); say(S + "7Forgot that gate (the blocks stay in the world).");
        return;
      }
      if (sub === "feedback") {
        try { sendCmd("/gamerule sendCommandFeedback true"); endFeedback(); say(S + "aCommand feedback is back on."); } catch (e) { say(S + "cCould not send: " + e); }
        return;
      }
      say(S + "7Unknown: /realm " + sub + ". Try /realm help");
    }

    /** Where are you on the course? Records the furthest island you stood on, the last checkpoint, and the finish. */
    function trackProgress(g, p) {
      var isl = courseFor(g), lo = Math.max(0, g.best - 2), hi = Math.min(g.n, g.best + 8), i, k;
      for (i = lo; i <= hi; i++) {
        k = i === 0 ? { x0: g.x - MAIN_R, x1: g.x + MAIN_R, z0: g.z - MAIN_R, z1: g.z + MAIN_R, y: g.ry, kind: "main" } : isl[i - 1];
        if (!k) continue;
        if (p.x >= k.x0 - 0.3 && p.x <= k.x1 + 1.3 && p.z >= k.z0 - 0.3 && p.z <= k.z1 + 1.3 && Math.abs(p.y - (k.y + 1)) <= 0.3) {
          st.lastTop = k.y + 1;
          if (i > g.best) {
            g.best = i;
            if (k.kind === "cp" && i > g.cp) { g.cp = i; say(S + "aCheckpoint " + Math.floor(i / CP_EVERY) + " reached! (island " + i + "/" + g.len + ") If you fall you are put back here."); }
            if (k.kind === "finish" && !g.fin) { g.fin = true; say(S + "6" + S + "lPARKOUR COMPLETE! " + S + "r" + S + "7You jumped all " + g.len + " islands (" + st.falls + " fall" + (st.falls === 1 ? "" : "s") + " this session). The chest next to the emerald block is yours."); }
            saveGates();
          }
          return;
        }
      }
    }
    /** Build the next islands of the course ahead of you, but only those within LOAD_R of you (the land there is loaded) and at most AHEAD islands beyond the one you stand on. */
    function maybeExtend(g, p, now) {
      if (st.building || st.queue.length || !g.len || !g.built || g.n >= g.len || g.n - g.best >= AHEAD) return;
      var isl = courseFor(g), todo = [], i = g.n, rdn = renderChunks(), R = Math.min(LOAD_R, (rdn === null ? 2 : rdn) * 16 - 10), k, c, cmds = [];
      while (i < g.len && todo.length < 6) {
        k = isl[i]; c = centreOf(k);
        if (Math.max(Math.abs(c.x - p.x), Math.abs(c.z - p.z)) > R) break;
        todo.push(k); i++;
      }
      if (!todo.length) return;
      todo.forEach(function (q) { courseIslandCommands(q).forEach(function (x) { cmds.push(x); }); });
      try { cmds = checkCommands(batch(cmds)); } catch (e) { return; }
      st.building = { gate: g, kind: "ext", total: cmds.length, done: 0, readyIdx: 1e9, upTo: i, pts: todo.map(centreOf), maxDist: PAUSE_R };
      cmds.forEach(function (x) { st.queue.push(x); });
      st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0;
    }
    function playHud(g) {
      var txt = "Sky Parkour: island " + g.best + "/" + g.len + (g.cp ? "  checkpoint " + Math.floor(g.cp / CP_EVERY) + "/" + cpCount(g) : "  no checkpoint yet") + "  falls " + st.falls + (g.fin ? "  FINISHED" : "") +
        (st.building && st.building.kind === "ext" ? "  (building ahead)" : "");
      st.hudPlay = true; hud(txt, g.fin ? "#2e7d32" : "#37474f");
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
          st.lastMs = 0; st.ema = 50; st.calmUntil = 0; st.nextAt = 0; st.stalls = 0; st.falls = 0; hud(null);
          st.gates = loadGates();                                               /* an unfinished gate is kept: it can be finished with /realm build next to it */
          st.gates.forEach(function (g) { if (g.built && g.len) g.n = Math.max(0, g.n - 2); });      /* the last islands may not have been finished when the game stopped: they are built again (harmless if they were) */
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
        /* ---- building (the first part, or the next islands of the course): only while you are within reach of what it builds (the land around you is loaded); one command at a time,
                waiting after each according to its size (3 or 6 times longer while the game is slow), holding back for 3 seconds after a stall, but never for more than MAX_HOLD_MS ---- */
        if (st.building) {
          var b = st.building, g0 = b.gate, near = !!p && b.pts.every(function (q) { return Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z)) <= b.maxDist; });
          if (!near && !st.paused) { st.paused = true; if (b.kind === "init") say(S + "eThe build is paused: go back to the middle of the gate (the game only builds on land it has loaded)."); }
          if (near && st.paused) { st.paused = false; if (b.kind === "init") say(S + "aBuilding again."); }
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
                say(S + "aThe gate works now! Step out of it and back in, and hold still, to go up. " + S + "7The trees, the chest and the first islands are still being built: stay near the gate.");
              }
            } else if (slow || calm) {
              holding = true;
              if (now - st.noteAt > 20000) { st.noteAt = now; say(S + "7Waiting for the game to catch up (" + st.queue.length + " commands left)..."); }
            }
          }
          if (!st.queue.length) {
            st.building = null; st.paused = false; endFeedback();
            if (b.kind === "init") {
              g0.built = true; g0.ready = true; g0.n = b.courseN; saveGates(); st.armed = false;     /* you may still be standing in the gate: it arms when you step out */
              say(S + "aThe Sky Gate is ready! Step out of it, then walk back in and hold still for a second." + (g0.len ? " The parkour starts at the east edge of the big island." : ""));
              hud("Sky Realm ready! Step out of the gate, then walk back in and hold still.", "#2e7d32", now + HUD_DONE_MS);
            } else { g0.n = Math.max(g0.n, b.upTo); saveGates(); }
          } else if (b.kind === "init") {
            if (st.paused) hud("Sky Realm: PAUSED - go back to the middle of the gate (" + b.done + "/" + b.total + ")", "#b71c1c");
            else if (holding) hud("Sky Realm: waiting for the game to catch up (" + b.done + "/" + b.total + ")", "#e65100");
            else hud("Sky Realm: building " + b.done + "/" + b.total + (g0.ready ? " (the gate already works)" : ""), "#37474f");
          }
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
        /* ---- in the realm: progress along the course, building ahead, and catching a fall. "In the realm" = at least half a second at island height inside the realm's area (or sent up by a gate);
                it ends 2 seconds after leaving that height, so someone walking on the ground under the realm is never pulled back up. A fall = more than FALL_DROP blocks below the last island you stood on. ---- */
        var gR = null;
        st.gates.forEach(function (g) {
          if (gR || !g.ready) return;
          var bd = boundsOf(g);
          if (p.x >= bd.x0 - 40 && p.x <= bd.x1 + 41 && p.z >= bd.z0 - 40 && p.z <= bd.z1 + 41) gR = g;
        });
        if (gR) {
          var ry = gR.ry;
          if (p.y >= ry - 6 && p.y <= ry + 45) { st.inRealmTicks++; if (st.inRealmTicks >= 10 && st.inRealm !== gR) { st.inRealm = gR; st.lastTop = Math.floor(p.y + 0.01); st.belowTicks = 0; } } else st.inRealmTicks = 0;
          if (st.inRealm === gR) {
            if (gR.len && gR.built) trackProgress(gR, p);
            if (p.y < st.lastTop - FALL_DROP) {
              st.belowTicks++;
              if (st.belowTicks > 40) st.inRealm = null;
              else if (st.catchCd <= 0 && p.y > gR.y + 2) {
                /* its own short pause (1.5 s): on a slow game the teleport takes a few ticks to arrive and must not be sent again every tick meanwhile; short because this is the
                   safety net: someone who falls again right away must be caught again (the fall from here is deadly) */
                st.catchCd = CATCH_PAUSE_TICKS; st.falls++;
                var tgt = checkpointPoint(gR, courseFor(gR));
                try {
                  sendCmd(tpCommand(tgt)); sendCmd("/effect @p 11 10 4 true"); st.lastTop = tgt.top + 1;
                  say(S + "eYou fell! " + (gR.cp ? "Back at checkpoint " + Math.floor(gR.cp / CP_EVERY) + " (island " + gR.cp + ")." : "Back on the big island."));
                } catch (e) { /* ignore */ }
              }
            } else st.belowTicks = 0;
            if (st.inRealm === gR && st.ticks % 10 === 0) maybeExtend(gR, p, now);
            if (st.inRealm === gR && gR.len && gR.built && (!st.building || st.building.kind === "ext")) playHud(gR);
          } else if (st.hudPlay) hud(null);
        } else { st.inRealmTicks = 0; st.belowTicks = 0; st.inRealm = null; if (st.hudPlay) hud(null); }
      } catch (e) { /* never break the game loop */ }
    });

    banner("Sky Realm " + VERSION + " loaded. Stand on open ground and type /realm build", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Realm] failed to start", err);
    banner("Sky Realm failed to start: " + err, false);
  }
})();
