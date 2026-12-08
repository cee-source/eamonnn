/* 50-mc-player.js  (owner: PLAYER)  First-person controller around MC.Body + camera + hand/held-item model.  MC.player.
 * Depends (call time only): MC.CFG, MC.Body (40), MC.world (set by the integrator), MC.BLOCKS/MC.REPLACEABLE, MC.atlas (02), MC.items/MC.inv (60), MC.env.
 * Never touches legacy globals: everything comes through MC.env = {THREE, scene, camera, ghostKeys, getYaw(), hooks:{damage(amount,cause), getDaylight()}, atlasTexture?}.
 * THREE is optional: without env.THREE/camera all logic still runs (Node tests).
 *
 * Decisions where the contract is silent:
 *  - tick(dt, input): input = {keys, uiOpen, dead}; keys default to env.ghostKeys. uiOpen or dead => no movement/sprint/jump/sneak input, gravity still runs.
 *    dt is capped at 0.25 here (MC.Body caps again); upstream should clamp to 0.05.
 *  - Sprint: Ctrl held while moving forward, or double-tap W within 0.3 s (latched until W is released or the body hits a wall). Sneak cancels it.
 *    FOV kick: +8 degrees eased (time constant 0.1 s) on top of the base fov; base fov = env.baseFov (number) or env.getBaseFov(), else camera.fov as found
 *    (if somebody else changes camera.fov between frames the new value becomes the base). camera.updateProjectionMatrix only when fov moves by > 0.05.
 *  - Flight: creative only. Double-tap Space within 0.3 s toggles; Space = up, Shift = down (Body does that); touching ground while Shift is held ends flight.
 *  - Fall damage (survival): hook damage(5 * ceil(fallDistance - 3), 'fall') (vanilla: ceil(fd-3) half-hearts, 1 half-heart = 5 HP on the legacy 0..100 scale).
 *    Drowning (survival): air 15 s -> 0 while the head is under water; then 10 HP once per second ('drown'); air refills 4x faster in open air.
 *    MC.player.setMode also sets MC.inv.creative so the inventory and the player never disagree.
 *  - Hand: group MC.player.hand is a CHILD OF THE CAMERA. The camera must be part of the scene graph to render its children, so attachHand adds camera to
 *    env.scene when camera.parent is null. Hand materials use depthTest=false + renderOrder 999 (never clips into terrain) and are tinted by env.hooks.getDaylight().
 *  - Shared helpers for 51: MC.player.blockGeometry(id), MC.player.itemMaterial(id, forHand), MC.player.atlasTexture(), MC.player.makeCubeGeometry(...).
 *  - Sounds are not played here (no buffers): landing/hurt sounds belong to the integrator (damage hook).
 */
(function () {
  'use strict';

  const floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, sin = Math.sin, cos = Math.cos, exp = Math.exp, PI = Math.PI;
  const AIR_MAX = 15, DOUBLE_TAP = 0.3, FOV_KICK = 8, FOV_RATE = 10;
  const SWING_TIME = 0.25;
  const EMPTY = {};
  const _in = { fwd: 0, strafe: 0, jump: false, sneak: false, sprint: false, flyUp: false, flyDown: false, yaw: 0 }; // reused Body input

  let env = null;
  let body = null;
  let handMeshObj = null; // lazily built hand rig, see attachHand

  const S = {
    mode: 'survival', air: AIR_MAX, drownT: 0, t: 0, dead: false,
    prevW: false, prevSpace: false, lastWTap: -9, lastSpaceTap: -9, sprintLatch: false,
    kick: 0, baseFov: 0, appliedFov: 0, fallDamage: 0, lastFall: 0
  };

  function THREE_() { return (env && env.THREE) || (MC.env && MC.env.THREE) || null; }
  function E() { return env || MC.env || null; }

  // ---- shared THREE helpers (also used by 51) -------------------------------------------------------------------------
  // Cube faces: +X,-X,+Y,-Y,+Z,-Z; corners BL,BR,TR,TL seen from OUTSIDE (CCW). Texture up = +Y on sides, -Z on top, +Z on bottom (mesher convention).
  const FACES = [
    { v: [[.5, -.5, .5], [.5, -.5, -.5], [.5, .5, -.5], [.5, .5, .5]], shade: 0.6, t: 'side' },
    { v: [[-.5, -.5, -.5], [-.5, -.5, .5], [-.5, .5, .5], [-.5, .5, -.5]], shade: 0.6, t: 'side' },
    { v: [[-.5, .5, .5], [.5, .5, .5], [.5, .5, -.5], [-.5, .5, -.5]], shade: 1.0, t: 'top' },
    { v: [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, -.5, .5], [-.5, -.5, .5]], shade: 0.5, t: 'bottom' },
    { v: [[-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]], shade: 0.8, t: 'front' },
    { v: [[.5, -.5, -.5], [-.5, -.5, -.5], [-.5, .5, -.5], [.5, .5, -.5]], shade: 0.8, t: 'side' }
  ];

  function tileFor(tiles, kind) {
    if (kind === 'top') return tiles.top;
    if (kind === 'bottom') return tiles.bottom;
    if (kind === 'front') return tiles.front !== undefined ? tiles.front : tiles.side;
    return tiles.side;
  }

  /** Plain-array description of a unit cube (centred, edge `size`): {position, uv, color, index}. tiles = {top,bottom,side,front?}. */
  function cubeData(tiles, size) {
    const pos = new Float32Array(72), uv = new Float32Array(48), col = new Float32Array(72), idx = new Uint16Array(36);
    const rect = MC.atlas && MC.atlas.uvRect ? MC.atlas.uvRect : function () { return [0, 0, 1, 1]; };
    for (let f = 0; f < 6; f++) {
      const F = FACES[f], r = rect(tileFor(tiles, F.t));
      const us = [r[0], r[2], r[2], r[0]], vs = [r[1], r[1], r[3], r[3]];
      for (let k = 0; k < 4; k++) {
        const o = f * 4 + k;
        pos[o * 3] = F.v[k][0] * size; pos[o * 3 + 1] = F.v[k][1] * size; pos[o * 3 + 2] = F.v[k][2] * size;
        uv[o * 2] = us[k]; uv[o * 2 + 1] = vs[k];
        col[o * 3] = col[o * 3 + 1] = col[o * 3 + 2] = F.shade;
      }
      const b = f * 4;
      idx[f * 6] = b; idx[f * 6 + 1] = b + 1; idx[f * 6 + 2] = b + 2; idx[f * 6 + 3] = b; idx[f * 6 + 4] = b + 2; idx[f * 6 + 5] = b + 3;
    }
    return { position: pos, uv: uv, color: col, index: idx };
  }

  function makeGeometry(d) {
    const T = THREE_();
    if (!T) return null;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(d.position, 3));
    g.setAttribute('uv', new T.BufferAttribute(d.uv, 2));
    if (d.color) g.setAttribute('color', new T.BufferAttribute(d.color, 3));
    g.setIndex(new T.BufferAttribute(d.index, 1));
    return g;
  }

  /** New (uncached) cube BufferGeometry with the atlas tiles of `tiles`, edge `size`. */
  function makeCubeGeometry(tiles, size) { return makeGeometry(cubeData(tiles, size || 1)); }

  /** rewrite the UVs of a cube geometry built by makeCubeGeometry so every face shows `tile` (crack overlay stages) */
  function setCubeTile(geom, tile) {
    const attr = geom.getAttribute ? geom.getAttribute('uv') : geom.attributes.uv;
    const a = attr.array, r = MC.atlas.uvRect(tile);
    for (let f = 0; f < 6; f++) {
      const o = f * 8;
      a[o] = r[0]; a[o + 1] = r[1]; a[o + 2] = r[2]; a[o + 3] = r[1]; a[o + 4] = r[2]; a[o + 5] = r[3]; a[o + 6] = r[0]; a[o + 7] = r[3];
    }
    attr.needsUpdate = true;
  }

  const geomCache = new Map();
  let quadGeom = null;
  function crossData(tile) {
    const r = MC.atlas.uvRect(tile);
    return {
      position: new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]),
      uv: new Float32Array([r[0], r[1], r[2], r[1], r[2], r[3], r[0], r[3]]),
      color: new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]),
      index: new Uint16Array([0, 1, 2, 0, 2, 3])
    };
  }
  /** Shared unit geometry for a block id: cube (shape cube/liquid) or a single vertical quad (cross plants). Cached; never dispose. */
  function blockGeometry(id) {
    let g = geomCache.get(id);
    if (g) return g;
    const def = MC.BLOCKS[id];
    if (!def || !THREE_()) return null;
    g = def.shape === 'cross' ? makeGeometry(crossData(def.tiles.side)) : makeCubeGeometry(def.tiles, 1);
    geomCache.set(id, g);
    return g;
  }
  /** Shared unit quad (flat item icons): UV (0,0) = top-left because DataTexture rows are not flipped. */
  function itemQuadGeometry() {
    if (quadGeom) return quadGeom;
    quadGeom = makeGeometry({
      position: new Float32Array([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0]),
      uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
      color: null,
      index: new Uint16Array([0, 1, 2, 0, 2, 3])
    });
    return quadGeom;
  }

  let atlasTex = null;
  /** The atlas THREE.Texture: env.atlasTexture / MC.atlasTexture / MC.renderer.atlasTexture if the integrator has one, else our own NEAREST canvas texture. */
  function atlasTexture() {
    const e = E();
    if (e && e.atlasTexture) return e.atlasTexture;
    if (MC.atlasTexture) return MC.atlasTexture;
    if (MC.renderer && MC.renderer.atlasTexture) return MC.renderer.atlasTexture;
    if (atlasTex) return atlasTex;
    const T = THREE_();
    if (!T || !MC.atlas || !MC.atlas.build) return null;
    atlasTex = new T.CanvasTexture(MC.atlas.build().canvas);
    atlasTex.magFilter = T.NearestFilter; atlasTex.minFilter = T.NearestFilter; atlasTex.generateMipmaps = false;
    atlasTex.needsUpdate = true;
    return atlasTex;
  }

  const iconTex = new Map(), matCache = { world: new Map(), hand: new Map() };
  const handMats = []; // every material created for the hand (daylight tint)
  function iconTexture(id) {
    let t = iconTex.get(id);
    if (t) return t;
    const T = THREE_();
    const px = MC.items && MC.items.iconPixels ? MC.items.iconPixels(id, 16) : null;
    if (!T || !px) return null;
    t = new T.DataTexture(new Uint8Array(px), 16, 16);
    t.magFilter = T.NearestFilter; t.minFilter = T.NearestFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    iconTex.set(id, t);
    return t;
  }
  /** Cached MeshBasicMaterial for holding/dropping item `id` (block: atlas + vertex shade; cross block: double sided; item: flat icon). forHand: depthTest off. */
  function itemMaterial(id, forHand) {
    const cache = forHand ? matCache.hand : matCache.world;
    let m = cache.get(id);
    if (m) return m;
    const T = THREE_();
    if (!T) return null;
    const def = id < 256 ? MC.BLOCKS[id] : null;
    const opts = { alphaTest: 0.5, side: T.FrontSide };
    if (def) {
      opts.map = atlasTexture(); opts.vertexColors = true;
      if (def.shape === 'cross') { opts.side = T.DoubleSide; opts.vertexColors = false; }
    } else {
      opts.map = iconTexture(id); opts.side = T.DoubleSide;
    }
    if (forHand) { opts.depthTest = false; opts.fog = false; opts.transparent = true; }   // transparent: drawn in the last pass, after the (transparent) sky quads/clouds, so a cloud never paints over the hand
    m = new T.MeshBasicMaterial(opts);
    if (forHand) handMats.push(m);
    cache.set(id, m);
    return m;
  }
  /** geometry matching itemMaterial(id) */
  function itemGeometry(id) { return id < 256 && MC.BLOCKS[id] ? blockGeometry(id) : itemQuadGeometry(); }

  // ---- body / state -------------------------------------------------------------------------------------------------------
  function ensureBody() {
    if (body) return body;
    if (!MC.Body) return null;
    body = new MC.Body({ x: 21, y: 0.4, z: 29 });
    body.onLand = onLand;
    return body;
  }

  function creative() { return S.mode === 'creative'; }
  function damage(amount, cause) {
    const e = E();
    if (e && e.hooks && typeof e.hooks.damage === 'function') e.hooks.damage(amount, cause);
  }
  function onLand(fd) {
    S.lastFall = fd;
    if (creative() || S.dead) return;
    const excess = Math.ceil(fd - 3 - 1e-9);
    if (excess > 0) { const amount = excess * 5; S.fallDamage += amount; damage(amount, 'fall'); }
  }

  function setCamera() {
    const e = E(), cam = e && e.camera;
    if (cam && cam.position && body) cam.position.set(body.pos.x, body.pos.y + body.eyeHeight, body.pos.z);
  }

  function baseFovOf(cam) {
    const e = E();
    if (e && typeof e.baseFov === 'number') return e.baseFov;
    if (e && typeof e.getBaseFov === 'function') { const v = e.getBaseFov(); if (typeof v === 'number') return v; }
    // not ours: someone changed camera.fov since we last wrote it
    if (S.baseFov === 0 || cam.fov !== S.appliedFov) { S.baseFov = cam.fov; S.appliedFov = cam.fov; }
    return S.baseFov;
  }
  function updateFov(dt, sprinting) {
    const e = E(), cam = e && e.camera;
    if (!cam || typeof cam.fov !== 'number') return;
    const base = baseFovOf(cam);
    S.baseFov = base;
    S.kick += ((sprinting ? 1 : 0) - S.kick) * (1 - exp(-FOV_RATE * dt));
    if (S.kick < 0.002 && !sprinting) S.kick = 0; else if (S.kick > 0.998 && sprinting) S.kick = 1;
    const f = base + FOV_KICK * S.kick;
    if (abs(f - cam.fov) > 0.05 || (S.kick === 0 && f !== cam.fov)) {
      cam.fov = f; S.appliedFov = f;
      if (cam.updateProjectionMatrix) cam.updateProjectionMatrix();
    }
  }

  // ---- the controller -------------------------------------------------------------------------------------------------------
  const P = {
    hand: null,

    init: function (e) {
      env = e || MC.env || env;
      if (env && !MC.env) MC.env = env;
      S.t = 0; S.air = AIR_MAX; S.drownT = 0; S.sprintLatch = false; S.kick = 0; S.baseFov = 0;
      ensureBody();
      return P;
    },

    setMode: function (m) {
      m = m === 'creative' ? 'creative' : 'survival';
      S.mode = m;
      if (MC.inv) MC.inv.creative = m === 'creative';
      if (m !== 'creative' && body) body.setFlying(false);
      if (m === 'creative') { S.air = AIR_MAX; S.drownT = 0; }
      return m;
    },
    isCreative: creative,

    tick: function (dt, input) {
      const b = ensureBody();
      if (!b) return P;
      if (!(dt > 0)) return P;
      if (dt > 0.25) dt = 0.25;
      input = input || EMPTY;
      const e = E();
      const keys = input.keys || (e && e.ghostKeys) || EMPTY;
      const dead = !!input.dead, off = dead || !!input.uiOpen;
      S.dead = dead; S.t += dt;

      const wRaw = !!keys.KeyW, spRaw = !!keys.Space;
      const wDown = wRaw && !off, jump = spRaw && !off;
      const sneak = !off && !!(keys.ShiftLeft || keys.ShiftRight);
      const ctrl = !off && !!(keys.ControlLeft || keys.ControlRight);
      const fwd = off ? 0 : ((keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0));
      const str = off ? 0 : ((keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0));

      // double-tap W -> sprint latch
      if (wDown && !S.prevW) {
        if (S.t - S.lastWTap <= DOUBLE_TAP) S.sprintLatch = true;
        S.lastWTap = S.t;
      }
      if (!wDown || sneak) S.sprintLatch = false;
      S.prevW = wRaw;
      // double-tap Space -> toggle creative flight
      if (jump && !S.prevSpace) {
        if (creative() && b.canFly && S.t - S.lastSpaceTap <= DOUBLE_TAP) { b.setFlying(!b.flying); S.lastSpaceTap = -9; }
        else S.lastSpaceTap = S.t;
      }
      S.prevSpace = spRaw;
      if (!creative() && b.flying) b.setFlying(false);

      const sprint = fwd > 0 && !sneak && (ctrl || S.sprintLatch);
      const world = MC.world;
      if (world) {
        _in.fwd = fwd; _in.strafe = str; _in.jump = jump; _in.sneak = sneak; _in.sprint = sprint;
        _in.yaw = e && e.getYaw ? e.getYaw() : 0;
        b.step(world, _in, dt);
        if (S.sprintLatch && b.collidedH) S.sprintLatch = false;
        if (b.flying && b.onGround && sneak) b.setFlying(false);
      }

      // drowning (survival)
      if (!creative() && !dead && b.headInWater) {
        S.air -= dt;
        if (S.air <= 0) {
          S.air = 0; S.drownT += dt;
          while (S.drownT >= 1) { S.drownT -= 1; damage(10, 'drown'); }
        }
      } else {
        S.drownT = 0;
        if (S.air < AIR_MAX) S.air = Math.min(AIR_MAX, S.air + dt * 4);
      }

      setCamera();
      updateFov(dt, b.sprinting);
      if (handMeshObj) updateHand(dt, off, dead);
      return P;
    },

    eye: function (out) { out = out || { x: 0, y: 0, z: 0 }; const b = ensureBody(); if (!b) return out; return b.eyePos(out); },

    teleport: function (x, y, z) {
      const b = ensureBody(); if (!b) return P;
      b.teleport(x, y, z); S.sprintLatch = false; setCamera();
      return P;
    },
    respawn: function (x, y, z) {
      const b = ensureBody(); if (!b) return P;
      b.teleport(x, y, z); b.setFlying(false); b.sneaking = false; b.sprinting = false; b.eyeHeight = b.cfg.eyeStand; b.height = b.cfg.height;
      S.air = AIR_MAX; S.drownT = 0; S.sprintLatch = false; S.kick = 0; S.dead = false; S.fallDamage = 0;
      setCamera();
      return P;
    },
    setFlying: function (on) { const b = ensureBody(); return b ? (creative() ? b.setFlying(on) : b.setFlying(false)) : false; },

    snapshot: function () {
      const b = ensureBody();
      return { v: 1, mode: S.mode, air: S.air, body: b ? b.snapshot() : null };
    },
    restore: function (s) {
      if (!s || typeof s !== 'object') return P;
      const b = ensureBody();
      if (s.mode === 'creative' || s.mode === 'survival') S.mode = s.mode;
      S.air = typeof s.air === 'number' && isFinite(s.air) ? Math.max(0, Math.min(AIR_MAX, s.air)) : AIR_MAX;
      S.drownT = 0; S.sprintLatch = false;
      if (b && s.body) { b.restore(s.body); if (S.mode !== 'creative') b.setFlying(false); }
      setCamera();
      return P;
    },

    // ---- hand ------------------------------------------------------------------------------------------------------------
    attachHand: function (camera) { return attachHand(camera); },
    setHandVisible: function (v) { S.handVisible = !!v; if (handMeshObj) syncHandVisible(); },
    swing: function () {
      if (!handMeshObj) { S.pendingSwing = true; return; }
      const h = handMeshObj;
      if (h.swingT < 0 || h.swingT > 0.5) h.swingT = 0;
    },
    /** debug/test view of the hand state machine */
    handState: function () {
      const h = handMeshObj;
      if (!h) return null;
      return { phase: h.phase, dip: h.dip, swingT: h.swingT, itemId: h.shownId, sel: h.shownSel, visible: h.group.visible, bob: h.bobAmt };
    },

    // shared THREE helpers (51)
    blockGeometry: blockGeometry, itemGeometry: itemGeometry, itemMaterial: itemMaterial, atlasTexture: atlasTexture,
    makeCubeGeometry: makeCubeGeometry, setCubeTile: setCubeTile, cubeData: cubeData,

    dispose: function () {
      if (handMeshObj && handMeshObj.group.parent) handMeshObj.group.parent.remove(handMeshObj.group);
      handMeshObj = null; P.hand = null;
    }
  };

  function def(name, get, set) { Object.defineProperty(P, name, { get: get, set: set, enumerable: true, configurable: true }); }
  def('mode', function () { return S.mode; }, function (m) { P.setMode(m); });
  def('body', function () { return ensureBody(); }, function (b) { body = b; if (b && !b.onLand) b.onLand = onLand; });
  def('pos', function () { const b = ensureBody(); return b ? b.pos : null; });
  def('vel', function () { const b = ensureBody(); return b ? b.vel : null; });
  def('onGround', function () { return body ? body.onGround : false; });
  def('inWater', function () { return body ? body.inWater : false; });
  def('headInWater', function () { return body ? body.headInWater : false; });
  def('underwater', function () { return body ? body.headInWater : false; });
  def('flying', function () { return body ? body.flying : false; });
  def('sprinting', function () { return body ? body.sprinting : false; });
  def('sneaking', function () { return body ? body.sneaking : false; });
  def('fallDistance', function () { return body ? body.fallDistance : 0; });
  def('air', function () { return S.air; }, function (v) { S.air = Math.max(0, Math.min(AIR_MAX, +v || 0)); });
  def('lastFall', function () { return S.lastFall; });
  def('fovKick', function () { return S.kick; });

  // ---- hand model -------------------------------------------------------------------------------------------------------------
  // rig: camera -> group (base pose + animation offsets) -> held mesh (block cube / item quad) | arm box
  const BASE = { x: 0.40, y: -0.24, z: -0.60 }; // NDC-checked at fov 70 / 16:9: cube spans x 0.36..0.72, y -1.08..-0.29
  const HAND = { dipDown: 0.12, dipUp: 0.18 };

  const NO_RAYCAST = function () { /* hand meshes are never hit by rays */ };

  function attachHand(camera) {
    const T = THREE_();
    if (!T || !camera) return null;
    if (!handMeshObj) {
      const group = new T.Group();
      group.name = 'mc-hand';
      const held = new T.Mesh(blockGeometry(MC.B ? MC.B.STONE : 3) || undefined, itemMaterial(MC.B ? MC.B.STONE : 3, true) || undefined);
      held.frustumCulled = false; held.renderOrder = 999; held.visible = false;
      const armMat = new T.MeshBasicMaterial({ color: 0xc89a78, depthTest: false, transparent: true });
      const arm = new T.Mesh(new T.BoxGeometry(0.14, 0.14, 0.7), armMat);
      arm.frustumCulled = false; arm.renderOrder = 998;
      arm.position.set(0.1, -0.22, 0); arm.rotation.set(-0.9, 0.4, 0);
      // the camera becomes a child of a possessed unit: the hand meshes would then be part of that unit's mesh tree and swallow raycast hits (enemy shots, clicks)
      held.raycast = arm.raycast = NO_RAYCAST;
      group.add(arm); group.add(held);
      handMeshObj = {
        group: group, held: held, arm: arm, T: T,
        shownId: -1, shownSel: -1, phase: 0, dip: 0, pendingId: -1,
        swingT: -1, bobPhase: 0, bobAmt: 0, tint: -1
      };
      P.hand = group;
      if (S.pendingSwing) { S.pendingSwing = false; handMeshObj.swingT = 0; }
    }
    const g = handMeshObj.group;
    if (g.parent !== camera) { if (g.parent) g.parent.remove(g); camera.add(g); }
    const e = E();
    if (!camera.parent && e && e.scene && e.scene.add) e.scene.add(camera);
    if (S.handVisible === undefined) S.handVisible = true;
    applyPose(handMeshObj, 0, 0);
    syncHandVisible();
    return g;
  }

  function syncHandVisible() {
    const h = handMeshObj;
    h.group.visible = S.handVisible !== false && !h.hiddenByUI;
  }

  function heldSlot() { return MC.inv && MC.inv.selected ? MC.inv.selected() : null; }

  function showHeld(h, id) {
    h.shownId = id;
    const T = h.T;
    if (!id) { h.held.visible = false; h.arm.visible = true; return; }
    h.arm.visible = false;
    const g = itemGeometry(id), m = itemMaterial(id, true);
    if (g && m) { h.held.geometry = g; h.held.material = m; }
    h.held.visible = !!(g && m);
    const isBlock = id < 256 && MC.BLOCKS[id];
    if (isBlock && MC.BLOCKS[id].shape !== 'cross') {
      h.held.scale.set(0.18, 0.18, 0.18); h.held.position.set(0, 0, 0); h.held.rotation.set(0.25, -0.75, 0.05);
    } else if (isBlock) {
      h.held.scale.set(0.3, 0.3, 0.3); h.held.position.set(0, 0.03, 0); h.held.rotation.set(0.1, -0.4, 0);
    } else {
      h.held.scale.set(0.32, 0.32, 0.32); h.held.position.set(-0.02, 0.06, 0); h.held.rotation.set(0.15, -0.55, -0.35);
    }
  }

  function applyPose(h, swingT, bob) {
    const g = h.group;
    let x = BASE.x, y = BASE.y, z = BASE.z, rx = 0, ry = 0, rz = 0;
    if (swingT >= 0) {
      const t = swingT > 1 ? 1 : swingT, s = sin(t * PI), q = sin(sqrt(t) * PI), q2 = sin(sqrt(t) * 2 * PI);
      x -= 0.22 * q; y += 0.1 * q2; z -= 0.15 * s;
      rx = -1.0 * q; ry = 0.35 * sin(t * t * PI); rz = -0.25 * q;
    }
    y -= h.dip * 0.65; rx -= h.dip * 0.4;
    x += sin(h.bobPhase) * 0.025 * bob; y -= abs(cos(h.bobPhase)) * 0.03 * bob;
    g.position.set(x, y, z); g.rotation.set(rx, ry, rz);
  }

  function updateHand(dt, off, dead) {
    const h = handMeshObj, b = body;
    // visibility: hidden while the inventory is open or dead
    const hide = off;
    if (hide !== !!h.hiddenByUI) { h.hiddenByUI = hide; syncHandVisible(); }

    // equip animation: dip when the selected slot or its item changes (stack size changes do not count)
    const slot = heldSlot(), id = slot ? slot.id : 0, sel = MC.inv ? MC.inv.sel : 0;
    if (h.shownSel === -1) { h.shownSel = sel; showHeld(h, id); h.phase = 0; }
    else if (h.phase === 1) { h.pendingId = id; h.shownSel = sel; }
    else if (sel !== h.shownSel || id !== h.shownId) { h.pendingId = id; h.shownSel = sel; h.phase = 1; }
    if (h.phase === 1) {
      h.dip += dt / HAND.dipDown;
      if (h.dip >= 1) { h.dip = 1; showHeld(h, h.pendingId); h.phase = 2; }
    } else if (h.phase === 2) {
      h.dip -= dt / HAND.dipUp;
      if (h.dip <= 0) { h.dip = 0; h.phase = 0; }
    }

    // swing
    if (h.swingT >= 0) { h.swingT += dt / SWING_TIME; if (h.swingT >= 1) h.swingT = -1; }

    // walking bob proportional to horizontal speed
    const hs = b ? sqrt(b.vel.x * b.vel.x + b.vel.z * b.vel.z) : 0;
    const target = b && b.onGround && !b.flying ? Math.min(1, hs / 5.4) : 0;
    h.bobAmt += (target - h.bobAmt) * (1 - exp(-10 * dt));
    h.bobPhase += hs * dt * 1.9;
    applyPose(h, h.swingT, h.bobAmt);

    // day/night tint
    const e = E();
    if (e && e.hooks && typeof e.hooks.getDaylight === 'function') {
      const dl = e.hooks.getDaylight();
      const v = typeof dl === 'number' ? 0.4 + 0.6 * Math.max(0, Math.min(1, dl)) : 1;
      if (abs(v - h.tint) > 0.02) {
        h.tint = v;
        for (let i = 0; i < handMats.length; i++) { const m = handMats[i]; if (m.color && m.color.setRGB) m.color.setRGB(v, v, v); }
        const arm = h.arm.material;
        if (arm && arm.color && arm.color.setRGB) arm.color.setRGB(0.784 * v, 0.604 * v, 0.471 * v);
      }
    }
  }

  MC.player = P;
})();
