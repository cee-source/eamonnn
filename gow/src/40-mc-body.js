/* 40-mc-body.js  (owner: PHYSICS)  MC.Body (player-style physics body), MC.collideAABB, MC.Body.aabbOverlapsSolid.
 * Pure: needs only an object with getBlock(bx,by,bz)->id (integer args) plus MC.SOLID / MC.LIQUID / MC.CFG at call time.
 *
 * Decisions where the contract is silent:
 *  - Boxes are plain objects {minX,minY,minZ,maxX,maxY,maxZ} in WORLD coords (y already includes Y_OFF). Cell (bx,by,bz) spans
 *    x:[bx,bx+1) z:[bz,bz+1) y:[by+Y_OFF, by+1+Y_OFF). Boxes that merely touch a cell do not overlap it (1e-7 tolerance).
 *  - MC.collideAABB(world, box, dx, dy, dz, out?) sweeps Y, then X, then Z (like Minecraft) and returns
 *    out = {dx,dy,dz,hitX,hitY,hitZ}: the displacement actually possible (never moves a box further into a block) and which
 *    axes were stopped. It does not mutate box. Works for any displacement length (it just visits more cells).
 *  - input.strafe: +1 moves RIGHT (D key), -1 left. fwd +1 moves along the look direction. yaw 0 faces -Z, +yaw turns left, so
 *    forward = (-sin yaw, -cos yaw) and right = (cos yaw, -sin yaw) in (x,z). Diagonals are normalised (|wish| <= 1, analog kept).
 *  - Horizontal velocity approaches the target speed (ground 90 u/s^2, air 25 with input / slight drag without, water exponential,
 *    flight 40) so walking reaches full speed in ~0.06 s, and jumping keeps your momentum.
 *  - sprinting = input.sprint && fwd > 0 && !sneaking (also not in flight: there sprint doubles fly speed, both axes).
 *  - Flight: body.canFly (default true) and body.flying. setFlying(true) is ignored when !canFly. In flight sneak acts as flyDown
 *    (body.sneaking stays false), gravity is off, collisions stay on, and landing does NOT cancel flight (the caller toggles).
 *  - Water: "in water" = a liquid cell at the body's centre column at feet+0.4 (the surface is 0.125 below the cell top, as rendered);
 *    "head in water" = same test at the eye. In water vertical velocity approaches +3.2 (jump), -1.6 (nothing, slow sink) or
 *    -3.2 (sneak) exponentially (time constant 0.125 s) and gravity is off, so landing speed in water is gentle. At the surface
 *    (head dry) pressing jump against a wall pushes up at hop speed 9.5 so a 1-block bank can be climbed out of.
 *  - fallDistance accumulates only while moving down off the ground and is reset by water, flight, or landing. onLand(fd) is called
 *    when touching ground after being airborne with fd >= cfg.landMin (0.5), never when landing in water. onSplash(speed) is called
 *    when the body enters water (speed = downward speed at entry, >= 0 clamp). Callback errors go to MC.reportError.
 *  - Sneak edge protection (ground + sneaking only) is Minecraft's: horizontal motion is cut in 0.05 steps until the box shifted
 *    0.6 down would touch something. Standing up from a sneak is refused while the 1.8 box would overlap a solid.
 *  - dt is clamped to 0.25 s; each sub-step moves any axis by <= 0.4 blocks (bound estimated from speeds + gravity).
 *  - Embedded in a block at step start: pushed out along the shortest of the 6 axis directions (ties: up first), up to 4 blocks.
 *  - Eye height eases toward its target with time constant ~0.08 s; height (collision) switches immediately.
 *  - snapshot() returns a plain JSON-able object (version 1); restore() accepts it, ignoring unknown/NaN fields.
 */
(function () {
  'use strict';
  const floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, exp = Math.exp, sin = Math.sin, cos = Math.cos, max = Math.max, min = Math.min;
  const E = 1e-7;

  // ---- AABB sweep -------------------------------------------------------------------------------------------------------
  /** true when `box` overlaps any solid cell (touching does not count). */
  function aabbOverlapsSolid(world, box) {
    const S = MC.SOLID, yo = MC.CFG.Y_OFF;
    const x0 = floor(box.minX + E), x1 = floor(box.maxX - E);
    const y0 = floor(box.minY - yo + E), y1 = floor(box.maxY - yo - E);
    const z0 = floor(box.minZ + E), z1 = floor(box.maxZ - E);
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
      if (S[world.getBlock(x, y, z)]) return true;
    }
    return false;
  }

  function collideAABB(world, box, dx, dy, dz, out) {
    const S = MC.SOLID, yo = MC.CFG.Y_OFF;
    if (!out) out = { dx: 0, dy: 0, dz: 0, hitX: false, hitY: false, hitZ: false };
    let minX = box.minX, maxX = box.maxX, minZ = box.minZ, maxZ = box.maxZ;
    let minY = box.minY - yo, maxY = box.maxY - yo; // cell space for y
    const rdx = dx, rdy = dy, rdz = dz;
    let hitX = false, hitY = false, hitZ = false;

    // ---- Y
    if (dy !== 0) {
      const x0 = floor(minX + E), x1 = floor(maxX - E), z0 = floor(minZ + E), z1 = floor(maxZ - E);
      if (dy < 0) {
        const cmax = floor(minY - E), cmin = floor(minY + dy);
        outer: for (let c = cmax; c >= cmin; c--) {
          for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
            if (S[world.getBlock(x, c, z)]) {
              const a = c + 1 - minY;
              dy = a > 0 ? 0 : (a > dy ? a : dy);
              hitY = true; break outer;
            }
          }
        }
      } else {
        const cmin = floor(maxY + E), cmax = floor(maxY + dy);
        outer2: for (let c = cmin; c <= cmax; c++) {
          for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
            if (S[world.getBlock(x, c, z)]) {
              const a = c - maxY;
              dy = a < 0 ? 0 : (a < dy ? a : dy);
              hitY = true; break outer2;
            }
          }
        }
      }
      minY += dy; maxY += dy;
    }
    const y0 = floor(minY + E), y1 = floor(maxY - E);

    // ---- X
    if (dx !== 0) {
      const z0 = floor(minZ + E), z1 = floor(maxZ - E);
      if (dx > 0) {
        const cmin = floor(maxX + E), cmax = floor(maxX + dx);
        outer3: for (let c = cmin; c <= cmax; c++) {
          for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
            if (S[world.getBlock(c, y, z)]) { const a = c - maxX; dx = a < 0 ? 0 : (a < dx ? a : dx); hitX = true; break outer3; }
          }
        }
      } else {
        const cmax = floor(minX - E), cmin = floor(minX + dx);
        outer4: for (let c = cmax; c >= cmin; c--) {
          for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
            if (S[world.getBlock(c, y, z)]) { const a = c + 1 - minX; dx = a > 0 ? 0 : (a > dx ? a : dx); hitX = true; break outer4; }
          }
        }
      }
      minX += dx; maxX += dx;
    }
    const x0b = floor(minX + E), x1b = floor(maxX - E);

    // ---- Z
    if (dz !== 0) {
      if (dz > 0) {
        const cmin = floor(maxZ + E), cmax = floor(maxZ + dz);
        outer5: for (let c = cmin; c <= cmax; c++) {
          for (let x = x0b; x <= x1b; x++) for (let y = y0; y <= y1; y++) {
            if (S[world.getBlock(x, y, c)]) { const a = c - maxZ; dz = a < 0 ? 0 : (a < dz ? a : dz); hitZ = true; break outer5; }
          }
        }
      } else {
        const cmax = floor(minZ - E), cmin = floor(minZ + dz);
        outer6: for (let c = cmax; c >= cmin; c--) {
          for (let x = x0b; x <= x1b; x++) for (let y = y0; y <= y1; y++) {
            if (S[world.getBlock(x, y, c)]) { const a = c + 1 - minZ; dz = a > 0 ? 0 : (a > dz ? a : dz); hitZ = true; break outer6; }
          }
        }
      }
    }
    out.dx = dx; out.dy = dy; out.dz = dz;
    out.hitX = hitX && dx !== rdx; out.hitY = hitY && dy !== rdy; out.hitZ = hitZ && dz !== rdz;
    return out;
  }
  MC.collideAABB = collideAABB;

  // ---- defaults ---------------------------------------------------------------------------------------------------------
  const DEFAULTS = {
    gravity: 32, terminal: 78, jumpHeight: 1.25, walk: 5.4, sprint: 7.2, sneak: 1.7, fly: 12, flySprintMul: 2,
    swimUp: 3.2, swimSink: 1.6, swimSpeed: 3.0, swimSprint: 4.0, swimHop: 9.5,
    groundAccel: 90, airAccel: 25, airDrag: 0.6, flyAccel: 40, flyVAccel: 60, waterRate: 8, waterHRate: 6,
    maxSub: 0.4, maxDt: 0.25, landMin: 0.5, eyeStand: 1.62, eyeSneak: 1.27, eyeRate: 12,
    width: 0.6, height: 1.8, sneakHeight: 1.5, sneakEdge: 0.6
  };

  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  const _tmpBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const _shift = { x: 0, y: 0, z: 0 };

  // Push an embedded box out along the shortest axis; returns true when a free spot was found. Writes into _shift.
  function escapeOffset(world, box) {
    const yo = MC.CFG.Y_OFF;
    let best = Infinity, bx = 0, by = 0, bz = 0;
    const b = _tmpBox;
    for (let dir = 0; dir < 6; dir++) {
      for (let k = 0; k < 5; k++) {
        let sx = 0, sy = 0, sz = 0;
        switch (dir) {
          case 0: sy = floor(box.minY - yo) + 1 + k + yo - box.minY; break;        // up (preferred on ties)
          case 1: sx = floor(box.minX) + 1 + k - box.minX; break;
          case 2: sx = ceilM(box.maxX) - 1 - k - box.maxX; break;
          case 3: sz = floor(box.minZ) + 1 + k - box.minZ; break;
          case 4: sz = ceilM(box.maxZ) - 1 - k - box.maxZ; break;
          default: sy = ceilM(box.maxY - yo) - 1 - k + yo - box.maxY; break;      // down
        }
        const d = abs(sx) + abs(sy) + abs(sz);
        if (d >= best) break;
        b.minX = box.minX + sx; b.maxX = box.maxX + sx; b.minY = box.minY + sy; b.maxY = box.maxY + sy; b.minZ = box.minZ + sz; b.maxZ = box.maxZ + sz;
        if (!aabbOverlapsSolid(world, b)) { best = d; bx = sx; by = sy; bz = sz; break; }
      }
    }
    _shift.x = bx; _shift.y = by; _shift.z = bz;
    return best < Infinity;
  }
  function ceilM(v) { return Math.ceil(v); }

  // ---- Body ---------------------------------------------------------------------------------------------------------------
  function Body(opts) {
    opts = opts || {};
    this.cfg = Object.assign({}, DEFAULTS, MC.CFG.phys || {}, opts.cfg || {});
    const c = this.cfg;
    this.pos = { x: num(opts.x, 0), y: num(opts.y, 0), z: num(opts.z, 0) };
    this.vel = { x: 0, y: 0, z: 0 };
    this.width = c.width; this.height = c.height;
    this.eyeHeight = c.eyeStand;
    this.onGround = false; this.inWater = false; this.headInWater = false;
    this.flying = false; this.canFly = opts.canFly !== false;
    this.sneaking = false; this.sprinting = false;
    this.collidedH = false; this.fallDistance = 0;
    this.onLand = null; this.onSplash = null;
    this._res = { dx: 0, dy: 0, dz: 0, hitX: false, hitY: false, hitZ: false };
    this._box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    this._jumpPending = false;
  }
  MC.Body = Body;
  Body.DEFAULTS = DEFAULTS;
  Body.aabbOverlapsSolid = aabbOverlapsSolid;
  Body.collideAABB = collideAABB;

  const P = Body.prototype;

  /** box of a body-like footprint (feet x,y,z, width w, height h) */
  Body.boxAt = function (x, y, z, w, h, out) {
    out = out || { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
    const hw = w * 0.5;
    out.minX = x - hw; out.maxX = x + hw; out.minY = y; out.maxY = y + h; out.minZ = z - hw; out.maxZ = z + hw;
    return out;
  };

  /** current bounding box (fresh object unless `out` given) */
  P.aabb = function (out) { return Body.boxAt(this.pos.x, this.pos.y, this.pos.z, this.width, this.height, out); };
  P.eyePos = function (out) { out = out || { x: 0, y: 0, z: 0 }; out.x = this.pos.x; out.y = this.pos.y + this.eyeHeight; out.z = this.pos.z; return out; };
  P.setFlying = function (on) { this.flying = !!on && this.canFly; if (this.flying) this.fallDistance = 0; return this.flying; };
  P.teleport = function (x, y, z) {
    this.pos.x = x; this.pos.y = y; this.pos.z = z;
    this.vel.x = this.vel.y = this.vel.z = 0;
    this.fallDistance = 0; this.onGround = false; this.collidedH = false; this._world = null;
  };

  function liquidAt(world, x, yw, z) {
    const L = MC.LIQUID, yo = MC.CFG.Y_OFF;
    const yb = yw - yo, c = floor(yb), bx = floor(x), bz = floor(z);
    if (!L[world.getBlock(bx, c, bz)]) return false;
    return (yb - c) < 0.875 || L[world.getBlock(bx, c + 1, bz)] === 1;
  }
  P._water = function (world) {
    const p = this.pos;
    this.inWater = liquidAt(world, p.x, p.y + 0.4, p.z);
    this.headInWater = this.inWater && liquidAt(world, p.x, p.y + this.eyeHeight, p.z);
    if (!this.inWater) this.headInWater = liquidAt(world, p.x, p.y + this.eyeHeight, p.z);
  };
  P._fire = function (name, a) {
    const f = this[name];
    if (typeof f === 'function') { try { f.call(this, a); } catch (e) { MC.reportError('Body.' + name, e); } }
  };

  P.step = function (world, input, dt) {
    input = input || {};
    if (!(dt > 0)) return this;
    if (dt > this.cfg.maxDt) dt = this.cfg.maxDt;
    const c = this.cfg, p = this.pos, v = this.vel;
    if (!isFinite(p.x + p.y + p.z)) { p.x = p.y = p.z = 0; v.x = v.y = v.z = 0; }
    const flying = this.flying && this.canFly;
    if (!flying) this.flying = false;

    // --- stance
    const wasSneak = this.sneaking;
    if (input.sneak && !flying) this.sneaking = true;
    else if (this.sneaking) {
      Body.boxAt(p.x, p.y, p.z, c.width, c.height, _tmpBox);
      this.sneaking = aabbOverlapsSolid(world, _tmpBox); // stay crouched under a low ceiling
    }
    this.sneaking = this.sneaking && !flying;
    this.height = this.sneaking ? c.sneakHeight : c.height;
    const eyeT = this.sneaking ? c.eyeSneak : c.eyeStand;
    this.eyeHeight += (eyeT - this.eyeHeight) * (1 - exp(-c.eyeRate * dt));
    if (wasSneak !== this.sneaking && abs(this.eyeHeight - eyeT) < 1e-9) this.eyeHeight = eyeT;
    const fwd = max(-1, min(1, num(input.fwd, 0))), str = max(-1, min(1, num(input.strafe, 0)));
    this.sprinting = !!input.sprint && fwd > 0 && !this.sneaking;

    // --- embedded escape
    this.aabb(this._box);
    if (aabbOverlapsSolid(world, this._box)) {
      if (escapeOffset(world, this._box)) {
        p.x += _shift.x; p.y += _shift.y; p.z += _shift.z;
        if (_shift.y) v.y = 0; if (_shift.x) v.x = 0; if (_shift.z) v.z = 0;
      }
    }

    // --- wish direction
    const yaw = num(input.yaw, 0), sn = sin(yaw), cs = cos(yaw);
    let wx = -sn * fwd + cs * str, wz = -cs * fwd - sn * str;
    const wl = sqrt(wx * wx + wz * wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const jump = !!input.jump, up = !!input.flyUp || (flying && jump), down = !!input.flyDown || (flying && !!input.sneak);

    // --- sub-step count
    let hs = abs(v.x) > abs(v.z) ? abs(v.x) : abs(v.z);
    const tgt = flying ? c.fly * c.flySprintMul : (this.sprinting ? c.sprint : c.walk);
    if (hs < tgt) hs = tgt;
    let vs = abs(v.y) + c.gravity * dt;
    if (flying) vs = max(vs, c.fly * c.flySprintMul);
    if (jump) vs += sqrt(2 * c.gravity * c.jumpHeight);
    const bound = hs > vs ? hs : vs;
    let n = Math.ceil(bound * dt / c.maxSub);
    if (n < 1) n = 1; else if (n > 60) n = 60;
    const h = dt / n;
    for (let i = 0; i < n; i++) this._sub(world, h, wx, wz, wl, jump, up, down);
    return this;
  };

  P._sub = function (world, h, wx, wz, wl, jump, up, down) {
    const c = this.cfg, p = this.pos, v = this.vel, flying = this.flying;
    const inW = this.inWater && !flying;
    const mag = wl > 1 ? 1 : wl;

    // ---- horizontal velocity
    let speed;
    if (flying) speed = c.fly * (this.sprinting ? c.flySprintMul : 1);
    else if (inW) speed = this.sneaking ? c.sneak * 0.6 : (this.sprinting ? c.swimSprint : c.swimSpeed);
    else speed = this.sneaking ? c.sneak : (this.sprinting ? c.sprint : c.walk);
    const tx = wx * speed, tz = wz * speed;
    if (inW) {
      const k = 1 - exp(-c.waterHRate * h);
      v.x += (tx - v.x) * k; v.z += (tz - v.z) * k;
    } else {
      let rate;
      if (flying) rate = c.flyAccel; else if (this.onGround) rate = c.groundAccel; else rate = mag > 0 ? c.airAccel : 0;
      if (rate > 0) {
        const m = rate * h;
        let ex = tx - v.x, ez = tz - v.z;
        const el = sqrt(ex * ex + ez * ez);
        if (el <= m) { v.x = tx; v.z = tz; } else { const f = m / el; v.x += ex * f; v.z += ez * f; }
      } else {
        const d = max(0, 1 - c.airDrag * h); v.x *= d; v.z *= d;
      }
    }

    // ---- vertical
    let dy;
    if (flying) {
      const ty = ((up ? 1 : 0) - (down ? 1 : 0)) * c.fly * (this.sprinting ? c.flySprintMul : 1);
      const m = c.flyVAccel * h, e = ty - v.y;
      v.y = abs(e) <= m ? ty : v.y + (e > 0 ? m : -m);
      dy = v.y * h;
    } else if (inW) {
      let ty = jump ? c.swimUp : (this.sneaking ? -c.swimSink * 2 : -c.swimSink);
      if (jump && this.collidedH && !this.headInWater) { if (v.y < c.swimHop) v.y = c.swimHop; ty = c.swimHop; }
      v.y += (ty - v.y) * (1 - exp(-c.waterRate * h));
      dy = v.y * h;
    } else {
      if (jump && this.onGround) v.y = sqrt(2 * c.gravity * c.jumpHeight);
      const g = c.gravity;
      let nv = v.y - g * h;
      if (nv < -c.terminal) nv = -c.terminal;
      dy = (v.y + nv) * 0.5 * h;
      v.y = nv;
    }
    let dx = v.x * h, dz = v.z * h;

    // ---- sneak edge protection
    if (this.sneaking && this.onGround && !flying) {
      const b = this.aabb(_tmpBox), d = c.sneakEdge;
      b.minY -= d; b.maxY -= d;
      const ox = b.minX, oz = b.minZ, mx = b.maxX, mz = b.maxZ;
      while (dx !== 0 && !edge(world, b, ox, mx, oz, mz, dx, 0)) dx = (dx > -0.05 && dx < 0.05) ? 0 : dx - (dx > 0 ? 0.05 : -0.05);
      while (dz !== 0 && !edge(world, b, ox, mx, oz, mz, 0, dz)) dz = (dz > -0.05 && dz < 0.05) ? 0 : dz - (dz > 0 ? 0.05 : -0.05);
      while (dx !== 0 && dz !== 0 && !edge(world, b, ox, mx, oz, mz, dx, dz)) {
        dx = (dx > -0.05 && dx < 0.05) ? 0 : dx - (dx > 0 ? 0.05 : -0.05);
        dz = (dz > -0.05 && dz < 0.05) ? 0 : dz - (dz > 0 ? 0.05 : -0.05);
      }
    }

    // ---- collide + integrate
    const r = collideAABB(world, this.aabb(this._box), dx, dy, dz, this._res);
    p.x += r.dx; p.y += r.dy; p.z += r.dz;
    if (r.hitX) v.x = 0;
    if (r.hitZ) v.z = 0;
    this.collidedH = r.hitX || r.hitZ;
    const wasGround = this.onGround;
    if (r.hitY) v.y = 0;
    this.onGround = r.hitY && dy < 0;

    // ---- fall tracking
    if (r.dy < 0 && !this.onGround) this.fallDistance -= r.dy;
    else if (this.onGround && !wasGround && r.dy < 0) this.fallDistance -= r.dy;

    // ---- water + events
    const was = this.inWater;
    this._water(world);
    if (flying) { this.fallDistance = 0; }
    else if (this.inWater) {
      if (!was) { const sp = -v.y > 0 ? -v.y : 0; this._fire('onSplash', sp); }
      this.fallDistance = 0;
    } else if (this.onGround) {
      if (!wasGround || this.fallDistance > 0) {
        const fd = this.fallDistance;
        this.fallDistance = 0;
        if (!wasGround && fd >= c.landMin) this._fire('onLand', fd);
      }
    }
  };
  function edge(world, b, ox, mx, oz, mz, dx, dz) {
    b.minX = ox + dx; b.maxX = mx + dx; b.minZ = oz + dz; b.maxZ = mz + dz;
    return aabbOverlapsSolid(world, b);
  }

  // ---- save / restore -----------------------------------------------------------------------------------------------------
  P.snapshot = function () {
    return {
      version: 1,
      pos: [this.pos.x, this.pos.y, this.pos.z], vel: [this.vel.x, this.vel.y, this.vel.z],
      onGround: this.onGround, inWater: this.inWater, headInWater: this.headInWater,
      flying: this.flying, canFly: this.canFly, sneaking: this.sneaking, sprinting: this.sprinting,
      fallDistance: this.fallDistance, eyeHeight: this.eyeHeight, collidedH: this.collidedH
    };
  };
  P.restore = function (s) {
    if (!s || typeof s !== 'object') return this;
    const a = s.pos, b = s.vel;
    if (Array.isArray(a) && a.length === 3 && a.every(isFinite)) { this.pos.x = a[0]; this.pos.y = a[1]; this.pos.z = a[2]; }
    this.vel.x = this.vel.y = this.vel.z = 0;
    if (Array.isArray(b) && b.length === 3 && b.every(isFinite)) { this.vel.x = b[0]; this.vel.y = b[1]; this.vel.z = b[2]; }
    this.onGround = !!s.onGround; this.inWater = !!s.inWater; this.headInWater = !!s.headInWater;
    this.canFly = s.canFly !== false; this.flying = !!s.flying && this.canFly;
    this.sneaking = !!s.sneaking; this.sprinting = !!s.sprinting; this.collidedH = !!s.collidedH;
    this.fallDistance = num(s.fallDistance, 0);
    this.eyeHeight = num(s.eyeHeight, this.sneaking ? this.cfg.eyeSneak : this.cfg.eyeStand);
    this.height = this.sneaking ? this.cfg.sneakHeight : this.cfg.height;
    return this;
  };
})();
