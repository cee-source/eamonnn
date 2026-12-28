/*
 * Sky Realm v12 - an EaglerForge (Injector build) mod. One file, no dependencies, no network, no eval.
 *
 * WHAT IT ADDS: a "realm" in the sky, reached through a gate, with a PARKOUR COURSE of floating islands.
 *   You build a Sky Gate where you stand; the mod builds a main island 32 blocks above it (trees, lamps, animals, a loot chest, a return gate). From its east edge a
 *   course of small islands leads away: you JUMP from one to the next (sprint = Ctrl + W, jump = Space). Every 8th island is a CHECKPOINT (a gold block), the last
 *   one is the FINISH (an emerald block and a chest). If you fall you are caught and put back at your last checkpoint.
 *   The course is built AS YOU GO: only the islands near you exist; the next ones appear ahead of you while you jump. That is why it can be long (up to 200 islands)
 *   without the game having to light up a huge floating structure in one go (v1 froze the game that way).
 *
 * THE REDSTEEL PORTAL (another way in, instead of the quartz gate): build a frame like a nether portal's, 4 wide and 5 tall (the 4 corners are free) out of Redsteel Blocks, and pour LAVA
 *   into the 2 x 3 hole. The lava turns blue (light-blue glass), the Sky Realm is built above the portal, and when it is ready you walk up to the blue and hold still for a second.
 *   ONLY Redsteel Blocks count: a Redsteel Block (redsteel.js, /forge block) is a block of SMOOTH RED SANDSTONE (block id 179), because a mod cannot keep a block's name once it is placed, so
 *   the only way to tell a Redsteel Block in the world from an ordinary block is that it is a block nothing else makes. (v5 used the Block of Redstone for it, and plain redstone worked too.)
 *   It needs to READ blocks to see the frame and the lava (this works in the real game: it lit a frame in testing; /realm portal says what it sees).
 *   SAFE MODE (on by default, /realm safe off): up in the realm you get Resistance V and Saturation, so a fall, a monster or hunger cannot hurt you.
 *
 * THE KITTEN ROOM (v7): at the end of the parkour, next to the finish island, there is a ROOM OF BEDROCK (11 long, 9 wide, 4 high inside; a 3-wide doorway in line with the finish island's
 *   middle; sea lanterns in the ceiling so nothing spawns in it; built as six faces, in pieces) with a chest of raw fish and a KITTEN (a wild baby ocelot that stays a kitten for a very long time). It is built when you
 *   come within 14 blocks of the finish island (never from farther: its far corner would be on land the game has not loaded). Tame the kitten like in vanilla (hold raw fish, stand still,
 *   right-click it with the fish; one try in three works). Once it is tamed, EVERY piece of fish you feed it gives you an AITHERIGHT SHARD (nether quartz named "Aitheright Shard", painted
 *   red and blue: the paint swaps between the two colours about twice a second, because a mod can only paint one colour at a time). A fed fish is noticed by hooking the game's "right-click a
 *   cat" method (UNVERIFIED in the real game; /realm kitten says whether the hook was found). v8 adds two more ways, for when the hook is missing or never fires: a CLICK WATCHER (your
 *   right-click while the crosshair is on the kitten and fish are in your hand; it works in creative too) and, in survival, a drop in the fish you carry next to the tamed kitten. "Tamed" is read
 *   three ways (isTamed, the owner, the data flag). /realm kitten lists your last clicks and why each one counted or not; /realm kitten debug on prints that as it happens; /realm report opens a
 *   panel to copy; /realm kitten tame tames the kitten at once (stand next to it).
 *
 * COMMANDS (typed in chat, never sent to the server):
 *   /realm room          build the kitten room now (you must be within 20 blocks of the finish island)
 *   /realm kitten [summon|tame|debug on|off]  where the kitten is, whether it is tamed, your last clicks and why they counted or not, how many shards you got; summon puts a new kitten in the room;
 *                        tame tames the kitten at once (next to it); debug prints every click as it is judged
 *   /realm lag           the LAG METER: how much of each game tick this mod's own code uses (and which part), how long the game itself takes between ticks, the worst stalls and what
 *                        this mod had just done (a command, or nothing); /realm lag reset starts it over. It says whether this mod is the slow thing or not.
 *   /realm off | on      switches the whole mod off (nothing is built, scanned, painted or counted; saved) and on again: the quick test of whether it is what lags
 *   GENTLE BUILDING (v11): every big /fill is sent in pieces of at most 60 blocks (60 = about the point where the game stops sending changes block by block and re-sends whole chunk
 *                        sections), and a light source (glowstone, sea lantern: each lights up a ball of 15 blocks all round) is paced like a big fill. The piece size LEARNS: when the game
 *                        freezes for more than 0.7 s right after a build command it is halved (down to 8), after 15 calm commands it grows by 10 (up to 120); it is saved. /realm size shows
 *                        or sets it (/realm size 20, /realm size auto, /realm size off = no splitting). While building, the top line shows the worst freeze so far.
 *   TWO COPIES: an old Mods entry that was not deleted loads an older Sky Realm next to this one, and then everything is done twice. Every mod's box now takes its own row at the top (so every
 *                        version can be read), and when another version's "Sky Realm vN loaded" box is on the page 2.5 s after the start, this copy switches itself off and says so.
 *   /realm report        opens a panel with everything the mod knows (click in it, Cmd+A, Cmd+C) to paste to Claude
 *   /realm shard [n]     gives you n Aitheright Shards (to see what they look like)
 *   /realm portal        look for a redsteel portal frame near you (and light it if lava is in it); says what is missing, or that blocks cannot be read
 *   /realm safe [on|off] you cannot be damaged in the realm (default on)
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
 *
 * MEASURED IN THE REAL GAME (a helper ran this file in the real EaglercraftX 1.8.8 build; eaglerforge-mod/realgame/REPORT.md): this mod's own code is about 0.1 % of the time a build takes (the game's own work
 *   on the blocks, mostly its emulation of Java long numbers, is the rest); one right-click calls EntityOcelot.interact TWICE (counted once since v12); keyBindUseItem.isKeyDown() and isTamed() answer 0 or 1,
 *   not true or false; a Java string (getCustomNameTag, getOwnerId) must go through ModAPI.util.unstr; the entity data command {OwnerUUID:...} did not show up as "tamed" in the game (so /realm kitten tame
 *   checks itself five seconds later and says so); the render distance is readable and is the setting that changes the game's load most (a tip when a build starts and a line in /realm lag).
 */
(function () {
  "use strict";

  var VERSION = "v12";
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
  var GATES_KEY = "realm.gates2", FLAG_KEY = "realm.feedbackOff", SAFE_KEY = "realm.safe";
  var ID_AIR = 0, ID_FLOWING_LAVA = 10, ID_LAVA = 11, ID_STAINED_GLASS = 95, ID_REDSTONE_BLOCK = 152, ID_REDSTEEL = 179;      /* the 1.8 block ids the portal looks at: 179 = red sandstone (a Redsteel Block), 152 = plain redstone (does NOT count) */
  var SAFE_EVERY_MS = 60000, SCAN_EVERY_MS = 500, ARM_MS = 8000;
  var OFF_KEY = "realm.off", CAP_KEY = "realm.cap", CAPFIX_KEY = "realm.capfix", CAP_START = 60, CAP_MIN = 8, CAP_MAX = 120, LEARN_STALL_MS = 700, LEARN_CALM_MS = 150, LEARN_CALM_N = 15, LIGHT_WEIGHT = 40, STALL_NOTE_MS = 250, SHARD_KEY = "realm.shards", KITTEN_SCAN_MS = 1000, SHARD_FLIP_MS = 600, SHARD_RED = 0xFFFF3C3C | 0, SHARD_BLUE = 0xFF4C7CFF | 0, CREATIVE_FEED_MS = 300;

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

  /* ---------------------------------------------------------------- the kitten room and the Aitheright Shard (pure) ---------- */
  var ROOM_L = 11, ROOM_W = 9, ROOM_TALL = 6;             /* the outside of the room: 11 long (away from the finish island), 9 wide, 6 tall (the floor, 4 blocks of room, the roof) */
  var ROOM_R = 14, ROOM_MANUAL_R = 16;                     /* it is built when you are this close to the finish island's centre (the far corner of the room is then at most ~30 blocks from you) */
  var KITTEN_NAME = "Aitheright Kitten", SHARD_NAME = "Aitheright Shard", KITTEN_AGE = -9999999;
  var CHEST_FACING = [4, 3, 2];                            /* the chest at the far wall looks back at the doorway: the room is east of the island (d 0): west = 4; north (d 1): south = 3; south (d 2): north = 2 */
  var LAMPS = [[2, -2], [2, 2], [5, -2], [5, 2], [8, -2], [8, 2]];
  /** The room goes next to the finish island F (7 x 7): d = 0 east (+x), 1 north (-z), 2 south (+z). u runs away from the island (u 0 is the wall with the doorway), v across (the middle
   *  of the island is v 0, the walls are at v -4 and 4), y from the island's top block (the floor) up. at(u, v, y) -> [x, y, z]. */
  function roomFrame(F, d) {
    var mx = Math.floor((F.x0 + F.x1) / 2), mz = Math.floor((F.z0 + F.z1) / 2), y0 = F.y, half = (ROOM_W - 1) / 2;
    var at = function (u, v, y) { return d === 0 ? [F.x1 + 1 + u, y, mz + v] : d === 1 ? [mx + v, y, F.z0 - 1 - u] : [mx + v, y, F.z1 + 1 + u]; };
    var a = at(0, -half, y0), b = at(ROOM_L - 1, half, y0 + ROOM_TALL - 1);
    return { d: d, at: at, y0: y0, y1: y0 + ROOM_TALL - 1, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), z0: Math.min(a[2], b[2]), z1: Math.max(a[2], b[2]) };
  }
  /** Does the room box (a block more all round) touch any island other than F, or the main island? (Heights are ignored: that is the careful way.) */
  function roomFits(R, F, isl, cx, cz) {
    var list = isl.filter(function (k) { return k !== F; }).concat([{ x0: cx - MAIN_R, x1: cx + MAIN_R, z0: cz - MAIN_R, z1: cz + MAIN_R }]), j, k;
    for (j = 0; j < list.length; j++) { k = list[j]; if (R.x0 - 1 <= k.x1 && R.x1 + 1 >= k.x0 && R.z0 - 1 <= k.z1 && R.z1 + 1 >= k.z0) return false; }
    return true;
  }
  function kittenSpot(R) { var q = R.at(5, 0, R.y0 + 1); return { x: q[0], y: q[1], z: q[2] }; }
  /** The two commands that put the kitten in: a wild baby ocelot that does not despawn and stays a kitten for a very long time, then its name (a name in the summon would make the line too long). */
  function kittenCommands(R) {
    var k = kittenSpot(R);
    return ["/summon Ozelot " + (k.x + 0.5) + " " + k.y + " " + (k.z + 0.5) + " {Age:" + KITTEN_AGE + ",PersistenceRequired:1b}",
      "/entitydata @e[type=Ozelot,x=" + k.x + ",y=" + k.y + ",z=" + k.z + ",r=2,c=1] {CustomName:\"" + KITTEN_NAME + "\"}"];
  }
  /** Everything for the room, in the order it is built: the hollow bedrock box, the doorway, the lamps, the chest of fish, the kitten. */
  function roomCommands(F, d, noKitten) {
    var R = roomFrame(F, d), at = R.at, y0 = R.y0, half = (ROOM_W - 1) / 2, c = [], a, b, ch;
    a = at(0, -half, y0); b = at(ROOM_L - 1, half, R.y1);
    /* the six faces of the box (the inside is air already): floor, roof, the two long walls, the door wall, the far wall. One hollow fill of 594 blocks was the worst thing this mod asked of the game. */
    [[0, -half, y0, ROOM_L - 1, half, y0], [0, -half, R.y1, ROOM_L - 1, half, R.y1], [0, -half, y0 + 1, ROOM_L - 1, -half, R.y1 - 1], [0, half, y0 + 1, ROOM_L - 1, half, R.y1 - 1],
      [0, -half + 1, y0 + 1, 0, half - 1, R.y1 - 1], [ROOM_L - 1, -half + 1, y0 + 1, ROOM_L - 1, half - 1, R.y1 - 1]].forEach(function (f) {
      var p1 = at(f[0], f[1], f[2]), p2 = at(f[3], f[4], f[5]);
      c.push(fill(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2], "bedrock"));
    });
    a = at(0, -1, y0 + 1); b = at(0, 1, y0 + 3);
    c.push(fill(a[0], a[1], a[2], b[0], b[1], b[2], "air"));
    LAMPS.forEach(function (q) { var l = at(q[0], q[1], R.y1); c.push(setb(l[0], l[1], l[2], "sea_lantern")); });
    ch = at(ROOM_L - 2, 0, y0 + 1);
    c.push(setb(ch[0], ch[1], ch[2], "chest " + CHEST_FACING[d]));
    c.push("/replaceitem block " + ch[0] + " " + ch[1] + " " + ch[2] + " slot.container.0 fish 32");
    c.push("/replaceitem block " + ch[0] + " " + ch[1] + " " + ch[2] + " slot.container.1 fish 16 1");
    if (!noKitten) kittenCommands(R).forEach(function (x) { c.push(x); });
    return c;
  }
  /** The room at the end of a course: { d, box, commands, centre (for the pause rule), door (the middle of the doorway, on the floor), kitten } or null when there is no free side. It prefers the
   *  direction of the last jump, then east, north, south. */
  function roomPlan(cx, cz, ry, seed, len) {
    var isl = courseOf(cx, cz, ry, seed, len), F = isl[isl.length - 1], order, i, d, R;
    if (!F || F.kind !== "finish") return null;
    order = [F.heading, 0, 1, 2].filter(function (v, j, arr) { return arr.indexOf(v) === j; });
    for (i = 0; i < order.length; i++) {
      d = order[i]; R = roomFrame(F, d);
      if (roomFits(R, F, isl, cx, cz)) {
        var door = R.at(0, 0, R.y0), mid = R.at((ROOM_L - 1) / 2, 0, R.y0);
        return { d: d, F: F, box: { x0: R.x0, x1: R.x1, z0: R.z0, z1: R.z1, y0: R.y0, y1: R.y1 }, commands: roomCommands(F, d), kittenCommands: kittenCommands(R), kitten: kittenSpot(R),
          centre: { x: mid[0] + 0.5, z: mid[2] + 0.5 }, door: { x: door[0], y: door[1], z: door[2] }, frame: R };
      }
    }
    return null;
  }
  /** The give command for n Aitheright Shards: nether quartz with a name and a hidden marker (the name carries no colour: a section sign in a command would kick you; the mod paints it). */
  function shardGiveCommand(n) { return "/give @p quartz " + Math.max(1, Math.min(64, Math.floor(n) || 1)) + " 0 {display:{Name:\"" + SHARD_NAME + "\"},AitherightShard:1b}"; }
  /** Raw fish in any of its four kinds (the only thing an ocelot takes), by the name the game shows. */
  function isFishName(nm) { return /^(Raw Fish|Raw Salmon|Clownfish|Pufferfish)$/.test(String(nm || "")); }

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
  function homePoint(g) { return g.portal ? portalHome(g.portal, g.side || 1) : { x: g.x + 2, y: g.y, z: g.z }; }
  /** Where a fall puts you back: the checkpoint island (its middle block, one block above the surface so that you drop onto it) or, before the first checkpoint, the main island. */
  function checkpointPoint(g, isl) {
    if (!g.cp || !isl[g.cp - 1]) return { x: g.x + 1, y: g.ry + 2, z: g.z, top: g.ry };
    var k = isl[g.cp - 1];
    return { x: Math.floor((k.x0 + k.x1) / 2), y: k.y + 2, z: Math.floor((k.z0 + k.z1) / 2), top: k.y };
  }

  /* ---------------------------------------------------------------- the redsteel portal (pure) ---------- */
  /** A portal frame is 4 wide and 5 tall, like a nether portal's. P = { axis: "x" | "z", x0, y0, z0 } is its lower corner. axis "x": the frame stands in the plane z = z0 and spans x0..x0+3;
   *  axis "z": it stands in the plane x = x0 and spans z0..z0+3. The 10 blocks that must be Redsteel Blocks are the 2 at the bottom, the 2 at the top and the 3 on each side; the 4 corners are free.
   *  The hole is 2 wide and 3 tall. */
  function portalCells(P) {
    var frame = [], corners = [], inner = [], i, j, at = function (u, v) { return P.axis === "x" ? [P.x0 + u, P.y0 + v, P.z0] : [P.x0, P.y0 + v, P.z0 + u]; };
    for (i = 1; i <= 2; i++) { frame.push(at(i, 0)); frame.push(at(i, 4)); }
    for (j = 1; j <= 3; j++) { frame.push(at(0, j)); frame.push(at(3, j)); }
    [[0, 0], [3, 0], [0, 4], [3, 4]].forEach(function (c) { corners.push(at(c[0], c[1])); });
    for (i = 1; i <= 2; i++) for (j = 1; j <= 3; j++) inner.push(at(i, j));
    return { frame: frame, corners: corners, interior: inner };
  }
  /** The column the Sky Realm is built above, and the floor level of the portal (where your feet are when you walk in). */
  function portalCentre(P) { return P.axis === "x" ? { x: P.x0 + 2, z: P.z0 } : { x: P.x0, z: P.z0 + 2 }; }
  function portalKey(P) { return P.axis + "," + P.x0 + "," + P.y0 + "," + P.z0; }
  function portalSide(P, px, pz) { var w = P.axis === "x" ? pz : px, w0 = P.axis === "x" ? P.z0 : P.x0; return w < w0 + 0.5 ? -1 : 1; }
  /** Are you at the blue (inside the hole, or within 1.3 blocks of it on either side)? The glass is solid, so you stand against it. */
  function inPortalZone(P, px, py, pz) {
    var x = P.axis === "x", u = x ? px : pz, w = x ? pz : px, u0 = x ? P.x0 : P.z0, w0 = x ? P.z0 : P.x0;
    return u >= u0 + 1 - 0.3 && u <= u0 + 3 + 0.3 && w >= w0 - 1.3 && w <= w0 + 2.3 && py >= P.y0 + 1 - 0.3 && py < P.y0 + 4;
  }
  /** Where you come back out: two blocks in front of the portal, on the side you went in from (outside the zone, so you are not sent up again). */
  function portalHome(P, side) {
    var d = side < 0 ? -2 : 2;
    return P.axis === "x" ? { x: P.x0 + 1, y: P.y0 + 1, z: P.z0 + d } : { x: P.x0 + d, y: P.y0 + 1, z: P.z0 + 1 };
  }
  /** The commands that light a portal: the whole hole becomes light-blue glass, then any lava that leaked out near the portal is removed (only lava: the frame is not touched). */
  function portalLightCommands(P) {
    var c = portalCells(P).interior, ix0 = 1e9, iy0 = 1e9, iz0 = 1e9, ix1 = -1e9, iy1 = -1e9, iz1 = -1e9, ctr = portalCentre(P);
    c.forEach(function (q) { ix0 = Math.min(ix0, q[0]); ix1 = Math.max(ix1, q[0]); iy0 = Math.min(iy0, q[1]); iy1 = Math.max(iy1, q[1]); iz0 = Math.min(iz0, q[2]); iz1 = Math.max(iz1, q[2]); });
    var x0 = ctr.x - 3, x1 = ctr.x + 3, z0 = ctr.z - 3, z1 = ctr.z + 3, y0 = P.y0 - 1, y1 = P.y0 + 4;
    return [fill(ix0, iy0, iz0, ix1, iy1, iz1, "stained_glass", "3"), fill(x0, y0, z0, x1, y1, z1, "air", "0 replace lava"), fill(x0, y0, z0, x1, y1, z1, "air", "0 replace flowing_lava")];
  }
  /** What is there? read(x, y, z) -> a block id, or null when it cannot be read. */
  function inspectPortal(P, read) {
    var cells = portalCells(P), r = { frame: 0, plain: 0, missing: [], lava: 0, glass: 0, air: 0, other: [], unreadable: 0 };
    cells.frame.forEach(function (q) {
      var id = read(q[0], q[1], q[2]);
      if (id === null) r.unreadable++; else if (id === ID_REDSTEEL) r.frame++;
      else { if (id === ID_REDSTONE_BLOCK) r.plain++; r.missing.push({ x: q[0], y: q[1], z: q[2], id: id }); }          /* a plain redstone block is a block of the wrong kind: it counts as missing */
    });
    cells.interior.forEach(function (q) {
      var id = read(q[0], q[1], q[2]);
      if (id === null) r.unreadable++; else if (id === ID_AIR) r.air++; else if (id === ID_LAVA || id === ID_FLOWING_LAVA) r.lava++; else if (id === ID_STAINED_GLASS) r.glass++; else r.other.push({ x: q[0], y: q[1], z: q[2], id: id });
    });
    r.complete = r.frame === 10 && r.unreadable === 0 && r.other.length === 0;
    return r;
  }
  /** Every complete portal frame with lava in its hole around (bx, by, bz): the lava cells are looked for in a box of R blocks each way sideways and dyLo..dyHi in height, and each lava cell is tried
   *  as every one of the 6 cells of the hole, in both directions. Nearest first. */
  function findPortals(read, bx, by, bz, R, dyLo, dyHi) {
    var cache = {}, rd = function (x, y, z) { var k = x + "," + y + "," + z; if (!(k in cache)) cache[k] = read(x, y, z); return cache[k]; }, seen = {}, out = [], x, y, z, i, j;
    var tryP = function (P) {
      var k = portalKey(P); if (seen[k]) return; seen[k] = 1;
      var r = inspectPortal(P, rd);
      if (r.complete && r.lava > 0) { var c = portalCentre(P); out.push({ P: P, info: r, d: Math.max(Math.abs(c.x + 0.5 - bx), Math.abs(c.z + 0.5 - bz)) }); }
    };
    for (x = bx - R; x <= bx + R; x++) for (z = bz - R; z <= bz + R; z++) for (y = by + dyLo; y <= by + dyHi; y++) {
      var id = rd(x, y, z);
      if (id !== ID_LAVA && id !== ID_FLOWING_LAVA) continue;
      for (i = 1; i <= 2; i++) for (j = 1; j <= 3; j++) { tryP({ axis: "x", x0: x - i, y0: y - j, z0: z }); tryP({ axis: "z", x0: x, y0: y - j, z0: z - i }); }
    }
    out.sort(function (a, b) { return a.d - b.d; });
    return out;
  }
  /** For a helpful message: the frame that is closest to being complete around (bx, by, bz), anchored on the Redsteel blocks (and on plain redstone blocks, so that a frame of plain
   *  redstone can be recognised and explained). best.info.frame = Redsteel blocks in place, best.info.plain = plain redstone blocks where Redsteel ones belong. */
  function bestPartialPortal(read, bx, by, bz, R, dyLo, dyHi) {
    var cache = {}, rd = function (x, y, z) { var k = x + "," + y + "," + z; if (!(k in cache)) cache[k] = read(x, y, z); return cache[k]; }, seen = {}, best = null, roles = [[1, 0], [2, 0], [1, 4], [2, 4], [0, 1], [0, 2], [0, 3], [3, 1], [3, 2], [3, 3]], x, y, z, nR = 0, nP = 0;
    for (x = bx - R; x <= bx + R; x++) for (z = bz - R; z <= bz + R; z++) for (y = by + dyLo; y <= by + dyHi; y++) {
      var id = rd(x, y, z);
      if (id !== ID_REDSTEEL && id !== ID_REDSTONE_BLOCK) continue;
      if (id === ID_REDSTEEL) nR++; else nP++;
      roles.forEach(function (r) {
        [{ axis: "x", x0: x - r[0], y0: y - r[1], z0: z }, { axis: "z", x0: x, y0: y - r[1], z0: z - r[0] }].forEach(function (P) {
          var k = portalKey(P); if (seen[k]) return; seen[k] = 1;
          var info = inspectPortal(P, rd), d = Math.max(Math.abs(portalCentre(P).x + 0.5 - bx), Math.abs(portalCentre(P).z + 0.5 - bz)), score = info.frame * 2 + info.plain;
          if (!best || score > best.score || (score === best.score && d < best.d)) best = { P: P, info: info, d: d, score: score };
        });
      });
    }
    return { redsteel: nR, plain: nP, best: best };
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
  function buildPlan(px, py, pz, chunks, len, seed, portal) {
    var sc = scaleFor(chunks), ry = py + RISE, ground = portal ? portalLightCommands(portal) : gateCommands(px, py, pz), cmds = ground.concat(realmCommands(px, pz, ry)), rg = realmReturnGate(px, pz, ry);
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
  function waitFor(cmd) { var n = weightOf(cmd); return n >= 100 ? WAIT_HEAVY_MS : n >= 30 ? WAIT_MEDIUM_MS : WAIT_LIGHT_MS; }
  /** How much work a command is for the game: the blocks of a fill; a light source counts as 40 blocks (it lights a ball of 15 blocks all round, which is a lot of work in this game). */
  function weightOf(cmd) { var n = blocksOf(cmd); return /^\/setblock -?\d+ -?\d+ -?\d+ (glowstone|sea_lantern)\b/.test(cmd) ? Math.max(n, LIGHT_WEIGHT) : n; }
  /** A box cut into pieces of at most cap blocks: halves along the longest side, again and again (a 13 x 13 layer of 169 becomes 4 pieces of 36 to 49). Every block is in exactly one piece. */
  function splitBox(b, cap) {
    var dx = b.x1 - b.x0 + 1, dy = b.y1 - b.y0 + 1, dz = b.z1 - b.z0 + 1, ax, lo, hi, mid, A, B;
    if (dx * dy * dz <= cap || dx * dy * dz <= 1) return [b];
    ax = dx >= dy && dx >= dz ? "x" : dz >= dy ? "z" : "y"; lo = ax + "0"; hi = ax + "1";
    mid = Math.floor((b[lo] + b[hi]) / 2);
    A = { x0: b.x0, y0: b.y0, z0: b.z0, x1: b.x1, y1: b.y1, z1: b.z1 }; B = { x0: b.x0, y0: b.y0, z0: b.z0, x1: b.x1, y1: b.y1, z1: b.z1 };
    A[hi] = mid; B[lo] = mid + 1;
    return splitBox(A, cap).concat(splitBox(B, cap));
  }
  /** A /fill cut into /fills of at most cap blocks that do exactly the same: a plain fill, a "keep" fill and a "replace <block>" fill are decided block by block, so any cut is exact. Anything else (hollow,
   *  outline, destroy), a command that is not a fill, corners that are not plain whole numbers, and cap 0 (off) are returned as they are. */
  function splitFill(cmd, cap) {
    if (!(cap > 0) || cmd.indexOf("/fill ") !== 0) return [cmd];
    var t = cmd.split(" "), n = t.slice(1, 7).map(Number), rest = t.slice(7), parts, i;
    if (t.length < 8 || !n.every(function (v, j) { return /^-?\d+$/.test(t[1 + j]) && isFinite(v); })) return [cmd];
    if (rest.some(function (w) { return w === "hollow" || w === "outline" || w === "destroy"; })) return [cmd];
    parts = splitBox({ x0: Math.min(n[0], n[3]), y0: Math.min(n[1], n[4]), z0: Math.min(n[2], n[5]), x1: Math.max(n[0], n[3]), y1: Math.max(n[1], n[4]), z1: Math.max(n[2], n[5]) }, cap);
    if (parts.length === 1) return [cmd];
    return parts.map(function (b) { return "/fill " + b.x0 + " " + b.y0 + " " + b.z0 + " " + b.x1 + " " + b.y1 + " " + b.z1 + " " + rest.join(" "); });
  }
  function splitAll(list, cap) { var out = []; list.forEach(function (c) { splitFill(c, cap).forEach(function (x) { out.push(x); }); }); return out; }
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
    homePoint: homePoint, checkpointPoint: checkpointPoint, tpCommand: tpCommand, portalCells: portalCells, portalCentre: portalCentre, portalKey: portalKey, portalSide: portalSide, inPortalZone: inPortalZone,
    portalHome: portalHome, portalLightCommands: portalLightCommands, inspectPortal: inspectPortal, findPortals: findPortals, bestPartialPortal: bestPartialPortal,
    splitBox: splitBox, splitFill: splitFill, splitAll: splitAll, weightOf: weightOf, CAP_START: CAP_START,
    roomFrame: roomFrame, roomFits: roomFits, roomCommands: roomCommands, roomPlan: roomPlan, kittenCommands: kittenCommands, kittenSpot: kittenSpot, shardGiveCommand: shardGiveCommand, isFishName: isFishName,
    ROOM_L: ROOM_L, ROOM_W: ROOM_W, ROOM_TALL: ROOM_TALL, ROOM_R: ROOM_R, LAMPS: LAMPS, KITTEN_NAME: KITTEN_NAME, SHARD_NAME: SHARD_NAME, parseLen: parseLen, RISE: RISE, MAIN_R: MAIN_R, CP_EVERY: CP_EVERY, ZMAX: ZMAX, Y_LO: Y_LO, Y_HI: Y_HI, INIT_R: INIT_R,
    LOAD_R: LOAD_R, PAUSE_R: PAUSE_R, AHEAD: AHEAD, ZONES: ZONES, VERSION: VERSION };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  /* ---------------------------------------------------------------- on-screen status box ---------- */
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

  /* ---------------------------------------------------------------- everything below needs the real EaglerForge Injector ModAPI ---------- */
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.util) {
    var why = typeof ModAPI === "undefined" ? "this game has no ModAPI" : "ModAPI found, flavour: " + String(ModAPI.flavour);
    if (typeof console !== "undefined") console.log("[Realm] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Sky Realm loaded but cannot run here: " + why, false);
    return;
  }

  try {
    if (typeof window !== "undefined") {
      if (window.__skyRealmRunning) { banner("Sky Realm is loaded TWICE (" + window.__skyRealmRunning + " is already running, and this is " + VERSION + "): delete one of the two Sky Realm entries in Mods and reload. This copy did not start.", false); return; }
      window.__skyRealmRunning = VERSION;
    }
    try { ModAPI.meta.title("Sky Realm"); ModAPI.meta.description("Floating sky islands with a parkour course, reached through a gate. Type /realm."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    /* ModAPI.player and ModAPI.world only exist after a mod asks for them */
    try { ModAPI.require("player"); } catch (e) { /* optional */ }
    try { ModAPI.require("world"); } catch (e) { /* optional */ }

    var st = { gates: [], queue: [], building: null, ticks: 0, wasIn: false, sent: 0, feedbackOff: false, inGate: 0, armed: false, cooldown: 0, inRealm: null, paused: false,
      inRealmTicks: 0, belowTicks: 0, lastHint: -1000, catchCd: 0, nextAt: 0, calmUntil: 0, ema: 50, lastMs: 0, stalls: 0, noteAt: 0, hudEl: null, hudText: "", hudUntil: 0,
      lastTop: 0, falls: 0, hudPlay: false, armedUntil: 0, scanAt: 0, readerNote: false, safeAt: 0, safe: true, portalAt: 0,
      cap: CAP_START, capFixed: false, pieces: [], lastBuildAt: 0, watch: 0, winMax: 0, calmN: 0, buildWorst: 0, capNoteAt: -1e9, off: false, dup: "", dupSaid: false, lastCmd: "", lastCmdAt: 0, kit: { seen: false, tamed: false, found: null, at: 0 }, shards: 0, shardsPending: 0, shardAt: 0, fishPrev: null, hinted: false, creativeFeedAt: 0, feedTick: 0, debugKit: false };
    function store(k, v) { try { if (v === undefined) return typeof localStorage !== "undefined" ? localStorage.getItem(k) : null; if (typeof localStorage !== "undefined") { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } } catch (e) { /* no storage */ } return null; }
    function int(v, lo, hi, dflt) { return typeof v === "number" && isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : dflt; }
    function cleanPortal(P) {
      return P && (P.axis === "x" || P.axis === "z") && [P.x0, P.y0, P.z0].every(function (v) { return typeof v === "number" && isFinite(v); }) ? { axis: P.axis, x0: Math.floor(P.x0), y0: Math.floor(P.y0), z0: Math.floor(P.z0) } : null;
    }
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
              cp: cp, best: best, fin: !!g.fin && len > 0 && best === len, portal: cleanPortal(g.portal), side: g.side < 0 ? -1 : 1,
              room: len > 0 && (g.room === 1 || g.room === 2) ? g.room : 0 });
          }
        });
        return out;
      } catch (e) { return []; }
    }
    function saveGates() { store(GATES_KEY, JSON.stringify(st.gates)); }
    st.gates = loadGates();
    st.safe = store(SAFE_KEY) !== "0";
    st.off = store(OFF_KEY) === "1";
    (function () { var raw = store(CAP_KEY), v = raw === null || raw === undefined ? NaN : parseInt(raw, 10); st.cap = v === 0 ? 0 : isFinite(v) ? Math.max(CAP_MIN, Math.min(CAP_MAX, v)) : CAP_START; st.capFixed = st.cap === 0 || store(CAPFIX_KEY) === "1"; })();
    st.shards = int(parseInt(store(SHARD_KEY), 10), 0, 1000000000, 0);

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
      st.lastCmd = text.slice(0, 70); st.lastCmdAt = Date.now();
      ModAPI.player.sendChatMessage(ModAPI.util.str(text));
    }
    /* ---- the lag meter: this mod's own cost per game tick (and per part), the gaps between ticks, and what the mod had just done when the game stalled ---- */
    function perfNow() { try { return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now(); } catch (e) { return Date.now(); } }
    var lag;
    function lagFresh() { return { ticks: 0, sum: 0, max: 0, parts: {}, stalls: [], stallCount: 0, afterCmd: 0, gapSum: 0, gaps: 0 }; }
    lag = lagFresh();
    function lagNote(ms) { lag.ticks++; lag.sum += ms; if (ms > lag.max) lag.max = ms; }
    function lagPart(name, ms) { var q = lag.parts[name] || (lag.parts[name] = { n: 0, sum: 0, max: 0 }); q.n++; q.sum += ms; if (ms > q.max) q.max = ms; }
    function lagGap(gap, now) {
      lag.gapSum += Math.min(gap, 3000); lag.gaps++;
      if (gap <= STALL_NOTE_MS) return;
      var ago = st.lastCmdAt ? now - st.lastCmdAt : null, after = ago !== null && ago < 2500;
      lag.stallCount++; if (after) lag.afterCmd++;
      lag.stalls.push({ gap: gap, cmd: after ? st.lastCmd : null, cmdAgo: after ? ago : null, build: st.building ? st.building.kind : null });
      if (lag.stalls.length > 40) lag.stalls.shift();
    }
    function lagLines() {
      var o = [], avg = lag.ticks ? lag.sum / lag.ticks : 0, gapAvg = lag.gaps ? lag.gapSum / lag.gaps : 0, names = Object.keys(lag.parts), worst = lag.stalls.slice().sort(function (a, b) { return b.gap - a.gap; }).slice(0, 3), verdict, good;
      o.push(S + "6Sky Realm lag meter " + S + "7(" + lag.ticks + " game ticks counted since you joined; a game tick should take 50 ms):");
      o.push(S + "7  this mod's own code: " + avg.toFixed(2) + " ms per tick on average, worst " + lag.max.toFixed(1) + " ms" + (names.length ? "; parts (worst): " + names.map(function (k) { return k + " " + lag.parts[k].max.toFixed(1) + " ms"; }).join(", ") : "") + ".");
      o.push(S + "7  the game: " + gapAvg.toFixed(0) + " ms between ticks on average; " + lag.stallCount + " stall(s) longer than " + STALL_NOTE_MS + " ms" + (lag.stallCount ? ", " + lag.afterCmd + " of them within 2.5 s after a command this mod sent" : "") + ".");
      worst.forEach(function (w, i) { o.push(S + "7  worst stall " + (i + 1) + ": " + (w.gap / 1000).toFixed(1) + " s, " + (w.cmd ? Math.round(w.cmdAgo) + " ms after the command " + w.cmd : "while this mod was not sending anything") + (w.build ? " (building: " + w.build + ")" : "")); });
      if (!lag.ticks) { verdict = "nothing measured yet: stay in the world for a minute, then type /realm lag again."; good = false; }
      else if (avg < 1 && lag.max < 25 && lag.stallCount && lag.afterCmd * 2 > lag.stallCount) { verdict = "this mod's own code is not slow, but most stalls come right after the commands it sends (the building): the game is slow at placing blocks. Type /realm stop to stop building."; good = false; }
      else if (avg < 1 && lag.max < 25) { verdict = "this mod's own code is NOT what is slow" + (lag.stallCount ? " and the stalls do not follow its commands" : "") + ": something else lags (another mod, the world, the computer). /realm off switches this mod off to be sure."; good = true; }
      else { verdict = "this mod's own code takes a noticeable part of each tick (see the parts): tell Claude these numbers. /realm off switches it off meanwhile."; good = false; }
      o.push(S + (good ? "a" : "e") + "  " + verdict);
      var rdl = renderChunks();
      if (rdl !== null && rdl > 6) o.push(S + "e  Your render distance is " + rdl + " chunks. The game's own drawing and lighting are most of what a computer spends, and it grows with the render distance: try 4 (Options, Video Settings, Render Distance).");
      return o;
    }
    /** The window after the last build command is over: if the game froze for a long time in it, the pieces get smaller; after a run of calm commands they get bigger. */
    function judgeWindow(now) {
      if (!st.lastBuildAt) return;
      var worst = st.winMax, c;
      st.lastBuildAt = 0; st.winMax = 0; st.watch = 0;
      if (worst > st.buildWorst) st.buildWorst = worst;
      if (st.capFixed || st.cap <= 0) return;
      if (worst > LEARN_STALL_MS) {
        st.calmN = 0; c = Math.max(CAP_MIN, Math.floor(st.cap / 2));
        if (c < st.cap) { st.cap = c; store(CAP_KEY, String(c)); if (now - st.capNoteAt > 20000) { st.capNoteAt = now; say(S + "eThe game froze for " + (worst / 1000).toFixed(1) + " s after a build step, so I build in smaller pieces now (" + c + " blocks at a time). /realm size shows or changes this."); } }
      } else if (worst < LEARN_CALM_MS) {
        if (++st.calmN >= LEARN_CALM_N) { st.calmN = 0; if (st.cap < CAP_MAX) { st.cap = Math.min(CAP_MAX, st.cap + 10); store(CAP_KEY, String(st.cap)); } }
      } else st.calmN = 0;
    }
    function sizeLine() { return S + "7Build step size: " + (st.cap === 0 ? "off (every command is sent whole)" : st.cap + " blocks at a time") + (st.capFixed ? " (set by you)" : " (it learns: smaller after a freeze, bigger after calm steps)") + "; /realm size 20 sets it (8 to 120), /realm size auto lets it learn, /realm size off sends commands whole."; }
    function dupMessage() { return S + "cTwo copies of Sky Realm are loaded (" + st.dup + " and " + VERSION + "), so this copy (" + VERSION + ") has switched itself off to avoid doing everything twice. In Mods, delete the OLD Sky Realm entry (the one that is not this version) and reload with Cmd+R."; }
    /** Another Sky Realm (an old Mods entry that was not deleted) puts up its own "Sky Realm vN loaded" box at the start. If one of another version is on the page a moment after the start,
     *  this copy switches itself off (nothing is saved: delete the old entry and it runs again) and says so, instead of both of them doing every command, scan and build twice. */
    function dupCheck() {
      try {
        if (typeof document === "undefined" || !document.body || !document.body.children) return;
        var list = document.body.children, i, m, found = "";
        for (i = 0; i < list.length; i++) { m = /^Sky Realm (v\d+) loaded/.exec(String(list[i].textContent || "")); if (m && m[1] !== VERSION) { found = m[1]; break; } }
        if (!found) return;
        st.dup = found; st.queue = []; st.pieces = []; st.building = null; st.shardsPending = 0; hud(null);
        banner("Two copies of Sky Realm are loaded (" + found + " and " + VERSION + "): in Mods delete the OLD Sky Realm entry and reload. This copy (" + VERSION + ") has switched itself off.", false);
      } catch (e) { /* ignore */ }
    }
    function dupTick() {
      if (!inWorld()) { st.dupSaid = false; return; }
      if (!st.dupSaid) { st.dupSaid = true; say(dupMessage()); }
    }
    function setOff(v) {
      st.off = !!v; store(OFF_KEY, st.off ? "1" : "0");
      if (st.off) { st.queue = []; st.pieces = []; st.building = null; st.shardsPending = 0; st.armedUntil = 0; if (st.feedbackOff) { try { sendCmd("/gamerule sendCommandFeedback true"); } catch (e) { /* ignore */ } endFeedback(); } hud(null); closeReport(); }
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
    function rawOf(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    function jstr(x) { try { if (x == null) return ""; var r = rawOf(x); return typeof r === "string" ? r : String(ModAPI.util.unstr(r)); } catch (e) { return ""; } }
    var bpCtor = null;
    /** BlockPos(int,int,int) through the reflect constructors; each candidate is tried once (getX/getY/getZ must come back). Same approach as villagetown.js. */
    function blockPosCtor() {
      if (bpCtor) return bpCtor;
      var ids = ModAPI.is_1_12 ? ["net.minecraft.util.math.BlockPos", "net.minecraft.util.BlockPos"] : ["net.minecraft.util.BlockPos", "net.minecraft.util.math.BlockPos"], i, j, cls, list;
      for (i = 0; i < ids.length && !bpCtor; i++) {
        cls = null;
        try { cls = ModAPI.reflect.getClassById(ids[i]); } catch (e) { cls = null; }
        list = (cls && cls.constructors) || [];
        for (j = 0; j < list.length && !bpCtor; j++) {
          if (list[j].length !== 3) continue;
          try { var t = ModAPI.util.wrap(list[j](1, 2, 3)); if (t.getX() === 1 && t.getY() === 2 && t.getZ() === 3) bpCtor = list[j]; } catch (e) { /* next constructor */ }
        }
      }
      return bpCtor;
    }
    /** A reader for ONE scan: read(x, y, z) -> the block id in the CLIENT world, or null when it cannot be read (no world, a chunk that has not arrived, the API is missing).
     *  UNVERIFIED in the real game: world.getBlockState, state.getBlock, util.getIdFromBlock, getChunkFromBlockCoords(..).isEmpty are vanilla 1.8 methods (villagetown.js reads blocks the same way). */
    function makeReader() {
      var ctor = null;
      try { ctor = blockPosCtor(); } catch (e) { ctor = null; }
      if (!ctor || !inWorld() || typeof ModAPI.world.getBlockState !== "function") return null;
      var chunks = {};
      return function (x, y, z) {
        try {
          if (y < 0 || y > 255) return null;
          var pos = ctor(x, y, z), ck = (x >> 4) + "," + (z >> 4);
          if (!(ck in chunks)) { var empty = false; try { var ch = ModAPI.world.getChunkFromBlockCoords(pos); empty = !!(ch && ch.isEmpty()); } catch (e) { empty = false; } chunks[ck] = empty; }
          if (chunks[ck]) return null;
          var bs = ModAPI.world.getBlockState(pos);
          if (!bs) return null;
          var id = ModAPI.util.getIdFromBlock(rawOf(bs.getBlock()));
          return typeof id === "number" && isFinite(id) ? id : null;
        } catch (e) { return null; }
      };
    }
    /** Is a bucket in your hand (a lava bucket, or the empty one right after you poured it)? The portal is only looked for while one is. */
    function heldBucket() {
      try {
        var inv = ModAPI.player.inventory, i = inv.currentItem;
        if (typeof i !== "number") i = inv.getCorrective().currentItem;
        var stk = inv.mainInventory[i];
        return !!stk && /bucket/i.test(jstr(stk.getDisplayName()).replace(/\u00a7./g, ""));
      } catch (e) { return false; }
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

    /** Queue the first build of a gate (a quartz gate or a portal): the commands go out one at a time, paced; the progress line and the messages follow. */
    function launchBuild(gate, plan, resume, intro) {
      var list = plan.commands, cmds, ms = 0;
      if (resume) list = list.filter(function (c) { return c.indexOf("/summon ") !== 0; });        /* the animals of the first attempt may already be there */
      try { cmds = checkCommands(batch(list)); } catch (e) { say(S + "cCould not prepare the build: " + e); return false; }
      cmds.forEach(function (c) { ms += waitFor(c); });
      gate.built = false; gate.rd = plan.scale.rd; gate.ry = plan.ry; gate.len = plan.len; gate.seed = plan.seed; gate.n = 0; gate.cp = 0; gate.best = 0; gate.fin = false; gate.room = 0;
      if (st.gates.indexOf(gate) < 0) st.gates.push(gate);
      saveGates();
      st.building = { gate: gate, kind: "init", total: cmds.length, done: 0, readyIdx: 1 + plan.readyCount, courseN: plan.courseN,
        pts: [{ x: plan.gate.x + 0.5, z: plan.gate.z + 0.5 }], maxDist: Math.max(NEAR_MIN, plan.scale.safe - plan.extent) };
      cmds.forEach(function (c) { st.queue.push(c); });
      st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0; st.buildWorst = 0; st.winMax = 0; st.lastBuildAt = 0; st.watch = 0;
      hud("Sky Realm: building 0/" + cmds.length, "#37474f", 0);
      say(intro(cmds.length, Math.ceil(ms / 1000)) + (renderChunks() === null ? " (I cannot read your render distance, so I count it as the smallest.)" : ""));
      var rdc = renderChunks();
      if (rdc !== null && rdc > 6 && !st.rdTip) { st.rdTip = true; say(S + "7Tip: your render distance is " + rdc + " chunks. If the game lags while the realm is built, lower it to 4 first (Options, Video Settings, Render Distance): the game then has much less to redraw."); }
      return true;
    }
    function startBuild(arg) {
      var p = posf();
      if (!inWorld() || !p) { say(S + "cJoin a world first (I cannot read your position)."); return; }
      if (st.building || st.queue.length) { say(S + "cA realm is already being built. Wait until it is done (or type /realm stop)."); return; }
      var px = Math.floor(p.x), py = Math.floor(p.y), pz = Math.floor(p.z);
      if (py > 120 || py < 5) { say(S + "cBuild the gate on the ground (you are at height " + py + "; it must be between 5 and 120, because the realm floats " + RISE + " blocks above it)."); return; }
      var near = nearestGate({ x: px, z: pz }, 12);
      if (near && near.built) { say(S + "cThere is already a Sky Gate " + Math.round(Math.hypot(px - near.x, pz - near.z)) + " blocks from here. Use /realm go." + (near.len ? "" : " It has no parkour yet: type /realm parkour to add one.")); return; }
      var len = near && near.len ? near.len : parseLen(arg), seed;
      if (near) { px = near.x; py = near.y; pz = near.z; }                        /* an unfinished one: finish it where it is (a portal is rebuilt with its own frame) */
      seed = near && near.seed ? near.seed : seedOf(px, py, pz);
      var plan = buildPlan(px, py, pz, renderChunks(), len, seed, near && near.portal ? near.portal : null), gate = near || { x: px, y: py, z: pz, ready: false };
      launchBuild(gate, plan, !!near, function (n, secs) {
        return S + "b" + (near ? "Finishing the " : "Building a ") + (gate.portal ? "Sky Realm above the redsteel portal" : "Sky Gate and realm") + " with a parkour of " + len + " islands (" + n + " commands for the first part, about " + secs + " seconds). " +
          S + "eStay in the middle of the gate until it says it is done. " + S + "7The game may stutter now and then (it re-lights the sky). The rest of the course is built while you jump along it. This needs cheats ON.";
      });
    }
    /* ---------------------------------------------------------------- the redsteel portal (runtime) ---------- */
    function portalGate(P) { return st.gates.filter(function (g) { return g.portal && portalKey(g.portal) === portalKey(P); })[0] || null; }
    /** A frame with lava in its hole was found: light it. The hole turns blue at once, the realm is built above it (or, for a portal that was lit before, only the glass is put back). */
    function lightPortal(P, p, lenArg) {
      var ex = portalGate(P), ctr = portalCentre(P), gy = P.y0 + 1;
      if (st.building || st.queue.length) { if (!ex) say(S + "eThe portal is ready to light, but a build is running: wait until it is done."); return false; }
      if (ex && ex.built) {
        var cmds = checkCommands(batch(portalLightCommands(P)));
        st.building = { gate: ex, kind: "ext", total: cmds.length, done: 0, readyIdx: 1e9, upTo: 0, pts: [{ x: ctr.x + 0.5, z: ctr.z + 0.5 }], maxDist: 12 };
        cmds.forEach(function (c) { st.queue.push(c); }); st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0;
        say(S + "bThe portal glows blue again."); return true;
      }
      if (gy > 120 || gy < 5) { say(S + "cA portal must be built on the ground (height 5 to 120), because the realm floats " + RISE + " blocks above it."); return false; }
      var len = ex && ex.len ? ex.len : parseLen(lenArg), seed = ex && ex.seed ? ex.seed : seedOf(ctr.x, gy, ctr.z);
      var gate = ex || { x: ctr.x, y: gy, z: ctr.z, ready: false, portal: P, side: p ? portalSide(P, p.x, p.z) : 1 };
      var plan = buildPlan(ctr.x, gy, ctr.z, renderChunks(), len, seed, P);
      return launchBuild(gate, plan, !!ex, function (n, secs) {
        return S + "bThe redsteel portal lights up! " + S + "7The lava turns blue and the Sky Realm is built above it, with a parkour of " + len + " islands (" + n + " commands for the first part, about " + secs + " seconds). " +
          S + "eStay near the portal. " + S + "7When it works, walk up to the blue and hold still for a second. This needs cheats ON.";
      });
    }
    /** Look around you for a portal frame with lava in it. manual = typed by you: it explains what it sees. */
    function scanPortal(p, manual, lenArg) {
      var rd = makeReader(), bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
      if (!rd || typeof rd(bx, by - 1, bz) !== "number") {
        if (manual || !st.readerNote) { st.readerNote = true; say(S + "cPortal: I cannot read blocks in this game (the world's block API did not answer), so a portal cannot light by itself. The quartz gate still works: type /realm build."); }
        return false;
      }
      var found = findPortals(rd, bx, by, bz, 5, -2, 5);
      if (found.length) { return lightPortal(found[0].P, p, lenArg); }
      if (!manual) return false;
      var part = bestPartialPortal(rd, bx, by, bz, 5, -2, 5), b = part.best;
      if (!part.redsteel && !part.plain) say(S + "ePortal: I see no Redsteel Blocks within 5 blocks of you. Build a frame like a nether portal's: 4 wide and 5 tall (the corners are free) out of Redsteel Blocks (craft them with /forge block), then pour lava into the 2 x 3 hole.");
      else if (b && b.info.frame === 10 && b.info.other.length) say(S + "ePortal: the frame is complete, but the hole is not empty: " + b.info.other.length + " block(s) in it are not air or lava (first at " + b.info.other[0].x + " " + b.info.other[0].y + " " + b.info.other[0].z + ").");
      else if (b && b.info.frame === 10 && b.info.unreadable) say(S + "ePortal: the frame is complete, but part of it is not loaded yet: stand closer.");
      else if (b && b.info.frame === 10) say(S + "aPortal: the frame is complete" + (b.info.glass ? " and already blue (it is lit)." : ". Now pour lava into the hole (hold a lava bucket) and it will light."));
      else if (b && b.info.plain > 0) say(S + "ePortal: " + b.info.plain + " block(s) of the frame are plain redstone blocks, and " + b.info.frame + " are Redsteel Blocks. Only Redsteel Blocks count: craft them with /forge block and place them instead (a placed redstone block is just redstone).");
      else if (b && b.info.frame >= 4) say(S + "ePortal: " + b.info.frame + " of the 10 frame blocks are Redsteel Blocks. Missing: " + b.info.missing.slice(0, 3).map(function (m) { return m.x + " " + m.y + " " + m.z; }).join(", ") + (b.info.missing.length > 3 ? ", ..." : "") + ". (4 wide and 5 tall; the 4 corners are free.)");
      else say(S + "ePortal: I see " + part.redsteel + " Redsteel Block(s) but no frame yet. A frame is 4 wide and 5 tall (like a nether portal's); the 4 corners are free; the hole in the middle is 2 wide and 3 tall.");
      return false;
    }
    /** Safe mode: Resistance V (nothing hurts, a fall included) and Saturation (no hunger) for 90 seconds, renewed every minute while you are up there. The chat messages of the two /effect
     *  commands are switched off around them (unless a build is running: its own commands already did that). It is NOT undone when you leave: it runs out by itself (and removing Resistance
     *  would also remove the one the Redsteel armour gives). */
    function applySafe(now) {
      var first = st.safeAt === 0;
      st.safeAt = now;
      try {
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback false");
        sendCmd("/effect @p 11 90 4 true"); sendCmd("/effect @p 23 90 0 true");
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback true");
        if (first) say(S + "bYou cannot be hurt up here (safe mode: Resistance V and Saturation). " + S + "7Type /realm safe off to turn that off.");
      } catch (e) { /* ignore */ }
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
      return [S + "6Sky Realm " + VERSION + S + "7" + (st.off ? S + "c (SWITCHED OFF: /realm on)" + S + "7" : "") + ": " + st.gates.length + " gate(s) known" + (st.building ? ", BUILDING: " + st.queue.length + " commands left" + (st.paused ? " (paused: stay near what is being built)" : "") : "") +
        (st.inRealm ? ", you are in the realm" : "") + ", sent " + st.sent + " commands",
        S + "7render distance: " + (renderChunks() === null ? "unknown (counted as 2 chunks)" : renderChunks() + " chunks") + ". Safe mode: " + (st.safe ? "on" : "off") + ". Build step: " + (st.cap ? st.cap + " blocks" : "whole commands") + ". Game speed: " + (slow ? S + "cslow" + S + "7" : "fine") + " (" + Math.round(st.ema) + " ms per update, " + st.stalls + " stall(s) seen)"]
        .concat(st.gates.map(function (g, i) {
          return S + "7  gate " + (i + 1) + ": x " + g.x + ", y " + g.y + ", z " + g.z + (g.portal ? " (redsteel portal)" : "") + (g.built ? "" : g.ready ? " (works, but is not finished: stand next to it and type /realm build)" : " (NOT finished: stand next to it and type /realm build)") +
            (g.len ? "; parkour: island " + g.best + "/" + g.len + ", built to " + g.n + ", checkpoint " + (g.cp ? Math.floor(g.cp / CP_EVERY) + "/" + cpCount(g) : "none yet") + (g.fin ? ", FINISHED" : "") + (g.room === 1 ? ", kitten room built" : g.room === 2 ? ", no space for a kitten room" : "") : "; no parkour (/realm parkour adds one)") +
            (p ? ", " + Math.round(Math.hypot(p.x - g.x, p.z - g.z)) + " blocks away" : "");
        }));
    }
    function handle(args) {
      var sub = String(args[0] || "").toLowerCase(), p = posf();
      if (st.dup) { say(dupMessage()); return; }
      if (sub === "size") {
        var sz = String(args[1] || "").toLowerCase();
        if (sz === "auto") { st.capFixed = false; st.cap = CAP_START; store(CAP_KEY, String(CAP_START)); store(CAPFIX_KEY, null); }
        else if (sz === "off" || sz === "0") { st.capFixed = true; st.cap = 0; store(CAP_KEY, "0"); store(CAPFIX_KEY, "1"); }
        else if (/^\d+$/.test(sz)) { st.cap = Math.max(CAP_MIN, Math.min(CAP_MAX, parseInt(sz, 10))); st.capFixed = true; store(CAP_KEY, String(st.cap)); store(CAPFIX_KEY, "1"); }
        say(sizeLine()); return;
      }
      if (sub === "off") { setOff(true); say(S + "cSky Realm is switched OFF: nothing is built, scanned, painted or counted until you type /realm on (it stays off after a reload)."); return; }
      if (sub === "on") { setOff(false); say(S + "aSky Realm is switched ON."); return; }
      if (sub === "lag") { if (String(args[1] || "").toLowerCase() === "reset") { lag = lagFresh(); say(S + "7Lag meter reset."); return; } lagLines().forEach(say); return; }
      if (st.off && sub !== "" && sub !== "help" && sub !== "status" && sub !== "list" && sub !== "report") { say(S + "cSky Realm is switched OFF. Type /realm on to use it."); return; }
      if (!sub || sub === "help") { say(S + "bSky Realm: /realm build [islands] (a gate and a parkour where you stand), /realm portal (a redsteel portal: a frame of Redsteel Blocks with lava in it), /realm go, /realm cp (your checkpoint), /realm home, /realm room (the kitten room at the finish), /realm kitten (tame, debug), /realm report, /realm lag (is this mod the slow thing?), /realm size (how big each build step is), /realm off|on, /realm shard, /realm safe, /realm stop, /realm parkour [islands], /realm list, /realm forget, /realm status"); statusLines().forEach(say); return; }
      if (sub === "status" || sub === "list") { statusLines().forEach(say); return; }
      if (sub === "build") { startBuild(args[1]); return; }
      if (sub === "portal") {
        if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
        scanPortal(p, true, args[1]); return;
      }
      if (sub === "room") { roomCommand(p); return; }
      if (sub === "kitten") { kittenCommand(args, p); return; }
      if (sub === "report") { openReport(); return; }
      if (sub === "shard") { shardCommand(args[1]); return; }
      if (sub === "safe") {
        var sa = String(args[1] || "").toLowerCase();
        if (sa === "on" || sa === "off") { st.safe = sa === "on"; store(SAFE_KEY, st.safe ? "1" : "0"); st.safeAt = 0; }
        say(S + "7Safe mode (nothing can hurt you in the realm: Resistance V and Saturation while you are up there): " + (st.safe ? S + "aon" : S + "coff") + S + "7. Type /realm safe off or /realm safe on.");
        return;
      }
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
        st.queue = []; st.pieces = []; st.building = null; st.paused = false; hud(null);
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
        if (st.building && st.building.gate === f) { st.queue = []; st.pieces = []; st.building = null; st.paused = false; hud(null); }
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
            if (k.kind === "finish" && !g.fin) { g.fin = true; say(S + "6" + S + "lPARKOUR COMPLETE! " + S + "r" + S + "7You jumped all " + g.len + " islands (" + st.falls + " fall" + (st.falls === 1 ? "" : "s") + " this session). The chest next to the emerald block is yours." + (g.room === 1 ? " A bedrock room with a kitten waits just past the island: walk through the doorway." : "")); }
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
    /* ---------------------------------------------------------------- the kitten room, the kitten and the shards (runtime) ---------- */
    var roomCache = {}, roomKeys = 0;
    function roomFor(g) {
      if (!g.len) return null;
      var key = [g.x, g.z, g.ry, g.seed, g.len].join(",");
      if (!(key in roomCache)) { if (roomKeys > 6) { roomCache = {}; roomKeys = 0; } roomCache[key] = roomPlan(g.x, g.z, g.ry, g.seed, g.len); roomKeys++; }
      return roomCache[key];
    }
    function toBool(v) { return v === true || v === 1 ? true : v === false || v === 0 ? false : null; }
    /** Is this ocelot tamed? true / false, or null when none of three ways can tell: isTamed(), an owner (a wild cat has none), the tamed bit (4) of its data flag. */
    function tamedOf(e) {
      var v, o, f;
      try { v = toBool(e.isTamed()); if (v !== null) return v; } catch (e1) { /* next way */ }
      try { o = jstr(e.getOwnerId()); if (typeof o === "string") return o.length > 0; } catch (e2) { /* next way */ }
      try { f = e.dataWatcher.getWatchableObjectByte(16); if (typeof f === "number") return (f & 4) !== 0; } catch (e3) { /* unknown */ }
      return null;
    }
    var ocelotCls;
    /** The ocelots in (or within `margin` blocks of) the box of a room, as [{ tamed (true, false, or null = unknown), x, y, z, name }]; null when the entity list cannot be read.
     *  UNVERIFIED in the game: the same loadedEntityList / instanceOf reading villagetown.js and pigmen.js use; isTamed() and getCustomNameTag() are vanilla methods. */
    function ocelotsNear(box, margin) {
      try {
        if (!inWorld()) return null;
        if (ocelotCls === undefined) { try { ocelotCls = ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot") || null; } catch (e) { ocelotCls = null; } }
        if (!ocelotCls) return null;
        var list = ModAPI.world.loadedEntityList, size = list.size(), out = [], i, e, x, y, z, tamed, nm;
        if (typeof size !== "number") return null;
        for (i = size - 1; i >= 0 && i >= size - 1500; i--) {                    /* the newest 1500 (the kitten was summoned lately): on a big world that is far less to look at */
          e = list.get(i);
          x = num(e.posX); y = num(e.posY); z = num(e.posZ);
          if (x === null || y === null || z === null) return null;
          if (x < box.x0 - margin || x > box.x1 + 1 + margin || z < box.z0 - margin || z > box.z1 + 1 + margin || y < box.y0 - 3 || y > box.y1 + 6) continue;
          if (!ocelotCls.instanceOf(rawOf(e))) continue;
          tamed = tamedOf(e);
          try { nm = jstr(e.getCustomNameTag()); } catch (e3) { nm = ""; }
          out.push({ tamed: tamed, x: x, y: y, z: z, name: nm });
        }
        return out;
      } catch (e4) { return null; }
    }
    function startRoom(g, kittenOnly) {
      var rm = roomFor(g), list, cmds, ms = 0, near;
      if (!rm) { g.room = 2; saveGates(); say(S + "cThere is no free side of the finish island for the kitten room (other islands are in the way)."); return false; }
      list = kittenOnly ? rm.kittenCommands : rm.commands;
      near = kittenOnly ? null : ocelotsNear(rm.box, 12);
      if (near && near.length) list = roomCommands(rm.F, rm.d, true);                    /* a kitten is already there (an earlier try was cut short): not a second one */
      try { cmds = checkCommands(batch(list)); } catch (e) { say(S + "cCould not prepare the kitten room: " + e); return false; }
      cmds.forEach(function (c) { ms += waitFor(c); });
      st.building = { gate: g, kind: "room", kittenOnly: !!kittenOnly, total: cmds.length, done: 0, readyIdx: 1e9, upTo: 0, pts: [rm.centre], maxDist: PAUSE_R };
      cmds.forEach(function (c) { st.queue.push(c); });
      st.feedbackOff = true; store(FLAG_KEY, "1"); st.nextAt = 0;
      say(kittenOnly ? S + "dA new kitten is arriving in the room (a few seconds)."
        : S + "dA room of bedrock is appearing next to the finish island (about " + Math.ceil(ms / 1000) + " seconds). " + S + "7Something is waiting inside...");
      return true;
    }
    /** The room is built once you are close to the finish island, and only then: its far corner has to be on land the game has loaded. */
    function maybeBuildRoom(g, p) {
      if (st.building || st.queue.length || !g.len || !g.built || g.n < g.len || g.room) return;
      var F = courseFor(g)[g.len - 1];
      if (!F) return;
      var c = centreOf(F), rdn = renderChunks(), R = Math.min(ROOM_R, (rdn === null ? 2 : rdn) * 16 - 16);
      if (Math.max(Math.abs(c.x - p.x), Math.abs(c.z - p.z)) > R) return;
      startRoom(g, false);
    }
    function roomCommand(p) {
      if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
      var best = null, bd = 1e9;
      st.gates.forEach(function (g) {
        if (!g.len || !g.built) return;
        var F = courseFor(g)[g.len - 1], c, d;
        if (!F) return;
        c = centreOf(F); d = Math.max(Math.abs(c.x - p.x), Math.abs(c.z - p.z));
        if (d < bd) { bd = d; best = g; }
      });
      if (!best || bd > ROOM_MANUAL_R) { say(S + "cStand on the finish island (within " + ROOM_MANUAL_R + " blocks of it): the room is built next to it. The course has to be built up to the finish first, so jump along it."); return; }
      if (best.n < best.len) { say(S + "cThe finish island is not built yet (the course is built up to island " + best.n + " of " + best.len + "): jump along the course first."); return; }
      if (best.room === 1) { say(S + "7The kitten room is already built. Type /realm kitten to look for the kitten."); return; }
      if (st.building || st.queue.length) { say(S + "cA build is running: wait until it is done."); return; }
      best.room = 0; startRoom(best, false);
    }
    /* ---- feeding the kitten ---- */
    var feed = { state: "not tried", hooked: [], calls: 0, clicks: 0, tickSeen: -1, ours: 0, fed: 0, errors: 0, log: [], last: null }, fishRaw;
    function fishItem() { if (fishRaw === undefined) { try { fishRaw = rawOf(ModAPI.items.fish) || null; } catch (e) { fishRaw = null; } } return fishRaw; }
    /** What is in your hand: { fish (raw fish of any kind), n (how many) }, or null when it cannot be read. */
    function heldInfo() {
      try {
        var inv = ModAPI.player.inventory, i = inv.currentItem, stk, n, fish = false, fi;
        if (typeof i !== "number") i = inv.getCorrective().currentItem;
        stk = inv.mainInventory[i];
        if (!stk) return { fish: false, n: 0 };
        n = stk.stackSize;
        if (typeof n !== "number") { try { n = stk.getCorrective().stackSize; } catch (e) { n = 1; } }
        fi = fishItem();
        try { fish = !!fi && rawOf(stk.getItem()) === fi; } catch (e2) { fish = false; }
        if (!fish) { try { fish = isFishName(jstr(stk.getDisplayName()).replace(/\u00a7./g, "")); } catch (e3) { fish = false; } }
        return { fish: fish, n: typeof n === "number" ? n : 1 };
      } catch (e4) { return null; }
    }
    /** The raw fish in your inventory, all kinds added up, or null when it cannot be read. */
    function countFish() {
      try {
        var arr = ModAPI.player.inventory.mainInventory, n = 0, i, stk, fi = fishItem();
        for (i = 0; i < 36; i++) {
          stk = arr[i];
          if (!stk) continue;
          var isF = false;
          try { isF = !!fi && rawOf(stk.getItem()) === fi; } catch (e) { isF = false; }
          if (!isF) { try { isF = isFishName(jstr(stk.getDisplayName()).replace(/\u00a7./g, "")); } catch (e2) { isF = false; } }
          if (isF) { var c = stk.stackSize; if (typeof c !== "number") { try { c = stk.getCorrective().stackSize; } catch (e3) { c = 1; } } n += typeof c === "number" ? c : 1; }
        }
        return n;
      } catch (e4) { return null; }
    }
    function creativeMode() {
      try { var c = toBool(ModAPI.player.capabilities.isCreativeMode); if (c !== null) return c; } catch (e) { /* next */ }
      try { return !!ModAPI.mc.playerController.isInCreativeMode(); } catch (e2) { return null; }
    }
    /** Is this ocelot THE kitten of a room? By its name, or by standing in or near a room. */
    function isOurKitten(e) {
      var nm = "", x, z;
      try { nm = jstr(e.getCustomNameTag()); } catch (e1) { nm = ""; }
      if (nm === KITTEN_NAME) return true;
      x = num(e.posX); z = num(e.posZ);
      if (x === null || z === null) return false;
      return st.gates.some(function (g) {
        if (g.room !== 1) return false;
        var rm = roomFor(g), b = rm && rm.box;
        return !!b && x >= b.x0 - 12 && x <= b.x1 + 13 && z >= b.z0 - 12 && z <= b.z1 + 13;
      });
    }
    function addShards(n) { st.shardsPending = Math.min(st.shardsPending + n, 640); }
    /** Gives n shards now (no more than 64 in one command); counted = they are shards the kitten gave you (they are added to the total). */
    function sendShards(n, counted) {
      try {
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback false");
        sendCmd(shardGiveCommand(n));
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback true");
        if (counted) { st.shards += n; store(SHARD_KEY, String(st.shards)); }
        return true;
      } catch (e) { return false; }
    }
    function flushShards(now) {
      if (!st.shardsPending || now < st.shardAt || !inWorld()) return;
      var n = Math.min(st.shardsPending, 64);
      st.shardsPending -= n; st.shardAt = now + 400;
      if (sendShards(n, true)) say(S + "dThe kitten purrs and gives you " + (n === 1 ? "an Aitheright Shard" : n + " Aitheright Shards") + "! " + S + "7(" + st.shards + " so far)");
    }
    /** A click on an ocelot, judged: where it came from (the game hook or the click watcher), what was seen, and the outcome. The last 12 are kept for /realm kitten and /realm report;
     *  with /realm kitten debug on each is also printed as it happens. */
    function noteFeed(info) {
      info.t = Date.now();
      feed.log.push(info); if (feed.log.length > 12) feed.log.shift();
      feed.last = info;
      if (st.debugKit) say(S + "7[kitten] " + describeFeed(info));
    }
    function describeFeed(i) {
      return "click via " + i.via + ": " + (i.ours ? "the kitten" : "NOT the kitten") + ", " + (i.held === undefined ? "hand unknown" : !i.held ? "hand unreadable" : i.held.fish ? "fish in hand (" + i.held.n + ")" : "no raw fish in hand") +
        ", " + (i.tamed === true ? "tamed" : i.tamed === false ? "wild" : "tamed? unknown") + ", " + (i.creative === true ? "creative" : i.creative === false ? "survival" : "mode unknown") + " -> " + (i.result || "?");
    }
    function feedBefore(self) {
      feed.calls++;
      /* MEASURED in the real game: it calls EntityOcelot.interact TWICE for one right-click. The second call in the same game tick is the same click. The room's kitten is a baby, and a baby takes a fish
         on every call (the game's own prediction in your hand), so without this one fish would pay two shards in survival. feed.calls keeps counting calls (the click watcher compares it). */
      var again = feed.tickSeen === st.ticks, e = ModAPI.util.wrap(self), info = { via: "hook", ours: false, held: undefined, tamed: null, creative: null, n0: 0, result: "" }, held;
      feed.tickSeen = st.ticks; if (!again) feed.clicks++;
      info.ours = isOurKitten(e);
      if (!info.ours) { info.result = "not counted (an ocelot that is not the room's kitten)"; noteFeed(info); return null; }
      if (again) { info.result = "not counted (the second call of the same click: the game calls the hook twice for one right-click)"; noteFeed(info); return null; }
      feed.ours++;
      held = heldInfo(); info.held = held;
      if (!held) { info.result = "not counted (I cannot read what is in your hand)"; noteFeed(info); return null; }
      if (!held.fish) { info.result = "not counted (no raw fish in your hand)"; noteFeed(info); return null; }
      info.tamed = tamedOf(e);
      if (info.tamed === null) info.tamed = st.kit.tamed;
      info.creative = creativeMode(); info.n0 = held.n;
      return info;
    }
    /** After the click was handled: a fish fed to the TAMED kitten is a shard. In survival the fish has to have been taken from your hand (an adult cat that is already in love does not take it);
     *  in creative nothing is ever taken, so every click counts, at most about 3 a second. A fish that only tried to tame it gives nothing. */
    function judgeFeed(info) {
      var h, eaten, now = Date.now();
      if (info.tamed !== true) { info.result = info.tamed === false ? "not counted (it is still wild: that was a try at taming; the fish that tames it gives nothing)" : "not counted (I cannot tell whether it is tamed)"; noteFeed(info); return; }
      h = heldInfo(); eaten = !h || !h.fish || h.n < info.n0;
      if (info.creative === true) { if (now - st.creativeFeedAt < CREATIVE_FEED_MS) { info.result = "not counted (creative: too soon after the last one)"; noteFeed(info); return; } st.creativeFeedAt = now; }
      else if (info.creative === false && !eaten) { info.result = "not counted (the fish was not taken from your hand: an adult cat that is in love does not take it)"; noteFeed(info); return; }
      feed.fed++; addShards(1); info.result = "COUNTED: a shard"; noteFeed(info);
    }
    function feedAfter(pre) { judgeFeed(pre); }
    /* ---- the click watcher: no game hook needed. While the crosshair is on an ocelot, fish are in your hand and you right-click (the use key goes down; held down it repeats every 4 ticks like the
       game's own), the click is judged two ticks later, but only if the game hook did NOT see it (it says so by counting). UNVERIFIED in the game: ModAPI.mc.gameSettings.keyBindUseItem.isKeyDown()
       and ModAPI.mc.objectMouseOver.entityHit (vanilla field names). ---- */
    var click = { state: "not tried", useWas: false, lastAt: -100, pending: null, seen: 0, viaWatcher: 0, byHook: 0, useReadable: null, crossReadable: null, callsPrev: 0, prevTick: -100 };
    function useKeyDown() { try { var d = toBool(ModAPI.mc.gameSettings.keyBindUseItem.isKeyDown()); click.useReadable = d !== null; return d; } catch (e) { click.useReadable = false; return null; } }
    /** The ocelot under the crosshair (a wrapper) within 5 blocks of you, or null. */
    function crosshairOcelot(p) {
      try {
        var mop = ModAPI.mc.objectMouseOver, ent, x, z;
        click.crossReadable = !!mop;
        ent = mop && mop.entityHit;
        if (!ent) return null;
        if (ocelotCls === undefined) { try { ocelotCls = ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot") || null; } catch (e) { ocelotCls = null; } }
        if (!ocelotCls || !ocelotCls.instanceOf(rawOf(ent))) return null;
        x = num(ent.posX); z = num(ent.posZ);
        if (x === null || z === null || Math.hypot(x - p.x, z - p.z) > 5) return null;
        return ent;
      } catch (e2) { click.crossReadable = false; return null; }
    }
    function clickTick(p) {
      /* how many clicks the game hook had counted at the END of the previous tick: a click the hook handled in this very tick (before this code ran) must still count as the hook's */
      var callsBefore = st.ticks - click.prevTick <= 2 ? click.callsPrev : feed.calls, down = useKeyDown(), pe, e, held, info;
      click.callsPrev = feed.calls; click.prevTick = st.ticks;
      if (click.pending && st.ticks >= click.pending.at) {
        pe = click.pending; click.pending = null;
        if (feed.calls !== pe.calls0) { click.byHook++; return; }                          /* the game hook saw this click: it has judged it */
        click.viaWatcher++; pe.info.via = "click watcher (the game hook did not see it)";
        if (!pe.info.ours) { pe.info.result = "not counted (an ocelot that is not the room's kitten)"; noteFeed(pe.info); }
        else judgeFeed(pe.info);
      }
      click.state = down === null ? "cannot read the use key" : click.crossReadable === false ? "cannot read what the crosshair is on" : "watching";
      if (down === null) return;
      var rising = down && (!click.useWas || st.ticks - click.lastAt >= 4);
      click.useWas = down;
      if (!rising) return;
      click.lastAt = st.ticks;
      e = crosshairOcelot(p);
      if (!e) return;
      held = heldInfo();
      click.seen++;
      info = { via: "click", ours: isOurKitten(e), held: held, tamed: tamedOf(e), creative: creativeMode(), n0: held ? held.n : 0, result: "" };
      if (info.tamed === null) info.tamed = st.kit.tamed;
      if (!held || !held.fish) { info.via = "click watcher"; info.result = !held ? "not counted (I cannot read what is in your hand)" : "not counted (no raw fish in your hand)"; noteFeed(info); return; }
      click.pending = { at: st.ticks + 2, calls0: callsBefore, info: info };
    }
    function installFeedHook() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { feed.state = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_EntityOcelot_interact$/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__aitherightFeed) return;
          var wrapped = function () {
            if (st.off || st.dup) return orig.apply(this, arguments);
            var pre = null, r;
            try { pre = feedBefore(arguments[0]); } catch (e) { feed.errors++; }
            r = orig.apply(this, arguments);
            try { if (pre) feedAfter(pre); } catch (e2) { feed.errors++; }
            return r;
          };
          wrapped.__aitherightFeed = true;
          H[k] = wrapped; feed.hooked.push(k);
        });
        feed.state = feed.hooked.length ? "hooked " + feed.hooked.join(", ") : "not found (no EntityOcelot.interact in the hook table), so the fish you carry are counted instead";
      } catch (e) { feed.state = "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    /** Every second near a room: where is the kitten, is it tamed (a message when you tame it); also the fish count when the feeding hook is missing. */
    function kittenTick(g, p, now) {
      var rm = roomFor(g), b, list, me = null, d, best = 1e9, i, k;
      if (!rm) return;
      b = rm.box;
      if (!st.hinted && p.x >= b.x0 && p.x <= b.x1 + 1 && p.z >= b.z0 && p.z <= b.z1 + 1 && p.y >= b.y0 && p.y <= b.y1 + 1) {
        st.hinted = true;
        say(S + "dThe kitten room. " + S + "7Hold raw fish (there is a chest of it at the far wall), stand still, and right-click the kitten with it: one try in three tames it. Then every fish you feed it gives you an Aitheright Shard.");
      }
      if (now - st.kit.at >= KITTEN_SCAN_MS * (st.ema > 200 ? 6 : st.ema > EMA_SLOW_MS ? 3 : 1) && now >= st.calmUntil) {                /* 3 or 6 times less often while the game is slow, not at all right after a stall */
        st.kit.at = now;
        if (Math.max(Math.abs(p.x - rm.centre.x), Math.abs(p.z - rm.centre.z)) <= 30) {
          var tk = perfNow(); list = ocelotsNear(b, 12); st.kit.found = list; lagPart("kitten scan", perfNow() - tk);
          if (list) {
            for (i = 0; i < list.length; i++) { k = list[i]; d = Math.hypot(k.x - p.x, k.z - p.z); if (d < best) { best = d; me = k; } }
            if (me && me.tamed === true && st.kit.seen && st.kit.tamed === false) say(S + "dYou tamed the kitten! " + S + "7From now on, every fish you feed it gives you an Aitheright Shard.");
            st.kit.seen = !!me; st.kit.tamed = me ? me.tamed : false;
            st.kit.near = !!me && me.tamed === true && best <= 5;
            if (st.tameCheckAt && now >= st.tameCheckAt) { st.tameCheckAt = 0; if (st.kit.tamed !== true) say(S + "cThe command did not make the kitten tame in this game (it is still wild). Tame it with raw fish instead: hold the fish, stand still, and right-click the kitten (one try in three works)."); }
          } else st.kit.near = false;
        }
      }
      if (!feed.hooked.length && click.state !== "watching" && st.kit.near && st.ticks % 2 === 0) {      /* no hook and no click watcher (its use key or crosshair cannot be read): a drop in the fish you carry, next to the tamed kitten, is a fed fish (survival only) */
        var fn = countFish();
        if (fn !== null) { if (st.fishPrev !== null && fn < st.fishPrev) addShards(st.fishPrev - fn); st.fishPrev = fn; }
      } else if (!st.kit.near) st.fishPrev = null;
    }
    /* ---- the red and blue of the shard ---- */
    var shardPaint = { state: "not tried", hooked: [], hits: 0, errors: 0, seen: 0 }, shardCache = typeof WeakMap === "function" ? new WeakMap() : null;
    function isShardStack(o) {
      var t = o.$stackTagCompound !== undefined ? o.$stackTagCompound : o.stackTagCompound, c, r = false;
      if (t == null) return false;                                          /* no NBT: not one of ours (this is also true of the model argument) */
      c = shardCache && shardCache.get(o);
      if (c && c.t === t) return c.r;
      try { r = jstr(ModAPI.util.wrap(o).getDisplayName()).replace(/\u00a7./g, "") === SHARD_NAME; } catch (e) { r = false; }
      shardPaint.seen++;
      if (shardCache) shardCache.set(o, { t: t, r: r });
      return r;
    }
    function shardColour() { return Math.floor(Date.now() / SHARD_FLIP_MS) % 2 ? SHARD_BLUE : SHARD_RED; }
    /** The colour the game draws an item with is the argument that is -1 (white) in RenderItem.renderModel; a Redsteel mod does the same for its items (the two mods leave each other's items alone). */
    function installShardPaint() {
      try {
        var H = ModAPI.hooks && ModAPI.hooks.methods;
        if (!H) { shardPaint.state = "unavailable (no hook table)"; return; }
        Object.keys(H).filter(function (k) { return /_RenderItem_renderModel/.test(k) && typeof H[k] === "function"; }).forEach(function (k) {
          var orig = H[k];
          if (orig.__aitherightPaint) return;
          var wrapped = function () {
            if (st.off || st.dup) return orig.apply(this, arguments);
            try {
              var a = arguments, ci = -1, i, o;
              for (i = 1; i < a.length; i++) if (a[i] === -1) { ci = i; break; }
              if (ci > 0) for (i = 1; i < a.length; i++) { o = a[i]; if (i !== ci && o && typeof o === "object" && isShardStack(o)) { a[ci] = shardColour(); shardPaint.hits++; break; } }
            } catch (e) { shardPaint.errors++; }
            return orig.apply(this, arguments);
          };
          wrapped.__aitherightPaint = true;
          H[k] = wrapped; shardPaint.hooked.push(k);
        });
        shardPaint.state = shardPaint.hooked.length ? "hooked " + shardPaint.hooked.length + " draw function(s)" : "unavailable (no RenderItem.renderModel in the hook table): the shard is plain nether quartz";
      } catch (e) { shardPaint.state = "failed: " + String(e && e.message || e).slice(0, 60); }
    }
    function kittenLines() {
      var out = [], p = posf(), best = null, bd = 1e9;
      st.gates.forEach(function (g) {
        if (!g.len) return;
        var F = courseFor(g)[g.len - 1], c, d;
        if (!F) return;
        c = centreOf(F); d = p ? Math.max(Math.abs(c.x - p.x), Math.abs(c.z - p.z)) : 0;
        if (d < bd) { bd = d; best = g; }
      });
      if (!best) out.push(S + "7Kitten room: no gate with a parkour yet (/realm build makes one; the room is at its finish island).");
      else {
        var rm = roomFor(best), list;
        out.push(S + "7Kitten room: " + (best.room === 1 ? "built" : best.room === 2 ? "not possible (no free side of the finish island)" : "not built yet (it is built when you come within " + ROOM_R + " blocks of the finish island, which is " + (best.n >= best.len ? "built" : "not built yet: you are at island " + best.best + " of " + best.len) + ")") +
          (rm ? "; doorway at x " + rm.door.x + ", y " + (rm.door.y + 1) + ", z " + rm.door.z : "") + ".");
        if (rm && best.room === 1) {
          list = ocelotsNear(rm.box, 12);
          out.push(S + "7Kitten: " + (list === null ? "I cannot read the entity list here, so I cannot tell." : !list.length ? "not found near the room (it may have wandered off or been lost): /realm kitten summon puts a new one in the room."
            : list.length + " found; the nearest: " + (list[0].tamed === true ? "TAMED" : list[0].tamed === false ? "wild" : "tamed? (unknown)") + " at x " + Math.floor(list[0].x) + ", y " + Math.floor(list[0].y) + ", z " + Math.floor(list[0].z) + "."));
        }
      }
      out.push(S + "7Feeding: " + feed.state + "; right-clicks on ocelots seen " + feed.clicks + ", on the kitten " + feed.ours + ", fish fed to the tamed kitten " + feed.fed + ", errors " + feed.errors + ".");
      out.push(S + "7Detectors: game hook " + (feed.hooked.length ? "found" : "NOT found") + "; click watcher: " + click.state + " (right-clicks on an ocelot seen " + click.seen + ": the game hook had " + click.byHook + ", the watcher judged " + click.viaWatcher +
        "); fish counter (survival): " + (feed.hooked.length ? "off" : "on") + ".");
      if (!feed.log.length) out.push(S + "7Last clicks on the kitten: none seen yet. Hold raw fish, look at the kitten and right-click it, then type /realm kitten again.");
      else feed.log.slice(-3).forEach(function (i) { out.push(S + "7  " + Math.round((Date.now() - i.t) / 1000) + " s ago: " + describeFeed(i)); });
      out.push(S + "7Aitheright Shards given so far: " + st.shards + ". Paint: " + shardPaint.state + "; painted " + shardPaint.hits + " times, errors " + shardPaint.errors + ". /realm report opens everything in a panel you can copy.");
      return out;
    }
    function playerUuid() {
      try {
        var t = ModAPI.player.getUniqueID().toString(), u = typeof t === "string" ? t : String(ModAPI.util.unstr(t && typeof t.getRef === "function" ? t.getRef() : t));
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(u) ? u : null;
      } catch (e) { return null; }
    }
    /** Makes the kitten yours at once (the command sets its owner, which is what taming does): the nearest ocelot within 6 blocks of you. */
    function tameKitten(p) {
      if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
      var uuid = playerUuid(), best = null, bd = 1e9, rmL;
      if (!uuid) { say(S + "cI cannot read your player id, so I cannot make the kitten yours. Tame it with raw fish instead (hold still, right-click it)."); return; }
      st.gates.forEach(function (g) {
        if (g.room !== 1) return;
        var rm = roomFor(g), list = rm && ocelotsNear(rm.box, 12), i, d;
        if (!list) { rmL = rm; return; }
        for (i = 0; i < list.length; i++) { d = Math.hypot(list[i].x - p.x, list[i].z - p.z); if (d < bd) { bd = d; best = list[i]; } }
      });
      if (best && best.tamed === true) { say(S + "7The kitten is already tamed."); return; }
      if (!best && !rmL) { say(S + "cI cannot find the kitten. Stand next to it first (within 5 blocks), or type /realm kitten to see where it is."); return; }
      if (best && bd > 5.5) { say(S + "cStand next to the kitten first: it is " + Math.round(bd) + " blocks away (it must be within 5)."); return; }
      try {
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback false");
        sendCmd("/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:\"" + uuid + "\"}");
        if (!st.feedbackOff) sendCmd("/gamerule sendCommandFeedback true");
        st.tameCheckAt = Date.now() + 5000;
        say(S + "dI sent the command that makes the kitten yours. " + S + "7If chat does not say \"You tamed the kitten!\" within 5 seconds it did not work in this game (in a real-game test the game did not show the change): then tame it with raw fish, hold still and right-click it." + (best ? "" : S + "7 (I cannot see the entity list: the command tames the nearest ocelot within 6 blocks of you.)"));
      } catch (e) { say(S + "cCould not tame the kitten: " + e); }
    }
    function kittenCommand(args, p) {
      var arg = String(args[1] || "").toLowerCase();
      if (arg === "debug") {
        var dv = String(args[2] || "").toLowerCase();
        if (dv === "on" || dv === "off") st.debugKit = dv === "on";
        say(S + "7Kitten debug (every right-click on an ocelot is printed as it is judged): " + (st.debugKit ? S + "aon" : S + "coff") + S + "7. /realm kitten debug on or off.");
        return;
      }
      if (arg === "tame") { tameKitten(p); return; }
      if (arg !== "summon") { kittenLines().forEach(say); return; }
      if (!inWorld() || !p) { say(S + "cJoin a world first."); return; }
      var best = null, bd = 1e9, rm;
      st.gates.forEach(function (g) {
        if (g.room !== 1) return;
        var r = roomFor(g), d = r ? Math.max(Math.abs(r.centre.x - p.x), Math.abs(r.centre.z - p.z)) : 1e9;
        if (d < bd) { bd = d; best = g; }
      });
      if (!best || bd > 24) { say(S + "cStand in or next to the kitten room first (within 24 blocks of it)."); return; }
      if (st.building || st.queue.length) { say(S + "cA build is running: wait until it is done."); return; }
      rm = roomFor(best);
      var list = ocelotsNear(rm.box, 12);
      if (list && list.length) { say(S + "7There is already a kitten near the room. Type /realm kitten to see where."); return; }
      startRoom(best, true);
    }
    /** Everything the mod knows, as plain text. Each part is looked up on its own so that one thing that cannot be read never hides the rest. */
    function reportText() {
      var o = [], p = posf(), safe = function (f, d) { try { return f(); } catch (e) { return d; } }, H = safe(function () { return ModAPI.hooks.methods; }, null), keys = H ? safe(function () { return Object.keys(H); }, []) : [];
      o.push("SKY REALM " + VERSION + " REPORT  (click here, press Cmd+A then Cmd+C, and paste it to Claude)");
      o.push("world: " + (inWorld() ? "joined" : "NOT joined") + "; you at " + (p ? Math.floor(p.x) + " " + Math.floor(p.y) + " " + Math.floor(p.z) : "unknown") + "; creative: " + creativeMode() + "; render distance: " + renderChunks() + "; game speed: " + Math.round(st.ema) + " ms per tick");
      o.push("hand: " + JSON.stringify(heldInfo()) + "; fish carried: " + countFish() + "; use key: " + safe(function () { return toBool(ModAPI.mc.gameSettings.keyBindUseItem.isKeyDown()); }, "unreadable") + "; crosshair entity: " + safe(function () { var e = ModAPI.mc.objectMouseOver.entityHit; return e ? (ocelotCls && ocelotCls.instanceOf(rawOf(e)) ? "an ocelot" : "something else") : "none"; }, "unreadable"));
      st.gates.forEach(function (g, i) {
        var rm = g.len ? roomFor(g) : null, list = rm && g.room === 1 ? ocelotsNear(rm.box, 12) : undefined;
        o.push("gate " + (i + 1) + ": x " + g.x + " y " + g.y + " z " + g.z + (g.portal ? " (portal)" : "") + "; parkour " + g.best + "/" + g.len + " built to " + g.n + "; room: " + (g.room === 1 ? "built" : g.room === 2 ? "no space" : "not yet") +
          (rm ? "; box x " + rm.box.x0 + ".." + rm.box.x1 + " z " + rm.box.z0 + ".." + rm.box.z1 + " y " + rm.box.y0 + ".." + rm.box.y1 + ", doorway " + rm.door.x + " " + (rm.door.y + 1) + " " + rm.door.z : "") +
          (list === undefined ? "" : list === null ? "; entities: cannot read" : "; ocelots there: " + (list.length ? list.map(function (k) { return (k.tamed === true ? "TAMED" : k.tamed === false ? "wild" : "tamed?") + " '" + k.name + "' at " + Math.floor(k.x) + " " + Math.floor(k.y) + " " + Math.floor(k.z); }).join(", ") : "none")));
      });
      o.push("entity list: " + safe(function () { return ModAPI.world.loadedEntityList.size() + " entities"; }, "unreadable") + "; EntityOcelot class: " + (ocelotCls === undefined ? "not looked up yet" : ocelotCls ? "found" : "NOT found"));
      o.push("hook table: " + keys.length + " functions; with 'Ocelot' in the name: " + keys.filter(function (k) { return /Ocelot/.test(k); }).slice(0, 14).join(", ") + "; ending _EntityOcelot_interact: " + (keys.filter(function (k) { return /_EntityOcelot_interact$/.test(k); }).join(", ") || "NONE"));
      o.push("feeding: " + feed.state + "; clicks the game hook saw " + feed.clicks + " (" + feed.calls + " calls; on the kitten " + feed.ours + "), fish counted " + feed.fed + ", errors " + feed.errors);
      o.push("click watcher: " + click.state + "; use key readable: " + click.useReadable + "; crosshair readable: " + click.crossReadable + "; right-clicks on an ocelot seen " + click.seen + " (the hook had " + click.byHook + ", the watcher judged " + click.viaWatcher + ")");
      o.push("shards given: " + st.shards + "; waiting to be given: " + st.shardsPending + "; paint: " + shardPaint.state + ", painted " + shardPaint.hits + ", errors " + shardPaint.errors);
      o.push("lag meter:"); lagLines().slice(1).forEach(function (l) { o.push("  " + l.replace(/\u00a7./g, "")); });
      o.push("switched off: " + st.off + "; another copy found: " + (st.dup || "no") + "; first copy running: " + (typeof window !== "undefined" ? window.__skyRealmRunning : "unknown"));
      o.push("last clicks (newest last):");
      if (!feed.log.length) o.push("  none seen yet");
      feed.log.forEach(function (i) { o.push("  " + Math.round((Date.now() - i.t) / 1000) + " s ago: " + describeFeed(i)); });
      return o.join("\n");
    }
    var reportKeyHooked = false;
    function closeReport() { try { var e = document.getElementById("realm-report"); if (e && e.parentNode) e.parentNode.removeChild(e); } catch (e2) { /* ignore */ } }
    function openReport() {
      try {
        var text = reportText();
        closeReport();
        try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
        var ov = document.createElement("div"); ov.id = "realm-report";
        ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;font:12px monospace;color:#eee";
        var box = document.createElement("div");
        box.style.cssText = "background:#222;border:3px solid #888;width:min(820px,95vw);max-height:92vh;overflow:auto;padding:12px";
        var pre = document.createElement("pre");
        pre.textContent = text; pre.style.cssText = "white-space:pre-wrap;word-break:break-all;user-select:text;-webkit-user-select:text;margin:6px 0;color:#eee";
        var btn = document.createElement("button"); btn.textContent = "Close"; btn.style.cssText = "font:inherit;padding:4px 12px;cursor:pointer";
        btn.addEventListener("click", closeReport);
        box.appendChild(pre); box.appendChild(btn); ov.appendChild(box); document.body.appendChild(ov);
        if (!reportKeyHooked && typeof window !== "undefined" && window.addEventListener) {
          reportKeyHooked = true;
          window.addEventListener("keydown", function (e) { if (e.code === "Escape" && document.getElementById("realm-report")) { closeReport(); e.preventDefault(); e.stopPropagation(); } }, true);
        }
        say(S + "7Report panel opened: click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes it.");
      } catch (err) { say(S + "cCould not open the report panel (" + err + ")."); reportText().split("\n").forEach(function (l) { say(S + "7" + l); }); }
    }
    function shardCommand(arg) {
      if (!inWorld()) { say(S + "cJoin a world first."); return; }
      var n = Math.max(1, Math.min(64, parseInt(arg, 10) || 1));
      if (sendShards(n, false)) say(S + "dHere " + (n === 1 ? "is an Aitheright Shard" : "are " + n + " Aitheright Shards") + ". " + S + "7It paints red and blue; if it looks like plain white quartz, type /realm kitten and read the Paint line.");
      else say(S + "cCould not give the shard(s).");
    }
    function playHud(g) {
      var txt = "Sky Parkour: island " + g.best + "/" + g.len + (g.cp ? "  checkpoint " + Math.floor(g.cp / CP_EVERY) + "/" + cpCount(g) : "  no checkpoint yet") + "  falls " + st.falls + (g.fin ? "  FINISHED" : "") +
        (st.building && st.building.kind === "ext" ? "  (building ahead)" : st.building && st.building.kind === "room" ? "  (building the kitten room)" : "");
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

    function tickBody() {
      try {
        if (!inWorld()) { st.wasIn = false; st.ticks = 0; st.queue = []; st.pieces = []; st.building = null; st.inRealm = null; st.lastMs = 0; hud(null); return; }
        var now = Date.now();
        if (!st.wasIn) {
          st.wasIn = true; st.ticks = 0; st.queue = []; st.pieces = []; st.building = null; st.inGate = 0; st.cooldown = 60; st.armed = false; st.inRealm = null; st.inRealmTicks = 0; st.belowTicks = 0;
          st.lastMs = 0; st.ema = 50; st.calmUntil = 0; st.nextAt = 0; st.stalls = 0; st.falls = 0; hud(null);
          st.kit = { seen: false, tamed: false, found: null, at: 0, near: false }; st.fishPrev = null; st.shardsPending = 0; st.hinted = false; click.pending = null; click.useWas = false;                 /* a new world: the kitten of the last one is not this one's */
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
          lagGap(now - st.lastMs, now);
          if (st.watch > 0) { if (now - st.lastMs > st.winMax) st.winMax = now - st.lastMs; if (--st.watch === 0) judgeWindow(now); }          /* the gaps between the next two game ticks after a build command are what that command did to the game */
          st.ema = st.ema * 0.9 + gap * 0.1;
          if (gap > STALL_MS) { st.calmUntil = now + CALM_MS; st.stalls++; }
        }
        st.lastMs = now;
        flushShards(now);
        var p = posf();
        /* ---- building (the first part, or the next islands of the course): only while you are within reach of what it builds (the land around you is loaded); one command at a time,
                waiting after each according to its size (3 or 6 times longer while the game is slow), holding back for 3 seconds after a stall, but never for more than MAX_HOLD_MS ---- */
        if (st.building) {
          var b = st.building, g0 = b.gate, near = !!p && b.pts.every(function (q) { return Math.max(Math.abs(p.x - q.x), Math.abs(p.z - q.z)) <= b.maxDist; });
          if (!near && !st.paused) { st.paused = true; if (b.kind === "init") say(S + "eThe build is paused: go back to the middle of the gate (the game only builds on land it has loaded)."); }
          if (near && st.paused) { st.paused = false; if (b.kind === "init") say(S + "aBuilding again."); }
          var holding = false;
          if (!st.paused && (st.pieces.length || st.queue.length)) {
            var slow = st.ema > EMA_SLOW_MS, calm = now < st.calmUntil, factor = st.ema > 200 ? 6 : slow ? 3 : 1;
            if (now >= st.nextAt && (!calm || now - st.nextAt > MAX_HOLD_MS)) {
              var cmd, lastPiece = true, parts;
              if (st.pieces.length) { cmd = st.pieces.shift(); lastPiece = !st.pieces.length; }
              else { cmd = st.queue.shift(); parts = splitFill(cmd, st.cap); if (parts.length > 1) { cmd = parts.shift(); st.pieces = parts; lastPiece = false; } }
              if (lastPiece) b.done++;                                            /* a command that was cut into pieces counts as done when its last piece is sent */
              judgeWindow(now);
              var tb = perfNow(); try { sendCmd(cmd); st.sent++; } catch (e) { say(S + "cSky Realm: " + e); } lagPart("build command", perfNow() - tb);
              st.lastBuildAt = now; st.winMax = 0; st.watch = 2;
              st.nextAt = now + waitFor(cmd) * factor;
              if (!g0.ready && b.done >= b.readyIdx) {               /* the ground gate, the main island and the return gate exist: the gate works now */
                g0.ready = true; saveGates(); st.armed = false;
                say(g0.portal ? S + "aThe portal works now! Step back, then walk up to the blue and hold still for a second to go up. " + S + "7The trees, the chest and the first islands are still being built: stay near the portal."
                  : S + "aThe gate works now! Step out of it and back in, and hold still, to go up. " + S + "7The trees, the chest and the first islands are still being built: stay near the gate.");
              }
            } else if (slow || calm) {
              holding = true;
              if (now - st.noteAt > 20000) { st.noteAt = now; say(S + "7Waiting for the game to catch up (" + (st.queue.length + st.pieces.length) + " commands left)..."); }
            }
          }
          if (!st.queue.length && !st.pieces.length) {
            judgeWindow(now); st.building = null; st.paused = false; endFeedback();
            if (b.kind === "init") {
              g0.built = true; g0.ready = true; g0.n = b.courseN; saveGates(); st.armed = false;     /* you may still be standing in the gate: it arms when you step out */
              say(g0.portal ? S + "aThe Sky Realm is ready! Step back, then walk up to the blue and hold still for a second." + (g0.len ? " The parkour starts at the east edge of the big island." : "")
                : S + "aThe Sky Gate is ready! Step out of it, then walk back in and hold still for a second." + (g0.len ? " The parkour starts at the east edge of the big island." : ""));
              hud(g0.portal ? "Sky Realm ready! Step back, then walk up to the blue and hold still." : "Sky Realm ready! Step out of the gate, then walk back in and hold still.", "#2e7d32", now + HUD_DONE_MS);
              if (st.buildWorst >= 500) say(S + "7The game froze for up to " + (st.buildWorst / 1000).toFixed(1) + " s while building (build step " + (st.cap || "whole") + " blocks). If it is too laggy: /realm size 16, or /realm lag for numbers.");
            } else if (b.kind === "room") {
              g0.room = 1; saveGates();
              say(b.kittenOnly ? S + "aThe new kitten is in the room." : S + "aThe kitten room is ready, right next to the finish island: walk through the doorway. " + S + "7Hold raw fish (a chest of it stands at the far wall), stand still, and right-click the kitten with it.");
            } else { g0.n = Math.max(g0.n, b.upTo); saveGates(); }
          } else if (b.kind === "init") {
            if (st.paused) hud("Sky Realm: PAUSED - go back to the middle of the gate (" + b.done + "/" + b.total + ")", "#b71c1c");
            else if (holding) hud("Sky Realm: waiting for the game to catch up (" + b.done + "/" + b.total + ")", "#e65100");
            else hud("Sky Realm: building " + b.done + "/" + b.total + (g0.ready ? " (the gate already works)" : "") + (st.buildWorst >= 400 ? "  [worst freeze " + (st.buildWorst / 1000).toFixed(1) + " s, step " + st.cap + " blocks]" : ""), "#37474f");
          }
        } else if (st.hudUntil && now > st.hudUntil) hud(null);
        if (!p) return;
        if (st.cooldown > 0) st.cooldown--;
        if (st.catchCd > 0) st.catchCd--;
        /* ---- a redsteel portal: only looked for while a bucket is in your hand (and for a few seconds after), a few times a second ---- */
        if (st.ticks % 5 === 0 && heldBucket()) st.armedUntil = now + ARM_MS;
        if (!st.building && !st.queue.length && now < st.armedUntil && now - st.scanAt >= SCAN_EVERY_MS) { st.scanAt = now; var tp = perfNow(); scanPortal(p, false); lagPart("portal scan", perfNow() - tp); }
        /* ---- the gates on the ground (a quartz gate, or the blue of a redsteel portal) and the return gate in the realm ---- */
        var inAny = null, up = false;
        st.gates.forEach(function (g) {
          if (!g.ready) return;
          if (g.portal ? inPortalZone(g.portal, p.x, p.y, p.z) : inOpening(g, p.x, p.y, p.z)) { inAny = g; up = true; }
          else { var rg = realmReturnGate(g.x, g.z, g.ry); if (inOpening(rg, p.x, p.y, p.z)) { inAny = g; up = false; } }
        });
        if (inAny) {
          if (st.cooldown <= 0 && st.armed) {
            st.inGate++;
            if (st.inGate === 1 && st.ticks - st.lastHint > 200) { st.lastHint = st.ticks; say(S + (inAny.portal && up ? "7Hold still at the blue for a second..." : "7Hold still in the gate for a second...")); }
            if (st.inGate >= GATE_TICKS) {
              st.inGate = 0;
              if (up) { if (inAny.portal) { inAny.side = portalSide(inAny.portal, p.x, p.z); saveGates(); } goUp(inAny); } else goDown(inAny);
            }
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
            if (st.safe && now - st.safeAt >= SAFE_EVERY_MS) applySafe(now);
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
            if (st.inRealm === gR && st.ticks % 10 === 0) { var te = perfNow(); maybeExtend(gR, p, now); lagPart("course check", perfNow() - te); }
            if (st.inRealm === gR && st.ticks % 10 === 5) maybeBuildRoom(gR, p);
            if (st.inRealm === gR && gR.room === 1) {
              kittenTick(gR, p, now);
              var rmC = roomFor(gR);
              if (rmC && Math.max(Math.abs(p.x - rmC.centre.x), Math.abs(p.z - rmC.centre.z)) <= 14) { var tc = perfNow(); clickTick(p); lagPart("click watcher", perfNow() - tc); }
            }
            if (st.inRealm === gR && gR.len && gR.built && (!st.building || st.building.kind === "ext" || st.building.kind === "room")) playHud(gR);
          } else { st.safeAt = 0; if (st.hudPlay) hud(null); }
        } else { st.inRealmTicks = 0; st.belowTicks = 0; st.inRealm = null; st.safeAt = 0; if (st.hudPlay) hud(null); }
      } catch (e) { /* never break the game loop */ }
    }
    ModAPI.addEventListener("update", function () { var t0 = perfNow(); if (st.dup) dupTick(); else if (!st.off) tickBody(); lagNote(perfNow() - t0); });

    installFeedHook();
    installShardPaint();
    try { setTimeout(dupCheck, 2500); } catch (e) { /* no timers: no check */ }
    banner(st.off ? "Sky Realm " + VERSION + " loaded but SWITCHED OFF (type /realm on)" : "Sky Realm " + VERSION + " loaded. Stand on open ground and type /realm build", !st.off);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Realm] failed to start", err);
    banner("Sky Realm failed to start: " + err, false);
  }
})();
