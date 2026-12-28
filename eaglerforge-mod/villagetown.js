/*
 * Villagetown builder - an EaglerForge (Injector build) mod. One file, no dependencies.
 * Builds "Villagetown" from Diary of an 8-Bit Warrior: a big walled plains village with houses, shops,
 * and the named buildings (town hall, school, blacksmith for Leaf, bakery for Stump's family, Runt's,
 * Steve's and Mike's houses), plus a "Command Block Hall" at the spawn point.
 *
 * INSTALL: main menu or pause menu -> "Mods" -> "Add New" (paste this file's URL, ending in ?v=1)
 *          or "Upload" (pick this file). Then enter a world. A green banner says "Villagetown builder loaded".
 *
 * USE (type in chat; nothing is sent to the server, cheats must be ON):
 *   /villagetown                         help
 *   /villagetown start [small|medium|full]   small 30 plots, medium 120, full 500 (default full)
 *   /villagetown yes                     confirm a start within 30 seconds
 *   /villagetown pause | resume | stop | status | reset
 *   /villagetown speed <1-6>             commands sent per game tick (default 2)
 *   /villagetown hall                    build the Command Block Hall at the village centre
 * WARNING: this EDITS the world (clears trees and terrain, builds blocks). Use a NEW world.
 *
 * HOW IT WORKS: the mod can only talk to the game by chat commands (ModAPI.player.sendChatMessage).
 * Every command is cut at 100 characters, "/fill" is limited to 32768 blocks, and in 1.8 /fill and
 * /setblock only work inside LOADED chunks (about the render distance around you). So the village is built
 * LAZILY: once a second the mod reads your position and queues the plots and wall pieces whose centre is
 * within BUILD_RADIUS (48) blocks; it sends at most COMMANDS_PER_SECOND (4) commands per second of REAL time (never catching up after a lag spike). Walk around
 * to grow the village. Command blocks in the hall ALSO only run inside loaded chunks.
 *
 * Verified from the Injector docs/source: update event every client tick, sendchatmessage event with
 * ev.preventDefault, ModAPI.player.posX/posY/posZ (VClip tutorial), ModAPI.javaClient.$theWorld/$thePlayer
 * (core/postinit.js), ModAPI.displayToChat. Everything marked UNVERIFIED below could not be confirmed.
 */
(function () {
  "use strict";

  var VERSION = "v16";
  var STORE_PREFIX = "villagetown.v1.";
  var BUILD_RADIUS = 48;        // plots/wall pieces whose centre is nearer than this get queued
  var COMMANDS_PER_SECOND = 4;  // default speed: real-time rate, so a laggy game is never flooded
  var MAX_SPEED = 20;
  var PLOT = 16;                // plot size (blocks)
  var QUEUE_MAX = 8;            // never hold more than this many queued units
  var CONFIRM_MS = 30000;
  var RESUME_FRESH_MS = 30 * 60 * 1000;   // a village saved less than this long ago continues by itself after a reload
  var TOUR_WAIT_MS = 9000;       // after a teleport: time for the game to load or generate the chunks around you
  var TOUR_SETTLE_MS = 6000;     // after you start to fall (the land under you loaded) wait this long for the chunks around you
  var TOUR_WAIT_MAX_MS = 90000;  // never wait longer than this for the land to load at one stop
  var TOUR_STOP_MAX_MS = 150000; // never stay longer than this at one stop
  var SAFE_RADIUS = 22;         // used when the render distance cannot be read: fine for a render distance of 2 chunks or more
  var HALL_KEY = STORE_PREFIX + "hall";   // progress of an unfinished hall, so a page reload does not lose it
  var HALL_FRESH_MS = 30 * 60 * 1000;     // an unfinished hall record older than this is ignored
  var HALL_REACH = 60;          // hall command blocks only target blocks this close to the hall (loaded area)
  var VERIFY_DELAY_MS = 1500;    // after a unit's last command: the client needs this long to see the block updates
  var VERIFY_RETRY_MS = 5000;    // wait between two attempts to build a unit that did not verify
  var VERIFY_TRIES = 3;          // attempts per unit, then it goes into the "failed" list
  var VERIFY_NULL_RECHECK_MS = 2500;   // the sentinel chunk is not readable (not loaded on the client): look again after this
  var VERIFY_NULL_MS = 45000;    // ...for at most this long, then the unit counts as a failed attempt
  var MAX_SENTINELS = 8;
  var SIZES = { small: { cols: 6, rows: 5 }, town: { cols: 9, rows: 9 }, medium: { cols: 12, rows: 10 }, full: { cols: 25, rows: 20 } };
  var DEFAULT_CROWD = 3;        // villagers per house (shops, streets and landmarks get a crowd too): /villagetown villagers 0-6
  var MAX_CROWD = 6;
  var DEFAULT_SIZE = "town";           // 49 houses, 8 shops, 7 named buildings, a 150 x 150 block walled village

  // On-screen status box so a failed start is visible without opening the console (same as warrior-diary).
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

  // =====================================================================================
  // Pure part 1: command descriptions. A command is a small object so it can be printed
  // with absolute coordinates (chat) or with "~" coordinates (inside a command block).
  // Block names and data values are Minecraft 1.8 ones.
  // =====================================================================================
  function F(x1, y1, z1, x2, y2, z2, block, data, mode) {
    return { t: "fill", a: [x1, y1, z1, x2, y2, z2], b: block, d: data || 0, m: mode || "" };
  }
  function B(x, y, z, block, data, nbt) { return { t: "set", a: [x, y, z], b: block, d: data || 0, nbt: nbt || "" }; }
  function RAW(s) { return { t: "raw", s: s }; }
  /** alts: NBT strings, longest first; the first one that makes the command fit in 100 characters is used. */
  /** Drops repeated [x, z] spots (small buildings make several of the wanted spots coincide) and any in `taken`. */
  function distinctSpots(list, taken) {
    var seen = {}, out = [];
    (taken || []).forEach(function (t) { seen[t[0] + "," + t[1]] = 1; });
    list.forEach(function (sp) { var k = sp[0] + "," + sp[1]; if (!seen[k]) { seen[k] = 1; out.push(sp); } });
    return out;
  }
  /** A villager standing still (NoAI keeps a crowd cheap for a laggy game) that never despawns. prof 0-4. */
  function villager(x, y, z, prof) { return SM(x, y, z, ["{Profession:" + (prof % 5) + ",NoAI:1b,PersistenceRequired:1b}"]); }
  function SM(x, y, z, alts) { return { t: "summon", a: [x + 0.5, y, z + 0.5], alts: alts }; }

  function fillVolume(c) {
    var a = c.a;
    return (Math.abs(a[3] - a[0]) + 1) * (Math.abs(a[4] - a[1]) + 1) * (Math.abs(a[5] - a[2]) + 1);
  }

  /** How many "command slots" a command costs: a big /fill makes the game rewrite and re-draw thousands of blocks,
   *  so it waits longer (1000 blocks = one extra slot). Everything else costs 1. */
  function commandCost(cmd) {
    var m = /^\/fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)/.exec(cmd);
    if (!m) return 1;
    var v = (Math.abs(m[4] - m[1]) + 1) * (Math.abs(m[5] - m[2]) + 1) * (Math.abs(m[6] - m[3]) + 1);
    return 1 + Math.floor(v / 1000);
  }

  function coord(v, base, i) {
    if (!base) return String(v);
    var d = v - base[i];
    return d === 0 ? "~" : "~" + d;
  }
  /** Text of one command. base = null: "/..." with absolute coordinates; base = [x,y,z]: no slash, "~" coordinates. */
  function render(c, base, altIndex) {
    var s;
    if (c.t === "raw") return c.s;
    var a = c.a.map(function (v, i) { return coord(v, base, i % 3); });
    if (c.t === "fill") {
      s = "fill " + a.join(" ") + " " + c.b;
      if (c.m) s += " " + c.d + " " + c.m; else if (c.d) s += " " + c.d;
    } else if (c.t === "set") {
      s = "setblock " + a.join(" ") + " " + c.b;
      if (c.nbt) s += " " + c.d + " replace " + c.nbt; else if (c.d) s += " " + c.d;
    } else {
      s = "summon Villager " + a.join(" ") + " " + c.alts[altIndex || 0];
    }
    return base ? s : "/" + s;
  }
  /** Best rendering that is <= 100 characters, or null (the caller counts it as skipped). */
  function renderFit(c, base) {
    if (c.t === "fill" && fillVolume(c) > 32768) return null;
    var n = c.t === "summon" ? c.alts.length : 1;
    for (var i = 0; i < n; i++) {
      var s = render(c, base, i);
      if (s.length <= 100 && s.indexOf("§") < 0) return s;
    }
    return null;
  }
  function renderAll(cmds, base) {
    var out = [], skipped = 0;
    cmds.forEach(function (c) { var s = renderFit(c, base); if (s) out.push(s); else skipped++; });
    return { out: out, skipped: skipped };
  }

  // =====================================================================================
  // Pure part 2: the layout.
  // origin = the player's block position (feet) when /villagetown start was typed.
  // Ground level gy = origin.y - 1 (the block under the player's feet); everything is levelled to it.
  // Grid: cols x rows plots of 16x16. Plot (cc,rr) = centre plot, its centre is exactly the origin x/z.
  // Plots in the centre column / row are STREET plots (gate roads); the centre one is the SQUARE (well + hall).
  // =====================================================================================
  var LANDMARKS = {
    "-1,-1": { key: "townhall", name: "Town Hall", w: 12, d: 12, h: 6, wall: ["stonebrick", 0], roof: ["quartz_block", 0], npc: "Mayor", prof: 1 },
    "1,-1": { key: "school", name: "School", w: 12, d: 10, h: 5, wall: ["brick_block", 0], roof: ["stonebrick", 0], npc: "Urf", prof: 1 },
    "-1,1": { key: "smith", name: "Blacksmith", w: 9, d: 9, h: 5, wall: ["cobblestone", 0], roof: ["cobblestone", 0], npc: "Leaf", prof: 3 },
    "1,1": { key: "bakery", name: "Bakery", w: 9, d: 9, h: 4, wall: ["sandstone", 0], roof: ["planks", 2], npc: "Stump", prof: 4 },
    "-2,-1": { key: "runt", name: "Runt's House", w: 7, d: 7, h: 4, wall: ["planks", 0], roof: ["planks", 1], npc: "Runt", prof: 0 },
    "2,-1": { key: "steve", name: "Steve's House", w: 9, d: 9, h: 5, wall: ["log", 0], roof: ["planks", 1], npc: "Steve", prof: 0 },
    "-2,1": { key: "mike", name: "Mike's House", w: 7, d: 7, h: 4, wall: ["mossy_cobblestone", 0], roof: ["planks", 1], npc: "Mike", prof: 0 }
  };

  function hash(c, r) {
    var h = Math.imul(c + 1, 73856093) ^ Math.imul(r + 1, 19349663);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function makeLayout(origin, sizeName) {
    var sz = SIZES[sizeName] || SIZES.full;
    var cols = sz.cols, rows = sz.rows, cc = Math.floor(cols / 2), rr = Math.floor(rows / 2);
    var ox = origin.x, oy = origin.y, oz = origin.z, gy = oy - 1;
    var x0 = ox - cc * PLOT - PLOT / 2, z0 = oz - rr * PLOT - PLOT / 2;
    var plots = [], c, r, counts = { house: 0, shop: 0, landmark: 0, street: 0, square: 0 };
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        var p = { type: "plot", id: "p" + c + "_" + r, c: c, r: r, x0: x0 + c * PLOT, z0: z0 + r * PLOT };
        p.x1 = p.x0 + PLOT - 1; p.z1 = p.z0 + PLOT - 1;
        p.cx = p.x0 + PLOT / 2; p.cz = p.z0 + PLOT / 2;
        var h = hash(c, r), lm = LANDMARKS[(c - cc) + "," + (r - rr)];
        if (c === cc && r === rr) p.kind = "square";
        else if (c === cc || r === rr) p.kind = "street";
        else if (lm) { p.kind = "landmark"; p.lm = lm; }
        else if (h % 100 < 14) { p.kind = "shop"; p.h = h; }
        else { p.kind = "house"; p.h = h; p.size = [7, 9, 11][(h >>> 7) % 3]; }
        counts[p.kind]++;
        plots.push(p);
      }
    }
    var gridX1 = x0 + cols * PLOT - 1, gridZ1 = z0 + rows * PLOT - 1;
    // Wall ring: 2 thick, 1 block gap outside the grid. Pieces are <= 16 long.
    var WX0 = x0 - 3, WX1 = gridX1 + 3, WZ0 = z0 - 3, WZ1 = gridZ1 + 3;
    var walls = [], n = 0, x, z;
    function addWall(side, ax0, az0, ax1, az1) {
      walls.push({ type: "wall", id: "w" + (n++), side: side, x0: ax0, z0: az0, x1: ax1, z1: az1, cx: (ax0 + ax1) / 2, cz: (az0 + az1) / 2 });
    }
    for (x = WX0; x <= WX1; x += PLOT) addWall("N", x, WZ0, Math.min(x + PLOT - 1, WX1), WZ0 + 1);
    for (x = WX0; x <= WX1; x += PLOT) addWall("S", x, WZ1 - 1, Math.min(x + PLOT - 1, WX1), WZ1);
    for (z = WZ0 + 2; z <= WZ1 - 2; z += PLOT) addWall("W", WX0, z, WX0 + 1, Math.min(z + PLOT - 1, WZ1 - 2));
    for (z = WZ0 + 2; z <= WZ1 - 2; z += PLOT) addWall("E", WX1 - 1, z, WX1, Math.min(z + PLOT - 1, WZ1 - 2));
    // Gates: 6 wide, centred on the town centre, one per side.
    var gates = [
      { side: "N", x0: ox - 3, x1: ox + 2, z0: WZ0, z1: WZ0 + 2 },
      { side: "S", x0: ox - 3, x1: ox + 2, z0: WZ1 - 2, z1: WZ1 },
      { side: "W", x0: WX0, x1: WX0 + 2, z0: oz - 3, z1: oz + 2 },
      { side: "E", x0: WX1 - 2, x1: WX1, z0: oz - 3, z1: oz + 2 }
    ];
    var units = plots.concat(walls), byId = {};
    units.forEach(function (u) { byId[u.id] = u; });
    return {
      origin: { x: ox, y: oy, z: oz }, gy: gy, sizeName: SIZES[sizeName] ? sizeName : "full", cols: cols, rows: rows, cc: cc, rr: rr,
      plots: plots, walls: walls, gates: gates, units: units, byId: byId, counts: counts,
      grid: { x0: x0, z0: z0, x1: gridX1, z1: gridZ1 },
      bounds: { x0: WX0, z0: WZ0, x1: WX1, z1: WZ1 },
      hallRect: { x0: ox - 10, x1: ox + 9, z0: oz - 10, z1: oz + 9 }   // 20 x 20 outer size, 18 x 18 inside
    };
  }

  // ---------- building blocks ----------
  /** Terraform one rectangle to ground level gy: air above (up to +13), dirt below (6 deep), gravel, then grass inside. */
  function terraform(gy, rect, grassRect) {
    var c = [];
    if (rect.x1 < rect.x0 || rect.z1 < rect.z0) return c;
    c.push(F(rect.x0, gy + 1, rect.z0, rect.x1, gy + 13, rect.z1, "air"));
    c.push(F(rect.x0, gy - 6, rect.z0, rect.x1, gy - 1, rect.z1, "dirt", 0, "keep"));
    c.push(F(rect.x0, gy, rect.z0, rect.x1, gy, rect.z1, "gravel"));
    if (grassRect) {
      var g = { x0: Math.max(grassRect.x0, rect.x0), x1: Math.min(grassRect.x1, rect.x1), z0: Math.max(grassRect.z0, rect.z0), z1: Math.min(grassRect.z1, rect.z1) };
      if (g.x1 >= g.x0 && g.z1 >= g.z0) c.push(F(g.x0, gy, g.z0, g.x1, gy, g.z1, "grass"));
    }
    return c;
  }

  /** Cut the strip that overlaps the hall off a plot rectangle (the hall must never be cleared by a plot). */
  function trimToHall(rect, hall) {
    var r = { x0: rect.x0, x1: rect.x1, z0: rect.z0, z1: rect.z1 };
    if (r.x1 < hall.x0 || r.x0 > hall.x1 || r.z1 < hall.z0 || r.z0 > hall.z1) return r;
    var xCovered = hall.x0 <= r.x0 && hall.x1 >= r.x1;
    if (xCovered) {
      if (hall.z0 <= r.z0) r.z0 = hall.z1 + 1; else r.z1 = hall.z0 - 1;
    } else {
      if (hall.x0 <= r.x0) r.x0 = hall.x1 + 1; else r.x1 = hall.x0 - 1;
    }
    return r;
  }

  /** Sign text as JSON inside NBT. UNVERIFIED in the real game (1.8 signs take JSON in Text1). */
  function signNbt(text) { return '{Text1:"{\\"text\\":\\"' + text + '\\"}"}'; }

  /**
   * A hollow wooden-style building. w along x, d along z, h wall height. Door on the south side (z max).
   * Door data values are kept simple on purpose: lower half data 1, upper half data 8. UNVERIFIED which way
   * it faces or whether the hinge is on the left or right; either way it is a door in a doorway.
   */
  function boxCmds(gy, fx, fz, w, d, h, wall, roof) {
    var x2 = fx + w - 1, z2 = fz + d - 1, c = [], i, dx = fx + Math.floor(w / 2), mz = fz + Math.floor(d / 2);
    // hollow = solid shell on all six faces with air inside, so start AT ground level gy: the bottom face is the
    // floor row, and the door, torches and crafting table at gy+1 stand inside the shell, not in it.
    c.push(F(fx, gy, fz, x2, gy + h, z2, wall[0], wall[1], "hollow"));
    c.push(F(fx + 1, gy, fz + 1, x2 - 1, gy, z2 - 1, "planks", 0));
    var layers = Math.min(3, Math.floor((Math.min(w, d) + 1) / 2));
    for (i = 0; i < layers; i++) c.push(F(fx - 1 + i, gy + h + 1 + i, fz - 1 + i, x2 + 1 - i, gy + h + 1 + i, z2 + 1 - i, roof[0], roof[1]));
    c.push(B(dx, gy + 1, z2, "wooden_door", 1));
    c.push(B(dx, gy + 2, z2, "wooden_door", 8));
    c.push(B(fx, gy + 2, mz, "glass_pane"));
    c.push(B(x2, gy + 2, mz, "glass_pane"));
    c.push(B(dx, gy + 2, fz, "glass_pane"));
    c.push(B(fx + 1, gy + 2, z2, "glass_pane"));
    c.push(B(x2 - 1, gy + 2, z2, "glass_pane"));
    c.push(B(dx + 1, gy + 1, z2 + 1, "torch", 5));
    c.push(B(fx + 1, gy + 1, fz + 1, "torch", 5));
    c.push(B(x2 - 1, gy + 1, fz + 1, "crafting_table"));
    return c;
  }

  function npcAlts(name, prof) {
    return [
      '{CustomName:"' + name + '",CustomNameVisible:1b,NoAI:1b,Profession:' + prof + '}',
      '{CustomName:"' + name + '",NoAI:1b,Profession:' + prof + '}',
      '{CustomName:"' + name + '",NoAI:1b}'
    ];
  }

  function houseCmds(gy, p, crowd) {
    var s = p.size, h = p.h;
    var fx = p.x0 + 2 + Math.floor((12 - s) / 2), fz = p.z0 + 2 + Math.floor((12 - s) / 2);
    var roofs = [["cobblestone", 0], ["planks", 5], ["brick_block", 0]];
    var c = boxCmds(gy, fx, fz, s, s, s === 11 ? 5 : 4, ["planks", h % 3], roofs[(h >>> 3) % 3]);
    var x2 = fx + s - 1, z2 = fz + s - 1, cx = fx + Math.floor(s / 2), cz = fz + Math.floor(s / 2);
    var spots = distinctSpots([[cx, cz - 1], [fx + 2, fz + 2], [x2 - 2, fz + 2], [fx + 2, z2 - 2], [x2 - 2, z2 - 2], [cx, fz + 2]]);   // all inside, clear of the door, torches and table
    for (var i = 0; i < Math.min(crowd, spots.length); i++) c.push(villager(spots[i][0], gy + 1, spots[i][1], h >>> (11 + i)));
    return c;
  }

  function shopCmds(gy, p, crowd) {
    var w = 9, d = 7, h = p.h, fx = p.x0 + 2 + 1, fz = p.z0 + 2 + 2, x2 = fx + w - 1, z2 = fz + d - 1;
    var c = boxCmds(gy, fx, fz, w, d, 4, ["planks", 5], ["cobblestone", 0]);
    c.push(F(fx, gy + 4, z2 + 1, x2, gy + 4, z2 + 1, "wool", (h >>> 5) % 2 ? 14 : 11));      // awning
    c.push(F(fx + 1, gy + 1, fz + 2, x2 - 1, gy + 1, fz + 2, "stone_slab", 0));               // counter along the back
    c.push(villager(fx + 4, gy + 1, fz + 1, h >>> 9));                                          // shopkeeper behind the counter
    var customers = distinctSpots([[fx + 2, fz + 4], [fx + 6, fz + 4], [fx + 4, fz + 3], [fx + 1, fz + 3], [fx + 7, fz + 3]], [[fx + 4, fz + 1]]);   // in front of the counter
    for (var i = 0; i < Math.min(Math.max(crowd - 1, 0), customers.length); i++) c.push(villager(customers[i][0], gy + 1, customers[i][1], h >>> (13 + i)));
    return c;
  }

  function landmarkCmds(gy, p, crowd) {
    var lm = p.lm, w = lm.w, d = lm.d, fx = p.x0 + 2 + Math.floor((12 - w) / 2), fz = p.z0 + 2 + Math.floor((12 - d) / 2);
    var x2 = fx + w - 1, z2 = fz + d - 1, dx = fx + Math.floor(w / 2), c = boxCmds(gy, fx, fz, w, d, lm.h, lm.wall, lm.roof);
    if (lm.key === "townhall") {
      c.push(F(dx, gy + lm.h + 4, fz + Math.floor(d / 2), dx, gy + lm.h + 7, fz + Math.floor(d / 2), "fence"));
      c.push(B(dx + 1, gy + lm.h + 7, fz + Math.floor(d / 2), "wool", 14));
    } else if (lm.key === "school") {
      c.push(F(fx + 1, gy + 1, fz + 1, x2 - 3, gy + 2, fz + 1, "bookshelf"));
    } else if (lm.key === "smith") {
      c.push(B(fx + 2, gy + 1, fz + 1, "furnace", 3));
      c.push(B(fx + 4, gy + 1, fz + 1, "anvil", 0));
      c.push(B(fx + 6, gy + 1, fz + 1, "iron_block"));
    } else if (lm.key === "bakery") {
      c.push(B(fx + 2, gy + 1, fz + 1, "furnace", 3));
      c.push(B(fx + 4, gy + 1, fz + 1, "hay_block"));
      c.push(B(fx + 6, gy + 1, fz + 2, "cake"));
    } else if (lm.key === "runt") {
      // the "Monster Box": a 3x3x3 glass box built against the house
      c.push(F(x2 + 2, gy + 1, fz, x2 + 4, gy + 3, fz + 2, "glass", 0, "hollow"));
    }
    // marker: a sign by the door (UNVERIFIED sign NBT) and the named villager just inside
    c.push(B(dx - 2, gy + 1, z2 + 1, "standing_sign", 0, signNbt(lm.name)));
    c.push(SM(dx, gy + 1, z2 - 1, npcAlts(lm.npc, lm.prof)));
    // the crowd that belongs in a big building: students in the school, elders in the town hall, customers in the shops
    var cxl = fx + Math.floor(w / 2), czl = fz + Math.floor(d / 2), hl = p.h || 0;
    var lspots = distinctSpots([[fx + 2, fz + 3], [x2 - 2, fz + 3], [fx + 2, z2 - 2], [x2 - 2, z2 - 2], [cxl, czl + 1], [cxl - 2, czl + 1], [cxl + 2, czl + 1]], [[dx, z2 - 1]]);
    var lprof = lm.key === "townhall" ? 2 : lm.key === "school" ? 1 : lm.prof;
    for (var i = 0; i < Math.min(crowd + 1, lspots.length); i++) c.push(villager(lspots[i][0], gy + 1, lspots[i][1], lprof + (i % 2 ? 1 : 0)));
    return c;
  }

  /** Streets: all gravel, two lamp posts (fence + glowstone) away from the gate corridor and the hall. */
  function streetCmds(gy, p, hall, crowd) {
    var rect = trimToHall({ x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 }, hall), c = terraform(gy, rect, null);
    [[4, 4], [11, 11]].forEach(function (o) {
      var x = p.x0 + o[0], z = p.z0 + o[1];
      c.push(F(x, gy + 1, z, x, gy + 3, z, "fence"));
      c.push(B(x, gy + 4, z, "glowstone"));
    });
    // people in the street (clear of the two lamp posts and of the hall's strip)
    var walkers = [[8, 8], [3, 11], [12, 4], [8, 3], [3, 8], [12, 8]];
    for (var i = 0; i < Math.min(crowd, walkers.length); i++) c.push(villager(p.x0 + walkers[i][0], gy + 1, p.z0 + walkers[i][1], (p.x0 * 7 + p.z0 * 13 + i * 3) >>> 0));
    return c;
  }

  /** The well: 3x3 cobblestone ring with a water centre, four fence posts and a roof. */
  function wellCmds(gy, ox, oz) {
    return [
      F(ox - 1, gy + 1, oz - 1, ox + 1, gy + 1, oz + 1, "cobblestone"),
      B(ox, gy + 1, oz, "water"),
      F(ox - 1, gy + 2, oz - 1, ox - 1, gy + 3, oz - 1, "fence"),
      F(ox + 1, gy + 2, oz - 1, ox + 1, gy + 3, oz - 1, "fence"),
      F(ox - 1, gy + 2, oz + 1, ox - 1, gy + 3, oz + 1, "fence"),
      F(ox + 1, gy + 2, oz + 1, ox + 1, gy + 3, oz + 1, "fence"),
      F(ox - 1, gy + 4, oz - 1, ox + 1, gy + 4, oz + 1, "planks", 1)
    ];
  }

  function squareCmds(L, hallBuilt) {
    var gy = L.gy, hr = L.hallRect, c = [];
    if (!hallBuilt) {
      // If the hall already stands, never clear or pave: the hall owns this area.
      // Air only over the plot itself (16 x 16): the 2-block strip around it belongs to the neighbours, whose roofs overhang it.
      c.push(F(L.origin.x - 8, gy + 1, L.origin.z - 8, L.origin.x + 7, gy + 13, L.origin.z + 7, "air"));
      c.push(F(hr.x0, gy - 6, hr.z0, hr.x1, gy - 1, hr.z1, "dirt", 0, "keep"));
      c.push(F(hr.x0, gy, hr.z0, hr.x1, gy, hr.z1, "stonebrick"));
    }
    return c.concat(wellCmds(gy, L.origin.x, L.origin.z));
  }

  function wallCmds(L, s) {
    var gy = L.gy, c = [];
    c.push(F(s.x0, gy - 2, s.z0, s.x1, gy + 5, s.z1, "cobblestone"));   // 5 tall above ground, 2 deep foundation
    L.gates.forEach(function (g) {
      if (g.side !== s.side) return;
      var ix0 = Math.max(g.x0, s.x0), ix1 = Math.min(g.x1, s.x1), iz0 = Math.max(g.z0, s.z0), iz1 = Math.min(g.z1, s.z1);
      if (ix1 < ix0 || iz1 < iz0) return;
      c.push(F(ix0, gy + 1, iz0, ix1, gy + 4, iz1, "air"));        // 4 high opening, the top block stays as a lintel
      // gravel road through the gate: along the wall only the part of this piece, across it the wall + the 1-block gap
      var horiz = s.side === "N" || s.side === "S";
      c.push(F(horiz ? ix0 : g.x0, gy, horiz ? g.z0 : iz0, horiz ? ix1 : g.x1, gy, horiz ? g.z1 : iz1, "gravel"));
    });
    c.push(B(Math.floor(s.cx), gy + 6, Math.floor(s.cz), "torch", 5));
    return c;
  }

  /** All commands of one unit (a plot or a wall piece). opts.hallBuilt: the hall stands, so keep its area untouched. */
  function unitCommands(L, u, opts) {
    opts = opts || {};
    if (u.type === "wall") return wallCmds(L, u);
    var gy = L.gy, inner = { x0: u.x0 + 2, x1: u.x0 + 13, z0: u.z0 + 2, z1: u.z0 + 13 };
    var crowd = typeof opts.crowd === "number" ? Math.max(0, Math.min(MAX_CROWD, Math.floor(opts.crowd))) : DEFAULT_CROWD;
    if (u.kind === "square") return squareCmds(L, !!opts.hallBuilt);
    if (u.kind === "street") return streetCmds(gy, u, L.hallRect, crowd);
    var rect = trimToHall({ x0: u.x0, x1: u.x1, z0: u.z0, z1: u.z1 }, L.hallRect);
    var c = terraform(gy, rect, inner);
    if (u.kind === "landmark") return c.concat(landmarkCmds(gy, u, crowd));
    if (u.kind === "shop") return c.concat(shopCmds(gy, u, crowd));
    return c.concat(houseCmds(gy, u, crowd));
  }

  // =====================================================================================
  // Pure part 2b: which commands can the game run from where the player stands?
  // 1.8 refuses /fill ("Cannot place blocks outside of the world") unless the chunk at EVERY sample position is
  // loaded, and the samples run from the region's minimum corner in steps of 16 up to 15 blocks PAST its maximum
  // corner (CommandFill: for z = z1; z < z2 + 16; z += 16, for x = x1; x < x2 + 16; x += 16). The game loads the
  // chunks within (render distance) chunks of the player's chunk. A refused command does nothing and says nothing
  // to the builder, so every unit is checked here BEFORE it is sent.
  // =====================================================================================
  function loadedTest(p, rd) {
    var pcx = Math.floor(p.x / 16), pcz = Math.floor(p.z / 16);
    return function (x, z) { return Math.abs((x >> 4) - pcx) <= rd && Math.abs((z >> 4) - pcz) <= rd; };
  }
  function cmdLoaded(cmd, isLoaded) {
    var m = /^\/fill (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+) (-?\d+)/.exec(cmd);
    if (m) {
      var x1 = Math.min(+m[1], +m[4]), x2 = Math.max(+m[1], +m[4]), z1 = Math.min(+m[3], +m[6]), z2 = Math.max(+m[3], +m[6]), x, z;
      for (z = z1; z < z2 + 16; z += 16) for (x = x1; x < x2 + 16; x += 16) if (!isLoaded(x, z)) return false;
      return true;
    }
    var b = /^\/setblock (-?\d+) (-?\d+) (-?\d+)/.exec(cmd) || /^\/summon \S+ (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/.exec(cmd);
    return b ? isLoaded(Math.floor(+b[1]), Math.floor(+b[3])) : true;
  }
  function cmdsLoaded(cmds, isLoaded) {
    for (var i = 0; i < cmds.length; i++) if (!cmdLoaded(cmds[i], isLoaded)) return false;
    return true;
  }

  // =====================================================================================
  // Pure part 2c: sentinels. After a unit's commands were sent, the engine reads a few blocks back from the client
  // world. A sentinel is a position + the block name the unit's own commands put there. Only non-air blocks that no
  // LATER command of the same unit overwrites are used, and only from commands that were really sent (renderFit).
  // =====================================================================================
  var SENT_SKIP = { air: 1, torch: 1, standing_sign: 1, water: 1, flowing_water: 1 };
  var BLOCK_ALIAS = { oak_door: "wooden_door", oak_fence: "fence", lit_furnace: "furnace", flowing_water: "water", double_stone_slab: "stone_slab" };
  function normBlock(n) { n = String(n).toLowerCase().replace(/^minecraft:/, ""); return BLOCK_ALIAS[n] || n; }
  /** Does the block name blockAt returned ("minecraft:planks", "planks") match the 1.8 name used in a command? */
  function blockMatches(expected, got) {
    if (expected === "*solid*") return normBlock(got) !== "air";   // a "keep" fill only fills gaps: afterwards the spot must not be air
    return normBlock(expected) === normBlock(got);
  }
  function cmdBox(c) {
    var a = c.a;
    return { x1: Math.min(a[0], a[3]), x2: Math.max(a[0], a[3]), y1: Math.min(a[1], a[4]), y2: Math.max(a[1], a[4]), z1: Math.min(a[2], a[5]), z2: Math.max(a[2], a[5]) };
  }
  function overwrites(c, x, y, z) {
    if (c.t === "set") return c.a[0] === x && c.a[1] === y && c.a[2] === z;
    if (c.t !== "fill" || c.m === "keep") return false;     // "keep" never replaces a block that is already there
    var b = cmdBox(c);
    return x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2 && z >= b.z1 && z <= b.z2;
  }
  /** Up to MAX_SENTINELS checks for a unit: [{x, y, z, b}]. Wall piece: two corners of its cobblestone fill. Building:
   *  a wall block of the shell, the floor, the top roof layer and the door. Other units: a spread of their blocks. */
  function sentinelsFor(L, u, hallBuilt) {
    var cmds = unitCommands(L, u, { hallBuilt: !!hallBuilt }).filter(function (c) { return c.t !== "raw" && renderFit(c, null); });
    var cand = [], hi = -1;
    function add(i, c, x, y, z) { cand.push({ i: i, b: c.b, x: x, y: y, z: z }); }
    function corners(i, c) { var b = cmdBox(c); add(i, c, b.x1, b.y2, b.z1); add(i, c, b.x2, b.y1, b.z2); }
    function solidFill(c) { return c.t === "fill" && c.b !== "air" && c.m !== "keep"; }
    cmds.forEach(function (c, i) { if (hi < 0 && c.t === "fill" && c.m === "hollow") hi = i; });
    if (u.type === "wall") {
      cmds.some(function (c, i) { if (solidFill(c)) { corners(i, c); return true; } return false; });
    } else if (hi >= 0) {
      var h = cmds[hi], hb = cmdBox(h), floor = null, roof = null, door = null;
      cmds.forEach(function (c, i) {
        if (i <= hi) return;
        var layer = c.t === "fill" && !c.m && c.a[1] === c.a[4];
        if (layer && !floor && c.b === "planks" && c.a[1] === hb.y1) floor = { i: i, c: c };
        if (layer && c.a[1] > hb.y2 && (!roof || c.a[1] > roof.c.a[1])) roof = { i: i, c: c };
        if (!door && c.t === "set" && c.b === "wooden_door") door = { i: i, c: c };
      });
      add(hi, h, hb.x1, hb.y1 + 1, hb.z1);
      // the ground work before the building: the underground gap fill (spot must not be air) and the gravel / grass layers
      cmds.forEach(function (c, i) {
        if (i >= hi || c.t !== "fill" || c.b === "air") return;
        var gb = cmdBox(c);
        if (c.m === "keep") cand.push({ i: i, b: "*solid*", x: gb.x1, y: gb.y1, z: gb.z1 });
        else if (!c.m) add(i, c, gb.x1, gb.y1, gb.z1);
      });
      if (floor) { var fb = cmdBox(floor.c); add(floor.i, floor.c, fb.x1, fb.y1, fb.z1); }
      if (roof) { var rb = cmdBox(roof.c); add(roof.i, roof.c, rb.x1, rb.y1, rb.z1); }
      if (door) add(door.i, door.c, door.c.a[0], door.c.a[1], door.c.a[2]);
    } else {
      cmds.forEach(function (c, i) {
        if (solidFill(c)) corners(i, c);
        else if (c.t === "set") add(i, c, c.a[0], c.a[1], c.a[2]);
      });
    }
    var seen = {}, good = cand.filter(function (s) {
      var k = s.x + "," + s.y + "," + s.z;
      if (SENT_SKIP[s.b] || seen[k]) return false;
      for (var j = s.i + 1; j < cmds.length; j++) if (overwrites(cmds[j], s.x, s.y, s.z)) return false;
      seen[k] = true;
      return true;
    });
    if (good.length > MAX_SENTINELS) {
      var n = good.length, pick = [], k;
      for (k = 0; k < MAX_SENTINELS; k++) pick.push(Math.round(k * (n - 1) / (MAX_SENTINELS - 1)));   // an even spread
      good = pick.filter(function (v, i) { return pick.indexOf(v) === i; }).map(function (i) { return good[i]; });
    }
    return good.map(function (s) { return { x: s.x, y: s.y, z: s.z, b: s.b }; });
  }

  // =====================================================================================
  // Pure part 3: the Command Block Hall.
  // 20x20 outside (18x18 inside), 6 high, glass roof, floor of stone brick, well in the middle, three layers of command blocks.
  // Command blocks (placed at hall floor level + 1) each hold ONE short command with "~" coordinates, and a
  // redstone_block placed next to each one runs it. Command blocks only run in LOADED chunks, so the hall can
  // only do nearby work; the lazy builder does everything else (and repeats anything the hall did).
  // =====================================================================================
  /** Command-block cells: three layers (floor level + 1, + 3 and + 5), a block every 3 in x and every 2 in z; the
   *  redstone block that fires a cell goes at x + 1. The area around the well is left free. */
  function hallCells(L) {
    var ox = L.origin.x, oz = L.origin.z, cells = [], layer, i, j;
    for (layer = 0; layer < 3; layer++) {
      for (j = 0; j < 9; j++) {
        for (i = 0; i < 6; i++) {
          var dx = -9 + 3 * i, dz = -9 + 2 * j;
          if (Math.abs(dz) <= 2 && ((dx >= -2 && dx <= 2) || (dx + 1 >= -2 && dx + 1 <= 2))) continue;   // keep the well area free
          cells.push({ x: ox + dx, z: oz + dz, dy: 1 + 2 * layer });
        }
      }
    }
    return cells;
  }

  /** A hollow or outline box as plain solid /fill faces: each one is short enough to fit inside a command block
   *  (the one-piece "... hollow" command is the longest of all and used to be dropped, leaving houses without walls). */
  function expandShell(c) {
    if (c.t !== "fill" || (c.m !== "hollow" && c.m !== "outline")) return [c];
    var a = c.a, x1 = Math.min(a[0], a[3]), x2 = Math.max(a[0], a[3]), y1 = Math.min(a[1], a[4]), y2 = Math.max(a[1], a[4]),
      z1 = Math.min(a[2], a[5]), z2 = Math.max(a[2], a[5]), out = [];
    var f = function (xa, ya, za, xb, yb, zb) { return F(xa, ya, za, xb, yb, zb, c.b, c.d); };
    out.push(f(x1, y1, z1, x2, y1, z2));                    // floor row
    out.push(f(x1, y2, z1, x2, y2, z2));                    // ceiling row
    out.push(f(x1, y1 + 1, z1, x1, y2 - 1, z2));            // west wall
    out.push(f(x2, y1 + 1, z1, x2, y2 - 1, z2));            // east wall
    out.push(f(x1 + 1, y1 + 1, z1, x2 - 1, y2 - 1, z1));    // north wall
    out.push(f(x1 + 1, y1 + 1, z2, x2 - 1, y2 - 1, z2));    // south wall
    if (c.m === "hollow" && x2 - x1 >= 2 && y2 - y1 >= 2 && z2 - z1 >= 2) out.push(F(x1 + 1, y1 + 1, z1 + 1, x2 - 1, y2 - 1, z2 - 1, "air"));
    return out;
  }

  /** The buildings the hall's command blocks can build COMPLETELY (a half-built house is worse than none):
   *  landmarks first, then streets, then houses and shops, nearest first. Only things in the loaded area. */
  function hallUnits(L, rd, crowd) {
    var ox = L.origin.x, oz = L.origin.z, isL = loadedTest({ x: ox + 0.5, z: oz + 0.5 }, rd || 2), rank = { landmark: 0, street: 1, house: 2, shop: 2 }, out = [];
    var order = L.units.filter(function (u) { return u.type !== "wall" && rank[u.kind] !== undefined; });
    order.sort(function (a, b) { return rank[a.kind] - rank[b.kind] || Math.hypot(a.cx - ox, a.cz - oz) - Math.hypot(b.cx - ox, b.cz - oz); });
    order.forEach(function (u) {
      if (Math.hypot(u.cx - ox, u.cz - oz) > HALL_REACH - 8) return;
      if (!cmdsLoaded(renderAll(unitCommands(L, u, { hallBuilt: true, crowd: crowd }), null).out, isL)) return;   // the game could not run these from the hall
      var tasks = [], far = false;
      unitCommands(L, u, { hallBuilt: true, crowd: crowd }).forEach(function (c) {
        if (c.t === "summon" || (c.nbt && c.nbt.indexOf('"') >= 0)) return;   // a summon is too long for a command block, and signs have quotes: the builder adds villagers and signs
        expandShell(c).forEach(function (e) {
          if (e.t === "raw") return;
          if (e.a.some(function (v, i) { var k = i % 3; return k !== 1 && Math.abs(v - (k === 0 ? ox : oz)) > HALL_REACH; })) far = true;
          tasks.push(e);
        });
      });
      if (!far && tasks.length) out.push({ unit: u, tasks: tasks });
    });
    return out;
  }

  function hallCommands(L, opts) {
    var gy = L.gy, hr = L.hallRect, ox = L.origin.x, oz = L.origin.z, s = [], skippedUnits = 0;
    s.push(RAW("/gamerule commandBlockOutput false"));
    s.push(F(hr.x0, gy + 1, hr.z0, hr.x1, gy + 13, hr.z1, "air"));
    s.push(F(hr.x0, gy - 6, hr.z0, hr.x1, gy - 1, hr.z1, "dirt", 0, "keep"));
    s.push(F(hr.x0, gy, hr.z0, hr.x1, gy + 6, hr.z1, "stonebrick", 0, "hollow"));          // floor, walls, roof; inside becomes air
    s.push(F(hr.x0 + 1, gy + 6, hr.z0 + 1, hr.x1 - 1, gy + 6, hr.z1 - 1, "glass"));       // glass roof
    s.push(F(ox - 1, gy + 1, hr.z0, ox + 1, gy + 3, hr.z0, "air"));                       // four doorways
    s.push(F(ox - 1, gy + 1, hr.z1, ox + 1, gy + 3, hr.z1, "air"));
    s.push(F(hr.x0, gy + 1, oz - 1, hr.x0, gy + 3, oz + 1, "air"));
    s.push(F(hr.x1, gy + 1, oz - 1, hr.x1, gy + 3, oz + 1, "air"));
    [[-6, -6], [6, -6], [-6, 6], [6, 6]].forEach(function (o) { s.push(B(ox + o[0], gy + 6, oz + o[1], "sea_lantern")); });
    wellCmds(gy, ox, oz).forEach(function (c) { s.push(c); });
    // Whole buildings only: a unit goes into command blocks only if EVERY one of its commands fits; otherwise
    // the lazy builder builds it later. Cells are used in order, so a unit's commands run in the right order.
    var cells = hallCells(L), placed = [], used = 0, built = [];
    hallUnits(L, opts && opts.rd, opts && opts.crowd).forEach(function (hu) {
      if (used + hu.tasks.length > cells.length) { skippedUnits++; return; }
      var assigned = [], ok = true, i;
      for (i = 0; i < hu.tasks.length; i++) {
        var cell = cells[used + i], base = [cell.x, gy + cell.dy, cell.z];
        var inner = renderFit(hu.tasks[i], base);
        var cb = inner && inner.indexOf('"') < 0 ? B(cell.x, gy + cell.dy, cell.z, "command_block", 0, '{Command:"' + inner + '"}') : null;
        var outer = cb ? renderFit(cb, null) : null;
        if (!outer) { ok = false; break; }
        assigned.push({ cell: cell, cb: cb });
      }
      if (!ok) { skippedUnits++; return; }
      assigned.forEach(function (a) { placed.push(a); });
      used += hu.tasks.length;
      built.push(hu.unit);
    });
    placed.forEach(function (p) { s.push(p.cb); });
    placed.forEach(function (p) { s.push(B(p.cell.x + 1, gy + p.cell.dy, p.cell.z, "redstone_block")); });   // the redstone blocks run them
    var r = renderAll(s, null);
    return { cmds: r.out, blocksUsed: placed.length, skipped: skippedUnits + r.skipped, units: built.map(function (u) { return u.id; }),
      names: built.map(function (u) { return u.kind === "landmark" && u.lm ? u.lm.name : u.kind; }) };
  }

  // =====================================================================================
  // Pure part 4: persistence helpers (storage = { get(k), set(k,v), remove(k) } with string values).
  // =====================================================================================
  function sanitizeSave(o) {
    if (!o || typeof o !== "object" || !o.origin || !SIZES[o.size]) return null;
    var n = function (v) { return typeof v === "number" && isFinite(v) ? Math.floor(v) : null; };
    var x = n(o.origin.x), y = n(o.origin.y), z = n(o.origin.z);
    if (x === null || y === null || z === null) return null;
    var built = [];
    if (Array.isArray(o.built)) o.built.forEach(function (id) { if (typeof id === "string" && /^[pw]\d+(_\d+)?$/.test(id) && built.length < 5000) built.push(id); });
    var sp = n(o.speed), summoned = {};
    if (o.summoned && typeof o.summoned === "object") Object.keys(o.summoned).forEach(function (id) {
      var c = n(o.summoned[id]);
      if (/^[pw]\d+(_\d+)?$/.test(id) && c !== null && c > 0 && c <= 200 && Object.keys(summoned).length < 5000) summoned[id] = c;
    });
    return { v: 1, origin: { x: x, y: y, z: z }, size: o.size, built: built, summoned: summoned, hallDone: !!o.hallDone, speed: sp >= 1 && sp <= MAX_SPEED ? sp : COMMANDS_PER_SECOND, radius: n(o.radius) >= 8 && n(o.radius) <= 64 ? n(o.radius) : 0, chunks: n(o.chunks) >= 2 && n(o.chunks) <= 32 ? n(o.chunks) : 0, crowd: n(o.crowd) !== null && n(o.crowd) >= 0 && n(o.crowd) <= MAX_CROWD ? n(o.crowd) : DEFAULT_CROWD, at: typeof o.at === "number" && isFinite(o.at) ? o.at : 0 };
  }
  function saveKey(ident, origin) {
    if (ident && ident.kind !== "none" && ident.id) return STORE_PREFIX + "w." + ident.id;
    return STORE_PREFIX + "o." + origin.x + "_" + origin.y + "_" + origin.z;
  }
  function storeGetJson(store, k) { try { var s = store.get(k); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  function storeIndex(store) { var a = storeGetJson(store, STORE_PREFIX + "index"); return Array.isArray(a) ? a.filter(function (x) { return typeof x === "string"; }) : []; }

  // =====================================================================================
  // The engine: chat commands, lazy queue, throttled sending. env supplies everything the game provides, so the
  // whole thing can be tested in plain Node:
  //   env.now() ms, env.pos() -> {x,y,z} | null, env.send(text), env.say(text), env.store, env.ident() -> {id,kind}|null,
  //   env.hud(text|null)
  // optional (the engine runs unchanged without them): env.blockAt(x,y,z) -> lower-case block name | null (unreadable),
  //   env.chatTail(n) -> the newest lines the game printed into chat (array of strings)
  // =====================================================================================
  function createEngine(env) {
    var E = {
      plan: null,            // { layout, origin, size, built:{id:true}, hallDone }
      status: "idle",        // idle | running | paused | stopped | done
      speed: COMMANDS_PER_SECOND, credit: 0, lastProc: 0, radius: BUILD_RADIUS, radiusUser: 0, rdUser: 0, crowd: DEFAULT_CROWD, tour: null, cache: {}, log: [], chat: [], refusedGuess: 0,
      queue: [], queued: {}, cur: null, hallJob: null, pending: null, hallAt: null,
      paused: false, lastScan: -1e9, loaded: false, fails: {}, skipped: 0, lastErr: "", key: null,
      verifying: [], holding: {}, retry: {}, attempts: {}, verified: {}, failed: {}, sentCache: {}, canRead: null, nullRuns: 0
    };

    function safeIdent() { try { return env.ident(); } catch (e) { return null; } }
    function say(t) { E.chat.push({ t: env.now(), s: String(t) }); if (E.chat.length > 40) E.chat.shift(); try { env.say(t); } catch (e) { /* not in a world */ } }
    // every command that goes to the game is logged (last 80), so /villagetown report can show what really happened
    function send(c) { env.send(c); E.log.push({ t: env.now(), c: c }); if (E.log.length > 80) E.log.shift(); }
    function builtCount(prefix) {
      if (!E.plan) return 0;
      var n = 0; for (var k in E.plan.built) if (k.charAt(0) === prefix) n++;
      return n;
    }
    function hallProg() { return E.cur && E.cur.kind === "hall" ? " " + E.cur.i + "/" + E.cur.cmds.length : ""; }
    function hudText() {
      if (!E.plan) return E.hallJob ? "Villagetown: building the hall..." + hallProg() : null;
      var L = E.plan.layout, t = "Villagetown: " + builtCount("p") + "/" + L.plots.length + " plots built, walls " + builtCount("w") + "/" + L.walls.length;
      if (E.hallJob) t += " | building the hall" + hallProg();
      if (verifyShown()) t += " | verified " + verifiedCount() + "/" + L.units.length;
      if (E.tour) t += " | tour " + (E.tour.passes > 1 ? "pass " + E.tour.pass + "/" + E.tour.passes + " " : "") + "stop " + Math.min(E.tour.i + 1, E.tour.stops.length) + "/" + E.tour.stops.length;
      if (E.paused) t += " [paused]"; else if (E.status === "stopped") t += " [stopped]"; else if (E.status === "done") t += " [done]";
      return t;
    }
    function hud() { try { if (env.hud) env.hud(hudText()); } catch (e) { /* ignore */ } }

    function persist() {
      if (!E.plan) return;
      try {
        var key = saveKey(safeIdent(), E.plan.origin), data = { v: 1, origin: E.plan.origin, size: E.plan.size, built: Object.keys(E.plan.built), summoned: E.plan.summoned || {}, hallDone: !!E.plan.hallDone, speed: E.speed, radius: E.radiusUser || 0, chunks: E.rdUser || 0, crowd: E.crowd, at: env.now() };
        env.store.set(key, JSON.stringify(data));
        E.key = key;
        if (key.indexOf(STORE_PREFIX + "o.") === 0) {
          var idx = storeIndex(env.store);
          if (idx.indexOf(key) < 0) { idx.push(key); env.store.set(STORE_PREFIX + "index", JSON.stringify(idx)); }
        }
      } catch (e) { note("could not save progress (" + (e && e.message || e) + ")"); }
    }
    function saveHall() {
      try {
        if (!E.hallJob || !E.hallAt) return;
        var i = E.cur && E.cur.kind === "hall" ? E.cur.i : (E.hallJob.lastI || E.hallJob.startAt || 0);
        env.store.set(HALL_KEY, JSON.stringify({ v: 1, origin: { x: E.hallAt.x, y: E.hallAt.y, z: E.hallAt.z }, size: E.hallSize || "small", i: i, total: E.hallJob.cmds.length, at: env.now() }));
      } catch (e) { /* storage blocked: the hall just cannot continue after a reload */ }
    }
    function clearHall() { try { env.store.remove(HALL_KEY); } catch (e) { /* ignore */ } }
    function loadHall() {
      var d = storeGetJson(env.store, HALL_KEY);
      if (!d || !d.origin || typeof d.at !== "number") return null;
      var age = env.now() - d.at;
      if (age > HALL_FRESH_MS || age < -60000) return null;
      var n = function (v) { return typeof v === "number" && isFinite(v) ? Math.floor(v) : null; };
      var x = n(d.origin.x), y = n(d.origin.y), z = n(d.origin.z), i = n(d.i);
      if (x === null || y === null || z === null || i === null || i < 0 || !SIZES[d.size]) return null;
      return { origin: { x: x, y: y, z: z }, size: d.size, i: i, total: n(d.total) || 0 };
    }
    function note(msg) { if (msg !== E.lastErr) { E.lastErr = msg; say("Villagetown: " + msg); } }

    function makePlan(sizeName, origin, built, hallDone, summoned) {
      // summoned[unitId] = how many of that unit's villager summons were already sent (they are NOT repeatable: a second
      // pass, a redo or a retry used to stack up to five villagers on one spot)
      return { layout: makeLayout(origin, sizeName), origin: origin, size: sizeName, built: built || {}, hallDone: !!hallDone, summoned: summoned || {} };
    }
    function resetRuntime() {
      E.queue.forEach(release);                                    // dropped units come back through the normal scan
      if (E.cur && E.cur.kind === "unit") release(E.cur.id);
      E.queue = []; E.queued = {}; E.fails = {};
      // A hall that is still being sent must survive /villagetown yes: its redstone blocks are the LAST commands.
      if (!(E.cur && E.cur.kind === "hall" && E.hallJob)) E.cur = null;
    }

    function tryResume(p) {
      var ident = null, data = null;
      ident = safeIdent();
      try {
        if (ident && ident.kind !== "none") data = sanitizeSave(storeGetJson(env.store, STORE_PREFIX + "w." + ident.id));
        if (!data) {
          storeIndex(env.store).forEach(function (k) {
            if (data) return;
            var d = sanitizeSave(storeGetJson(env.store, k));
            if (!d) return;
            var b = makeLayout(d.origin, d.size).bounds, m = 40;
            if (p.x >= b.x0 - m && p.x <= b.x1 + m && p.z >= b.z0 - m && p.z <= b.z1 + m) data = d;
          });
        }
      } catch (e) { data = null; }
      if (!data) return;
      var built = {}; data.built.forEach(function (id) { built[id] = true; });
      E.plan = makePlan(data.size, data.origin, built, data.hallDone, data.summoned);
      E.speed = data.speed;
      E.radiusUser = data.radius || 0; E.rdUser = data.chunks || 0; E.crowd = typeof data.crowd === "number" ? data.crowd : DEFAULT_CROWD;
      var age = env.now() - (data.at || 0);
      if (data.at && age >= -60000 && age <= RESUME_FRESH_MS && data.built.length < E.plan.layout.units.length) {
        // reloaded while it was building (a laggy game makes you do that): carry on by itself
        E.status = "running"; E.lastScan = -1e9;
        say("Villagetown: continuing your village after the reload (" + builtCount("p") + "/" + E.plan.layout.plots.length + " plots built). /villagetown pause stops it.");
      } else {
        E.status = "stopped";
        say("Villagetown: found a saved village (" + data.size + ", " + builtCount("p") + "/" + E.plan.layout.plots.length + " plots built). Type /villagetown resume to continue.");
      }
    }

    // ---------- closed loop: read blocks back from the client world and check them ----------
    function hasReader() { return typeof env.blockAt === "function"; }
    function canVerify() { return hasReader() && E.canRead !== false; }
    function verifyShown() { return hasReader() && E.canRead !== false; }
    function verifiedCount() { var n = 0; if (E.plan) for (var k in E.verified) if (E.plan.built[k]) n++; return n; }
    function release(id) { delete E.holding[id]; delete E.retry[id]; }
    function clearVerify(all) {
      E.verifying = []; E.holding = {}; E.retry = {}; E.failed = {}; E.attempts = {};
      if (all) { E.verified = {}; E.canRead = null; E.nullRuns = 0; }
    }
    function failedLines() {
      var ids = Object.keys(E.failed), out = [];
      var w = ids.filter(function (i) { return i.charAt(0) === "w"; }), pl = ids.filter(function (i) { return i.charAt(0) === "p"; });
      if (w.length) out.push(w.length + " wall piece" + (w.length === 1 ? "" : "s") + " could not be verified: " + w.join(", "));
      if (pl.length) out.push(pl.length + " plot" + (pl.length === 1 ? "" : "s") + " could not be verified: " + pl.join(", "));
      return out;
    }
    function sentinelsOf(id) {
      var key = id + (E.plan.hallDone ? "h" : "");
      if (!E.sentCache[key]) { try { E.sentCache[key] = sentinelsFor(E.plan.layout, E.plan.layout.byId[id], E.plan.hallDone); } catch (e) { E.sentCache[key] = []; } }
      return E.sentCache[key];
    }
    function markBuilt(id, verified) {
      if (!E.plan) return;
      release(id); delete E.failed[id]; delete E.attempts[id];
      E.plan.built[id] = true;
      if (verified) E.verified[id] = true; else delete E.verified[id];
      persist();
      checkDone();
    }
    /** All units were sent; the sentinels were read back: decide built / try again / failed. */
    function checkUnit(v) {
      var id = v.id, now = env.now(), ok = 0, bad = 0, i, got;
      var sent = sentinelsOf(id);
      for (i = 0; i < sent.length; i++) {
        try { got = env.blockAt(sent[i].x, sent[i].y, sent[i].z); } catch (e) { got = null; }
        if (typeof got !== "string" || !got) continue;
        if (blockMatches(sent[i].b, got)) ok++; else bad++;
      }
      if (ok + bad === 0) {                                   // nothing readable
        if (E.canRead !== true) {
          E.nullRuns++;
          if (E.nullRuns >= 3) { E.canRead = false; say("Villagetown: I cannot read blocks back from the game here, so I build without checking (like before)."); hud(); }
          markBuilt(id, false);                               // exactly as before
          return;
        }
        if (!v.nullSince) v.nullSince = now;
        if (now - v.nullSince < VERIFY_NULL_MS) { v.due = now + VERIFY_NULL_RECHECK_MS; E.verifying.push(v); return; }   // chunk not loaded on the client yet: wait
      } else { E.canRead = true; E.nullRuns = 0; }
      if (ok + bad > 0 && bad === 0) { markBuilt(id, true); return; }
      var n = E.attempts[id] = (E.attempts[id] || 0) + 1;     // wrong, air, or unreadable for too long
      if (n >= VERIFY_TRIES) {
        release(id); E.failed[id] = true;
        note(failedLines().join("; ") + " (/villagetown report has details)");
        persist(); checkDone(); hud();
      } else E.retry[id] = now + VERIFY_RETRY_MS;
    }
    function verifyStep() {
      if (!E.plan || (!E.verifying.length && !hasRetry())) return;
      var now = env.now(), due = [], rest = [], id, p = null;
      E.verifying.forEach(function (v) { (now >= v.due ? due : rest).push(v); });
      E.verifying = rest;
      due.forEach(checkUnit);
      for (id in E.retry) {
        if (now < E.retry[id]) continue;
        if (!p) p = env.pos();
        var u = E.plan.layout.byId[id];
        if (!u || E.plan.built[id]) { release(id); continue; }
        if (p && unitFits(u, p) && !E.queued[id]) { delete E.retry[id]; E.queue.unshift(id); E.queued[id] = true; }   // only while the player is inside the loaded area
      }
    }
    function hasRetry() { for (var k in E.retry) return true; return false; }
    /** Anything still waiting for a check when the tour ends could not be verified. */
    function failHolding() {
      for (var id in E.holding) if (E.plan && !E.plan.built[id]) E.failed[id] = true;
      E.holding = {}; E.retry = {}; E.verifying = [];
    }

    function dist(p, u) { return Math.hypot(u.cx - p.x, u.cz - p.z); }
    // 1.8 only edits LOADED chunks: a square of (render distance x 16) blocks around the player is guaranteed loaded.
    // A unit built outside it silently fails but would still be marked built, so only build well inside it.
    function cheb(p, u) { return Math.max(Math.abs(u.cx - p.x), Math.abs(u.cz - p.z)); }
    function renderChunks() { try { var v = env.chunks && env.chunks(); return typeof v === "number" && v >= 2 && v <= 32 ? v : null; } catch (e) { return null; } }
    function chunksRd() { return E.rdUser || renderChunks() || 2; }   // 2 = the smallest render distance the game allows
    function loadedRadius() {                                          // only a display/limit value now: unitFits() is the real test
      if (E.radiusUser) return E.radiusUser;
      return Math.min(BUILD_RADIUS, chunksRd() * 16 - 12);
    }
    function unitCmds(u) {
      var key = u.id + (E.plan && E.plan.hallDone ? "h" : "") + "c" + E.crowd;
      return E.cache[key] || (E.cache[key] = renderAll(unitCommands(E.plan.layout, u, { hallBuilt: E.plan.hallDone, crowd: E.crowd }), null).out);
    }
    /** Would the game run every command of this unit if the player stood at p? */
    function unitFits(u, p) {
      if (E.radiusUser && cheb(p, u) > E.radiusUser) return false;
      return cmdsLoaded(unitCmds(u), loadedTest(p, chunksRd()));
    }

    function scan(p) {
      var L = E.plan.layout, cand = [];
      L.units.forEach(function (u) {
        if (E.plan.built[u.id] || E.queued[u.id] || E.holding[u.id] || E.failed[u.id] || (E.fails[u.id] || 0) >= 3) return;
        if (cheb(p, u) <= BUILD_RADIUS && unitFits(u, p)) cand.push({ id: u.id, d: dist(p, u) });
      });
      cand.sort(function (a, b) { return a.d - b.d; });
      for (var i = 0; i < cand.length && E.queue.length < QUEUE_MAX; i++) { E.queue.push(cand[i].id); E.queued[cand[i].id] = true; }
    }

    function checkDone() {
      if (E.plan && E.status === "running" && Object.keys(E.plan.built).length + Object.keys(E.failed).length >= E.plan.layout.units.length) {
        if (E.tour) return;                       // the tour decides when it is over (it may still have a checking pass to do)
        E.status = "done";
        var fl = failedLines();
        say(fl.length ? "Villagetown is finished, but not everything could be verified." : "Villagetown is finished: all " + E.plan.layout.plots.length + " plots and the wall are built.");
        fl.forEach(say);
        hud();
      }
    }

    /** The job for a unit. Building commands may be sent again as often as needed, villager summons may NOT (a second pass, a redo or
     *  a retry used to stack up to five villagers on one spot). summoned[id] is the highest summon number that was sent for this unit
     *  (the list is always in the same order). A summon that was sent before is only sent again when the game shows nobody standing
     *  there (it was refused, or the villager was killed). If the game cannot be looked at, it is never repeated. */
    var SUMMON_RE = /^\/summon \S+ (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/;
    function villagersAround(all) {
      if (typeof env.villagersIn !== "function") return null;
      var x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, any = false, i, m;
      for (i = 0; i < all.length; i++) {
        m = SUMMON_RE.exec(all[i]);
        if (!m) continue;
        any = true;
        x0 = Math.min(x0, +m[1]); x1 = Math.max(x1, +m[1]); z0 = Math.min(z0, +m[3]); z1 = Math.max(z1, +m[3]);
      }
      if (!any) return null;
      try { var r = env.villagersIn(x0 - 2, z0 - 2, x1 + 2, z1 + 2); return Array.isArray(r) ? r : null; } catch (e) { return null; }
    }
    function prepareUnitJob(id) {
      var all = unitCmds(E.plan.layout.byId[id]), already = (E.plan.summoned && E.plan.summoned[id]) || 0;
      var cmds = [], sidx = [], seen = 0, snap = null, looked = false, k, c, m;
      for (k = 0; k < all.length; k++) {
        c = all[k]; m = SUMMON_RE.exec(c);
        if (!m) { cmds.push(c); sidx.push(0); continue; }
        seen++;
        if (seen <= already) {
          if (!looked) { looked = true; snap = villagersAround(all); }
          var sx = +m[1], sy = +m[2], sz = +m[3];
          if (!snap || snap.some(function (v) { return Math.abs(v.x - sx) <= 0.75 && Math.abs(v.z - sz) <= 0.75 && Math.abs(v.y - sy) <= 2.5; })) continue;
        }
        cmds.push(c); sidx.push(seen);
      }
      return { kind: "unit", id: id, cmds: cmds, sidx: sidx, i: 0 };
    }
    function nextJob(p) {
      // nextJob only runs when nothing is current, so a hall job that still exists was dropped: start it again
      // (every hall command can safely be repeated).
      if (E.hallJob) { E.hallJob.started = true; return { kind: "hall", cmds: E.hallJob.cmds, i: Math.max(E.hallJob.startAt || 0, (E.hallJob.lastI || 0) - 4) }; }
      if (E.status !== "running" || !E.plan || !p) return null;
      while (E.queue.length) {
        var bi = 0, bd = 1e9, i;
        for (i = 0; i < E.queue.length; i++) { var d = dist(p, E.plan.layout.byId[E.queue[i]]); if (d < bd) { bd = d; bi = i; } }
        var id = E.queue.splice(bi, 1)[0];
        delete E.queued[id];
        if (E.plan.built[id] || E.failed[id]) { release(id); continue; }
        if (!unitFits(E.plan.layout.byId[id], p)) { release(id); continue; }   // walked away: the game would refuse these commands, do not build blind
        return prepareUnitJob(id);
      }
      return null;
    }

    function finish(job) {
      if (job.kind === "hall") {
        E.hallJob = null; clearHall();
        if (E.plan) { E.plan.hallDone = true; persist(); }
        say("Villagetown: the Command Block Hall is built (it was placed around x " + (E.hallAt ? E.hallAt.x : "?") + ", z " + (E.hallAt ? E.hallAt.z : "?") + "). Its command blocks run once; the builder repeats anything they missed.");
      } else if (E.plan) {
        if (canVerify() && sentinelsOf(job.id).length) {
          // sent, but the game may have refused it silently: read blocks back before calling it built
          E.holding[job.id] = true;
          E.verifying.push({ id: job.id, due: env.now() + VERIFY_DELAY_MS, nullSince: 0 });
        } else markBuilt(job.id, false);
      }
      hud();
    }

    function process() {
      // Real-time rate limit: E.speed commands per second. Time that passed during a lag spike (more than
      // 400 ms between two ticks) earns no credit, so the builder never "catches up" in a burst.
      var nowMs = env.now(), dt = nowMs - E.lastProc, p = null;
      E.lastProc = nowMs;
      if (dt > 0 && dt < 400) E.credit = Math.min(2, E.credit + dt * E.speed / 1000);
      while (E.credit >= 1) {
        if (!E.cur) {
          if (!p) p = env.pos();
          E.cur = nextJob(p);
          if (!E.cur) return;
        }
        if (E.cur.i >= E.cur.cmds.length) { var fj = E.cur; E.cur = null; finish(fj); continue; }
        // Check EVERY command against the loaded area from where the player stands NOW: walking away mid-build would make
        // the game refuse the rest silently. Wait for the player to come back; give up on a unit after 20 seconds
        // (it is not marked built, so it is tried again when the player is near).
        var cmd = E.cur.cmds[E.cur.i];
        if (!p) p = env.pos();
        if (p && !cmdLoaded(cmd, loadedTest(p, chunksRd()))) {
          if (!E.cur.waitSince) E.cur.waitSince = nowMs;
          if (E.cur.kind === "hall") { if (nowMs - E.cur.waitSince > 8000) note("the hall needs you nearby: go back to it so the game loads it"); }
          else if (nowMs - E.cur.waitSince > 20000) { var dj = E.cur; E.cur = null; delete E.queued[dj.id]; release(dj.id); }
          return;
        }
        E.cur.waitSince = 0;
        E.cur.i++;
        try {
          send(cmd);
        } catch (e) {
          var j = E.cur; E.cur = null;
          if (j.kind === "hall") { E.hallJob = null; clearHall(); say("Villagetown: the hall stopped (" + (e && e.message || e) + "). The village builder carries on without it."); }
          else { E.fails[j.id] = (E.fails[j.id] || 0) + 1; note("a command could not be sent (" + (e && e.message || e) + ")"); }
          return;
        }
        E.credit -= commandCost(cmd);
        if (E.cur && E.cur.kind === "unit" && E.plan && E.cur.sidx) {
          var si = E.cur.sidx[E.cur.i - 1];
          if (si && si > (E.plan.summoned[E.cur.id] || 0)) { E.plan.summoned[E.cur.id] = si; persist(); }   // a reload must not forget what was already summoned
        }
        if (E.cur && E.cur.kind === "hall") {
          if (E.hallJob) E.hallJob.lastI = E.cur.i;
          if (E.cur.i % 10 === 0) { hud(); saveHall(); }
        }
        if (E.cur.i >= E.cur.cmds.length) { var fj2 = E.cur; E.cur = null; finish(fj2); }
      }
    }

    // ---------- the tour: teleport from place to place so every chunk is loaded while it is built ----------
    function unbuiltNear(p) {
      var n = 0;
      E.plan.layout.units.forEach(function (u) { if (!E.plan.built[u.id] && !E.failed[u.id] && (E.fails[u.id] || 0) < 3 && cheb(p, u) <= BUILD_RADIUS && unitFits(u, p)) n++; });
      return n;
    }
    /** Stops that together cover every unbuilt unit: each stop covers what is within (radius - 4) blocks of it. */
    function tourStops() {
      var L = E.plan.layout, left = L.units.filter(function (u) { return !E.plan.built[u.id]; });
      left.sort(function (a, b) {
        var ra = Math.round(a.cz / 32), rb = Math.round(b.cz / 32);
        return ra !== rb ? ra - rb : (ra % 2 ? b.cx - a.cx : a.cx - b.cx);     // snake through the village
      });
      var stops = [];
      while (left.length) {
        var u = left[0], x = Math.round(u.cx), z = Math.round(u.cz);
        if (u.type === "wall") {                                                 // stand just inside the wall, not in it
          if (u.side === "N") z += 5; else if (u.side === "S") z -= 5; else if (u.side === "W") x += 5; else if (u.side === "E") x -= 5;
        }
        var st = { x: x, z: z };
        if (!unitFits(u, st)) { st = { x: Math.round(u.cx), z: Math.round(u.cz) }; }     // the shifted spot is too far: stand on the unit itself
        var before = left.length;
        left = left.filter(function (v) { return !(cheb(st, v) <= BUILD_RADIUS && unitFits(v, st)) && v !== u; });
        if (left.length === before) left = left.slice(1);                              // cannot happen; never loop forever
        stops.push(st);
      }
      return stops;
    }
    function endTour(ok, why) {
      var T = E.tour; if (!T) return;
      E.tour = null;
      try { send("/effect @p 11 0"); } catch (e) { /* ignore */ }
      if (E.plan && ok) { try { send("/tp @p " + E.plan.origin.x + " " + (E.plan.origin.y + 1) + " " + E.plan.origin.z); } catch (e) { /* ignore */ } }
      if (why) say("Villagetown tour " + (ok ? "finished" : "stopped") + ": " + why);
      else say("Villagetown tour " + (ok ? "finished: " + builtCount("p") + "/" + (E.plan ? E.plan.layout.plots.length : 0) + " plots and " + builtCount("w") + "/" + (E.plan ? E.plan.layout.walls.length : 0) + " wall pieces built" + (verifyShown() ? ", " + verifiedCount() + "/" + (E.plan ? E.plan.layout.units.length : 0) + " verified" : "") + ". Anything missing: /villagetown tour redo." : "stopped."));
      if (ok) failedLines().forEach(say);
      if (ok) checkDone();
      hud();
    }
    function tourStep() {
      var T = E.tour;
      if (!T || E.paused || E.hallJob || !E.plan) return;
      var now = env.now();
      if (T.phase === "tp") {
        if (T.i >= T.stops.length) {
          if (T.pass < T.passes) {
            // a second pass: forget what was built and check everything again (a command the game refused while it was
            // still loading the land leaves no trace, so only building it again proves it is there)
            if (E.verifying.length) return;       // let the last checks finish first
            T.pass++;
            if (E.canRead === true) {
              // blocks can be read back: only units that are not verified are sent again
              for (var bid in E.plan.built) if (!E.verified[bid]) delete E.plan.built[bid];
              clearVerify(false); resetRuntime();
              T.stops = tourStops(); T.i = 0;
              say("Villagetown tour: pass " + T.pass + " of " + T.passes + ", " + (T.stops.length ? "sending again only what is not verified (" + (E.plan.layout.units.length - verifiedCount()) + " pieces)." : "everything is verified."));
            } else {
              E.plan.built = {}; clearVerify(false); resetRuntime();
              T.stops = tourStops(); T.i = 0;
              say("Villagetown tour: pass " + T.pass + " of " + T.passes + ", checking everything again.");
            }
            persist(); hud();
            if (!T.stops.length) { endTour(true); return; }
          } else { if (E.verifying.length) return; failHolding(); endTour(true); return; }
        }
        var st = T.stops[T.i];
        try {
          send("/effect @p 11 600 4");                                          // Resistance V: no fall, suffocation or any other damage
          send("/tp @p " + st.x + " " + (E.plan.layout.gy + 12) + " " + st.z);
        } catch (e) { endTour(false, "a command could not be sent (" + (e && e.message || e) + ")"); return; }
        T.phase = "wait"; T.until = now + T.waitMs; T.stopAt = now; T.y0 = E.plan.layout.gy + 12; T.fell = 0; E.lastScan = -1e9;
        resetRuntime(); if (!(E.cur && E.cur.kind === "hall")) E.cur = null;   // units not finished here start again at their own stop
        hud();
      } else if (T.phase === "wait") {
        // The game does not move you until the chunk you were sent to is loaded: when you start to FALL, the land is there.
        var pw = env.pos();
        if (pw && !T.fell && pw.y < T.y0 - 0.6) T.fell = now;
        var landed = !!T.fell && now - T.fell >= TOUR_SETTLE_MS;
        if ((now >= T.until && (landed || !pw)) || now - T.stopAt >= TOUR_WAIT_MAX_MS) {
          if (pw && !landed) note("the game was very slow to load one spot; building there anyway (the second pass checks it)");
          T.phase = "build"; E.lastScan = -1e9;
        }
      } else if (T.phase === "build") {
        var p = env.pos(), idle = !E.cur && E.queue.length === 0;
        if ((idle && p && unbuiltNear(p) === 0 && !E.verifying.length) || now - T.stopAt > TOUR_STOP_MAX_MS) { T.i++; T.phase = "tp"; hud(); }
      }
    }
    function cmdTour(args) {
      if (E.tour) { say("A tour is already running. /villagetown stop ends it."); return; }
      var waitMs = TOUR_WAIT_MS, passes = 2, redoAll = false, ai;
      for (ai = 0; ai < args.length; ai++) {
        var a = String(args[ai]).toLowerCase();
        if (a === "wait") {
          var ws = parseInt(args[ai + 1], 10);
          if (!(ws >= 3 && ws <= 60)) { say("Usage: /villagetown tour wait <3-60 seconds>: the least time to wait after each teleport (now " + Math.round(TOUR_WAIT_MS / 1000) + "). It also waits until the land under you has loaded."); return; }
          waitMs = ws * 1000; ai++;
        } else if (/^[1-3]$/.test(a)) passes = parseInt(a, 10);
        else if (a === "redo") redoAll = true;
        else { say("Usage: /villagetown tour [1|2|3 passes] [wait <seconds>] [redo]"); return; }
      }
      if (!E.plan) { cmdStart([DEFAULT_SIZE]); if (E.pending) cmdYes(); if (!E.plan) return; }
      if (redoAll && E.plan) { E.plan.built = {}; E.verified = {}; }
      clearVerify(false);                      // a new tour tries the failed pieces again
      var stops = tourStops();
      if (!stops.length) { say("Everything in the plan is already built. /villagetown redo rebuilds the plots near you."); return; }
      E.paused = false; E.status = "running"; E.lastScan = -1e9;
      E.tour = { stops: stops, i: 0, phase: "tp", until: 0, stopAt: 0, waitMs: waitMs, pass: 1, passes: passes, y0: 0, fell: 0 };
      say("Tour: " + stops.length + " stops" + (passes > 1 ? ", " + passes + " passes (the last ones check that everything is really there)" : "") + ". You get teleported from place to place while the village is built, and you take no damage (Resistance). It waits at each stop until the land has loaded. Do not reload the page: if you must, type /villagetown tour again to continue. /villagetown stop ends it.");
      hud();
    }

    // ---------- /villagetown report: everything, as text the player can copy and paste ----------
    function report() {
      var now = env.now(), L = E.plan ? E.plan.layout : null, p = null, o = [];
      try { p = env.pos(); } catch (e) { p = null; }
      var ago = function (t) { return ((now - t) / 1000).toFixed(1) + "s ago"; };
      o.push("VILLAGETOWN REPORT  builder " + (typeof VERSION === "string" ? VERSION : "?"));
      o.push("villagers per house: " + E.crowd + (E.plan ? "  (about " + estimateVillagers(E.crowd) + " in the whole village)" : ""));
      o.push("status: " + E.status + (E.paused ? " (paused)" : "") + "  speed " + E.speed + "/s  loaded area " + chunksRd() + " chunks (" + (E.rdUser ? "set by you" : renderChunks() ? "read from the game: " + renderChunks() : "default, render distance not readable") + ")" + (E.radiusUser ? "  radius " + E.radiusUser : ""));
      o.push("player now: " + (p ? "x " + p.x.toFixed(1) + "  y " + p.y.toFixed(1) + "  z " + p.z.toFixed(1) : "unreadable"));
      if (E.plan) {
        o.push("village: " + E.plan.size + "  centre x " + E.plan.origin.x + " y " + E.plan.origin.y + " z " + E.plan.origin.z + "  ground y " + L.gy);
        o.push("built: plots " + builtCount("p") + "/" + L.plots.length + "  wall pieces " + builtCount("w") + "/" + L.walls.length + "  queued " + E.queue.length + "  current job " + (E.cur ? E.cur.kind + " " + (E.cur.id || "") + " " + E.cur.i + "/" + E.cur.cmds.length : "none"));
        o.push("hall: " + (E.plan.hallDone ? "built" : "not built") + (E.hallJob ? "  BUILDING " + hallProg() : ""));
        o.push("villagers summoned so far: " + Object.keys(E.plan.summoned || {}).reduce(function (a, k) { return a + E.plan.summoned[k]; }, 0) + " (each is sent once)");
      } else o.push("village: none planned yet" + (E.hallJob ? "  hall BUILDING" + hallProg() : ""));
      if (E.tour) {
        var T = E.tour, st = T.stops[Math.min(T.i, T.stops.length - 1)];
        o.push("tour: pass " + T.pass + "/" + T.passes + "  stop " + (T.i + 1) + "/" + T.stops.length + "  phase " + T.phase + (st ? "  target x " + st.x + " z " + st.z : "") + "  waited " + ((now - T.stopAt) / 1000).toFixed(0) + "s  fell-detected " + (T.fell ? "yes" : "no") + "  target hover y " + T.y0);
      } else o.push("tour: not running");
      var sample = null, readsOk = false;
      if (hasReader()) { try { if (p) sample = env.blockAt(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z)); } catch (e) { sample = null; } readsOk = typeof sample === "string" && !!sample; }
      o.push("block reading: " + (readsOk ? "yes" : "no") + " (sample at your feet: " + (readsOk ? sample : hasReader() ? "unreadable" : "not available in this client") + ")" + (E.canRead === false ? "  [gave up: nothing could be read while building]" : ""));
      if (E.plan) {
        o.push("verified " + verifiedCount() + "/" + L.units.length + "  failed " + Object.keys(E.failed).length + "  waiting for a check " + E.verifying.length + "  waiting to retry " + Object.keys(E.retry).length);
        failedLines().forEach(function (l) { o.push("  " + l); });
      }
      var tail = [];
      try { tail = typeof env.chatTail === "function" ? (env.chatTail(10) || []) : []; } catch (e) { tail = []; }
      o.push("chat reading: " + (typeof env.chatTail === "function" ? (tail.length ? "yes" : "no lines seen yet") : "no") + "  - last " + Math.min(10, tail.length) + " reply lines from the game:");
      tail.slice(-10).forEach(function (l) { o.push("  | " + String(l).replace(/§./g, "")); });
      o.push("");
      o.push("last messages from the builder:");
      E.chat.slice(-14).forEach(function (m) { o.push("  " + ago(m.t) + "  " + m.s.replace(/§./g, "")); });
      o.push("");
      o.push("last " + Math.min(E.log.length, 45) + " commands sent to the game (oldest first):");
      E.log.slice(-45).forEach(function (m) { o.push("  " + ago(m.t) + "  " + m.c); });
      return o.join("\n");
    }

    // ---------- chat commands ----------
    function help() {
      say("Villagetown (builds a walled village as you walk; use a NEW world, cheats ON):");
      say("Not working? /villagetown report  (opens text you can copy and paste to Claude)");
      say("Hands-free: /villagetown all   (plan + hall + a teleport tour that builds everything, wall and villagers too)");
      say("Or: /villagetown go   (build as you walk around slowly)");
      say("or: /villagetown start [small|town|medium|full]  then  /villagetown yes");
      say("/villagetown pause | resume | stop | status | reset | speed <1-20> | hall | tour | villagers <0-6> | chunks <2-32> | radius <8-64> | redo | report");
    }

    // ---- where is the real ground? ----
    // The village used to be levelled to the player's FEET. In Creative you fly, so starting it 25 blocks up built the whole village
    // (platform, houses, wall, villagers) hanging in the sky: a crash report showed villagers at y=92 above pigs at y=64.
    // So read blocks downwards from the player and level to the first real ground block. Trees and plants are skipped.
    var PASS_NAMES = { air: 1, leaves: 1, leaves2: 1, log: 1, log2: 1 };
    var PASS_IDS = /^block#(31|32|37|38|39|40|51|78|83|106|111|175)$/;    // tall grass, dead bush, flowers, mushrooms, fire, snow layer, cane, vines, lily pad, double plants
    function isLiquidName(n) { return n === "water" || n === "flowing_water" || n === "block#10" || n === "block#11"; }
    function groundOrigin(p) {
      var x = Math.floor(p.x), y = Math.floor(p.y), z = Math.floor(p.z), res = { x: x, y: y, z: z, how: "feet", drop: 0, name: "" };
      if (!hasReader()) return res;
      var yy = Math.min(250, y), got = null, n;
      for (n = 0; n < 220 && yy >= 1; n++, yy--) {
        try { got = env.blockAt(x, yy, z); } catch (e) { got = null; }
        if (typeof got !== "string" || !got) return res;                  // cannot read here: keep the old rule (the feet)
        if (isLiquidName(got)) { res.how = "liquid"; res.name = got; return res; }
        if (PASS_NAMES[got] || PASS_IDS.test(got)) continue;
        res.how = "read"; res.y = yy + 1; res.drop = Math.max(0, y - res.y); res.name = got;
        return res;
      }
      return res;
    }
    /** The village centre for the player at p, or null (and a message) when it cannot be built here. */
    function chooseOrigin(p) {
      var g = groundOrigin(p);
      if (g.how === "liquid") { say("There is " + (g.name.indexOf("water") >= 0 ? "water" : "lava") + " under you. Walk onto dry land (grass), then type it again."); return null; }
      if (g.how === "read" && g.drop > 2) say("You are " + g.drop + " blocks above the ground, so I level the village to the real ground (y=" + (g.y - 1) + ") and not to where you float.");
      return { x: g.x, y: g.y, z: g.z };
    }

    function cmdStart(args) {
      if (E.plan) { say("A village is already planned. Use /villagetown resume to continue it or /villagetown reset to forget it."); return; }
      var name = String(args[0] || DEFAULT_SIZE).toLowerCase();
      if (!SIZES[name]) { say("Size must be small, town, medium or full."); return; }
      var p = env.pos();
      if (!p) { say("I cannot read your position. Are you in a world?"); return; }
      var origin = chooseOrigin(p);
      if (!origin) return;
      // A hall was already placed nearby: make it the village centre so the centre plot never wipes it.
      if (E.hallAt && Math.hypot(p.x - E.hallAt.x, p.z - E.hallAt.z) <= 40) {
        origin = { x: E.hallAt.x, y: E.hallAt.y, z: E.hallAt.z };
        say("Using the Command Block Hall at x " + origin.x + ", z " + origin.z + " as the village centre.");
      }
      var L = makeLayout(origin, name);
      var w = L.bounds.x1 - L.bounds.x0 + 1, d = L.bounds.z1 - L.bounds.z0 + 1;
      say("Villagetown " + name + ": " + L.plots.length + " plots = " + (L.counts.house + L.counts.shop) + " houses and shops, 7 named buildings, " + (L.counts.street + L.counts.square) + " street plots, a 5-block wall with 4 gates.");
      say("It covers about " + w + " x " + d + " blocks around you (x " + L.bounds.x0 + " to " + L.bounds.x1 + ", z " + L.bounds.z0 + " to " + L.bounds.z1 + "), levelled to height y=" + L.gy + ".");
      say("WARNING: this EDITS your world: trees, hills and anything in that area are removed. Use a NEW world, stand on flat ground, cheats must be ON.");
      say("Type /villagetown yes within 30 seconds to start. Tip: /villagetown hall builds the Command Block Hall here.");
      E.pending = { size: name, origin: origin, until: env.now() + CONFIRM_MS };
    }

    function cmdYes() {
      if (!E.pending || env.now() > E.pending.until) { E.pending = null; say("Nothing to confirm. Type /villagetown start first."); return; }
      var pe = E.pending; E.pending = null;
      resetRuntime();
      E.plan = makePlan(pe.size, pe.origin, {}, false);
      if (E.hallAt && Math.hypot(E.hallAt.x - pe.origin.x, E.hallAt.z - pe.origin.z) <= 2) E.plan.hallDone = true;
      E.status = "running";
      E.lastScan = -1e9;
      persist();
      say("Villagetown started. Walk around: plots within " + loadedRadius() + " blocks are built, " + E.speed + " commands per second.");
      say("Command blocks and /fill only work in loaded chunks, so stay within about 4 chunks of what is being built.");
      hud();
    }

    function cmdStatus() {
      if (!E.plan) { say("No village yet. Type /villagetown start."); return; }
      var L = E.plan.layout, q = E.queue.length + (E.cur && E.cur.kind === "unit" ? 1 : 0);
      say("Villagetown " + E.plan.size + ": " + E.status + ", " + builtCount("p") + "/" + L.plots.length + " plots, walls " + builtCount("w") + "/" + L.walls.length + ", queued " + q + ", speed " + E.speed + ".");
      say("Loaded area: " + chunksRd() + " chunks around you (" + (E.rdUser ? "set by you" : renderChunks() ? "from your render distance" : "safe default, render distance not readable") + ")" + (E.radiusUser ? ", build radius " + E.radiusUser : "") + ". Centre x " + E.plan.origin.x + ", y " + E.plan.origin.y + ", z " + E.plan.origin.z + ". Hall: " + (E.plan.hallDone ? "built" : "not built") + ". Skipped too-long commands: " + E.skipped + ".");
      if (hasReader() && E.canRead !== false) say("Verified " + verifiedCount() + "/" + L.units.length + " (read back from the game).");
      failedLines().forEach(say);
      var key = E.key || saveKey(safeIdent(), E.plan.origin);
      say("Saved under " + (key.indexOf(STORE_PREFIX + "w.") === 0 ? "world id (UNVERIFIED): " : "origin coordinates: ") + key.slice(STORE_PREFIX.length) + (key.indexOf(STORE_PREFIX + "o.") === 0 ? ". New world? run /villagetown reset." : "."));
    }

    function estimateVillagers(n) {
      if (!E.plan) return "?";
      var total = 0;
      E.plan.layout.units.forEach(function (u) {
        if (u.type === "wall" || u.kind === "square") return;
        total += unitCmds(u).filter(function (c) { return /^\/summon /.test(c); }).length;
      });
      return total;
    }

    function cmdHall() {
      if (E.hallJob) { say("The hall is already being built."); return; }
      var p = env.pos();
      if (!p) { say("I cannot read your position. Are you in a world?"); return; }
      var origin = E.plan ? E.plan.origin : chooseOrigin(p);
      if (!origin) return;
      var size = E.plan ? E.plan.size : DEFAULT_SIZE, rec = loadHall(), resumeAt = 0;
      // An unfinished hall from before a page reload: continue it from where it stopped.
      if (rec && Math.hypot(rec.origin.x - origin.x, rec.origin.z - origin.z) <= (E.plan ? 2 : 40)) {
        if (!E.plan) { origin = rec.origin; size = rec.size; }
        resumeAt = Math.max(0, rec.i - 4);
      }
      if (Math.hypot(p.x - origin.x, p.z - origin.z) > 40) { say("Stand within 40 blocks of the village centre (x " + origin.x + ", z " + origin.z + ") first: command blocks only run in loaded chunks."); return; }
      var L = E.plan ? E.plan.layout : makeLayout(origin, size), h = hallCommands(L, { rd: chunksRd(), crowd: E.crowd });
      if (rec && rec.total && rec.total !== h.cmds.length) resumeAt = 0;
      E.hallJob = { cmds: h.cmds, started: false, startAt: Math.min(resumeAt, h.cmds.length) };
      E.hallAt = { x: origin.x, y: origin.y, z: origin.z };
      E.hallSize = size;
      saveHall();
      if (E.paused) say("Paused: type /villagetown resume to let the hall build.");
      if (resumeAt > 0) say("Found an unfinished hall (it got to step " + rec.i + " of " + rec.total + "). Continuing from step " + resumeAt + ".");
      say("Building the Command Block Hall at x " + origin.x + ", z " + origin.z + ": " + h.cmds.length + " commands, " + h.blocksUsed + " command blocks. It takes about a minute: do not reload the page, but if you must, type /villagetown hall again afterwards.");
      say("Command blocks only run in loaded chunks, so they handle the nearby terraforming; the lazy builder does the rest.");
      if (h.names && h.names.length) say("Its command blocks build these completely: " + h.names.join(", ") + ". The rest is built by /villagetown go as you walk around.");
      if (h.skipped) say(h.skipped + " buildings did not fit into the command blocks; the builder does them instead.");
      hud();
    }

    function handle(args) {
      var sub = String(args[0] || "").toLowerCase();
      switch (sub) {
        case "": case "help": help(); break;
        case "start": cmdStart(args.slice(1)); break;
        case "yes": cmdYes(); break;
        case "pause":
          if (E.status === "running" || E.hallJob) { E.paused = true; say("Villagetown paused. /villagetown resume continues."); hud(); }
          else say("Nothing is running.");
          break;
        case "resume":
          E.paused = false;
          if (!E.plan) { say("No village to resume. Type /villagetown start."); break; }
          if (E.status === "stopped") E.status = "running";
          if (E.status === "running" || E.hallJob) { E.lastScan = -1e9; say("Villagetown resumed."); hud(); }
          else say("Villagetown is " + E.status + ".");
          break;
        case "stop":
          E.hallJob = null; clearHall(); endTour(false); resetRuntime(); E.paused = false;
          if (E.plan && E.status !== "done") E.status = "stopped";
          say("Villagetown stopped. Progress is saved; /villagetown resume continues."); hud();
          break;
        case "status": cmdStatus(); break;
        case "speed": {
          var n = parseInt(args[1], 10);
          if (!(n >= 1 && n <= MAX_SPEED)) { say("Speed is commands per second, 1 to " + MAX_SPEED + " (now " + E.speed + "). A laggy computer wants 1 to 3."); break; }
          E.speed = n; persist(); say("Speed set to " + n + " command" + (n === 1 ? "" : "s") + " per second.");
          break;
        }
        case "go": {
          // everything in one step: start (or continue) the village without the extra confirmation
          if (E.plan) {
            E.paused = false;
            if (E.status === "stopped" || E.status === "done" || E.status === "idle") E.status = "running";
            E.lastScan = -1e9; persist(); say("Villagetown is building. Walk around slowly."); hud();
          } else {
            cmdStart([args[1] || DEFAULT_SIZE]);
            if (E.pending) cmdYes();
          }
          break;
        }
        case "hall": cmdHall(); break;
        case "tour": cmdTour(args.slice(1)); break;
        case "report": { var rt = report(); if (env.report) env.report(rt); else say(rt); break; }
        case "all": {
          // the hands-free way: plan the village, build the hall, then tour every part of it
          if (!E.plan) { cmdStart([args[1] || DEFAULT_SIZE]); if (E.pending) cmdYes(); }
          if (!E.plan) break;
          if (!E.plan.hallDone && !E.hallJob) cmdHall();
          cmdTour([]);
          break;
        }
        case "villagers": {
          var vn = parseInt(args[1], 10);
          if (String(args[1] || "").toLowerCase() === "reset") {
            if (!E.plan) { say("No village yet."); break; }
            E.plan.summoned = {}; persist();
            say("Forgot which villagers were summoned. To clean up a world with doubled villagers: /kill @e[type=Villager] (removes EVERY villager in the loaded area), then /villagetown tour redo. Each villager is summoned once.");
            break;
          }
          if (!(vn >= 0 && vn <= MAX_CROWD)) { say("Villagers per house: 0 to " + MAX_CROWD + " (now " + E.crowd + "). Shops, streets and big buildings get a crowd too. More villagers = more lag: try 1 if the game struggles. It applies to buildings built from now on; /villagetown tour redo rebuilds everything with the new number."); break; }
          E.crowd = vn; E.cache = {}; persist();
          say("Villagers per house set to " + vn + ". About " + estimateVillagers(vn) + " villagers in the whole village. Villagers are summoned once per building and never repeated, so this only adds to buildings that are not built yet (or have fewer than the new number). To start the crowd over: /villagetown villagers reset.");
          break;
        }
        case "chunks": {
          var cn = parseInt(args[1], 10);
          if (!(cn >= 2 && cn <= 32)) { say("Usage: /villagetown chunks <2-32>: your render distance in chunks (now " + chunksRd() + (E.rdUser ? ", set by you" : renderChunks() ? ", read from the game" : ", the safe default") + "). Houses half built? Try /villagetown chunks 2."); break; }
          E.rdUser = cn; E.cache = {}; persist(); say("Loaded area set to " + cn + " chunks around you.");
          break;
        }
        case "radius": {
          var rn = parseInt(args[1], 10);
          if (!(rn >= 8 && rn <= 64)) { say("Radius is how far from you it builds, 8 to 64 blocks (now " + loadedRadius() + "). Keep it under your render distance in blocks (chunks x 16). Houses half built? Try /villagetown radius 20."); break; }
          E.radiusUser = rn; persist(); say("Build radius set to " + rn + " blocks.");
          break;
        }
        case "redo": {
          if (!E.plan) { say("No village yet. Type /villagetown start."); break; }
          var pr = env.pos();
          if (!pr) { say("I cannot read your position. Are you in a world?"); break; }
          var nr = 0, rr = loadedRadius();
          E.plan.layout.units.forEach(function (u) { if ((E.plan.built[u.id] || E.failed[u.id]) && cheb(pr, u) <= rr) { delete E.plan.built[u.id]; delete E.fails[u.id]; delete E.verified[u.id]; delete E.failed[u.id]; delete E.attempts[u.id]; release(u.id); nr++; } });
          if (E.status === "done") E.status = "running";
          E.lastScan = -1e9; persist();
          say("Building " + nr + " plots near you again (this repairs half-built houses). " + (E.status === "stopped" ? "Type /villagetown resume to start." : ""));
          hud();
          break;
        }
        case "reset":
          try {
            var key = E.plan ? (E.key || saveKey(safeIdent(), E.plan.origin)) : null;
            if (key) { env.store.remove(key); var idx = storeIndex(env.store).filter(function (k) { return k !== key; }); env.store.set(STORE_PREFIX + "index", JSON.stringify(idx)); }
          } catch (e) { /* storage blocked */ }
          E.plan = null; E.status = "idle"; E.pending = null; E.hallJob = null; clearHall(); E.tour = null; E.paused = false; E.key = null; resetRuntime(); clearVerify(true);
          say("Villagetown forgotten (the blocks already built stay in the world)."); hud();
          break;
        default: say("Unknown option. Type /villagetown for help.");
      }
    }

    function tick() {
      if (!E.loaded) {
        var p0 = env.pos();
        if (!p0) return;
        E.loaded = true;
        tryResume(p0);
        var hr = loadHall();
        if (hr && !E.hallJob && Math.hypot(p0.x - hr.origin.x, p0.z - hr.origin.z) <= 80) say("Villagetown: an unfinished Command Block Hall was found (step " + hr.i + " of " + hr.total + "). Type /villagetown hall to finish it.");
        hud();
      }
      var now = env.now();
      if (E.pending && now > E.pending.until) { E.pending = null; say("Villagetown start timed out. Type /villagetown start again."); }
      var active = (E.status === "running" || E.hallJob) && !E.paused;
      if (!active) return;
      verifyStep();
      if (E.tour) {
        tourStep();
        // between a teleport and the end of the wait the game is still loading the land: build nothing (the commands would be refused)
        if (E.tour && E.tour.phase !== "build" && !E.hallJob) return;
      }
      if (E.status === "running" && E.plan && now - E.lastScan >= 1000) {
        E.lastScan = now;
        var p = env.pos();
        if (p) scan(p);
        hud();
      }
      process();
    }

    function leaveWorld() {
      E.plan = null; E.status = "idle"; E.pending = null; E.hallJob = null; E.tour = null; E.paused = false; E.loaded = false; E.key = null; E.hallAt = null;
      resetRuntime(); clearVerify(true); hud();
    }

    return { handle: handle, tick: tick, leaveWorld: leaveWorld, state: E, hudText: hudText };
  }

  var api = {
    SIZES: SIZES, LANDMARKS: LANDMARKS, BUILD_RADIUS: BUILD_RADIUS, COMMANDS_PER_SECOND: COMMANDS_PER_SECOND, HALL_REACH: HALL_REACH,
    makeLayout: makeLayout, unitCommands: unitCommands, hallCommands: hallCommands, hallCells: hallCells, wellCmds: wellCmds,
    render: render, renderFit: renderFit, commandCost: commandCost, loadedTest: loadedTest, cmdLoaded: cmdLoaded, cmdsLoaded: cmdsLoaded, renderAll: renderAll, fillVolume: fillVolume, trimToHall: trimToHall,
    sentinelsFor: sentinelsFor, blockMatches: blockMatches, sanitizeSave: sanitizeSave, saveKey: saveKey, createEngine: createEngine, STORE_PREFIX: STORE_PREFIX
  };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  // =====================================================================================
  // Everything below needs the real EaglerForge Injector ModAPI.
  // =====================================================================================
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.util) {
    var why = typeof ModAPI === "undefined"
      ? "this game has no ModAPI"
      : "ModAPI found, flavour: " + String(ModAPI.flavour) + ", util: " + typeof ModAPI.util;
    if (typeof console !== "undefined") console.log("[Villagetown] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Villagetown cannot run here: " + why, false);
    return;
  }

  try {
    try {
      ModAPI.meta.title("Villagetown");
      ModAPI.meta.description("Builds the walled village of Diary of an 8-Bit Warrior as you walk, plus a command block hall. /villagetown");
      ModAPI.meta.credits("Eamonn");
    } catch (e) { /* metadata is optional */ }
    ModAPI.require("player");
    ModAPI.require("world");

    // Player position: ModAPI.player.posX / posY / posZ (VERIFIED: used in the Injector VClip tutorial).
    // The "corrective" proxy is only a fallback for TeaVM's renamed fields (documented in the quirks page).
    function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
    // Render distance in chunks. UNVERIFIED field name (vanilla GameSettings.renderDistanceChunks); null when unreadable,
    // in which case the engine uses its safe default radius.
    function chunks() {
      try {
        var gs = ModAPI.mc.gameSettings, v = gs.renderDistanceChunks;
        if (typeof v !== "number" && typeof gs.getCorrective === "function") v = gs.getCorrective().renderDistanceChunks;
        return typeof v === "number" ? v : null;
      } catch (e) { return null; }
    }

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
    // "In a world" = the Injector has a client world and player (javaClient.$theWorld / $thePlayer: VERIFIED in postinit.js).
    function inWorld() {
      try {
        if (!ModAPI.player || !ModAPI.world) return false;
        var jc = ModAPI.javaClient;
        return jc ? !!(jc.$theWorld && jc.$thePlayer) : true;
      } catch (e) { return false; }
    }
    var ownLines = [], ownBusy = false;     // what this mod printed itself, so chatErrors() shows only the game's replies
    function plain(t) { return String(t).replace(/\u00a7./g, ""); }
    function say(text) {
      ownLines.push(plain(text)); if (ownLines.length > 120) ownLines.shift();
      ownBusy = true;
      try { ModAPI.displayToChat(text); } catch (e) { /* not in a world */ }
      ownBusy = false;
    }
    function sendCmd(text) { ModAPI.player.sendChatMessage(ModAPI.util.str(text)); }

    // The report panel: plain text the player can select and copy (click in it, Cmd+A, Cmd+C), Esc closes it.
    var reportKeyHooked = false;
    function closeReport() { var o = document.getElementById("vt-report"); if (o && o.parentNode) o.parentNode.removeChild(o); }
    function showReport(text) {
      try {
        closeReport();
        try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
        var ov = document.createElement("div"); ov.id = "vt-report";
        ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;font:12px monospace;color:#eee";
        var box = document.createElement("div");
        box.style.cssText = "background:#222;border:3px solid #888;width:min(820px,95vw);max-height:92vh;overflow:auto;padding:12px";
        var head = document.createElement("div");
        head.textContent = "Villagetown report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.";
        head.style.cssText = "color:#ffcc44;margin-bottom:6px";
        var pre = document.createElement("pre");
        pre.textContent = text; pre.style.cssText = "white-space:pre-wrap;word-break:break-all;user-select:text;-webkit-user-select:text;margin:6px 0;color:#eee";
        var btn = document.createElement("button"); btn.textContent = "Close"; btn.style.cssText = "font:inherit;padding:4px 12px;cursor:pointer";
        btn.addEventListener("click", closeReport);
        box.appendChild(head); box.appendChild(pre); box.appendChild(btn); ov.appendChild(box); document.body.appendChild(ov);
        if (!reportKeyHooked) { reportKeyHooked = true; window.addEventListener("keydown", function (e) { if (e.code === "Escape" && document.getElementById("vt-report")) { closeReport(); e.preventDefault(); e.stopPropagation(); } }, true); }
      } catch (err) { say("Villagetown: could not open the report panel (" + err + ")"); }
    }

    // World identifier. UNVERIFIED: no documented API for the save name. The client-side world is normally called
    // "MpServer" (useless, so it is ignored). We try the world name, then the world spawn point; if neither works
    // the save is keyed by the village origin coordinates and the player is told to /villagetown reset in new worlds.
    function jstr(x) { try { if (x == null) return ""; if (typeof x === "string") return x; return String(ModAPI.util.unstr(x.getRef ? x.getRef() : x)); } catch (e) { return ""; } }
    function ident() {
      try {
        var nm = jstr(ModAPI.world.getWorldInfo().getWorldName());
        if (nm && nm !== "MpServer" && nm !== "null") return { id: "n_" + nm.replace(/[^A-Za-z0-9_\-]/g, "_").slice(0, 40), kind: "name" };
      } catch (e) { /* UNVERIFIED path not available */ }
      try {
        var wi = ModAPI.world.getWorldInfo(), sx = wi.getSpawnX(), sz = wi.getSpawnZ();
        if (typeof sx === "number" && typeof sz === "number") return { id: "s_" + sx + "_" + sz, kind: "spawn" };
      } catch (e) { /* UNVERIFIED path not available */ }
      return { id: "", kind: "none" };
    }

    // ---------- reading the world and the chat (closed loop) ----------
    // Block ids of Minecraft 1.8 for the blocks the village uses (Block.getIdFromBlock is VERIFIED: ModAPI.util.getIdFromBlock,
    // core/postinit.js line 1254). The names are the 1.8 registry names, so they match the names in the commands.
    var BLOCK_NAMES = { 0: "air", 1: "stone", 2: "grass", 3: "dirt", 4: "cobblestone", 5: "planks", 8: "flowing_water", 9: "water", 12: "sand", 13: "gravel",
      17: "log", 18: "leaves", 20: "glass", 24: "sandstone", 35: "wool", 42: "iron_block", 44: "stone_slab", 45: "brick_block", 47: "bookshelf",
      48: "mossy_cobblestone", 50: "torch", 58: "crafting_table", 61: "furnace", 62: "lit_furnace", 63: "standing_sign", 64: "wooden_door",
      85: "fence", 89: "glowstone", 92: "cake", 98: "stonebrick", 102: "glass_pane", 137: "command_block", 145: "anvil", 152: "redstone_block",
      155: "quartz_block", 161: "leaves2", 162: "log2", 169: "sea_lantern", 170: "hay_block" };
    function rawOf(x) { return x && typeof x.getRef === "function" ? x.getRef() : x; }
    var bpCtor = null;
    /** BlockPos(int,int,int) through the reflect constructors; each candidate is tested once (getX/getY/getZ must come back). */
    function blockPosCtor() {
      if (bpCtor) return bpCtor;
      var ids = ModAPI.is_1_12 ? ["net.minecraft.util.math.BlockPos", "net.minecraft.util.BlockPos"] : ["net.minecraft.util.BlockPos", "net.minecraft.util.math.BlockPos"];
      for (var i = 0; i < ids.length && !bpCtor; i++) {
        var cls = null;
        try { cls = ModAPI.reflect.getClassById(ids[i]); } catch (e) { cls = null; }
        var list = (cls && cls.constructors) || [];
        for (var j = 0; j < list.length && !bpCtor; j++) {
          if (list[j].length !== 3) continue;
          try { var t = ModAPI.util.wrap(list[j](1, 2, 3)); if (t.getX() === 1 && t.getY() === 2 && t.getZ() === 3) bpCtor = list[j]; } catch (e) { /* next constructor */ }
        }
      }
      return bpCtor;
    }
    /** Lower-case block name at integer x,y,z in the CLIENT world, or null when it cannot be read (not in a world, chunk not
     *  received yet, API missing). UNVERIFIED: world.getBlockState, state.getBlock, getChunkFromBlockCoords(..).isEmpty are vanilla 1.8
     *  methods; the Injector docs say ModAPI.world is a WorldClient but show no example of calling them. */
    function blockAt(x, y, z) {
      try {
        if (!inWorld() || typeof x !== "number" || y < 0 || y > 255) return null;
        var ctor = blockPosCtor();
        if (!ctor) return null;
        var pos = ctor(x, y, z);
        try {                                                  // a chunk the client has not received is an EmptyChunk: unreadable, not "air"
          var ch = ModAPI.world.getChunkFromBlockCoords(pos);
          if (ch && ch.isEmpty()) return null;
        } catch (e) { /* cannot tell: read the block anyway (air then simply fails a check) */ }
        var st = ModAPI.world.getBlockState(pos);
        if (!st) return null;
        var id = ModAPI.util.getIdFromBlock(rawOf(st.getBlock()));
        if (typeof id !== "number" || !isFinite(id)) return null;
        return BLOCK_NAMES[id] || ("block#" + id);
      } catch (e) { return null; }
    }

    var villagerCls;
    /** Villagers standing in the box x0..x1, z0..z1 of the CLIENT world as [{x,y,z}], or null when entities cannot be read here.
     *  UNVERIFIED: loadedEntityList.size()/get(i) and getEntityId() are used by warrior-diary.js and book1.js; entity.posX/posY/posZ
     *  read like ModAPI.player.posX; EntityVillager is recognised with reflect instanceOf as in warrior-diary.js. Only used to avoid
     *  summoning the same villager twice, so "cannot read" just means each villager is summoned once and never repaired. */
    function villagersIn(x0, z0, x1, z1) {
      try {
        if (!inWorld()) return null;
        if (villagerCls === undefined) { try { villagerCls = ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityVillager") || null; } catch (e) { villagerCls = null; } }
        if (!villagerCls) return null;
        var list = ModAPI.world.loadedEntityList, size = list.size(), out = [], i, e, x, y, z;
        if (typeof size !== "number") return null;
        for (i = 0; i < size && i < 4000; i++) {
          e = list.get(i);
          x = num(e.posX); z = num(e.posZ);
          if (x === null || z === null) return null;                     // positions cannot be read: do not guess
          if (x < x0 || x > x1 || z < z0 || z > z1) continue;
          y = num(e.posY);
          if (y === null) return null;
          if (villagerCls.instanceOf(rawOf(e))) out.push({ x: x, y: y, z: z });
        }
        return out;
      } catch (e2) { return null; }
    }

    // Chat lines. Two ways, both UNVERIFIED (the docs list no client "message received" event; "receivechatmessage" is server only):
    //  1. read the chat GUI list: ModAPI.javaClient.$ingameGUI.$persistantChatGUI (these two field names ARE verified, core/postinit.js
    //     line 889, displayToChat) -> getCorrective().chatLines (vanilla GuiNewChat; index 0 = newest) -> ChatLine.getChatComponent().getUnformattedText().
    //  2. hook GuiNewChat.printChatMessage (its method name is verified at postinit line 889; replacing methods through ModAPI.hooks.methods
    //     is verified at line 1047 for sendChatMessage). It may have been inlined by TeaVM, so it is only a fallback.
    var hookBuf = [], hookNames = [];
    function hookChat() {
      ["nmcg_GuiNewChat_printChatMessage", "nmcg_GuiNewChat_printChatMessageWithOptionalDeletion"].forEach(function (nm) {
        try {
          var orig = ModAPI.hooks.methods[nm];
          if (typeof orig !== "function") return;
          ModAPI.hooks.methods[nm] = function ($this, $comp) {
            var r = orig.apply(this, arguments);
            try { if (!ownBusy && $comp && hookBuf[hookBuf.length - 1] !== $comp) { hookBuf.push($comp); if (hookBuf.length > 60) hookBuf.shift(); } } catch (e) { /* never break the chat */ }
            return r;
          };
          hookNames.push(nm);
        } catch (e) { /* hook not possible */ }
      });
    }
    function compText(comp) { try { return plain(jstr(ModAPI.util.wrap(rawOf(comp)).getUnformattedText())); } catch (e) { return ""; } }
    /** Every line in the chat GUI, oldest first; null when the list cannot be read. */
    function chatLinesAll(max) {
      try {
        var gui = ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI);
        var cg = typeof gui.getCorrective === "function" ? gui.getCorrective() : gui;
        var lines = cg.chatLines, n = lines.size(), out = [];
        for (var i = 0; i < n && i < max; i++) {
          var cl = lines.get(i), t = "";
          try { t = compText(cl.getChatComponent()); } catch (e) { t = ""; }
          if (!t) { try { t = compText(cl.lineString); } catch (e) { t = ""; } }
          out.push(t);
        }
        return out.reverse();
      } catch (e) { return null; }
    }
    /** The newest lines the GAME printed (command replies such as "Cannot place blocks outside of the world"), not this mod's own. */
    function chatErrors(n) {
      n = n || 10;
      try {
        var all = chatLinesAll(80);
        if (!all) all = hookBuf.slice(-60).map(compText);
        return all.filter(function (t) { return t && ownLines.indexOf(t) < 0; }).slice(-n);
      } catch (e) { return []; }
    }
    var chatMode = "";
    /** One probe: print a tagged line, then see whether the chat GUI list (or the hook) saw it. */
    function probeChat() {
      var tag = "[Villagetown chat check " + Math.floor(Math.random() * 1e6) + "]";
      ownLines.push(tag);
      var before = hookBuf.length, mark = hookBuf[hookBuf.length - 1];
      try { ModAPI.displayToChat(tag); } catch (e) { /* ignore */ }
      var all = chatLinesAll(10);
      if (all && all.indexOf(tag) >= 0) return "chat lines";
      var seen = hookBuf.length !== before || hookBuf[hookBuf.length - 1] !== mark;
      return seen ? "hook (only confirmed once a game reply arrives)" : "";
    }
    try { hookChat(); } catch (e) { /* ignore */ }

    var store = {
      get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
      set: function (k, v) { localStorage.setItem(k, v); },
      remove: function (k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
    };

    // Small status line (textContent only).
    var hudEl = null;
    function hud(text) {
      try {
        if (typeof document === "undefined" || !document.body) return;
        if (!text) { if (hudEl && hudEl.parentNode) hudEl.parentNode.removeChild(hudEl); hudEl = null; return; }
        if (!hudEl) {
          hudEl = document.createElement("div");
          hudEl.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:2147483646;padding:3px 8px;font:12px monospace;" +
            "color:#fff;background:rgba(0,0,0,.55);pointer-events:none";
          document.body.appendChild(hudEl);
        }
        hudEl.textContent = text;
      } catch (e) { /* ignore */ }
    }

    var engine = createEngine({
      now: function () { return Date.now(); }, chunks: chunks, pos: pos, send: sendCmd, say: say, store: store, ident: ident, hud: hud, report: showReport,
      blockAt: blockAt, villagersIn: villagersIn, chatTail: chatErrors
    });

    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var parts = m.slice(1).trim().split(/\s+/);
        if (parts[0].toLowerCase() !== "villagetown") return;
        ev.preventDefault = true;
        engine.handle(parts.slice(1));
      } catch (e) { say("Villagetown error: " + e); }
    });

    var wasIn = false, probeAt = 0, probeTries = 0, probeDone = true;
    ModAPI.addEventListener("update", function () {
      try {
        var now = inWorld();
        if (!now) { if (wasIn) { wasIn = false; engine.leaveWorld(); } return; }
        if (!wasIn) { probeDone = false; probeTries = 0; probeAt = Date.now() + 3000; }
        wasIn = true;
        if (!probeDone && Date.now() >= probeAt) {
          // probe once per world visit: can this client read blocks and chat lines? (retried for a few seconds while the land loads)
          var p0 = pos(), sample = p0 ? blockAt(Math.floor(p0.x), Math.floor(p0.y) - 1, Math.floor(p0.z)) : null;
          probeTries++;
          if (sample !== null || probeTries >= 8) {
            probeDone = true;
            chatMode = probeChat();
            say("Villagetown: block reading: " + (sample !== null ? "yes (under your feet: " + sample + ")" : "no") + ", chat reading: " + (chatMode ? "yes (" + chatMode + ")" : "no") + "." +
              (sample === null ? " Without block reading the builder cannot check its work." : ""));
          } else probeAt = Date.now() + 1000;
        }
        engine.tick();
      } catch (e) { /* never break the game loop */ }
    });
    banner("Villagetown builder " + VERSION + " loaded. Type /villagetown", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Villagetown] failed to start", err);
    banner("Villagetown failed to start: " + err, false);
  }
})();
