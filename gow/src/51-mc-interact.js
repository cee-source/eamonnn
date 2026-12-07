/* 51-mc-interact.js  (owner: PLAYER)  Targeting, block outline, breaking (crack overlay), placing, item drops, particles.  MC.interact.
 * Depends (call time only): 50-mc-player.js (shared geometry/material helpers + player body), MC.world, MC.items/MC.inv (60), MC.atlas, MC.Body (40), MC.env.
 * env: {THREE, scene, camera, getEye()->{x,y,z}, getDir()->{x,y,z}, isLockedMode()|isLocked(), hooks:{onBlockBreak(bx,by,bz,id), onBlockPlace(bx,by,bz,id),
 *       entitiesNear(x,y,z,r)->[{kind,x,y,z}] (x,y,z = FEET), useBlock(target)->true when the click was consumed (crafting table...)}}.
 * THREE is optional: logic (targeting, breaking, drops, particles state) runs in Node without it.
 *
 * Decisions where the contract is silent:
 *  - Sounds are announced on the bus: MC.bus.emit('sound', {kind:'break'|'place'|'pop'|'explode', type:<block.sound>, id, x, y, z}); the integrator plays them.
 *  - Creative: a held LMB breaks one block at once, then every 0.2 s (new block each time). Survival: a block that finishes breaking re-arms after 0.25 s.
 *  - Survival tool wear: MC.inv.damageSelected(1) per broken block with hardness > 0 (only when the held item has durability). Set MC.interact.toolWear=false to disable.
 *  - Breaking a block also pops a plant (cross shape) standing directly on top of it.
 *  - Tap (iframe fallback): LMB tap = one hit worth 0.3 s of mining (progress survives 1.2 s between hits, instant in creative); RMB tap = place once.
 *    pressStart/pressMove/pressEnd implement the stationary-press logic: in locked mode they are plain pointer() calls; unlocked: movement > 6 px makes
 *    the press a look-drag (ignored), a press held > 0.25 s without moving becomes pointer(button,true) until release, a short press is a tap.
 *  - Drops: <= 96 live entities (oldest is recycled), cube 0.25 for blocks, flat icon 0.35 for items, pickup delay 0.4 s (dropItem's 9th arg), merge
 *    within 0.8 blocks (every 0.5 s), pickup within 1.5 blocks of the player's centre (feet+0.9), despawn at 300 s, gravity 22, they float up in water.
 *  - Particles: pool of 256 (SoA typed arrays, swap-remove); when full the ring overwrites the oldest slots.  Particle 'size' is the cube edge in blocks.
 *  - Everything per frame reuses temporaries; the only per-frame allocation is the raycast hit object of MC.world.raycast.
 */
(function () {
  'use strict';

  const floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, sin = Math.sin, exp = Math.exp, min = Math.min, max = Math.max;
  const REACH_CREATIVE = 6, TAP_HIT = 0.3, TAP_KEEP = 1.2, HOLD_TIME = 0.25, MOVE_PX = 6;
  const PLACE_RATE = 0.25, BREAK_RETRY = 0.25, CREATIVE_RETRY = 0.2;
  const MAX_DROPS = 96, DROP_LIFE = 300, DROP_DELAY = 0.4, PICKUP_R2 = 1.5 * 1.5, MERGE_R2 = 0.8 * 0.8, DROP_G = 22;
  const MAXP = 256;
  const E_ = 1e-7;

  let env = null;
  let rng = MC.rng(0x1badc0de);

  const S = {
    enabled: true,
    held0: false, held2: false,
    placeT: 0,
    progress: 0, bcell: false, bx: 0, by: 0, bz: 0, bHeld: -1, bCool: 0, swingT: 0, lastHit: -9, time: 0,
    press: null,
    mergeT: 0
  };
  const tgt = { bx: 0, by: 0, bz: 0, nx: 0, ny: 0, nz: 0, dist: 0, id: 0, x: 0, y: 0, z: 0 };
  let hasTarget = false;
  const _ray = { ex: 0, ey: 0, ez: 0, dx: 0, dy: 0, dz: -1 };
  const _box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const _res = { dx: 0, dy: 0, dz: 0, hitX: false, hitY: false, hitZ: false };
  const _pb = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };

  function T_() { return (env && env.THREE) || (MC.env && MC.env.THREE) || null; }
  function E() { return env || MC.env || null; }
  function hooks() { const e = E(); return (e && e.hooks) || null; }
  function creative() { return MC.player && MC.player.isCreative ? MC.player.isCreative() : !!(MC.inv && MC.inv.creative); }
  function heldId() { const s = MC.inv && MC.inv.selected ? MC.inv.selected() : null; return s ? s.id : 0; }
  function sound(kind, id, x, y, z) {
    const d = MC.BLOCKS[id];
    if (MC.bus) MC.bus.emit('sound', { kind: kind, type: d ? d.sound : 'stone', id: id, x: x, y: y, z: z });
  }
  function swingHand() { if (MC.player && MC.player.swing) MC.player.swing(); }

  // ---- visuals (outline / crack / drop meshes / particles) ----------------------------------------------------------------
  const V = { group: null, outline: null, crack: null, crackStage: -1, crackMat: null, dropGroup: null, pmesh: null, ready: false, scene: null };

  function ensureVisuals() {
    const T = T_();
    if (!T) return false;
    const scene = E() && E().scene;
    if (V.ready) {
      if (scene && V.group.parent !== scene && scene.add) scene.add(V.group);
      return true;
    }
    const g = V.group = new T.Group();
    g.name = 'mc-interact';
    V.outline = new T.LineSegments(new T.EdgesGeometry(new T.BoxGeometry(1.002, 1.002, 1.002)), new T.LineBasicMaterial({ color: 0x000000 }));
    V.outline.visible = false; V.outline.name = 'mc-outline';
    g.add(V.outline);
    const crackTile = MC.TILE && MC.TILE.destroy_0 !== undefined ? MC.TILE.destroy_0 : 240;
    const tiles = { top: crackTile, bottom: crackTile, side: crackTile };
    V.crackMat = new T.MeshBasicMaterial({ map: MC.player.atlasTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    V.crack = new T.Mesh(MC.player.makeCubeGeometry(tiles, 1.004), V.crackMat);
    V.crack.visible = false; V.crack.renderOrder = 2; V.crack.name = 'mc-crack';
    g.add(V.crack);
    V.dropGroup = new T.Group(); V.dropGroup.name = 'mc-drops';
    g.add(V.dropGroup);
    // particles: one InstancedMesh of unit cubes, per-instance colour
    const pm = V.pmesh = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({}), MAXP);
    if (T.DynamicDrawUsage !== undefined && pm.instanceMatrix.setUsage) pm.instanceMatrix.setUsage(T.DynamicDrawUsage);
    pm.setColorAt(0, new T.Color(1, 1, 1)); // creates instanceColor so the shader gets USE_INSTANCING_COLOR
    pm.instanceColor.needsUpdate = true;
    pm.count = 0; pm.frustumCulled = false; pm.visible = false; pm.name = 'mc-particles';
    g.add(pm);
    if (scene && scene.add) scene.add(g);
    V.ready = true;
    return true;
  }

  // ---- targeting ---------------------------------------------------------------------------------------------------------------
  const _v1 = { p: null, d: null };
  function readRay() {
    const e = E();
    if (e && e.getEye && e.getDir) {
      const a = e.getEye(), b = e.getDir();
      if (!a || !b) return false;
      _ray.ex = a.x; _ray.ey = a.y; _ray.ez = a.z; _ray.dx = b.x; _ray.dy = b.y; _ray.dz = b.z;
      return true;
    }
    const cam = e && e.camera, T = T_();
    if (cam && T && cam.getWorldPosition && cam.getWorldDirection) {
      if (!_v1.p) { _v1.p = new T.Vector3(); _v1.d = new T.Vector3(); }
      cam.getWorldPosition(_v1.p); cam.getWorldDirection(_v1.d);
      _ray.ex = _v1.p.x; _ray.ey = _v1.p.y; _ray.ez = _v1.p.z; _ray.dx = _v1.d.x; _ray.dy = _v1.d.y; _ray.dz = _v1.d.z;
      return true;
    }
    return false;
  }
  function reach() { return creative() ? REACH_CREATIVE : MC.CFG.REACH; }

  function retarget() {
    hasTarget = false;
    const w = MC.world;
    if (!w || !S.enabled || !readRay()) return;
    const h = w.raycast(_ray.ex, _ray.ey, _ray.ez, _ray.dx, _ray.dy, _ray.dz, reach());
    if (!h) return;
    tgt.bx = h.bx; tgt.by = h.by; tgt.bz = h.bz; tgt.nx = h.nx; tgt.ny = h.ny; tgt.nz = h.nz;
    tgt.dist = h.dist; tgt.id = h.id; tgt.x = h.x; tgt.y = h.y; tgt.z = h.z;
    hasTarget = true;
  }

  // ---- breaking ---------------------------------------------------------------------------------------------------------------
  function breakTimeOf(id, held) {
    if (MC.items && MC.items.breakTime) return MC.items.breakTime(id, held, creative());
    const d = MC.BLOCKS[id];
    if (!d || d.hardness < 0) return Infinity;
    return creative() ? 0 : d.hardness * 1.5;
  }
  function resetProgress() { S.progress = 0; S.bcell = false; S.bHeld = -1; }

  /** Remove block (bx,by,bz) with all the effects (particles, drops, sound, hook). Returns the old id or 0. */
  function breakBlock(bx, by, bz, opts) {
    const w = MC.world;
    if (!w) return 0;
    const id = w.getBlock(bx, by, bz), d = MC.BLOCKS[id];
    if (!id || !d || d.hardness < 0 || MC.LIQUID[id]) return 0;
    const cre = creative(), held = heldId();
    w.setBlock(bx, by, bz, 0);
    const cx = bx + 0.5, cy = by + MC.CFG.Y_OFF + 0.5, cz = bz + 0.5;
    spawnBreakParticles(bx, by, bz, id);
    sound('break', id, cx, cy, cz);
    if (!cre && !(opts && opts.noDrops)) {
      const list = MC.items && MC.items.drops ? MC.items.drops(id, held) : (d.drops ? d.drops() : []);
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i].count > 0) dropItem(cx, cy, cz, list[i].id, list[i].count);
      }
      if (I.toolWear && d.hardness > 0 && MC.inv && MC.inv.damageSelected && MC.items && MC.items.maxDurability && MC.items.maxDurability(held) > 0) MC.inv.damageSelected(1);
    }
    const h = hooks();
    if (h && typeof h.onBlockBreak === 'function') h.onBlockBreak(bx, by, bz, id);
    if (!(opts && opts.noCascade) && d.shape !== 'cross') {
      const above = w.getBlock(bx, by + 1, bz);
      if (MC.SHAPE[above] === 2) breakBlock(bx, by + 1, bz, { noCascade: true, noDrops: opts && opts.noDrops });
    }
    return id;
  }

  function finishBreak() {
    const bx = tgt.bx, by = tgt.by, bz = tgt.bz;
    breakBlock(bx, by, bz);
    swingHand();
    resetProgress();
    S.bCool = creative() ? CREATIVE_RETRY : BREAK_RETRY;
    retarget(); // next block under the crosshair right away (outline follows)
  }

  function tickBreak(dt) {
    if (!S.held0) {
      if (S.progress > 0 && S.time - S.lastHit > TAP_KEEP) resetProgress();
      if (S.bCool > 0) S.bCool -= dt;
      return;
    }
    if (S.bCool > 0) { S.bCool -= dt; return; }
    if (!hasTarget) { resetProgress(); return; }
    const held = heldId();
    if (!S.bcell || S.bx !== tgt.bx || S.by !== tgt.by || S.bz !== tgt.bz || S.bHeld !== held) {
      S.progress = 0; S.bcell = true; S.bx = tgt.bx; S.by = tgt.by; S.bz = tgt.bz; S.bHeld = held;
    }
    S.swingT -= dt;
    if (S.swingT <= 0) { swingHand(); S.swingT = 0.25; }
    const bt = breakTimeOf(tgt.id, held);
    if (bt === Infinity) return;
    if (bt <= 0) { finishBreak(); return; }
    S.progress += dt / bt;
    if (S.progress >= 1) finishBreak();
  }

  // ---- placing ---------------------------------------------------------------------------------------------------------------
  function overlapsBody(bx, by, bz) {
    const p = MC.player, b = p && p.body;
    if (!b) return false;
    b.aabb(_pb);
    const y0 = by + MC.CFG.Y_OFF;
    return _pb.minX < bx + 1 - E_ && _pb.maxX > bx + E_ && _pb.minY < y0 + 1 - E_ && _pb.maxY > y0 + E_ && _pb.minZ < bz + 1 - E_ && _pb.maxZ > bz + E_;
  }
  function overlapsEntity(bx, by, bz) {
    const h = hooks();
    if (!h || typeof h.entitiesNear !== 'function') return false;
    const y0 = by + MC.CFG.Y_OFF;
    const list = h.entitiesNear(bx + 0.5, y0 + 0.5, bz + 0.5, 2.5);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const en = list[i];
      if (!en || en.kind === 'drop') continue;
      if (en.x - 0.3 < bx + 1 - E_ && en.x + 0.3 > bx + E_ && en.y < y0 + 1 - E_ && en.y + 1.8 > y0 + E_ && en.z - 0.3 < bz + 1 - E_ && en.z + 0.3 > bz + E_) return true;
    }
    return false;
  }

  /** place the selected block against the current target. true when placed. */
  function tryPlace() {
    const w = MC.world;
    if (!w || !hasTarget || !S.enabled || !MC.inv) return false;
    const slot = MC.inv.selected();
    if (!slot) return false;
    const id = slot.id;
    if (!(id > 0 && id < 256) || !(MC.items && MC.items.isPlaceable ? MC.items.isPlaceable(id) : MC.BLOCKS[id] && MC.BLOCKS[id].placeable)) return false;
    let bx = tgt.bx, by = tgt.by, bz = tgt.bz;
    if (!MC.REPLACEABLE[tgt.id]) { bx += tgt.nx; by += tgt.ny; bz += tgt.nz; } // plants/water are replaced in place
    if (by > MC.CFG.YMAX || by < MC.CFG.YMIN) return false;
    if (!MC.REPLACEABLE[w.getBlock(bx, by, bz)]) return false;
    if (MC.SOLID[id] && (overlapsBody(bx, by, bz) || overlapsEntity(bx, by, bz))) return false;
    if (!creative() && !MC.inv.consumeSelected(1)) return false;
    w.setBlock(bx, by, bz, id);
    swingHand();
    sound('place', id, bx + 0.5, by + MC.CFG.Y_OFF + 0.5, bz + 0.5);
    const h = hooks();
    if (h && typeof h.onBlockPlace === 'function') h.onBlockPlace(bx, by, bz, id);
    return true;
  }

  // ---- pointer API -----------------------------------------------------------------------------------------------------------------
  function pointer(button, down) {
    down = !!down;
    if (button === 0) {
      if (down) {
        if (!S.enabled) return false;
        S.held0 = true; S.progress = 0; S.bcell = false; S.bCool = 0; S.swingT = 0;
        tickBreak(0); // instant blocks / creative break on the press itself
        return true;
      }
      const was = S.held0;
      S.held0 = false; resetProgress();
      return was;
    }
    if (button === 2) {
      if (down) {
        if (!S.enabled) return false;
        const h = hooks();
        if (h && typeof h.useBlock === 'function' && hasTarget && h.useBlock(tgt)) return true;
        S.held2 = true; S.placeT = PLACE_RATE;
        return tryPlace();
      }
      const was = S.held2;
      S.held2 = false;
      return was;
    }
    return false;
  }

  /** one tap (iframe fallback): button 0 = one hit, 2 = place once. */
  function tap(button) {
    if (!S.enabled) return false;
    if (button === 2) {
      const h = hooks();
      if (h && typeof h.useBlock === 'function' && hasTarget && h.useBlock(tgt)) return true;
      return tryPlace();
    }
    if (button !== 0 || !hasTarget) return false;
    const held = heldId();
    if (!S.bcell || S.bx !== tgt.bx || S.by !== tgt.by || S.bz !== tgt.bz || S.bHeld !== held) {
      S.progress = 0; S.bcell = true; S.bx = tgt.bx; S.by = tgt.by; S.bz = tgt.bz; S.bHeld = held;
    }
    S.lastHit = S.time;
    swingHand();
    const bt = breakTimeOf(tgt.id, held);
    if (bt === Infinity) return true;
    if (bt <= 0) { finishBreak(); return true; }
    S.progress += TAP_HIT / bt;
    if (S.progress >= 1) finishBreak();
    return true;
  }

  function lockedMode() {
    const e = E();
    if (e && typeof e.isLockedMode === 'function') return !!e.isLockedMode();
    if (e && typeof e.isLocked === 'function') return !!e.isLocked();
    return true;
  }
  function pressStart(button, x, y) {
    if (button !== 0 && button !== 2) return false;
    if (S.press) pressEnd();
    if (lockedMode()) { S.press = { button: button, direct: true, moved: false, holding: true, t: 0, x: 0, y: 0 }; return pointer(button, true); }
    S.press = { button: button, direct: false, moved: false, holding: false, t: 0, x: x || 0, y: y || 0 };
    return true;
  }
  /** returns true while the press still counts as stationary */
  function pressMove(x, y) {
    const p = S.press;
    if (!p || p.direct) return !!p;
    if (!p.moved) {
      const dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy > MOVE_PX * MOVE_PX) {
        p.moved = true;
        if (p.holding) { pointer(p.button, false); p.holding = false; }
      }
    }
    return !p.moved;
  }
  function pressEnd() {
    const p = S.press;
    if (!p) return false;
    S.press = null;
    if (p.direct || p.holding) return pointer(p.button, false);
    if (!p.moved) return tap(p.button);
    return false;
  }
  function tickPress(dt) {
    const p = S.press;
    if (!p || p.direct || p.holding || p.moved) return;
    p.t += dt;
    if (p.t >= HOLD_TIME) { p.holding = true; pointer(p.button, true); }
  }

  // ---- particles -------------------------------------------------------------------------------------------------------------
  const px = new Float32Array(MAXP), py = new Float32Array(MAXP), pz = new Float32Array(MAXP);
  const pvx = new Float32Array(MAXP), pvy = new Float32Array(MAXP), pvz = new Float32Array(MAXP);
  const plife = new Float32Array(MAXP), pmax = new Float32Array(MAXP), psize = new Float32Array(MAXP);
  const pcol = new Float32Array(MAXP * 3);
  let pn = 0, pRing = 0, pColorDirty = false;

  function addParticle(x, y, z, vx, vy, vz, life, size, r, g, b) {
    const i = pn < MAXP ? pn++ : (pRing++ % MAXP);
    px[i] = x; py[i] = y; pz[i] = z; pvx[i] = vx; pvy[i] = vy; pvz[i] = vz;
    plife[i] = life; pmax[i] = life; psize[i] = size;
    pcol[i * 3] = r; pcol[i * 3 + 1] = g; pcol[i * 3 + 2] = b;
    pColorDirty = true;
  }
  function spawnBreakParticles(bx, by, bz, id) {
    const d = MC.BLOCKS[id], c = d && d.color ? d.color : [128, 128, 128];
    const cx = bx + 0.5, cy = by + MC.CFG.Y_OFF + 0.5, cz = bz + 0.5;
    for (let k = 0; k < 14; k++) {
      const sh = (0.7 + 0.3 * rng()) / 255;
      const ox = rng() - 0.5, oy = rng() - 0.5, oz = rng() - 0.5;
      addParticle(cx + ox * 0.9, cy + oy * 0.9, cz + oz * 0.9, ox * 4, oy * 3 + 1.5, oz * 4, 0.5 + 0.5 * rng(), 0.08 + 0.1 * rng(), c[0] * sh, c[1] * sh, c[2] * sh);
    }
  }
  function explosionEffects(x, y, z, r) {
    r = r > 0 ? r : 3;
    const n = min(80, 28 + (r * 10) | 0);
    for (let k = 0; k < n; k++) {
      let dx = rng() - 0.5, dy = rng() - 0.5, dz = rng() - 0.5;
      const l = sqrt(dx * dx + dy * dy + dz * dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const sp = (2 + rng() * 3) * (0.6 + r * 0.25), hot = rng() < 0.3;
      const sh = 0.25 + 0.5 * rng();
      addParticle(x + dx * r * 0.3, y + dy * r * 0.3, z + dz * r * 0.3, dx * sp, dy * sp + 1, dz * sp, 0.6 + 0.4 * rng(), 0.18 + 0.3 * rng(),
        hot ? 1 : sh, hot ? 0.55 + 0.3 * rng() : sh, hot ? 0.1 : sh);
    }
    if (MC.bus) MC.bus.emit('sound', { kind: 'explode', type: 'stone', id: 0, x: x, y: y, z: z });
  }
  function tickParticles(dt) {
    const w = MC.world, solid = MC.SOLID, yo = MC.CFG.Y_OFF;
    let i = 0;
    while (i < pn) {
      plife[i] -= dt;
      if (plife[i] <= 0) {
        const l = --pn;
        if (i !== l) {
          px[i] = px[l]; py[i] = py[l]; pz[i] = pz[l]; pvx[i] = pvx[l]; pvy[i] = pvy[l]; pvz[i] = pvz[l];
          plife[i] = plife[l]; pmax[i] = pmax[l]; psize[i] = psize[l];
          pcol[i * 3] = pcol[l * 3]; pcol[i * 3 + 1] = pcol[l * 3 + 1]; pcol[i * 3 + 2] = pcol[l * 3 + 2];
          pColorDirty = true;
        }
        continue;
      }
      pvy[i] -= 16 * dt;
      if (w) {
        const nx = px[i] + pvx[i] * dt, ny = py[i] + pvy[i] * dt, nz = pz[i] + pvz[i] * dt;
        if (solid[w.getBlock(floor(nx), floor(ny - yo), floor(nz))]) {
          if (pvy[i] < 0) { pvy[i] = 0; pvx[i] *= 0.6; pvz[i] *= 0.6; } else { pvy[i] = -pvy[i] * 0.3; pvx[i] *= 0.5; pvz[i] *= 0.5; }
        }
      }
      px[i] += pvx[i] * dt; py[i] += pvy[i] * dt; pz[i] += pvz[i] * dt;
      i++;
    }
    const pm = V.pmesh;
    if (!pm) return;
    const m = pm.instanceMatrix.array, c = pm.instanceColor.array;
    for (let k = 0; k < pn; k++) {
      const f = plife[k] < 0.2 ? plife[k] / 0.2 : 1, s = psize[k] * f, o = k * 16;
      m[o] = s; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = s; m[o + 11] = 0; m[o + 12] = px[k]; m[o + 13] = py[k]; m[o + 14] = pz[k]; m[o + 15] = 1;
    }
    if (pColorDirty) {
      c.set(pcol.subarray(0, pn * 3));
      pm.instanceColor.needsUpdate = true; pColorDirty = false;
    }
    pm.count = pn; pm.visible = pn > 0;
    if (pn > 0) pm.instanceMatrix.needsUpdate = true;
  }

  // ---- drops ---------------------------------------------------------------------------------------------------------------
  const drops = []; // pool of entity objects; d.on marks live ones
  let dropCount = 0;

  function newDrop() { return { on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, id: 0, count: 0, age: 0, delay: 0, phase: 0, ground: false, mesh: null, meshId: -1 }; }

  function dropItem(x, y, z, itemId, count, vx, vy, vz, delay) {
    itemId = itemId | 0; count = count | 0;
    if (itemId <= 0 || count <= 0) return false;
    let d = null;
    for (let i = 0; i < drops.length; i++) if (!drops[i].on) { d = drops[i]; break; }
    if (!d) {
      if (drops.length < MAX_DROPS) { d = newDrop(); drops.push(d); }
      else { // recycle the oldest
        d = drops[0];
        for (let i = 1; i < drops.length; i++) if (drops[i].age > d.age) d = drops[i];
        dropCount--;
      }
    }
    d.on = true; dropCount++;
    d.x = x; d.y = y - 0.125; d.z = z; d.id = itemId; d.count = count; d.age = 0; d.ground = false;
    const rv = vx === undefined;
    d.vx = rv ? (rng() - 0.5) * 2.2 : vx; d.vy = rv ? 2.5 + rng() * 1.5 : (vy || 0); d.vz = rv ? (rng() - 0.5) * 2.2 : (vz || 0);
    d.delay = delay === undefined ? DROP_DELAY : delay;
    d.phase = rng() * 6.28;
    if (d.mesh) d.mesh.visible = false;
    return true;
  }
  function removeDrop(d) {
    if (!d.on) return;
    d.on = false; dropCount--;
    if (d.mesh) d.mesh.visible = false;
  }

  function bindMesh(d) {
    const T = T_();
    if (!T || !V.ready) return;
    const g = MC.player.itemGeometry(d.id), m = MC.player.itemMaterial(d.id, false);
    if (!g || !m) return;
    if (!d.mesh) { d.mesh = new T.Mesh(g, m); d.mesh.name = 'mc-drop'; V.dropGroup.add(d.mesh); }
    if (d.meshId !== d.id) {
      d.mesh.geometry = g; d.mesh.material = m; d.meshId = d.id;
      const blk = d.id < 256 && MC.BLOCKS[d.id], s = blk && blk.shape !== 'cross' ? 0.25 : 0.35;
      d.mesh.scale.set(s, s, s);
    }
    d.mesh.visible = true;
  }

  function tickDrops(dt) {
    const w = MC.world;
    const p = MC.player && MC.player.body ? MC.player.body.pos : null;
    S.mergeT -= dt;
    const doMerge = S.mergeT <= 0;
    if (doMerge) S.mergeT = 0.5;
    const canPick = I.pickupEnabled && MC.inv && p;
    const L = MC.LIQUID, yo = MC.CFG.Y_OFF;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      if (!d.on) continue;
      d.age += dt;
      if (d.delay > 0) d.delay -= dt;
      if (d.age > DROP_LIFE || d.y < -45) { removeDrop(d); continue; }
      if (w) {
        const cell = floor(d.y + 0.2 - yo);
        const wet = L[w.getBlock(floor(d.x), cell, floor(d.z))];
        if (wet) {
          d.vy += ((L[w.getBlock(floor(d.x), cell + 1, floor(d.z))] ? 1.2 : 0.2) - d.vy) * min(1, 4 * dt);
          const k = exp(-3 * dt); d.vx *= k; d.vz *= k;
        } else d.vy = max(-60, d.vy - DROP_G * dt);
        _box.minX = d.x - 0.125; _box.maxX = d.x + 0.125; _box.minY = d.y; _box.maxY = d.y + 0.25; _box.minZ = d.z - 0.125; _box.maxZ = d.z + 0.125;
        if (MC.Body && MC.Body.aabbOverlapsSolid(w, _box)) { d.y += 3 * dt; d.vy = 0; d.ground = false; }
        else if (MC.collideAABB) {
          const r = MC.collideAABB(w, _box, d.vx * dt, d.vy * dt, d.vz * dt, _res);
          d.x += r.dx; d.y += r.dy; d.z += r.dz;
          if (r.hitX) d.vx = -d.vx * 0.3;
          if (r.hitZ) d.vz = -d.vz * 0.3;
          if (r.hitY) { d.ground = d.vy < 0; d.vy = 0; } else d.ground = false;
          if (d.ground) { const k = exp(-9 * dt); d.vx *= k; d.vz *= k; if (abs(d.vx) < 0.01) d.vx = 0; if (abs(d.vz) < 0.01) d.vz = 0; }
        }
      }
      if (canPick && d.delay <= 0) {
        const dx = d.x - p.x, dy = d.y + 0.125 - (p.y + 0.9), dz = d.z - p.z;
        if (dx * dx + dy * dy + dz * dz <= PICKUP_R2) {
          const left = MC.inv.add(d.id, d.count);
          if (left < d.count) {
            sound('pop', 0, d.x, d.y, d.z);
            if (MC.bus) MC.bus.emit('pickup', { id: d.id, count: d.count - left });
            if (left <= 0) { removeDrop(d); continue; }
            d.count = left;
          }
        }
      }
    }
    if (doMerge && dropCount > 1) mergeDrops();
    // visuals
    if (V.ready) {
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        if (!d.on) continue;
        if (!d.mesh || d.meshId !== d.id || !d.mesh.visible) bindMesh(d);
        if (d.mesh) {
          const bob = d.ground || d.vy === 0 ? 0.05 + 0.04 * sin(d.age * 2.4 + d.phase) : 0.05;
          d.mesh.position.set(d.x, d.y + 0.125 + bob, d.z);
          d.mesh.rotation.y = d.age * 1.6 + d.phase;
        }
      }
    }
  }

  function mergeDrops() {
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i];
      if (!a.on) continue;
      const cap = MC.items && MC.items.stackSize ? MC.items.stackSize(a.id) : 64;
      for (let j = i + 1; j < drops.length; j++) {
        const b = drops[j];
        if (!b.on || b.id !== a.id) continue;
        const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        if (dx * dx + dy * dy + dz * dz > MERGE_R2 || a.count + b.count > cap) continue;
        // keep the older one (longer-lived timer is irrelevant: merged stack restarts nothing)
        const keep = a.age >= b.age ? a : b, gone = keep === a ? b : a;
        keep.count += gone.count; keep.delay = max(keep.delay, 0);
        removeDrop(gone);
        if (gone === a) break;
      }
    }
  }

  // ---- per-frame update ------------------------------------------------------------------------------------------------------------
  function updateVisuals() {
    if (!V.ready) return;
    const yo = MC.CFG.Y_OFF;
    if (hasTarget) {
      V.outline.position.set(tgt.bx + 0.5, tgt.by + yo + 0.5, tgt.bz + 0.5);
      V.outline.visible = true;
      if (S.progress > 0 && S.bcell && S.bx === tgt.bx && S.by === tgt.by && S.bz === tgt.bz) {
        const st = min(9, floor(S.progress * 10));
        if (st !== V.crackStage) { V.crackStage = st; MC.player.setCubeTile(V.crack.geometry, MC.TILE['destroy_' + st]); }
        V.crack.position.set(tgt.bx + 0.5, tgt.by + yo + 0.5, tgt.bz + 0.5);
        V.crack.visible = true;
      } else V.crack.visible = false;
    } else { V.outline.visible = false; V.crack.visible = false; }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    if (dt > 0.1) dt = 0.1;
    S.time += dt;
    ensureVisuals();
    retarget();
    if (!S.enabled && (S.held0 || S.held2)) { S.held0 = S.held2 = false; resetProgress(); }
    tickPress(dt);
    tickBreak(dt);
    if (S.held2) {
      S.placeT -= dt;
      if (S.placeT <= 0) { S.placeT += PLACE_RATE; if (S.placeT < 0) S.placeT = 0; tryPlace(); }
    }
    tickDrops(dt);
    tickParticles(dt);
    updateVisuals();
  }

  // ---- public ---------------------------------------------------------------------------------------------------------------------
  const I = {
    pickupEnabled: true, toolWear: true,

    init: function (e) {
      env = e || MC.env || env;
      if (env && !MC.env) MC.env = env;
      rng = MC.rng(0x1badc0de);
      ensureVisuals();
      return I;
    },
    update: update,
    pointer: pointer, tap: tap, pressStart: pressStart, pressMove: pressMove, pressEnd: pressEnd,
    breakBlock: breakBlock, tryPlace: tryPlace,
    spawnBreakParticles: spawnBreakParticles, explosionEffects: explosionEffects, dropItem: dropItem,
    swing: swingHand,
    setEnabled: function (b) {
      S.enabled = !!b;
      if (!b) { S.held0 = S.held2 = false; S.press = null; resetProgress(); hasTarget = false; updateVisuals(); }
    },
    reset: function () {
      for (let i = 0; i < drops.length; i++) removeDrop(drops[i]);
      pn = 0; pRing = 0; pColorDirty = true;
      S.held0 = S.held2 = false; S.press = null; resetProgress(); hasTarget = false;
      if (V.pmesh) { V.pmesh.count = 0; V.pmesh.visible = false; }
      updateVisuals();
    },
    dropCount: function () { return dropCount; },
    /** read-only view of live drops: [{id,count,x,y,z}] (allocates; for debug/tests/save) */
    dropList: function () { const o = []; for (let i = 0; i < drops.length; i++) { const d = drops[i]; if (d.on) o.push({ id: d.id, count: d.count, x: d.x, y: d.y, z: d.z, age: d.age }); } return o; },
    particleCount: function () { return pn; },
    particleCapacity: MAXP,
    visuals: V,
    dispose: function () {
      if (V.group && V.group.parent) V.group.parent.remove(V.group);
      V.ready = false; V.group = null; V.outline = null; V.crack = null; V.pmesh = null; V.dropGroup = null; V.crackStage = -1;
      for (let i = 0; i < drops.length; i++) { drops[i].mesh = null; drops[i].meshId = -1; }
    }
  };
  Object.defineProperty(I, 'enabled', { get: function () { return S.enabled; }, set: function (b) { I.setEnabled(b); }, enumerable: true });
  Object.defineProperty(I, 'target', { get: function () { return hasTarget ? tgt : null; }, enumerable: true });
  Object.defineProperty(I, 'breakProgress', { get: function () { return S.progress > 1 ? 1 : S.progress; }, enumerable: true });
  Object.defineProperty(I, 'breaking', { get: function () { return S.held0 && hasTarget; }, enumerable: true });
  Object.defineProperty(I, 'placing', { get: function () { return S.held2; }, enumerable: true });

  MC.interact = I;
})();
