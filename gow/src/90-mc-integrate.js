/* 90-mc-integrate.js  (owner: INTEGRATOR A)  The only engine fragment that touches LEGACY globals (scene, camera, renderer, units, villagers, castles,
 * ghostKeys, _camYaw/_camPitch, cameraMode, gameState, _dayT, damagePlayer, setHUD, chatPrint, ...).  Every legacy name is read at CALL time only: this
 * fragment is evaluated at the marker line 1109, long before most of them are initialised.
 *
 * Boot (template): `MC.init()` runs between `const BLAST_R` and the legacy "Build terrain" block; MC.on is set only when everything succeeded.
 * Opt-out: `?legacy=1` in location.search or localStorage gow_mc === "0" (MC.on stays false, the template hooks all fall through to legacy code).
 * Per frame: MC.onDayNight() (from tickDayNight, menu + play), MC.tickMenu(dt) (title screen) or MC.tick(dt) (after tickGhost/tickPossess).
 *
 * Decisions (where the contract was silent):
 *  - Renderer / lights / fog / CSS tweaks are applied inside MC.init (not at the legacy declarations) so a failed init leaves legacy untouched:
 *    init failure rolls the changes back (shadows, tone mapping, pixel ratio, far plane, environment map, sky dome, CSS class).
 *  - Ground height for movers is water-aware ("wading"): feet = max(bed, waterSurface - 0.9), so units swim at the surface of deep lakes.
 *  - MC.groundY(x,z) is the walkable SOLID top (water bed counts, leaves do not) and generates a missing chunk lazily; the per-frame mover code only
 *    uses already loaded chunks (peek) so it never triggers generation.
 *  - MC.eyeWorld() returns ONE shared THREE.Vector3 (do not keep or mutate it); inside possession/fort mode it is computed from the host mesh position
 *    (no matrix update needed, so it is never one frame stale).
 *  - Day length becomes 600 s in MC mode (legacy 120 s); sun/ambient/fill are retuned for NoToneMapping: noon = ambient 0.60 + sun 0.55 + fill 0.14.
 *  - TNT/catapult/fireball craters never carve below the footprint of a standing castle (by <= 0 under its 14x14 base) so castles do not float.
 *  - Sound: MC.bus 'sound' events are played with small procedural buffers (built lazily on the first event), non-positional, distance-attenuated.
 *  - HUD: MC.hud is initialised and fed {hp,hunger,air,sel,...} every frame (minimal wiring); Integration B owns visibility rules, input and screens.
 */
(function () {
  'use strict';

  const floor = Math.floor, abs = Math.abs, min = Math.min, max = Math.max, sqrt = Math.sqrt, exp = Math.exp, sin = Math.sin, cos = Math.cos, PI = Math.PI;
  const EMPTY = {};
  const NO_HITS = [];

  const SPAWN_X = 21, SPAWN_Z = 29;
  const ARENA = { x0: -21, x1: 108, z0: -21, z1: 40 };
  const DAY_LENGTH_MC = 600;
  const WADE = 0.9;            // feet stay at least this far below the water surface
  const WATER_TOP = 0.275;     // world y of the water surface (layer 0 top 0.4 minus 0.125)
  const STEP_UP = 1.15;        // max rise per move for legacy movers (one block + tolerance)
  const CAM_FAR = 320;

  MC.arenaRect = ARENA;
  MC.live = false;             // set by the template right before animate(): legacy `let`s (cameraMode...) are readable from then on

  const S = {
    inited: false, seed: 1337, tex: null, rd: 6,
    dl: 1, n: 0, sun: { x: 0.3, y: 0.9, z: 0.3 }, lastDl: -1, lastN: -1,
    colors: { sky: [0, 0, 0], horizon: [0, 0, 0], fog: [0, 0, 0] },
    wasGhost: true, dead: false, hudVis: null, resnap: true,
    settings: {}, sens: 1, uiOpen: false, relockAt: -1e9, wandCls: false, miniT: 0, fixT: 0, fixSig: -1, stepAcc: 0, lastX: 0, lastZ: 0, hasLast: false,
    sfx: null, saved: null, cssEl: null, eye: null, eul: null, dir: { x: 0, y: 0, z: -1 },
    hudState: { hp: 100, maxHp: 100, hunger: 20, air: 15, mode: 'survival', sel: 0, underwater: false, possessing: false, dead: false },
    mapCache: new Map(), lastChunk: null, lastCX: 0x7fffffff, lastCZ: 0x7fffffff
  };
  MC.S = S;

  // =================================================================================================================== settings / opt-out
  function wantMC() {
    try { if (/[?&]legacy=1(&|$)/.test(location.search)) return false; } catch (e) { /* no location */ }
    try { if (localStorage.getItem('gow_mc') === '0') return false; } catch (e) { /* storage blocked */ }
    return true;
  }
  MC.wantMC = wantMC;

  function loadSettings() {
    try { const j = JSON.parse(localStorage.getItem('gow_settings') || '{}'); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch (e) { return {}; }
  }
  function saveSettings() { try { localStorage.setItem('gow_settings', JSON.stringify(S.settings)); } catch (e) { /* quota / blocked */ } }
  let settingsLoaded = false;
  function ensureSettings() { if (!settingsLoaded) { S.settings = loadSettings(); settingsLoaded = true; } return S.settings; }
  function clampN(v, lo, hi, d) { v = +v; return v === v ? max(lo, min(hi, v)) : d; }
  /** apply the settings that do not depend on MC.on (fov, mouse sensitivity) */
  function applyBasics() {
    S.sens = clampN(ensureSettings().mouseSens, 0.2, 3, 1);
    try { if (typeof camera !== 'undefined' && camera) { camera.fov = clampN(S.settings.fov, 40, 110, 70); camera.updateProjectionMatrix(); } } catch (e) { /* camera not ready */ }
  }
  MC.settings = {
    get: function (k, d) { const v = ensureSettings()[k]; return v === undefined ? d : v; },
    /** set + persist + apply live (renderDistance, clouds, fov, mouseSens) */
    set: function (k, v) {
      ensureSettings()[k] = v; saveSettings();
      if (k === 'fov' || k === 'mouseSens') { applyBasics(); return; }
      if (!MC.on) return;
      MC.safe('settings', function () {
        if (k === 'renderDistance') { S.rd = max(2, min(16, v | 0)); MC.renderer.setRenderDistance(S.rd); S.lastN = -1; }
        else if (k === 'clouds') MC.sky.setCloudsVisible(!!v);
      });
    },
    applyAll: applyBasics
  };
  /** mouse sensitivity multiplier (1 = legacy 0.002 rad/px) */
  MC.sens = function () { return S.sens; };

  function urlSeed() {
    try { const m = /[?&]seed=(-?\d+)/.exec(location.search); if (m) return parseInt(m[1], 10) | 0; } catch (e) { /* ignore */ }
    return null;
  }
  const rnd = MC.rng(0x9e3779b1);   // cosmetic randomness (sound noise); engine code never uses Math.random
  function randomSeed() { return (MC.rng((Date.now() ^ ((typeof performance !== 'undefined' ? performance.now() : 0) * 1000)) >>> 0)() * 2147483647) | 0; }

  // =================================================================================================================== world
  function homeMap() {
    const map = RAW_MAP.map(function (r) { return r.slice(); });
    // tiles that collide with fixed structures / the spawn become plain grass (see INTEGRATION.md "Arena")
    [[2, 5], [5, 2], [5, 4], [0, 5], [6, 9], [7, 9], [1, 7]].forEach(function (cr) { map[cr[1]][cr[0]] = T.PLAIN; });
    return map;
  }
  function makeWorld(seed) {
    return new MC.World({
      seed: seed,
      genConfig: {
        arenas: [{ x0: ARENA.x0, x1: ARENA.x1, z0: ARENA.z0, z1: ARENA.z1 }], blend: 24,
        home: { originX: 0, originZ: 0, cs: CS, cols: COLS, rows: ROWS, map: homeMap(), T: { PLAIN: T.PLAIN, FOREST: T.FOREST, WATER: T.WATER, MOUNTAIN: T.MOUNTAIN, HQ: T.HQ } }
      }
    });
  }

  let offBlock = null, offLoad = null, offUnload = null;
  function hookWorld(w) {
    if (offBlock) { offBlock(); offBlock = null; }
    if (offLoad) { offLoad(); offLoad = null; }
    if (offUnload) { offUnload(); offUnload = null; }
    offBlock = w.on('block', function (e) { mapDirty(e.bx, e.bz, 0); });
    offLoad = w.on('chunkload', function (e) { mapDirty(e.cx << 4, e.cz << 4, 15); });
    offUnload = w.on('chunkunload', dropChunkCache);
  }

  // chunk lookup with a 1-entry cache (movers cluster); never generates
  function peekChunk(bx, bz) {
    const cx = bx >> 4, cz = bz >> 4;
    if (cx === S.lastCX && cz === S.lastCZ && S.lastChunk) return S.lastChunk;
    const c = MC.world ? MC.world.peek(cx, cz) : null;
    S.lastCX = cx; S.lastCZ = cz; S.lastChunk = c;
    return c;
  }
  function dropChunkCache() { S.lastChunk = null; S.lastCX = 0x7fffffff; S.lastCZ = 0x7fffffff; }

  /** world y a legacy mover stands at (water aware: wades/swims), NaN when the chunk is not loaded */
  function standY(x, z) {
    const bx = floor(x), bz = floor(z), c = peekChunk(bx, bz);
    if (!c) return NaN;
    const col = ((bx & 15) << 4) + (bz & 15), hy = c.heights[col];
    let y = hy + 0.4;
    if (hy < 0 && c.blocks[(col << 7) + 32] === MC.B.WATER) y = max(y, WATER_TOP - WADE);
    return y;
  }
  MC.standY = standY;

  /** walkable surface (solid, non-leaf top; the water bed counts). Generates the chunk when missing. */
  MC.groundY = function (x, z) {
    const w = MC.world;
    if (!w) return 0.4;
    return w.groundWorldY(x, z);
  };
  /** opts.water -> the water surface when the column is flooded */
  MC.surfaceY = function (x, z, opts) {
    const w = MC.world;
    if (!w) return 0.4;
    const bx = floor(x), bz = floor(z), hy = w.surfaceY(bx, bz);
    let y = MC.wy(hy + 1);
    if (opts && opts.water && hy < 0 && w.getBlock(bx, 0, bz) === MC.B.WATER) y = max(y, WATER_TOP);
    return y;
  };
  /** true when the world cell containing world point (x,y,z) is solid; never generates chunks (projectiles outside the loaded area fly free) */
  MC.isSolidAt = function (x, y, z) {
    const bx = floor(x), bz = floor(z), by = floor(y + 0.6);
    if (by < -32 || by > 95) return false;
    const c = peekChunk(bx, bz);
    if (!c) return false;
    return MC.SOLID[c.blocks[((((bx & 15) << 4) + (bz & 15)) << 7) + by + 32]] === 1;
  };

  /** a standing y for the commander body at (x,z): the surface, moved up until 2 cells of head room are free */
  MC.safeY = function (x, z) {
    const w = MC.world;
    let y = MC.groundY(x, z);
    if (!w) return y;
    const bx = floor(x), bz = floor(z);
    let by = MC.by(y + 0.01);
    for (let k = 0; k < 24; k++, by++) {
      if (!MC.SOLID[w.getBlock(bx, by, bz)] && !MC.SOLID[w.getBlock(bx, by + 1, bz)]) break;
    }
    return MC.wy(by);
  };

  // =================================================================================================================== camera / eye
  MC.eyeWorld = function () {
    const v = S.eye;
    if (!MC.on || !MC.live || !v) return camera.position;
    if (cameraMode === 'possess' && possessedUnit) { const p = possessedUnit.mesh.position; v.set(p.x, p.y + 1.5, p.z); }
    else if (cameraMode === 'fort' && possessedFort) { const p = possessedFort.mesh.position; v.set(p.x, p.y + 3.9, p.z); }
    else v.copy(camera.position);
    return v;
  };

  function applyLook() {
    S.eul.set(_camPitch, _camYaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(S.eul);
  }

  // =================================================================================================================== hooks
  MC.hooks = {
    damage: function (amount, cause) {
      if (MC.player && MC.player.isCreative()) return;
      S.lastCause = cause || 'shot';
      if (typeof damagePlayer === 'function') damagePlayer(amount);
      if (typeof SND_HIT !== 'undefined') { try { playUI(SND_HIT); } catch (e) { /* audio */ } }
    },
    setHUDText: function (s) { setHUD(s); },
    chat: function (s) { chatPrint(s, 'sys'); },
    getDaylight: function () { return S.dl; },
    getSunDir: function () { return S.sun; },
    entitiesNear: function (x, y, z, r) {
      const out = [], r2 = r * r;
      function scan(list, kind) {
        for (let i = 0; i < list.length; i++) {
          const o = list[i], m = o && o.mesh;
          if (!m) continue;
          const dx = m.position.x - x, dy = m.position.y - y, dz = m.position.z - z;
          if (dx * dx + dz * dz <= r2 && dy > -r - 1 && dy < r + 2) out.push({ kind: kind, ref: o, x: m.position.x, y: m.position.y, z: m.position.z });
        }
      }
      scan(units, 'unit'); scan(villagers, 'villager');
      return out;
    },
    onBlockBreak: function (bx, by, bz, id) { if (MC.survival) MC.survival.exh += 0.005; /* map cache is invalidated through the world 'block' event */ },
    onBlockPlace: function (bx, by, bz, id) { },
    // inventory screen opened / closed (Integration B: pointer lock + input gating)
    onUiOpen: function (open) { if (open) MC.input.uiOpened(); else MC.input.uiClosed(); },
    onUiClose: function () { MC.input.uiClosed(); },
    dropFromInventory: function (stack, all) { MC.dropStack(stack, all); },
    useBlock: function (tgt) { return MC.useBlock(tgt); }
  };

  // =================================================================================================================== init
  function injectCss() {
    const el = document.createElement('style');
    el.id = 'mc-integrate-css';
    // no cinematic colour grade / vignette / grain in MC mode; the menu blur keeps working (not:(.menu-blur) keeps its specificity edge)
    el.textContent = 'body.mc-on #game-canvas:not(.menu-blur){filter:none}body.mc-on #vignette,body.mc-on #grain-overlay{display:none}';
    document.head.appendChild(el);
    document.body.classList.add('mc-on');
    S.cssEl = el;
  }

  function applyRendererMode() {
    S.saved = {
      shadows: renderer.shadowMap.enabled, sunShadow: sun.castShadow, tone: renderer.toneMapping, pr: renderer.getPixelRatio ? renderer.getPixelRatio() : 1,
      far: camera.far, env: scene.environment, dome: _skyDome.visible, dayLength: DAY_LENGTH
    };
    renderer.shadowMap.enabled = false;
    sun.castShadow = false;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.far = CAM_FAR; camera.updateProjectionMatrix();
    scene.environment = null;           // metal materials are capped in fixMaterials instead (no env map to reflect)
    _skyDome.visible = false;
    injectCss();
  }
  function revertRendererMode() {
    const s = S.saved;
    if (!s) return;
    try {
      renderer.shadowMap.enabled = s.shadows; sun.castShadow = s.sunShadow; renderer.toneMapping = s.tone;
      renderer.setPixelRatio(s.pr); renderer.setSize(window.innerWidth, window.innerHeight);
      camera.far = s.far; camera.updateProjectionMatrix(); scene.environment = s.env; _skyDome.visible = s.dome;
      if (S.cssEl && S.cssEl.parentNode) S.cssEl.parentNode.removeChild(S.cssEl);
      document.body.classList.remove('mc-on');
    } catch (e) { /* best effort */ }
  }

  function buildEnv(tex) {
    const dirObj = S.dir;
    const env = {
      THREE: THREE, scene: scene, camera: camera, atlasTexture: tex, hooks: MC.hooks,
      get baseFov() { return clampN(S.settings.fov, 40, 110, 70); },
      get ghostKeys() { return ghostKeys; },
      getYaw: function () { return _camYaw; },
      getPitch: function () { return _camPitch; },
      setYawPitch: function (y, p) { _camYaw = y; _camPitch = p; applyLook(); },
      isLocked: function () { return !!ghostLocked; },
      isLockedMode: function () { return !_noLock && !(typeof controlMode !== 'undefined' && controlMode === 'touch'); },   // touch taps use the press/tap logic like the iframe
      getEye: function () { return MC.eyeWorld(); },
      getDir: function () {
        const cp = cos(_camPitch);
        dirObj.x = -sin(_camYaw) * cp; dirObj.y = sin(_camPitch); dirObj.z = -cos(_camYaw) * cp;
        return dirObj;
      },
      audio: { playUI: function (b) { playUI(b); }, playAt: function (p, b) { playAt(p, b); } }
    };
    return env;
  }

  /**
   * Boot the voxel layer. Returns MC.on. Never throws: any failure leaves MC.on === false and rolls back what was applied.
   * cfg: {seed?, mode?, renderDistance?}
   */
  MC.init = function (cfg) {
    cfg = cfg || {};
    MC.on = false;
    if (!wantMC()) return false;
    if (typeof THREE === 'undefined') return false;
    const ok = MC.safe('init', function () {
      settingsLoaded = false; ensureSettings();
      S.rd = max(2, min(16, (cfg.renderDistance || S.settings.renderDistance || 6) | 0));
      S.seed = cfg.seed != null ? cfg.seed | 0 : (urlSeed() != null ? urlSeed() : randomSeed());
      S.eye = new THREE.Vector3(); S.eul = new THREE.Euler();
      applyRendererMode();
      try { if (/[?&]mcfail=1(&|$)/.test(location.search)) throw new Error('forced init failure (?mcfail=1, used by the mc-initfail smoke scenario)'); } catch (e) { if (/forced/.test(e.message)) throw e; }
      MC.world = makeWorld(S.seed);
      hookWorld(MC.world);
      S.tex = MC.renderer.makeAtlasTexture(THREE);
      MC.env = buildEnv(S.tex);
      MC.renderer.init({ scene: scene, world: MC.world, atlasTexture: S.tex, renderDistance: S.rd });
      MC.renderer.syncLoad(3, SPAWN_X, SPAWN_Z);
      MC.sky.init({ scene: scene, camera: camera, cloudsVisible: S.settings.clouds !== false });
      MC.player.init(MC.env);
      MC.player.setMode(cfg.mode === 'creative' ? 'creative' : 'survival');
      MC.inv.starterKit(MC.player.mode);
      MC.interact.init(MC.env);
      MC.player.attachHand(camera);
      MC.player.setHandVisible(false);
      MC.hud.init(MC.env);
      MC.hud.setVisible(false);
      if (MC.hud.setDebugInfo) MC.hud.setDebugInfo(function () { return MC.debugInfo(); });
      applyBasics();
      // spawn: feet on the surface at the old camera spot, looking -Z (yaw 0)
      MC.player.respawn(SPAWN_X + 0.5, MC.safeY(SPAWN_X + 0.5, SPAWN_Z + 0.5), SPAWN_Z + 0.5);
      const b = MC.player.body;
      camera.position.set(b.pos.x, b.pos.y + b.eyeHeight, b.pos.z);
      S.eul.set(0, 0, 0, 'YXZ'); camera.quaternion.setFromEuler(S.eul);
      DAY_LENGTH = DAY_LENGTH_MC; _dayT = 0;
      MC.bus.on('sound', onSound);
      return true;
    }, false);
    if (!ok) {
      revertRendererMode();
      // best effort: take every half-built adapter out of the scene again so the legacy game renders exactly as before
      ['renderer', 'sky', 'interact', 'player', 'hud'].forEach(function (k) {
        try { const m = MC[k]; if (m && typeof m.dispose === 'function') m.dispose(); } catch (e) { /* ignore */ }
      });
      try { const hudEl = document.getElementById('mc-hud'), css = document.getElementById('mc-css'); if (hudEl) hudEl.remove(); if (css) css.remove(); } catch (e) { /* ignore */ }
      try { MC.world = null; } catch (e) { /* ignore */ }
      MC.on = false;
      return false;
    }
    S.inited = true;
    MC.on = true;
    MC.onDayNight();
    return true;
  };

  // =================================================================================================================== day / night
  function computeDay() {
    const n = nightness();
    S.n = n;
    S.dl = max(0, min(1, 1.5 * (1 - n) - 0.15));
    const ph = (_dayT / DAY_LENGTH) * PI * 2, elev = cos(ph);
    let sx = sin(ph) * 0.85, sy = elev, sz = 0.35;
    const l = sqrt(sx * sx + sy * sy + sz * sz) || 1;
    S.sun.x = sx / l; S.sun.y = sy / l; S.sun.z = sz / l;
  }

  /**
   * Called from tickDayNight every frame (title + play). Sets daylight, sky/fog colours, fog density and retuned lights; MC.sky/MC.renderer follow
   * in tick/tickMenu. Optional args override the computed values (tests).
   */
  MC.onDayNight = function (dl, n, sunDir) {
    if (!MC.on) return;
    MC.safe('daynight', function () {
      computeDay();
      if (dl !== undefined) S.dl = dl;
      if (n !== undefined) S.n = n;
      if (sunDir) { S.sun.x = sunDir.x; S.sun.y = sunDir.y; S.sun.z = sunDir.z; }
      const d = S.dl, nn = S.n;
      const e = max(0, min(1, S.sun.y * 2));
      _ambLight.intensity = 0.36 + 0.24 * d;
      _ambLight.color.setRGB(0.62 + 0.38 * d, 0.70 + 0.30 * d, 1.0);
      sun.intensity = 0.55 * d;
      sun.color.setRGB(1, 0.80 + 0.20 * e, 0.62 + 0.38 * e);
      sun.position.set(S.sun.x * 60, max(S.sun.y, 0.2) * 60, S.sun.z * 60);
      fill.intensity = 0.08 + 0.06 * d;
      if (abs(d - S.lastDl) > 0.0015 || S.lastN < 0) {
        S.lastDl = d;
        const c = MC.sky.colors(d, S.colors);
        scene.background.setRGB(c.sky[0], c.sky[1], c.sky[2]);
        scene.fog.color.setRGB(c.fog[0], c.fog[1], c.fog[2]);
      }
      S.lastN = nn;
      scene.fog.density = (1.25 / (S.rd * 16 + 8)) * (1 + 0.5 * nn);
    });
  };

  // =================================================================================================================== sound
  function noiseBuf(dur, lp, decay, tone) {
    let l = 0;
    return _mkBuf(function (t, p) {
      l = l * lp + (rnd() * 2 - 1) * (1 - lp);
      return (l * 1.9 * exp(-p * decay) + (tone ? sin(6.2832 * tone * (1 - p * 0.4) * t) * exp(-p * 10) * 0.3 : 0)) * 0.5;
    }, dur);
  }
  function buildSfx() {
    return {
      stone: [noiseBuf(0.22, 0.6, 9, 150), noiseBuf(0.2, 0.68, 10, 170)],
      wood: [noiseBuf(0.22, 0.55, 8, 190), noiseBuf(0.2, 0.62, 9, 210)],
      grass: [noiseBuf(0.18, 0.84, 9, 0), noiseBuf(0.2, 0.8, 8, 0)],
      sand: [noiseBuf(0.2, 0.88, 8, 0)],
      gravel: [noiseBuf(0.22, 0.74, 7, 0)],
      glass: [noiseBuf(0.25, 0.3, 7, 900)],
      snow: [noiseBuf(0.18, 0.9, 10, 0)],
      cloth: [noiseBuf(0.16, 0.92, 12, 0)],
      water: [noiseBuf(0.25, 0.8, 6, 0)],
      place: noiseBuf(0.12, 0.7, 22, 120),
      pop: _mkBuf(function (t, p) { return sin(6.2832 * (500 + p * 600) * t) * exp(-p * 12) * 0.35; }, 0.1),
      explode: (function () { let b = 0; return _mkBuf(function (t, p) { b = (b + (rnd() * 2 - 1) * 0.06) * 0.985; return (b * 5 + sin(6.2832 * 45 * t) * 0.5) * exp(-p * 2.2) * 0.7; }, 1.4); })(),
      step: noiseBuf(0.1, 0.9, 18, 0)
    };
  }
  function playSfx(buf, vol, rate) {
    if (!buf || audioCtx.state === 'suspended' || vol <= 0.01) return;
    const src = audioCtx.createBufferSource(), g = audioCtx.createGain();
    g.gain.value = vol; src.buffer = buf; src.playbackRate.value = rate;
    src.connect(g); g.connect(audioCtx.destination); src.start();
  }
  function pick(list) { return list[(rnd() * list.length) | 0]; }
  function onSound(e) {
    if (!MC.on || !e) return;
    try {
      if (!S.sfx) S.sfx = buildSfx();
      const eye = MC.eyeWorld(), dx = e.x - eye.x, dy = e.y - eye.y, dz = e.z - eye.z, d = sqrt(dx * dx + dy * dy + dz * dz);
      if (!(d < 1e9)) return;                       // NaN / absurd position: AudioParam.value would throw on a non-finite gain
      const att = max(0, 1 - d / (e.kind === 'explode' ? 70 : 26));
      let buf = null, vol = 0.55 * att * att, rate = 0.85 + rnd() * 0.3;
      if (e.kind === 'break' || e.kind === 'place') {
        const fam = S.sfx[e.type] || S.sfx.stone;
        buf = e.kind === 'place' ? S.sfx.place : pick(fam);
        if (e.kind === 'place') { vol *= 0.8; rate *= (e.type === 'wood' ? 1.2 : 1); }
      } else if (e.kind === 'pop') { buf = S.sfx.pop; vol = 0.5; }
      else if (e.kind === 'explode') { buf = S.sfx.explode; vol = 0.9 * att; rate = 0.9 + rnd() * 0.2; }
      else if (e.kind === 'step') { buf = S.sfx.step; vol *= 0.45; }
      playSfx(buf, vol, rate);
    } catch (err) { MC.reportError('sound', err); }
  }

  // =================================================================================================================== movers
  const K_SNAP = 16;
  function snapList(list, k, first) {
    for (let i = 0; i < list.length; i++) {
      const o = list[i], m = o && o.mesh;
      if (!m) continue;
      const t = standY(m.position.x, m.position.z);
      if (t !== t) continue;                         // chunk not loaded: keep y
      const dy = t - m.position.y;
      if (first || o._mcSnap !== 1 || dy > 2.5 || dy < -2.5) { m.position.y = t; o._mcSnap = 1; }
      else m.position.y += dy * k;
    }
  }
  /** units + villagers stand on the voxel surface (smooth; exact on first sight / after teleports) */
  MC.snapMovers = function (dt) {
    if (!MC.on || !MC.world) return;
    const k = 1 - exp(-K_SNAP * (dt > 0 ? dt : 0.016)), first = S.resnap;
    S.resnap = false;
    snapList(units, k, first);
    snapList(villagers, k, first);
    if (typeof selRing !== 'undefined' && selRing.visible) {
      const t = possessedUnit && possessedUnit.mesh ? possessedUnit.mesh.position.y : NaN;
      if (t === t) selRing.position.y = t + 0.02;
    }
  };

  /**
   * Keep a legacy mover from climbing cliffs / walls: if the cell it just entered is more than one block higher than where it stood, slide along x or
   * z, else step back. ent (optional) is the unit/villager; a mover blocked for 90 frames in a row drops its dest.
   */
  MC.constrain = function (mesh, px, pz, ent) {
    if (!MC.on) return;
    const p = mesh.position, y0 = standY(px, pz);
    if (y0 !== y0) return;
    const nx = p.x, nz = p.z;
    const y1 = standY(nx, nz);
    if (y1 !== y1 || y1 - y0 <= STEP_UP) { if (ent) ent._mcStuck = 0; return; }
    const yx = standY(nx, pz), yz = standY(px, nz);
    if (yx === yx && yx - y0 <= STEP_UP) { p.z = pz; }
    else if (yz === yz && yz - y0 <= STEP_UP) { p.x = px; }
    else { p.x = px; p.z = pz; }
    if (ent) {
      // sliding along a cliff face does not get a unit anywhere: after 90 frames of (almost) no progress it forgets its destination
      const want = abs(nx - px) + abs(nz - pz), got = abs(p.x - px) + abs(p.z - pz);
      if (got < want * 0.3) { if ((ent._mcStuck = (ent._mcStuck || 0) + 1) > 90) { ent._mcStuck = 0; if (ent.dest !== undefined) ent.dest = null; } }
      else ent._mcStuck = 0;
    }
  };

  // metal materials need an environment map; without one they render black -> cap metalness (cheap re-scan when entities were added)
  function fixMaterials(dt) {
    S.fixT -= dt;
    if (S.fixT > 0) return;
    S.fixT = 1.5;
    const sig = units.length * 7 + towers.length * 13 + catapults.length * 17 + castles.length * 19 + villagers.length * 23 + forts.length * 29;
    if (sig === S.fixSig) return;
    S.fixSig = sig;
    scene.traverse(function (o) {
      const m = o.material;
      if (!m) return;
      if (Array.isArray(m)) { for (let i = 0; i < m.length; i++) capMetal(m[i]); } else capMetal(m);
    });
  }
  function capMetal(m) {
    if (m && m.isMeshStandardMaterial && m.metalness > 0.3 && !m.userData._mcm) { m.metalness = 0.3; m.userData._mcm = 1; }
  }

  // =================================================================================================================== frame
  const _inp = { keys: EMPTY, uiOpen: false, dead: false };
  function hudOpen() { return !!(MC.hud && MC.hud.isOpen && MC.hud.isOpen()); }

  function landOnGround() {
    // returning from possession / fort: the body appears on the surface below the camera (no fall damage)
    const p = camera.position, sy = standY(p.x, p.z);   // over a lake the commander surfaces instead of sinking to the bed
    MC.player.teleport(p.x, sy === sy ? max(MC.safeY(p.x, p.z), sy) : MC.safeY(p.x, p.z), p.z);
    S.hasLast = false;
  }

  function skyAndTerrain(dt) {
    const eye = MC.eyeWorld();
    MC.safe('sky', function () { MC.sky.update(dt, S.dl, S.sun, eye); });
    MC.safe('renderer', function () { MC.renderer.setDaylight(S.dl); MC.renderer.update(eye.x, eye.z, dt); });
  }

  function footsteps(b) {
    if (!S.hasLast) { S.lastX = b.pos.x; S.lastZ = b.pos.z; S.hasLast = true; return; }
    const dx = b.pos.x - S.lastX, dz = b.pos.z - S.lastZ;
    S.lastX = b.pos.x; S.lastZ = b.pos.z;
    if (!b.onGround || b.flying || b.inWater) { S.stepAcc = 0; return; }
    S.stepAcc += sqrt(dx * dx + dz * dz);
    if (S.stepAcc < (b.sprinting ? 2.7 : 2.1)) return;
    S.stepAcc = 0;
    const w = MC.world, bx = floor(b.pos.x), bz = floor(b.pos.z), by = MC.by(b.pos.y - 0.05);
    const d = MC.BLOCKS[w.getBlock(bx, by, bz)];
    if (!d || d.sound === 'none') return;
    MC.bus.emit('sound', { kind: 'step', type: d.sound, id: d.id, x: b.pos.x, y: b.pos.y, z: b.pos.z });
  }

  /** title screen: keep streaming + sky alive (called after tickDayNight in the menu branch of animate) */
  MC.tickMenu = function (dt) {
    if (!MC.on || !MC.live) return;
    MC.safe('menu', function () {
      if (S.hudVis !== false && MC.hud) { MC.hud.setVisible(false); S.hudVis = false; }
      skyAndTerrain(dt);
      MC.snapMovers(dt);
    });
  };

  /** play state: player physics, interaction, movers, sky, streaming, HUD (called after tickGhost/tickPossess in animate) */
  MC.tick = function (dt) {
    if (!MC.on || !MC.live) return;
    const ghost = cameraMode === 'ghost';
    MC.safe('player', function () {
      if (ghost) {
        if (!S.wasGhost) landOnGround();
        _inp.keys = ghostLocked ? ghostKeys : EMPTY; _inp.uiOpen = hudOpen() || S.uiOpen; _inp.dead = S.dead;
        MC.player.tick(dt, _inp);
        const b = MC.player.body;
        if (b.pos.y < -45) MC.player.respawn(SPAWN_X + 0.5, MC.safeY(SPAWN_X + 0.5, SPAWN_Z + 0.5), SPAWN_Z + 0.5);
        footsteps(b);
      }
      S.wasGhost = ghost;
      MC.player.setHandVisible(ghost);
    });
    MC.safe('interact', function () {
      MC.interact.setEnabled(ghost && !!ghostLocked && !S.uiOpen && !hudOpen() && !S.dead && !(typeof _cmdVisible !== 'undefined' && _cmdVisible));
      MC.interact.pickupEnabled = ghost && !S.dead;
      MC.interact.update(dt);
    });
    MC.safe('survival', function () { MC.survivalTick(dt, ghost); });
    MC.safe('movers', function () { MC.snapMovers(dt); fixMaterials(dt); });
    skyAndTerrain(dt);
    MC.safe('hud', function () {
      const playing = gameState === 'PLAYING' && !_gameOver;
      if (S.hudVis !== playing) { MC.hud.setVisible(playing); S.hudVis = playing; }
      const s = S.hudState, p = MC.player, v = MC.survival;
      s.hp = playerHP; s.maxHp = PLAYER_MAX_HP; s.hunger = v.hunger; s.air = p.air; s.mode = p.mode;
      s.sel = MC.inv.sel; s.underwater = ghost && p.underwater; s.possessing = !ghost; s.dead = S.dead;
      MC.hud.update(dt, s);
      // the mana bar belongs to the wand: only visible while it is the selected item (CSS body.mc-wand)
      const sl = MC.inv.selected(), wand = ghost && !!sl && sl.id === MC.I.MAGIC_WAND;
      if (wand !== S.wandCls) { S.wandCls = wand; document.body.classList.toggle('mc-wand', wand); }
      v.fps += (min(120, 1 / max(dt, 1e-3)) - v.fps) * 0.05;
    });
  };
  MC.setDead = function (b) { S.dead = !!b; };

  // =================================================================================================================== placement (build ghosts)
  const _ft = [];  // [x0,x1,z0,z1] scratch
  function footprint(cx, cz, kind) {
    // half extents (x,z) of the legacy buildings
    let hx = 1.2, hz = 1.2;
    if (kind === 'wall') { hx = 1.5; hz = 0.5; }
    else if (kind === 'barracks') { hx = 1.4; hz = 1.4; }
    else if (kind === 'cauldron') { hx = 0.6; hz = 0.6; }
    else if (kind === 'spike') { hx = 0.5; hz = 0.5; }
    else if (kind === 'catapult') { hx = 1.2; hz = 0.6; }
    _ft[0] = floor(cx - hx + 1e-4); _ft[1] = floor(cx + hx - 1e-4); _ft[2] = floor(cz - hz + 1e-4); _ft[3] = floor(cz + hz - 1e-4);
    return _ft;
  }
  function topBy(bx, bz) {
    const w = MC.world, hy = w.surfaceY(bx, bz);
    return (hy < 0 && w.getBlock(bx, 0, bz) === MC.B.WATER) ? 0 : hy;
  }

  /** where the crosshair points at, snapped to the block grid: {x: block centre, y: world y of the surface (water level on lakes), z} */
  MC.placementPos = function () {
    const w = MC.world, e = MC.eyeWorld();
    let d;
    if (cameraMode === 'ghost') d = MC.env.getDir();
    else { d = S.wdir || (S.wdir = new THREE.Vector3()); camera.getWorldDirection(d); } // possessed builder: the camera is parented to the unit
    const h = w.raycast(e.x, e.y, e.z, d.x, d.y, d.z, 64, { liquids: true });
    let bx, bz;
    if (h) { bx = h.bx; bz = h.bz; }
    else { bx = floor(e.x + d.x * 12); bz = floor(e.z + d.z * 12); }
    return new THREE.Vector3(bx + 0.5, MC.wy(topBy(bx, bz) + 1), bz + 0.5);
  };

  /**
   * Flatten the ground under a building footprint (fill holes with dirt, clear everything standing above) and return the world y of the new floor.
   * Fills at most 8 deep. Lakes become a dirt platform at sea level.
   */
  MC.levelFoundation = function (cx, cz, kind) {
    const w = MC.world, B = MC.B, f = footprint(cx, cz, kind);
    let base = -99;
    for (let x = f[0]; x <= f[1]; x++) for (let z = f[2]; z <= f[3]; z++) base = max(base, topBy(x, z));
    for (let x = f[0]; x <= f[1]; x++) for (let z = f[2]; z <= f[3]; z++) {
      const t = w.surfaceY(x, z);   // solid top (a lake bed, not the water level)
      for (let y = max(t + 1, base - 8); y <= base; y++) w.setBlock(x, y, z, y === base ? B.GRASS_BLOCK : B.DIRT);
      for (let y = base + 1; y <= base + 10; y++) { const id = w.getBlock(x, y, z); if (id !== 0) w.setBlock(x, y, z, 0); }
    }
    return MC.wy(base + 1);
  };

  // =================================================================================================================== explosions
  function castleProtected(bx, bz) {
    const x = bx + 0.5, z = bz + 0.5;
    for (let i = 0; i < castles.length; i++) {
      const c = castles[i];
      if (c.ruined) continue;
      if (abs(x - c.wx) <= 7.2 && abs(z - c.wz) <= 7.2) return true;
    }
    return false;
  }

  /** surface scorch: the exposed top block of the columns around (x,z) turns to soot (black wool core, gravel rim); probability falls with distance */
  MC.scorch = function (x, z, R) {
    const w = MC.world, B = MC.B, seed = S.seed | 0;
    if (!(abs(x) < 1e9 && abs(z) < 1e9 && R > 0)) return 0;   // same guard as World.explode: the column loops never advance at huge coordinates
    if (R > 32) R = 32;
    const x0 = floor(x - R), x1 = floor(x + R), z0 = floor(z - R), z1 = floor(z + R);
    let n = 0;
    for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
      const dx = bx + 0.5 - x, dz = bz + 0.5 - z, d = sqrt(dx * dx + dz * dz);
      if (d > R) continue;
      if (MC.hash2(bx, bz, seed ^ 0x5c0c) / 4294967296 > 1 - (d / R) * (d / R) * 0.9) continue;
      const by = w.surfaceY(bx, bz), id = w.getBlock(bx, by, bz);
      if (id !== B.GRASS_BLOCK && id !== B.DIRT && id !== B.SAND && id !== B.SNOW_BLOCK && id !== B.SNOWY_GRASS && id !== B.GRAVEL) continue;
      if (w.getBlock(bx, by + 1, bz) === B.WATER || castleProtected(bx, bz)) continue;
      w.setBlock(bx, by, bz, d < R * 0.5 ? B.BLACK_WOOL : B.GRAVEL);
      n++;
    }
    return n;
  };

  /**
   * Carve a crater: world.explode + particles/sound + drops (opts.drop) + optional surface scorch (opts.scorch = radius).
   * x,y,z are WORLD coordinates (y includes Y_OFF). Returns the removed entries [{bx,by,bz,id}].
   */
  MC.explode = function (x, y, z, r, opts) {
    opts = opts || EMPTY;
    const w = MC.world;
    if (!MC.on || !w) return NO_HITS;
    if (!(abs(x) < 1e9 && abs(y) < 1e9 && abs(z) < 1e9 && r > 0)) return NO_HITS;   // NaN / absurd input: nothing to carve, no sound with a non-finite gain
    const removed = w.explode(x, y, z, r, { drop: !!opts.drop });
    // castle foundations survive: put back ground-level blocks under a standing castle
    let kept = 0;
    for (let i = removed.length - 1; i >= 0; i--) {
      const e = removed[i];
      if (e.by <= 0 && castleProtected(e.bx, e.bz)) { w.setBlock(e.bx, e.by, e.bz, e.id); removed.splice(i, 1); kept++; }
    }
    MC.safe('explode-fx', function () {
      MC.interact.explosionEffects(x, y, z, r);
      if (opts.drop) {
        let n = 0;
        for (let i = 0; i < removed.length && n < 40; i++) {
          const d = removed[i].drops;
          if (!d) continue;
          for (let k = 0; k < d.length && n < 40; k++) { MC.interact.dropItem(removed[i].bx + 0.5, removed[i].by + MC.CFG.Y_OFF + 0.5, removed[i].bz + 0.5, d[k].id, d[k].count); n++; }
        }
      }
    });
    if (opts.scorch > 0) MC.scorch(x, z, opts.scorch);
    return removed;
  };
  /** legacy TNT unit: kill radius stays BLAST_R (legacy code), the crater is a 4.5 block sphere with a 8 block scorch */
  MC.explodeTNT = function (pos) { return MC.explode(pos.x, pos.y + 0.6, pos.z, 4.5, { drop: true, scorch: 8 }); };

  /** projectile terrain test for the mana bolt: [{point}] when the segment prev -> prev + dir*step enters a block, else an empty array */
  MC.shotHit = function (prev, dir, step) {
    const h = MC.world.raycast(prev.x, prev.y, prev.z, dir.x, dir.y, dir.z, step + 0.15, { plants: false });
    return h ? [{ point: new THREE.Vector3(h.x, h.y, h.z) }] : NO_HITS;
  };

  // =================================================================================================================== minimap colours
  const BIOME_RGB = { plains: '#5f9f35', forest: '#2f6b2a', desert: '#dbcfa3', mountain: '#7d7d7d', snow: '#f5fafa', ocean: '#305cc8', river: '#305cc8', beach: '#dbcfa3' };
  function shade(rgb, k) {
    return 'rgb(' + ((rgb[0] * k) | 0) + ',' + ((rgb[1] * k) | 0) + ',' + ((rgb[2] * k) | 0) + ')';
  }
  function mapKey(x, z) { return (floor(x) + 65536) * 131072 + (floor(z) + 65536); }
  function mapDirty(bx, bz, span) {
    const m = S.mapCache;
    if (!m.size) return;
    if (m.size > 9000) { m.clear(); return; }
    if (span === 0) { m.delete(mapKey(bx, bz)); return; }
    m.forEach(function (v, k) {
      const x = floor(k / 131072) - 65536, z = (k % 131072) - 65536;
      if (x >= bx && x <= bx + span && z >= bz && z <= bz + span) m.delete(k);
    });
  }
  /** css colour of the top surface at world (wx,wz); cached per integer column */
  MC.mapColor = function (wx, wz) {
    const key = mapKey(wx, wz), hit = S.mapCache.get(key);
    if (hit !== undefined) return hit;
    const w = MC.world, bx = floor(wx), bz = floor(wz);
    let css;
    const c = w ? peekChunk(bx, bz) : null;
    if (c) {
      const col = ((bx & 15) << 4) + (bz & 15), hy = c.heights[col];
      let id = hy < -32 ? MC.B.STONE : c.blocks[(col << 7) + hy + 32];
      let k = 0.82 + max(-4, min(10, hy)) * 0.02;
      if (hy < 0 && c.blocks[(col << 7) + 32] === MC.B.WATER) { id = MC.B.WATER; k = 0.9 + hy * 0.04; }
      else {
        // leaves tint the column (forests read as dark green)
        for (let by = min(95, hy + 14); by > hy; by--) {
          const t = c.blocks[(col << 7) + by + 32];
          if (t === MC.B.OAK_LEAVES || t === MC.B.BIRCH_LEAVES || t === MC.B.SPRUCE_LEAVES) { id = t; k = 0.85; break; }
        }
      }
      const d = MC.BLOCKS[id];
      css = shade(d && d.color ? d.color : [100, 100, 100], max(0.55, min(1.15, k)));
    } else {
      css = BIOME_RGB[MC.gen.biomeAt(bx, bz)] || '#3a6a3a';
    }
    S.mapCache.set(key, css);
    return css;
  };
  /** minimap redraw throttle (~15 Hz) */
  MC.miniDue = function () {
    const now = performance.now();
    if (now - S.miniT < 66) return false;
    S.miniT = now;
    return true;
  };

  // =================================================================================================================== worlds / saves
  /**
   * Replace the world: opts {seed, mode, edits (exportEdits json), keepInv, pos:[x,y,z], yaw, pitch}. Regenerates + syncLoads 3 chunks around the player.
   */
  MC.newWorld = function (opts) {
    opts = opts || {};
    if (!MC.on) return false;
    return MC.safe('newWorld', function () {
      const seed = opts.seed != null ? opts.seed | 0 : randomSeed();
      const mode = opts.mode === 'creative' ? 'creative' : 'survival';
      S.seed = seed;
      const w = makeWorld(seed);
      MC.world = w;
      hookWorld(w);
      S.mapCache.clear(); dropChunkCache();
      MC.renderer.reset(w);
      MC.interact.reset();
      if (opts.edits) w.importEdits(opts.edits);
      MC.player.setMode(mode);
      if (!opts.keepInv) { MC.inv.starterKit(mode); if (MC.resetSurvival) MC.resetSurvival(); }
      const p = Array.isArray(opts.pos) && isFinite(opts.pos[0]) && isFinite(opts.pos[2]) && abs(opts.pos[0]) < 3e7 && abs(opts.pos[2]) < 3e7 ? opts.pos : null;   // a corrupt save must not teleport the player to NaN
      const fx = p ? +p[0] : SPAWN_X + 0.5, fz = p ? +p[2] : SPAWN_Z + 0.5;
      MC.renderer.syncLoad(3, fx, fz);
      const fy = p && isFinite(p[1]) ? p[1] : MC.safeY(fx, fz);
      MC.player.respawn(fx, fy, fz);
      S.dead = false; S.resnap = true; S.hasLast = false;
      if (isFinite(opts.yaw) && opts.yaw !== null) { _camYaw = +opts.yaw; _camPitch = isFinite(opts.pitch) ? max(-1.55, min(1.55, +opts.pitch)) : 0; } else { _camYaw = 0; _camPitch = 0; }
      applyLook();
      const b = MC.player.body;
      camera.position.set(b.pos.x, b.pos.y + b.eyeHeight, b.pos.z);
      return true;
    }, false);
  };

  /** inventory snapshot; a stack carried by the open inventory screen (inv.cursor) is not lost: it goes into the first free slot */
  function serializeInv() {
    const j = MC.inv.serialize(), c = MC.inv.cursor;
    if (c && j && Array.isArray(j.slots)) {
      const i = j.slots.indexOf(0);
      if (i >= 0) j.slots[i] = [c.id, c.count, c.dur || 0];
    }
    return j;
  }
  /** the save block (saveData.mc); voxel edits are separate: MC.exportEdits() */
  MC.serialize = function () {
    const b = MC.player.body;
    return {
      seed: S.seed, mode: MC.player.mode, pos: [b.pos.x, b.pos.y, b.pos.z], yaw: _camYaw, pitch: _camPitch, flying: MC.player.flying,
      hp: playerHP, hunger: MC.survival.hunger, sat: MC.survival.sat, inv: serializeInv(), dayT: _dayT, air: MC.player.air
    };
  };
  MC.exportEdits = function () { return MC.world.exportEdits(); };
  /** restore from MC.serialize() output (+ optional edits json). Returns true on success. */
  MC.deserialize = function (mc, edits) {
    if (!MC.on || !mc || typeof mc !== 'object') return false;
    return MC.safe('deserialize', function () {
      const ok = MC.newWorld({ seed: mc.seed, mode: mc.mode, edits: edits || null, keepInv: true, pos: mc.pos, yaw: mc.yaw, pitch: mc.pitch });
      if (!ok) return false;
      if (mc.inv) MC.inv.deserialize(mc.inv);
      if (typeof mc.dayT === 'number' && isFinite(mc.dayT)) _dayT = ((mc.dayT % DAY_LENGTH) + DAY_LENGTH) % DAY_LENGTH;
      if (mc.flying && MC.player.mode === 'creative') MC.player.setFlying(true);
      if (typeof mc.air === 'number') MC.player.air = mc.air;
      const v = MC.survival;
      v.hunger = typeof mc.hunger === 'number' ? max(0, min(20, mc.hunger)) : 20;
      v.sat = typeof mc.sat === 'number' ? max(0, min(20, mc.sat)) : 5; v.exh = 0; v.regenT = 0; v.starveT = 0;
      if (typeof mc.hp === 'number' && mc.hp > 0) playerHP = min(PLAYER_MAX_HP, mc.hp);
      return true;
    }, false);
  };
})();

/* ================================================================================================================================
 * INTEGRATION B: survival rules (hunger, death, respawn), input dispatch (keys, mouse, wheel, pointer lock), save storage, title helpers.
 * Same rules as above: legacy names (gameState, ghostLocked, cameraMode, units, playerHP, chatIn, saveWorld ...) are read at CALL time only.
 * Nothing here touches the DOM or registers listeners at load; the template's event handlers call MC.input.*.
 * ============================================================================================================================== */
(function () {
  'use strict';

  const floor = Math.floor, abs = Math.abs, min = Math.min, max = Math.max, sqrt = Math.sqrt, PI = Math.PI;
  const S = MC.S;
  const MELEE_REACH = 3.5, MELEE_CD = 0.45, TALK_REACH = 5.4, POSSESS_REACH = 300;
  const SPAWN_X = 21.5, SPAWN_Z = 29.5;

  /** default action-bar text while playing (the template's _hintPlay() uses it) */
  MC.hintPlay = function () { return 'WASD move | Space jump | 1-9 / wheel hotbar | E inventory | LMB mine | RMB place | G possess | F unlock'; };
  function hintPlay() { return MC.hintPlay(); }
  function setHint(s) { try { if (typeof setHUD === 'function') setHUD(s); } catch (e) { /* hud */ } }
  function now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  // =================================================================================================================== survival
  const V = MC.survival = { hunger: 20, sat: 5, exh: 0, regenT: 0, starveT: 0, eatCd: 0, wasGround: true, hasPos: false, lx: 0, lz: 0, fps: 60, meleeCd: 0 };

  MC.resetSurvival = function () {
    V.hunger = 20; V.sat = 5; V.exh = 0; V.regenT = 0; V.starveT = 0; V.eatCd = 0; V.hasPos = false; V.wasGround = true;
  };

  /** hunger drain, natural regeneration, starvation (vanilla rules on the legacy 0..100 HP scale: one half-heart = 5 HP) */
  MC.survivalTick = function (dt, ghost) {
    const p = MC.player, b = p.body;
    if (V.eatCd > 0) V.eatCd -= dt;
    if (V.meleeCd > 0) V.meleeCd -= dt;
    if (p.isCreative()) {
      V.hunger = 20; V.sat = 5; V.exh = 0;
      if (!S.dead && playerHP < PLAYER_MAX_HP) playerHP = PLAYER_MAX_HP;
      return;
    }
    if (S.dead || _gameOver) return;
    if (ghost && b) {
      if (V.hasPos) {
        const dx = b.pos.x - V.lx, dz = b.pos.z - V.lz, d = sqrt(dx * dx + dz * dz);
        if (d < 2) { if (b.inWater) V.exh += d * 0.01; else if (b.sprinting) V.exh += d * 0.1; }
      }
      V.lx = b.pos.x; V.lz = b.pos.z; V.hasPos = true;
      if (!b.onGround && V.wasGround && b.vel && b.vel.y > 1) V.exh += b.sprinting ? 0.2 : 0.05;
      V.wasGround = b.onGround;
    } else V.hasPos = false;
    while (V.exh >= 4) {
      V.exh -= 4;
      if (V.sat > 0) V.sat = max(0, V.sat - 1); else V.hunger = max(0, V.hunger - 1);
    }
    // natural regeneration: full belly + saturation = fast (0.5 s), otherwise hunger >= 18 = slow (4 s); each heal costs exhaustion
    if (V.hunger >= 18 && playerHP < PLAYER_MAX_HP) {
      V.regenT += dt;
      const fast = V.hunger >= 20 && V.sat > 0, every = fast ? 0.5 : 4;
      if (V.regenT >= every) {
        V.regenT = 0;
        playerHP = min(PLAYER_MAX_HP, playerHP + 5);
        V.exh += fast ? min(V.sat, 6) : 6;
      }
    } else V.regenT = 0;
    if (V.hunger <= 0) {
      V.starveT += dt;
      if (V.starveT >= 4) { V.starveT = 0; if (playerHP > 5) { playerHP = max(5, playerHP - 5); S.lastCause = 'starve'; } }
    } else V.starveT = 0;
  };

  /** eat the selected food item (survival, only when hungry); true when something was eaten */
  MC.eat = function () {
    if (!MC.on || MC.player.isCreative() || V.eatCd > 0 || S.dead) return false;
    const sl = MC.inv.selected();
    if (!sl) return false;
    const f = MC.items.food(sl.id);
    if (!f || V.hunger >= 20) return false;
    if (!MC.inv.consumeSelected(1)) return false;
    V.hunger = min(20, V.hunger + f.hunger);
    V.sat = min(V.hunger, V.sat + f.saturation);
    V.eatCd = 0.5;
    const e = MC.eyeWorld();
    MC.bus.emit('sound', { kind: 'pop', type: 'none', id: 0, x: e.x, y: e.y, z: e.z });
    if (MC.player.swing) MC.player.swing();
    return true;
  };

  /** the legacy damagePlayer() path: creative takes no damage; survival death goes through MC.die (not the castle game-over screen) */
  MC.hurt = function (amt) {
    if (!MC.on) return false;
    if (S.dead) return true;
    if (MC.player.isCreative()) return true;
    playerHP = max(0, playerHP - amt);
    V.exh += 0.1;
    try { if (typeof updatePlayerHPBar === 'function') updatePlayerHPBar(); } catch (e) { /* hud */ }
    if (playerHP <= 0) MC.die(S.lastCause || 'shot');
    S.lastCause = 'shot';
    return true;
  };

  const DEATH_TEXT = {
    fall: 'The commander hit the ground too hard', drown: 'The commander drowned', shot: 'The commander was shot down',
    starve: 'The commander starved', void: 'The commander fell out of the world'
  };

  function dropAllInventory() {
    const inv = MC.inv, e = MC.eyeWorld();
    for (let i = 0; i < inv.slots.length; i++) {
      const st = inv.slots[i];
      if (st) { MC.interact.dropItem(e.x, e.y - 0.4, e.z, st.id, st.count); inv.slots[i] = null; }
    }
    if (inv.cursor) { MC.interact.dropItem(e.x, e.y - 0.4, e.z, inv.cursor.id, inv.cursor.count); inv.cursor = null; }
    inv.touch();
  }

  function deathEl() { try { return document.getElementById('mc-death'); } catch (e) { return null; } }

  MC.die = function (cause) {
    if (!MC.on || S.dead || MC.player.isCreative()) return false;
    S.dead = true; playerHP = 0;
    document.body.classList.add('mc-dead');
    MC.safe('die', function () {
      if (MC.hud && MC.hud.closeInventory) MC.hud.closeInventory();   // S.dead is already set: the close hook does not re-lock the pointer
      try { if (cameraMode === 'possess') exitPossession(); else if (cameraMode === 'fort') exitFortPossession(); } catch (e) { MC.reportError('die:exit', e); }
      dropAllInventory();
      MC.input.clear();
      try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ }
      const el = deathEl();
      if (el) { const sub = el.querySelector('.mcd-sub'); if (sub) sub.textContent = DEATH_TEXT[cause] || DEATH_TEXT.shot; el.style.display = 'flex'; }
      try { chatPrint('☠ ' + (DEATH_TEXT[cause] || DEATH_TEXT.shot), 'sys'); } catch (e) { /* chat */ }
    });
    return true;
  };

  MC.respawn = function () {
    if (!MC.on || !S.dead) return false;
    return MC.safe('respawn', function () {
      playerHP = PLAYER_MAX_HP; MC.resetSurvival();
      S.dead = false; S.uiOpen = false;
      document.body.classList.remove('mc-dead');
      const y = MC.safeY(SPAWN_X, SPAWN_Z);
      MC.player.respawn(SPAWN_X, y, SPAWN_Z);
      MC.env.setYawPitch(0, 0);
      const b = MC.player.body;
      camera.position.set(b.pos.x, b.pos.y + b.eyeHeight, b.pos.z);
      S.hasLast = false; S.resnap = true;
      MC.inv.clear();
      MC.inv.add(MC.I.WOODEN_PICKAXE, 1); MC.inv.add(MC.I.WOODEN_SWORD, 1); MC.inv.add(MC.I.MAGIC_WAND, 1);
      MC.inv.select(0);
      const el = deathEl();
      if (el) el.style.display = 'none';
      setHint(hintPlay());
      if (typeof _noLock !== 'undefined' && !_noLock && ghostLocked) { S.relockAt = now(); try { _requestLock(); } catch (e) { /* needs a gesture */ } }
      return true;
    }, false);
  };

  // =================================================================================================================== block use / drops
  MC.useBlock = function (tgt) {
    if (!tgt || !MC.hud) return false;
    const B = MC.B;
    if (tgt.id !== B.CRAFTING_TABLE && tgt.id !== B.FURNACE) return false;
    if (typeof ghostKeys !== 'undefined' && (ghostKeys.ShiftLeft || ghostKeys.ShiftRight)) {
      const sl = MC.inv.selected();   // sneak + a placeable block in hand = place against the table instead of opening it (vanilla)
      if (sl && sl.id < 256 && MC.items.isPlaceable(sl.id)) return false;
    }
    return MC.hud.openInventory(tgt.id === B.CRAFTING_TABLE ? 'table' : 'furnace') !== false;
  };

  /** throw a stack in front of the player (Q, inventory drops, death) */
  MC.dropStack = function (stack, all) {
    if (!stack || !MC.interact) return false;
    const e = MC.eyeWorld(), d = MC.env.getDir();
    return MC.interact.dropItem(e.x + d.x * 0.4, e.y - 0.25 + d.y * 0.4, e.z + d.z * 0.4, stack.id, stack.count, d.x * 4.5, d.y * 4.5 + 1.5, d.z * 4.5, 1.2);
  };
  function dropSelected(whole) {
    const inv = MC.inv, i = inv.sel, st = inv.slots[i];
    if (!st) return false;
    const n = whole ? st.count : 1;
    const out = { id: st.id, count: n, dur: st.dur || 0 };
    st.count -= n; if (st.count <= 0) inv.slots[i] = null;
    inv.touch();
    MC.dropStack(out, whole);
    if (MC.player.swing) MC.player.swing();
    return true;
  }

  // =================================================================================================================== input
  const IN = MC.input = {};
  const _o = { v: null }, _dd = { v: null };
  const press = { btn: -1, mode: 0 };      // mode 1 = direct pointer (locked), 2 = stationary-press logic (iframe fallback)
  let wheelAcc = 0;

  function lockedMode() { return MC.env.isLockedMode(); }

  /** release every key / button (blur, chat focus, inventory, death, unlock) */
  IN.clear = function () {
    if (typeof ghostKeys !== 'undefined') for (const k in ghostKeys) ghostKeys[k] = false;
    try { _drag = false; } catch (e) { /* not declared yet */ }
    if (MC.interact) { MC.interact.pointer(0, false); MC.interact.pointer(2, false); MC.interact.pressEnd(); }
    press.btn = -1; press.mode = 0; wheelAcc = 0;
    try { if (typeof _voiceStop === 'function') _voiceStop(); } catch (e) { /* voice */ }
  };

  Object.defineProperty(IN, 'uiOpen', { get: function () { return S.uiOpen; }, enumerable: true });
  IN.uiOpened = function () {
    S.uiOpen = true;
    IN.clear();
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) { /* ignore */ }
  };
  IN.uiClosed = function () {
    S.uiOpen = false;
    if (S.dead) return;
    if (typeof ghostLocked !== 'undefined' && ghostLocked && lockedMode() && !document.pointerLockElement) {
      S.relockAt = now();
      try { _requestLock(); } catch (e) { /* needs a user gesture (Esc does not count): onLockError handles the refusal */ }
    }
  };
  /** pointerlockchange: true = the release/acquire was deliberate (inventory, death screen), the legacy handler must not react */
  IN.onLockChange = function (locked) {
    if (S.uiOpen || S.dead) return true;
    if (!locked) IN.clear();
    return false;
  };
  /** pointerlockerror: after a deliberate re-lock a refusal just means "click to continue"; it must not switch the game to the iframe fallback */
  IN.onLockError = function () {
    if (S.uiOpen || S.dead) return true;
    if (now() - S.relockAt < 2500) {
      ghostLocked = false;
      try { document.getElementById('crosshair').style.display = 'none'; } catch (e) { /* dom */ }
      setHint('Click to continue');
      return true;
    }
    return false;
  };

  // ---------------------------------------------------------------------------------------------------------------- keyboard
  /** Ctrl/Meta combinations. true = consumed. (Plain Ctrl+S while the mouse is captured is sprint + back: swallowed, never saves.) */
  IN.keySave = function (e) {
    if (!(e.ctrlKey || e.metaKey)) return false;
    if (e.code === 'KeyS') {
      e.preventDefault();
      if ((e.shiftKey || !ghostLocked) && !e.repeat) { try { saveWorld(); } catch (err) { MC.reportError('save', err); } }
      return true;
    }
    if (ghostLocked && /^Key[ADPUOBGHJK]$/.test(e.code)) e.preventDefault();   // browser shortcuts that would pop up over the game
    return false;
  };

  /** after the command-menu intercept. true = the key is fully handled (the template returns). */
  IN.key = function (e) {
    const code = e.code;
    if (code === 'F3') { e.preventDefault(); if (!e.repeat) MC.hud.toggleDebug(); return true; }
    if (code === 'F5') { e.preventDefault(); return true; }                          // reserved: would reload the page and lose the session
    if (code === 'F6') { e.preventDefault(); if (!e.repeat) { try { saveWorld(); } catch (err) { MC.reportError('save', err); } } return true; }
    if (S.uiOpen) return true;                                                       // inventory open: the hud captured E/Esc/digits already
    if (S.dead) return true;
    if (code === 'KeyT' || code === 'Enter') {
      if (e.repeat) return true;
      e.preventDefault();
      IN.clear();
      try { if (typeof _cmdVisible !== 'undefined' && _cmdVisible) hideCmdMenu(); chatIn.focus(); } catch (err) { /* chat */ }
      return true;
    }
    if (typeof ghostLocked === 'undefined' || !ghostLocked) return false;
    if (cameraMode !== 'ghost') return false;
    const m = /^Digit([1-9])$/.exec(code);
    if (m) {
      if (typeof _cmdVisible !== 'undefined' && _cmdVisible) return false;
      MC.inv.select(+m[1] - 1);
      return true;
    }
    if (code === 'KeyQ') { if (!e.repeat) dropSelected(!!e.ctrlKey); return true; }
    if (code === 'KeyE') {
      e.preventDefault();
      if (e.repeat) return true;
      try { if (typeof _cmdVisible !== 'undefined' && _cmdVisible) hideCmdMenu(); } catch (err) { /* menu */ }
      MC.hud.openInventory('hand');
      return true;
    }
    return false;
  };

  /** wheel = hotbar (accumulates trackpad deltas) */
  IN.wheel = function (e) {
    if (gameState !== 'PLAYING' || S.uiOpen) return;
    if (ghostLocked) e.preventDefault();
    if (!ghostLocked || S.dead || cameraMode !== 'ghost' || (typeof _cmdVisible !== 'undefined' && _cmdVisible)) return;
    wheelAcc += e.deltaY * (e.deltaMode === 1 ? 40 : 1);
    while (wheelAcc >= 100) { wheelAcc -= 100; MC.inv.scroll(1); }       // one mouse notch = 100 (Windows 120)
    while (wheelAcc <= -100) { wheelAcc += 100; MC.inv.scroll(-1); }
  };

  // ---------------------------------------------------------------------------------------------------------------- mouse
  function vecs() {
    if (!_o.v) { _o.v = new THREE.Vector3(); _dd.v = new THREE.Vector3(); }
  }

  /** what the crosshair points at besides blocks: {kind:'unit'|'fort'|'villager', ref, dist} or null (hidden behind terrain counts as null) */
  IN.pickEntity = function () {
    vecs();
    const e = MC.eyeWorld(), d = MC.env.getDir();
    const ex = e.x, ey = e.y, ez = e.z, dx = d.x, dy = d.y, dz = d.z;
    let best = null, bd = POSSESS_REACH;
    _o.v.set(ex, ey, ez); _dd.v.set(dx, dy, dz);
    const far = raycaster.far;
    try {
      raycaster.set(_o.v, _dd.v);
      raycaster.far = POSSESS_REACH;
      const uT = units.flatMap(_meshesOf);
      const uh = raycaster.intersectObjects(uT, false);
      for (let i = 0; uh && i < uh.length; i++) {
        const ref = uh[i].object.userData && uh[i].object.userData.unitRef;
        if (ref && units.includes(ref)) { if (uh[i].distance < bd) { bd = uh[i].distance; best = { kind: 'unit', ref: ref, dist: bd, point: uh[i].point }; } break; }
      }
      const fT = forts.flatMap(_meshesOf);
      const fh = raycaster.intersectObjects(fT, false);
      for (let i = 0; fh && i < fh.length; i++) {
        const ref = fh[i].object.userData && fh[i].object.userData.fortRef;
        if (ref) { if (fh[i].distance < bd) { bd = fh[i].distance; best = { kind: 'fort', ref: ref, dist: bd, point: fh[i].point }; } break; }
      }
    } finally { raycaster.far = far; }
    // villagers: closest approach of the ray to the villager's vertical axis (radius 0.45, 1.85 tall); their meshes carry no back reference
    const hh = dx * dx + dz * dz;
    if (hh > 1e-6) {
      for (let i = 0; i < villagers.length; i++) {
        const v = villagers[i];
        if (!v.mesh || !v.mesh.visible) continue;
        const vx = v.mesh.position.x, vy = v.mesh.position.y, vz = v.mesh.position.z;
        const t = ((vx - ex) * dx + (vz - ez) * dz) / hh;
        if (t < 0 || t > TALK_REACH + 1.5 || t >= bd) continue;
        const px = ex + dx * t - vx, pz = ez + dz * t - vz, py = ey + dy * t;
        if (px * px + pz * pz > 0.2025 || py < vy - 0.05 || py > vy + 1.85) continue;
        bd = t; best = { kind: 'villager', ref: v, dist: t, point: null };
      }
    }
    if (best && MC.world) {
      const h = MC.world.raycast(ex, ey, ez, dx, dy, dz, best.dist, { plants: false });
      if (h && h.dist < best.dist - 0.25) return null;
    }
    return best;
  };

  function heldId() { const s = MC.inv.selected(); return s ? s.id : 0; }

  function fireWand() {
    if (typeof playerMana === 'undefined') return;
    if (playerMana >= SHOT_COST) { spawnPlayerShot(); if (MC.player.swing) MC.player.swing(); }
    else setHint('⚡ Out of mana!');
  }

  function melee(hit) {
    if (V.meleeCd > 0) return;
    V.meleeCd = MELEE_CD;
    const u = hit.ref, id = heldId(), dmg = MC.items.damageHP ? MC.items.damageHP(id) : 5;
    u.hp -= dmg;
    V.exh += 0.1;
    if (MC.player.swing) MC.player.swing();
    try { if (hit.point) spawnSpark(hit.point); playAt(u.mesh.position.clone(), SND_HIT, CS, 1.5); } catch (e) { /* fx */ }
    if (id >= 256 && !MC.player.isCreative() && MC.items.maxDurability(id) > 0) MC.inv.damageSelected(1);
    if (u.hp <= 0) killUnit(u);
  }

  /** canvas mousedown (template: after the iframe drag bookkeeping) */
  IN.mouseDown = function (e) {
    if (gameState !== 'PLAYING' || _gameOver || S.dead) return;
    if (!ghostLocked) { try { _requestLock(); } catch (err) { /* ignore */ } return; }        // click to (re)capture the mouse
    if (S.uiOpen) return;
    const btn = e.button;
    if (cameraMode === 'fort') {
      if (btn === 0 && possessedFort) {
        const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
        const from = possessedFort.mesh.position.clone(); from.y += 3.9;
        spawnArrow(from, dir, possessedFort.player);
      }
      return;
    }
    if (cameraMode !== 'ghost' || (btn !== 0 && btn !== 2)) return;
    if (typeof _cmdVisible !== 'undefined' && _cmdVisible) return;
    const hit = IN.pickEntity();
    if (hit) {
      const r = hit.ref;
      if (hit.kind === 'unit' && r.player === 1) { possessUnit(r); return; }
      if (hit.kind === 'fort' && r.player === 1) { possessFort(r); return; }
      if (btn === 0 && hit.kind === 'unit' && hit.dist <= MELEE_REACH) { melee(hit); return; }
      if (btn === 2 && hit.kind === 'villager' && hit.dist <= TALK_REACH) { _talkToVillager(r); return; }
    }
    if (btn === 0 && heldId() === MC.I.MAGIC_WAND) { fireWand(); return; }
    if (btn === 2 && MC.eat()) return;
    press.btn = btn;
    if (lockedMode()) { press.mode = 1; MC.interact.pointer(btn, true); }
    else { press.mode = 2; MC.interact.pressStart(btn, e.clientX, e.clientY); }
  };

  /** touch buttons (template): the same dispatch as a mouse button; the touch UI is never pointer-locked, so this takes the stationary-press path */
  IN.touchAction = function (btn, down) {
    if (down) IN.mouseDown({ button: btn, clientX: 0, clientY: 0 }); else IN.mouseUp({ button: btn });
  };

  /** castle lost / enemy stronghold fallen: the frame loop freezes (no MC.tick), so hide the HUD and release keys here, once */
  MC.onGameOver = function () {
    if (!MC.on || !MC.live || S.hudVis === false) return;
    S.hudVis = false;
    MC.safe('gameover', function () { MC.hud.setVisible(false); IN.clear(); });
  };

  IN.mouseUp = function (e) {
    const btn = e.button;
    if (btn !== press.btn) return;
    if (press.mode === 2) MC.interact.pressEnd(); else MC.interact.pointer(btn, false);
    press.btn = -1; press.mode = 0;
  };

  /** iframe fallback: keeps the stationary-press (hold-to-mine) detection fed */
  IN.mouseMove = function (e) {
    if (press.mode === 2) MC.interact.pressMove(e.clientX, e.clientY);
  };

  // =================================================================================================================== F3 debug panel
  const HEADINGS = ['north (-Z)', 'north-east', 'east (+X)', 'south-east', 'south (+Z)', 'south-west', 'west (-X)', 'north-west'];
  MC.debugInfo = function () {
    const b = MC.player.body, p = b.pos, st = MC.renderer.stats(), t = MC.interact.target, w = MC.world;
    const bx = floor(p.x), by = MC.by(p.y), bz = floor(p.z);
    const head = ((-_camYaw * 180 / PI) % 360 + 360) % 360;
    const L = [
      'Game of War (Minecraft mode)   ' + floor(V.fps) + ' fps',
      'XYZ: ' + p.x.toFixed(3) + ' / ' + p.y.toFixed(3) + ' / ' + p.z.toFixed(3),
      'Block: ' + bx + ' ' + by + ' ' + bz + '   Chunk: ' + (bx >> 4) + ' ' + (bz >> 4) + ' [' + (bx & 15) + ' ' + (bz & 15) + ']',
      'Facing: ' + HEADINGS[Math.round(head / 45) % 8] + ' (' + head.toFixed(1) + ' / ' + (-_camPitch * 180 / PI).toFixed(1) + ')',
      'Biome: ' + (MC.gen && MC.gen.biomeAt ? MC.gen.biomeAt(bx, bz) : '?'),
      'Seed: ' + S.seed + '   Mode: ' + MC.player.mode,
      'Day time: ' + floor(_dayT) + ' / ' + DAY_LENGTH + 's   light ' + S.dl.toFixed(2),
      'Hunger: ' + V.hunger + '  sat ' + V.sat.toFixed(1) + '  exh ' + V.exh.toFixed(2)
    ];
    const R = [
      'Chunks: ' + st.meshedChunks + ' meshed, ' + st.pendingChunks + ' pending (rd ' + S.rd + ')',
      'Tris: ' + st.triangles + '   Draw calls: ' + st.drawCalls,
      'Last mesh: ' + (+st.lastBuildMs).toFixed(1) + ' ms',
      'Drops: ' + MC.interact.dropCount(),
      'Units: ' + units.length + '   Villagers: ' + villagers.length,
      t ? 'Target: ' + t.bx + ' ' + t.by + ' ' + t.bz + ' ' + (MC.BLOCKS[t.id] ? MC.BLOCKS[t.id].name : t.id) : 'Target: none'
    ];
    return { left: L, right: R };
  };

  // =================================================================================================================== saves (storage)
  function safeGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function safeSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function safeDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function readSlots() {
    try { const j = JSON.parse(safeGet('gow_saves') || '[]'); return Array.isArray(j) ? j : []; } catch (e) { return []; }
  }
  MC.listSaves = readSlots;
  MC.loadVox = function (slot) {
    const raw = safeGet('gow_vox_' + slot);
    if (!raw) return null;
    try { const j = JSON.parse(raw); return j && Array.isArray(j.edits) ? j : null; } catch (e) { return null; }
  };

  /**
   * Persist a saveData object (slot id inside). Voxel edits go to gow_vox_<slot>, the slim state to gow_saves (autosave entry first, then manual saves
   * newest first, max 5 manual).  Quota failures retry once after evicting the oldest manual save.  Returns {ok, error?}.
   */
  MC.storeSave = function (saveData, auto) {
    const slot = saveData.slot;
    const edits = MC.on && MC.world ? JSON.stringify(MC.exportEdits()) : null;
    let slots = readSlots().filter(function (s) { return s && s.slot !== slot; });
    const old = readSlots().find(function (s) { return s && s.slot === slot; });
    function evictOldest() {
      for (let i = slots.length - 1; i >= 0; i--) if (slots[i].slot !== 'autosave') { safeDel('gow_vox_' + slots[i].slot); slots.splice(i, 1); return true; }
      return false;
    }
    function compose() {
      const autoEntry = auto ? saveData : slots.find(function (s) { return s.slot === 'autosave'; });
      let manual = slots.filter(function (s) { return s.slot !== 'autosave'; });
      if (!auto) manual.unshift(saveData);
      const dropped = manual.slice(5);
      manual = manual.slice(0, 5);
      dropped.forEach(function (s) { safeDel('gow_vox_' + s.slot); });
      return (autoEntry ? [autoEntry] : []).concat(manual);
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      let ok = true;
      if (edits !== null) ok = safeSet('gow_vox_' + slot, edits);
      if (ok) ok = safeSet('gow_saves', JSON.stringify(compose()));
      if (ok) { return { ok: true }; }
      if (!evictOldest()) break;
    }
    if (old === undefined) safeDel('gow_vox_' + slot);
    return { ok: false, error: 'Browser storage is full: the world could not be saved' };
  };

  // =================================================================================================================== title helpers
  /** Minecraft style seed: integer strings are used as is, anything else is hashed like java.lang.String.hashCode */
  MC.parseSeed = function (str) {
    str = String(str == null ? '' : str).trim();
    if (!str) return null;
    if (/^-?\d{1,10}$/.test(str)) { const n = parseInt(str, 10); if (isFinite(n)) return n | 0; }
    let h = 0;
    for (let i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i)) | 0;
    return h;
  };

  /** "Create New World" from the title screen: cfg {mode, seed (string, blank = keep the random boot world), renderDistance} */
  MC.createWorld = function (cfg) {
    cfg = cfg || {};
    if (!MC.on) return false;
    const mode = cfg.mode === 'creative' ? 'creative' : 'survival';
    if (cfg.renderDistance) MC.settings.set('renderDistance', cfg.renderDistance | 0);
    const seed = MC.parseSeed(cfg.seed);
    let ok = true;
    if (seed === null) {
      if (MC.player.mode !== mode || cfg.force) { MC.player.setMode(mode); MC.inv.starterKit(mode); }
    } else ok = MC.newWorld({ seed: seed, mode: mode });
    MC.resetSurvival();
    playerHP = PLAYER_MAX_HP;
    _dayT = 0;
    return ok;
  };

  /** 64x64 data URL of the dirt tile (title screen background); null when the canvas is unavailable */
  MC.dirtDataURL = function () {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      MC.atlas.drawTile(g, MC.TILE.dirt, 0, 0, 4);
      return c.toDataURL('image/png');
    } catch (e) { return null; }
  };
})();
