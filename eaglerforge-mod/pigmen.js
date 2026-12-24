/*
 * Pig Man Riders - an EaglerForge (Injector build) mod. One file, no dependencies, no network, no eval.
 *
 * WHAT IT ADDS: zombie pig men that ride a black, saddled, very fast horse called "Nightmare", carry an IRON SWORD, wear BLACK LEATHER ARMOUR
 * and are angry at you from the moment they spawn (they hunt you). They spawn by themselves now and then, or on command.
 *
 * COMMANDS (typed in chat, never sent to the server):
 *   /pigman [n] [mount]    summon n riders (1-5) around you (mount: horse, spider or zombie; default horse = the Nightmare)
 *   /pigman spawn on|off   switch the natural spawning on or off (it is ON by default)
 *   /pigman mount <type>   the mount used by natural spawns (horse, spider, zombie)
 *   /pigman status         what is going on
 *   /pigman feedback on    restore the command feedback in chat if a spawn was interrupted
 *
 * HONEST LIMITS (Minecraft 1.8 + a JavaScript mod):
 *  - A truly NEW mob (new model, new texture, new AI) cannot be made here. The Nightmare is a real horse (4 legs, looks exactly like a horse)
 *    set up with NBT: black coat, tame, saddled, 0.5 speed, 60 health, named. RED EYES are not possible: eyes are part of the horse's texture.
 *  - A mob rider steers a SADDLED horse (the horse takes the rider's moving direction), that is why the horse is saddled. If your game does not do
 *    that the horse wanders. Then use /pigman mount spider or zombie: those mounts hunt on their own (a spider only in the dark).
 *  - Everything is spawned with ordinary game commands of at most 100 characters (the chat limit), one rider at a time (temporary names P1 and H1).
 *    UNVERIFIED in the real game: every command's effect. Errors from the game show up in red in the chat.
 */
(function () {
  "use strict";

  var VERSION = "v1";
  var S = String.fromCharCode(167);
  var MAX_CMD = 100;
  var RIDER_NAME = "Pig Man Rider", MOUNT_NAME = "Nightmare";
  var CMDS_PER_SECOND = 3;                    /* the chat sends at most this many commands per second (an op is not kicked for spam, but the game stays calm) */
  var RING_MIN = 22, RING_MAX = 30;           /* riders appear this far from you */
  var FIRST_SPAWN_S = 90, GAP_MIN_S = 180, GAP_MAX_S = 360, CAP = 2;   /* natural spawns: first after 90 s, then every 3-6 minutes, at most 2 alive */

  /* ---------------------------------------------------------------- pure part: the command sequence (exported for tests) ---------- */
  /* mount definitions. "fix" = ordinary game commands that configure the mount once it is named H1. */
  var MOUNTS = {
    horse: { id: "Horse", fix: [
      "/entitydata @e[name=H1] {Tame:1b,Variant:4,SaddleItem:{id:329,Count:1}}",
      '/entitydata @e[name=H1] {Attributes:[{Name:"generic.movementSpeed",Base:0.5d}]}',
      '/entitydata @e[name=H1] {Attributes:[{Name:"generic.maxHealth",Base:60d}],Health:60f}'
    ], name: MOUNT_NAME },
    spider: { id: "Spider", fix: [], name: "Pig Man Spider" },
    zombie: { id: "Zombie", fix: ["/replaceitem entity @e[name=H1] slot.armor.head 298"], name: "Pig Man Zombie" }   /* a helmet so the mount does not burn by day */
  };
  var ARMOUR = [["head", 298], ["chest", 299], ["legs", 300], ["feet", 301]];   /* leather cap, tunic, pants, boots */

  /** o: { px, py, pz (integers: where the player is), tx, tz (integers: where the rider should end up), mount, uuid|null }. Returns the commands in order. */
  function sequence(o) {
    var M = MOUNTS[o.mount] || MOUNTS.horse, P = "@e[name=P1]", c = [];
    c.push("/summon PigZombie " + o.px + " " + o.py + " " + o.pz + ' {CustomName:"P1",Riding:{id:"' + M.id + '"}}');
    c.push("/entitydata @e[type=" + M.id + ",x=" + o.px + ",y=" + o.py + ",z=" + o.pz + ',c=1] {CustomName:"H1"}');
    c.push("/spreadplayers " + o.tx + " " + o.tz + " 0 5 false @e[name=H1]");       /* onto the surface, away from you; the rider goes along */
    M.fix.forEach(function (x) { c.push(x); });
    c.push("/entitydata " + P + " {Anger:32767s,PersistenceRequired:1b}");          /* angry: from now on it hunts */
    if (o.uuid) c.push("/entitydata " + P + ' {HurtBy:"' + o.uuid + '"}');          /* you are its target, even without a line of sight */
    c.push("/entitydata " + P + ' {Attributes:[{Name:"generic.followRange",Base:64d}]}');
    c.push("/replaceitem entity " + P + " slot.weapon 267");                          /* iron sword */
    ARMOUR.forEach(function (a) { c.push("/replaceitem entity " + P + " slot.armor." + a[0] + " " + a[1] + " 1 0 {display:{color:0}}"); });   /* black leather */
    c.push("/entitydata " + P + ' {CustomName:"' + RIDER_NAME + '",DropChances:[0.25F,0.25F,0.25F,0.25F,0.25F]}');
    c.push("/entitydata @e[name=H1] " + '{CustomName:"' + M.name + '"}');
    return c;
  }
  /** One rider's whole batch is wrapped in "no command feedback" so the chat is not flooded. */
  function batch(seqs) {
    var out = ["/gamerule sendCommandFeedback false"];
    seqs.forEach(function (q) { q.forEach(function (c) { out.push(c); }); });
    out.push("/gamerule sendCommandFeedback true");
    return out;
  }
  function checkCommands(list) {
    list.forEach(function (c) {
      if (c.length > MAX_CMD) throw new Error("command too long (" + c.length + "): " + c);
      if (c.indexOf(S) >= 0) throw new Error("section sign in a command: " + c);
    });
    return list;
  }
  /** A point RING_MIN..RING_MAX blocks from (px, pz) in a random direction. rnd() returns [0,1). */
  function ringPoint(px, pz, rnd) {
    var a = rnd() * Math.PI * 2, r = RING_MIN + rnd() * (RING_MAX - RING_MIN);
    return { x: Math.round(px + Math.cos(a) * r), z: Math.round(pz + Math.sin(a) * r) };
  }

  var api = { sequence: sequence, batch: batch, checkCommands: checkCommands, ringPoint: ringPoint, MOUNTS: MOUNTS, ARMOUR: ARMOUR,
    RING_MIN: RING_MIN, RING_MAX: RING_MAX, CAP: CAP, RIDER_NAME: RIDER_NAME, MOUNT_NAME: MOUNT_NAME, VERSION: VERSION };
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
    if (typeof console !== "undefined") console.log("[PigMen] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Pig Man Riders loaded but cannot run here: " + why, false);
    return;
  }

  try {
    try { ModAPI.meta.title("Pig Man Riders"); ModAPI.meta.description("Pig men on black horses hunt you. Type /pigman."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    try { ModAPI.require("player"); } catch (e) { /* optional */ }

    var st = { on: true, mount: "horse", queue: [], credit: 0, spawned: 0, sent: 0, nextSpawn: 0, ticks: 0, wasIn: false, countNote: "not read yet", feedbackOff: false };
    var FLAG_KEY = "pigmen.feedbackOff", ON_KEY = "pigmen.spawn";
    function store(k, v) { try { if (v === undefined) return typeof localStorage !== "undefined" ? localStorage.getItem(k) : null; if (typeof localStorage !== "undefined") { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } } catch (e) { /* no storage */ } return null; }
    if (store(ON_KEY) === "off") st.on = false;

    function inWorld() { return !!(ModAPI.player && ModAPI.world); }
    function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    function pos() {
      try {
        var p = ModAPI.player, x = num(p.posX), y = num(p.posY), z = num(p.posZ);
        return x === null || y === null || z === null ? null : { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) };
      } catch (e) { return null; }
    }
    function playerUuid() {
      try {
        var t = ModAPI.player.getUniqueID().toString();
        var s = typeof t === "string" ? t : String(ModAPI.util.unstr(t && typeof t.getRef === "function" ? t.getRef() : t));
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s) ? s : null;
      } catch (e) { return null; }
    }
    function sendCmd(text) {
      if (text.length > MAX_CMD || text.indexOf(S) >= 0) throw new Error("refused: " + text.slice(0, 50));
      ModAPI.player.sendChatMessage(ModAPI.util.str(text));
    }
    /** How many riders are alive in the loaded world (null = cannot read the entity list). Newest entities first, at most 400 looked at. */
    function riderCount() {
      try {
        var list = ModAPI.world.loadedEntityList, size = list.size(), n = 0, i, e, nm;
        if (typeof size !== "number") return null;
        for (i = size - 1; i >= Math.max(0, size - 400); i--) {
          e = list.get(i);
          nm = typeof e.getCustomNameTag === "function" ? e.getCustomNameTag() : "";
          nm = typeof nm === "string" ? nm : String(ModAPI.util.unstr(nm && typeof nm.getRef === "function" ? nm.getRef() : nm));
          if (nm === RIDER_NAME) n++;
        }
        return n;
      } catch (e2) { return null; }
    }

    /** Queue n riders. Returns a message for the player. */
    function summon(n, mount, natural) {
      var p = pos();
      if (!p) return "I cannot read your position, so nothing was summoned.";
      var uuid = playerUuid(), seqs = [], i, t;
      for (i = 0; i < n; i++) {
        t = ringPoint(p.x, p.z, Math.random);
        seqs.push(sequence({ px: p.x, py: p.y, pz: p.z, tx: t.x, tz: t.z, mount: mount, uuid: uuid }));
      }
      var cmds = checkCommands(batch(seqs));
      cmds.forEach(function (c) { st.queue.push(c); });
      st.spawned += n;
      if (!st.feedbackOff) { st.feedbackOff = true; store(FLAG_KEY, "1"); }
      return null;
    }

    function scheduleNext(afterSeconds) { st.nextSpawn = st.ticks + Math.round(20 * afterSeconds); }

    function statusLines() {
      var alive = riderCount();
      return [
        S + "6Pig Man Riders " + VERSION + S + "7: natural spawns " + (st.on ? S + "aON" : S + "cOFF") + S + "7, mount for natural spawns: " + st.mount + ", spawned so far: " + st.spawned,
        S + "7commands waiting: " + st.queue.length + ", sent: " + st.sent + ", alive near you: " + (alive === null ? "cannot read the entity list" : alive) + (st.on && st.nextSpawn > st.ticks ? ", next natural spawn in about " + Math.round((st.nextSpawn - st.ticks) / 20) + " s" : "")
      ];
    }

    function handle(args) {
      var sub = String(args[0] || "").toLowerCase();
      if (sub === "status") { statusLines().forEach(say); return; }
      if (sub === "spawn") {
        var v = String(args[1] || "").toLowerCase();
        if (v === "on" || v === "off") { st.on = v === "on"; store(ON_KEY, v); if (st.on) scheduleNext(FIRST_SPAWN_S); }
        say(S + "7Natural Pig Man Rider spawns are " + (st.on ? S + "aON" : S + "cOFF") + S + "7. /pigman spawn on|off");
        return;
      }
      if (sub === "mount") {
        var m = String(args[1] || "").toLowerCase();
        if (m === "nightmare") m = "horse";
        if (MOUNTS[m]) st.mount = m;
        say(S + "7Mount for natural spawns: " + S + "a" + st.mount + S + "7 (horse = the Nightmare, spider, zombie). A horse only chases if its rider can steer it; a spider hunts in the dark; a zombie always hunts.");
        return;
      }
      if (sub === "feedback") {
        try { sendCmd("/gamerule sendCommandFeedback true"); st.feedbackOff = false; store(FLAG_KEY, null); say(S + "aCommand feedback is back on."); } catch (e) { say(S + "cCould not send: " + e); }
        return;
      }
      /* /pigman [n] [mount] */
      var n = 1, mount = st.mount, i, a;
      for (i = 0; i < args.length; i++) {
        a = String(args[i]).toLowerCase();
        if (/^\d+$/.test(a)) n = Math.max(1, Math.min(5, parseInt(a, 10)));
        else if (a === "nightmare") mount = "horse";
        else if (MOUNTS[a]) mount = a;
        else if (a) { say(S + "7Usage: /pigman [1-5] [horse|spider|zombie], /pigman spawn on|off, /pigman mount <type>, /pigman status"); return; }
      }
      if (!inWorld()) { say(S + "cJoin a world first."); return; }
      var err = summon(n, mount, false);
      if (err) { say(S + "c" + err); return; }
      say(S + "cPig Man Rider" + (n > 1 ? "s" : "") + " coming: " + n + " on " + (mount === "horse" ? "a Nightmare" : "a " + mount) + (n > 1 ? " each" : "") + ". It takes about " + Math.ceil(n * 17 / CMDS_PER_SECOND) + " seconds; they hunt you.");
    }

    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var parts = m.slice(1).trim().split(/\s+/);
        if (parts[0].toLowerCase() !== "pigman") return;
        ev.preventDefault = true;
        handle(parts.slice(1));
      } catch (e) { say(S + "cPig Man Riders error: " + e); }
    });

    ModAPI.addEventListener("update", function () {
      try {
        var now = inWorld();
        if (!now) { st.wasIn = false; st.ticks = 0; st.queue = []; return; }
        if (!st.wasIn) {
          st.wasIn = true; st.ticks = 0; st.queue = []; st.credit = 0;
          scheduleNext(FIRST_SPAWN_S);
          if (store(FLAG_KEY) === "1") { try { sendCmd("/gamerule sendCommandFeedback true"); } catch (e) { /* ignore */ } store(FLAG_KEY, null); st.feedbackOff = false; }   /* an earlier spawn was interrupted */
        }
        st.ticks++;
        /* send queued commands, at most CMDS_PER_SECOND per second, never in a burst after a lag spike */
        if (st.queue.length) {
          st.credit = Math.min(1.5, st.credit + CMDS_PER_SECOND / 20);
          if (st.credit >= 1) {
            st.credit -= 1;
            try { sendCmd(st.queue.shift()); st.sent++; } catch (e) { say(S + "cPig Man Riders: " + e); }
            if (!st.queue.length && st.feedbackOff) { st.feedbackOff = false; store(FLAG_KEY, null); }
          }
        }
        /* natural spawn */
        if (st.on && st.ticks >= st.nextSpawn && !st.queue.length) {
          var alive = riderCount();
          st.countNote = alive === null ? "cannot read" : String(alive);
          if (alive !== null && alive >= CAP) { scheduleNext(60); return; }
          var err = summon(1, st.mount, true);
          if (!err) say(S + "cA Pig Man Rider is hunting you!");
          scheduleNext(GAP_MIN_S + Math.random() * (GAP_MAX_S - GAP_MIN_S));
        }
      } catch (e) { /* never break the game loop */ }
    });

    banner("Pig Man Riders " + VERSION + " loaded. Natural spawns " + (st.on ? "ON" : "OFF") + ". Type /pigman", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[PigMen] failed to start", err);
    banner("Pig Man Riders failed to start: " + err, false);
  }
})();
