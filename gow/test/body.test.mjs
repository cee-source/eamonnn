// Tests for 40-mc-body.js (MC.Body, MC.collideAABB). Uses tiny fake worlds, plus the real MC.World for chunk borders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMC } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '10-mc-noise.js', '11-mc-worldgen.js', '30-mc-world.js', '40-mc-body.js'];
const MC = loadMC(FILES);
const B = MC.B, YO = MC.CFG.Y_OFF;
const GROUND = 0.4; // top of by=0
const DT = 0.05;

// Fake world: solid floor for by <= 0, plus an overrides map "x,y,z" -> id. Optional water level.
function fake(over = {}, floorTop = 0) {
  const m = new Map(Object.entries(over));
  return {
    set(x, y, z, id) { m.set(x + ',' + y + ',' + z, id); },
    getBlock(x, y, z) { const o = m.get(x + ',' + y + ',' + z); if (o !== undefined) return o; return y <= floorTop ? B.STONE : 0; }
  };
}
function box(w, x, y, z) { return MC.Body.boxAt(x, y, z, 0.6, 1.8, undefined); }
function body(x = 0.5, y = GROUND, z = 0.5, o) { const b = new MC.Body(Object.assign({ x, y, z }, o)); return b; }
function run(b, w, input, secs, dt = DT) { const n = Math.round(secs / dt); for (let i = 0; i < n; i++) b.step(w, input, dt); }
function settle(b, w) { run(b, w, {}, 0.5); }
const near = (a, e, tol, msg) => assert.ok(Math.abs(a - e) <= tol, `${msg || ''} got ${a}, expected ${e} +- ${tol}`);

test('standing on ground is stable and onGround', () => {
  const w = fake(); const b = body(); run(b, w, {}, 2);
  assert.equal(b.onGround, true); near(b.pos.y, GROUND, 1e-6); assert.equal(b.vel.y, 0);
});

test('jump apex 1.25 and time of flight', () => {
  const w = fake(); const b = body(); settle(b, w);
  let apex = 0, t = 0, left = false, landT = 0;
  for (let i = 0; i < 100; i++) {
    b.step(w, { jump: i === 0 }, 0.01); t += 0.01;
    apex = Math.max(apex, b.pos.y - GROUND);
    if (!b.onGround) left = true;
    if (left && b.onGround && !landT) { landT = t; break; }
  }
  near(apex, 1.25, 0.05, 'apex');
  const expected = 2 * Math.sqrt(2 * 1.25 / 32); // 0.5 * ... = 2*v0/g
  near(landT, expected, 0.05, 'flight time');
  near(b.pos.y, GROUND, 1e-6);
});

test('jump at dt=0.05 also reaches ~1.25', () => {
  const w = fake(); const b = body(); settle(b, w); let apex = 0;
  b.step(w, { jump: true }, DT); apex = b.pos.y - GROUND;
  for (let i = 0; i < 30; i++) { b.step(w, {}, DT); apex = Math.max(apex, b.pos.y - GROUND); }
  near(apex, 1.25, 0.05);
});

test('3 block fall: fallDistance reported to onLand', () => {
  const w = fake(); const b = body(0.5, GROUND + 3, 0.5); let got = -1, calls = 0;
  b.onLand = (d) => { got = d; calls++; };
  run(b, w, {}, 2);
  assert.equal(calls, 1); near(got, 3, 1e-6); assert.equal(b.onGround, true); assert.equal(b.fallDistance, 0);
});

test('walking speed over one second on flat ground (forward = -Z at yaw 0)', () => {
  const w = fake(); const b = body(0.5, GROUND, 0.5); settle(b, w);
  run(b, w, { fwd: 1 }, 1);
  near(b.pos.z, 0.5 - 5.4, 0.45, 'z'); near(b.pos.x, 0.5, 1e-9, 'x'); assert.ok(b.pos.z < -4.5);
  near(Math.hypot(b.vel.x, b.vel.z), 5.4, 1e-6, 'speed');
});

test('yaw: positive yaw turns left (forward -> -X), strafe +1 is right', () => {
  const w = fake(); let b = body(); settle(b, w);
  run(b, w, { fwd: 1, yaw: Math.PI / 2 }, 0.5);
  assert.ok(b.vel.x < -5 && Math.abs(b.vel.z) < 1e-6, JSON.stringify(b.vel));
  b = body(); settle(b, w); run(b, w, { strafe: 1, yaw: 0 }, 0.5);
  assert.ok(b.vel.x > 5 && Math.abs(b.vel.z) < 1e-6);
});

test('diagonal movement is normalised', () => {
  const w = fake(); const b = body(); settle(b, w);
  run(b, w, { fwd: 1, strafe: 1 }, 0.5);
  near(Math.hypot(b.vel.x, b.vel.z), 5.4, 1e-6);
});

test('sprint only while moving forward; sneak speed', () => {
  const w = fake(); let b = body(); settle(b, w);
  run(b, w, { fwd: 1, sprint: true }, 0.5); near(Math.hypot(b.vel.x, b.vel.z), 7.2, 1e-6); assert.equal(b.sprinting, true);
  b = body(); settle(b, w); run(b, w, { fwd: -1, sprint: true }, 0.5);
  near(Math.hypot(b.vel.x, b.vel.z), 5.4, 1e-6); assert.equal(b.sprinting, false);
  b = body(); settle(b, w); run(b, w, { strafe: 1, sprint: true }, 0.5); assert.equal(b.sprinting, false);
  b = body(); settle(b, w); run(b, w, { fwd: 1, sneak: true, sprint: true }, 0.5);
  near(Math.hypot(b.vel.x, b.vel.z), 1.7, 1e-6); assert.equal(b.sprinting, false); assert.equal(b.sneaking, true);
});

test('sneak does not walk off an edge, normal walk does', () => {
  // floor only for x<=3 ; edge at x=4
  const mk = () => { const w = { getBlock: (x, y, z) => (y <= 0 && x <= 3 ? B.STONE : 0) }; return w; };
  const w = mk(); let b = body(2.5, GROUND, 0.5); settle(b, w);
  run(b, w, { fwd: 1, yaw: -Math.PI / 2, sneak: true }, 3); // yaw -90 -> forward +X
  assert.equal(b.onGround, true); assert.ok(b.pos.x > 3.5 && b.pos.x < 4.31, 'x=' + b.pos.x); near(b.pos.y, GROUND, 1e-6);
  b = body(2.5, GROUND, 0.5); settle(b, w); run(b, w, { fwd: 1, yaw: -Math.PI / 2 }, 1.5);
  assert.ok(b.pos.y < GROUND - 1, 'fell');
  // sneak also protects along z and diagonally
  const w2 = { getBlock: (x, y, z) => (y <= 0 && z <= 3 && x <= 3 ? B.STONE : 0) };
  b = body(2.5, GROUND, 2.5); settle(b, w2); run(b, w2, { fwd: -1, strafe: 1, sneak: true }, 3);
  assert.equal(b.onGround, true); near(b.pos.y, GROUND, 1e-6);
  // stands up again when sneak released: eye height eases
  run(b, w2, {}, 1); near(b.eyeHeight, 1.62, 1e-3); assert.equal(b.height, 1.8);
});

test('eye height animates smoothly when sneaking', () => {
  const w = fake(); const b = body(); settle(b, w);
  b.step(w, { sneak: true }, DT);
  assert.ok(b.eyeHeight < 1.62 && b.eyeHeight > 1.27, String(b.eyeHeight));
  run(b, w, { sneak: true }, 1); near(b.eyeHeight, 1.27, 1e-3); assert.equal(b.height, 1.5);
  near(b.eyePos().y, b.pos.y + b.eyeHeight, 1e-12);
});

test('cannot stand up under a 2-high ceiling gap of 1.6', () => {
  // ceiling block at by=2 -> bottom at 2-0.6=1.4 ; sneak box 1.5 high would hit? floor 0.4 +1.5 = 1.9 > 1.4 so use by=3 (bottom 2.4): fits 1.5 (1.9) not 1.8 (2.2)? 2.2<2.4 fits. use by=2 with floor raised
  const w = fake({}, 0); w.set(0, 2, 0, B.STONE); // bottom y=1.4: gap = 1.0 -> body (even sneaking) embedded; skip
  const w2 = fake(); w2.set(0, 3, 0, B.STONE); // gap 0.4+..: bottom 2.4, gap from 0.4 = 2.0 -> fits standing
  const b = body(0.5, GROUND, 0.5); settle(b, w2); assert.equal(b.sneaking, false);
  // gap of 1.65: floor top 0.4, ceiling bottom at 2.05: by such that by-0.6=2.05 impossible; use raised floor instead
  const w3 = fake(); w3.set(0, 0, 0, B.STONE); w3.set(0, 1, 0, B.STONE); // block top at 1.4
  w3.set(0, 3, 0, B.STONE);   // ceiling bottom 2.4 -> gap 1.0 above raised top... stand on raised: 1.4+1.8=3.2>2.4
  const c = body(0.5, 1.4, 0.5); c.sneaking = true; c.step(w3, { sneak: false }, DT);
  assert.equal(c.sneaking, true, 'stays crouched');
});

test('walls: slide along, no penetration', () => {
  const w = fake(); for (let y = 1; y <= 4; y++) for (let z = -20; z <= 20; z++) w.set(3, y, z, B.STONE); // wall at x in [3,4)
  const b = body(1.5, GROUND, 0.5); settle(b, w);
  run(b, w, { fwd: 1, strafe: 1, yaw: 0 }, 1.5); // forward -Z, right +X : slide along the wall in -Z
  near(b.pos.x, 3 - 0.3, 1e-6, 'x flush'); assert.ok(b.pos.z < -4, 'slid along z: ' + b.pos.z);
});

test('corner: no tunnelling through a corner when moving diagonally', () => {
  const w = fake(); for (let y = 1; y <= 4; y++) { w.set(3, y, 0, B.STONE); }
  const b = body(2.0, GROUND, 2.0); settle(b, w);
  // move toward +X,-Z (yaw -45 -> forward = (+x,-z) diagonal)
  run(b, w, { fwd: 1, yaw: -Math.PI / 4, sprint: true }, 1.5);
  assert.ok(!MC.Body.aabbOverlapsSolid(w, b.aabb()), 'never embedded');
});

test('ceiling bump zeroes upward velocity', () => {
  const w = fake(); w.set(0, 2, 0, B.STONE); // bottom at 1.4 ; head top = 0.4+1.8 = 2.2 : embedded! use by=3 (bottom 2.4)
  const w2 = fake(); w2.set(0, 3, 0, B.STONE);
  const b = body(0.5, GROUND, 0.5); settle(b, w2);
  let maxY = 0, bumped = false;
  b.step(w2, { jump: true }, DT); maxY = b.pos.y + 1.8;
  for (let i = 0; i < 20; i++) { b.step(w2, {}, DT); maxY = Math.max(maxY, b.pos.y + 1.8); if (b.pos.y + 1.8 > 2.4 + 1e-9) bumped = false; }
  assert.ok(maxY <= 2.4 + 1e-6, 'head max ' + maxY);
  near(maxY, 2.4, 0.02, 'touched the ceiling');
  // velocity never positive once the head touched
  const c = body(0.5, GROUND, 0.5); settle(c, w2); c.step(w2, { jump: true }, DT); assert.ok(c.vel.y <= 0, 'vy ' + c.vel.y);
  for (let i = 0; i < 6; i++) { c.step(w2, {}, DT); assert.ok(c.vel.y <= 0); }
});

test('1 block step needs a jump, 2 block wall blocks even a jump', () => {
  const w = fake(); for (let x = 3; x <= 30; x++) for (let z = -20; z <= 20; z++) w.set(x, 1, z, B.STONE); // 1-high step from x=3
  let b = body(1.5, GROUND, 0.5); settle(b, w);
  run(b, w, { fwd: 1, yaw: -Math.PI / 2 }, 1); // forward +X
  near(b.pos.x, 3 - 0.3, 1e-6); near(b.pos.y, GROUND, 1e-6);
  run(b, w, { fwd: 1, yaw: -Math.PI / 2, jump: true }, 0.2);
  run(b, w, { fwd: 1, yaw: -Math.PI / 2 }, 1);
  assert.ok(b.pos.x > 3.3 && Math.abs(b.pos.y - (GROUND + 1)) < 1e-6, `x=${b.pos.x} y=${b.pos.y}`);
  const w2 = fake(); for (let z = -20; z <= 20; z++) { w2.set(3, 1, z, B.STONE); w2.set(3, 2, z, B.STONE); }
  b = body(1.5, GROUND, 0.5); settle(b, w2);
  run(b, w2, { fwd: 1, yaw: -Math.PI / 2, jump: true }, 2);
  near(b.pos.x, 3 - 0.3, 1e-6); assert.ok(b.pos.x < 2.71);
});

test('swimming: rise and sink rates, flags, surface', () => {
  // water column at by 1..3 over a floor at by 0 (water surface y = 3+1-0.6-0.125 = 3.275)
  const w = fake(); for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) for (let y = 1; y <= 3; y++) w.set(x, y, z, B.WATER);
  const b = body(0.5, GROUND, 0.5); settle(b, w);
  assert.equal(b.inWater, true); assert.equal(b.headInWater, true);
  // sink with nothing pressed: ~ -1.6 after settle
  b.pos.y = 1.4; b.vel.y = 0; run(b, w, {}, 0.5);
  near(b.vel.y, -1.6, 0.2, 'sink'); 
  // rise
  run(b, w, { jump: true }, 0.5); near(b.vel.y, 3.2, 0.15, 'rise');
  const y0 = b.pos.y; run(b, w, { jump: true }, 0.3);
  near((b.pos.y - y0) / 0.3, 3.2, 0.3, 'rise rate');
  // keep holding jump: bobs at the surface, never flies far
  run(b, w, { jump: true }, 4);
  assert.ok(b.pos.y > 2.0 && b.pos.y < 3.3 + 1.5, 'bobbing near surface y=' + b.pos.y);
  assert.equal(b.headInWater, false);
});

test('water entry resets fall distance, fires onSplash, no onLand', () => {
  const w = fake(); for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) for (let y = 1; y <= 3; y++) w.set(x, y, z, B.WATER);
  const b = body(0.5, 15, 0.5); let splash = 0, speed = 0, land = 0;
  b.onSplash = (s) => { splash++; speed = s; }; b.onLand = () => land++;
  run(b, w, {}, 3);
  assert.equal(splash, 1); assert.ok(speed > 10, 'speed ' + speed); assert.equal(land, 0); assert.equal(b.fallDistance, 0);
  assert.equal(b.inWater, true); assert.ok(b.vel.y > -2.5);
});

test('exiting water onto a 1-block bank by hopping against the wall', () => {
  // pool x<=2 water by1..3 ; bank at x>=3 solid up to by=4 (top 4.4) -> 1.125 above water surface 3.275
  const w = fake(); for (let x = -5; x <= 2; x++) for (let z = -5; z <= 5; z++) for (let y = 1; y <= 3; y++) w.set(x, y, z, B.WATER);
  for (let x = 3; x <= 8; x++) for (let z = -5; z <= 5; z++) for (let y = 1; y <= 4; y++) w.set(x, y, z, B.STONE);
  const b = body(1.5, 1.4, 0.5); settle(b, w);
  for (let i = 0; i < 100 && !(b.onGround && !b.inWater); i++) b.step(w, { fwd: 1, yaw: -Math.PI / 2, jump: true }, DT);
  assert.ok(b.pos.x > 2.75 && b.onGround && Math.abs(b.pos.y - 4.4) < 1e-6, `x=${b.pos.x} y=${b.pos.y} g=${b.onGround}`);
  assert.equal(b.inWater, false);
});

test('flight: hover, vertical and horizontal speeds, sprint doubles, gravity off', () => {
  const w = fake(); const b = body(0.5, 10, 0.5); b.setFlying(true);
  assert.equal(b.flying, true);
  run(b, w, {}, 1); near(b.pos.y, 10, 1e-9);
  run(b, w, { flyUp: true }, 1); near(b.vel.y, 12, 1e-9); near(b.pos.y, 20.8, 0.1);
  run(b, w, {}, 0.5); near(b.vel.y, 0, 1e-9);
  const y = b.pos.y; run(b, w, { flyDown: true }, 1); near(y - b.pos.y, 10.8, 0.1);
  run(b, w, { fwd: 1 }, 1); near(Math.hypot(b.vel.x, b.vel.z), 12, 1e-9);
  run(b, w, { fwd: 1, sprint: true }, 1); near(Math.hypot(b.vel.x, b.vel.z), 24, 1e-9);
  b.canFly = false; b.step(w, {}, DT); assert.equal(b.flying, false);
  assert.equal(b.setFlying(true), false);
});

test('flight collides, landing keeps flying; no fall damage after flight', () => {
  const w = fake(); const b = body(0.5, 10, 0.5); b.setFlying(true); let land = 0; b.onLand = () => land++;
  run(b, w, { flyDown: true }, 3); near(b.pos.y, GROUND, 1e-6); assert.equal(b.flying, true); assert.equal(land, 0);
  b.setFlying(false); run(b, w, {}, 0.5); assert.equal(land, 0);
});

test('no tunnelling through a 1-block floor at terminal speed, dt=0.05 (and bigger dt)', () => {
  const w = { getBlock: (x, y, z) => (y === 0 ? B.STONE : 0) }; // single layer floor, void below... world below is air
  for (const dt of [0.05, 0.1, 0.25]) {
    const b = body(0.5, 200, 0.5); let min = 1e9;
    for (let i = 0; i < 400; i++) { b.step(w, {}, dt); min = Math.min(min, b.pos.y); }
    assert.ok(min >= GROUND - 1e-6, `dt ${dt} fell through: ${min}`); assert.equal(b.onGround, true);
  }
  const b = body(0.5, 200, 0.5); let vmin = 0;
  for (let i = 0; i < 400; i++) { b.step(w, {}, DT); vmin = Math.min(vmin, b.vel.y); }
  // terminal reached before landing in at least one run
  const c = body(0.5, 500, 0.5); let t = 0; for (let i = 0; i < 100 && !c.onGround; i++) { c.step(w, {}, DT); t = Math.min(t, c.vel.y); }
  near(t, -78, 1e-9, 'terminal velocity');
});

test('embedded: pushed out along shortest axis', () => {
  const w = fake(); w.set(0, 1, 0, B.STONE); // block x[0,1) y[0.4,1.4)
  // body mostly inside block, close to its +X face
  let b = body(0.95, 0.5, 0.5); b.step(w, {}, DT);
  assert.ok(!MC.Body.aabbOverlapsSolid(w, b.aabb()));
  assert.ok(b.pos.x >= 1.29 && b.pos.x <= 1.31, 'pushed +X ' + b.pos.x); near(b.pos.y, 0.5, 0.05);
  // near the top: pushed up
  b = body(0.5, 1.3, 0.5); b.step(w, {}, DT); assert.ok(!MC.Body.aabbOverlapsSolid(w, b.aabb())); near(b.pos.y, 1.4, 0.05);
  // inside a 3x3x3 solid cube: finds a way out or stays put without exceptions
  const c = fake(); for (let x = -1; x <= 1; x++) for (let y = 1; y <= 5; y++) for (let z = -1; z <= 1; z++) c.set(x, y, z, B.STONE);
  b = body(0.5, 2.0, 0.5); b.step(c, {}, DT); assert.ok(!MC.Body.aabbOverlapsSolid(c, b.aabb()), 'escaped deep block');
  // fully enclosed in a huge cube: stays, no exception
  const d = { getBlock: () => B.STONE }; b = body(0.5, 0.5, 0.5); b.step(d, { fwd: 1 }, DT); assert.ok(isFinite(b.pos.x + b.pos.y + b.pos.z));
});

test('determinism', () => {
  const w = fake(); for (let z = -30; z < 0; z += 3) w.set(0, 1, z, B.STONE);
  const seq = (i) => ({ fwd: (i % 7) < 5 ? 1 : 0, strafe: (i % 11) < 3 ? 1 : 0, jump: i % 13 === 0, sprint: i % 5 === 0, sneak: i % 17 === 0, yaw: i * 0.01 });
  const a = body(), c = body();
  for (let i = 0; i < 500; i++) { a.step(w, seq(i), DT); c.step(w, seq(i), DT); }
  assert.deepEqual(a.snapshot(), c.snapshot());
});

test('snapshot / restore round trip', () => {
  const w = fake(); const a = body(); run(a, w, { fwd: 1, jump: true, sprint: true }, 0.4);
  const s = JSON.parse(JSON.stringify(a.snapshot()));
  const b = new MC.Body(); b.restore(s);
  assert.deepEqual(b.snapshot(), a.snapshot());
  for (let i = 0; i < 20; i++) { a.step(w, { fwd: 1 }, DT); b.step(w, { fwd: 1 }, DT); }
  assert.deepEqual(a.snapshot(), b.snapshot());
  b.restore({ pos: [NaN, 1, 2] }); assert.ok(isFinite(b.pos.x)); // garbage ignored
});

test('teleport clears motion', () => {
  const w = fake(); const b = body(0.5, 20, 0.5); run(b, w, {}, 0.3);
  b.teleport(5, 5, 5); assert.deepEqual([b.pos.x, b.pos.y, b.pos.z, b.vel.y, b.fallDistance], [5, 5, 5, 0, 0]);
});

test('collideAABB values', () => {
  const w = fake(); w.set(-4, 1, -4, B.STONE); // cell x[-4,-3) z[-4,-3) y[0.4,1.4)
  const bx = MC.Body.boxAt(-2.5, GROUND, -3.5, 0.6, 1.8); // minX=-2.8
  let r = MC.collideAABB(w, bx, -10, 0, 0);
  near(r.dx, -3 - (-2.8), 1e-9); assert.equal(r.hitX, true); assert.equal(r.hitY, false);
  r = MC.collideAABB(w, bx, 0, -5, 0); near(r.dy, 0, 1e-12); assert.equal(r.hitY, true);
  r = MC.collideAABB(w, MC.Body.boxAt(-3.5, GROUND, 0.5, 0.6, 1.8), 0, 0, -10); near(r.dz, -3 - 0.2 + 0, 1e-9); // minZ=0.2, block z[-4,-3) -> stops at -3
  const by = MC.Body.boxAt(5.5, 6, 5.5, 0.6, 1.8);
  r = MC.collideAABB(w, by, 0, -100, 0); near(r.dy, GROUND - 6, 1e-9); assert.equal(r.hitY, true);
  r = MC.collideAABB(w, by, 3, 3, 3); assert.deepEqual([r.dx, r.dy, r.dz, r.hitX, r.hitY, r.hitZ], [3, 3, 3, false, false, false]);
  assert.equal(MC.Body.aabbOverlapsSolid(w, MC.Body.boxAt(5.5, GROUND, 5.5, 0.6, 1.8)), false, 'touching floor is not overlap');
  assert.equal(MC.Body.aabbOverlapsSolid(w, MC.Body.boxAt(5.5, GROUND - 0.01, 5.5, 0.6, 1.8)), true);
});

test('negative coordinates: walk and stand at x,z < 0', () => {
  const w = fake(); const b = body(-0.5, GROUND, -0.5); settle(b, w); near(b.pos.y, GROUND, 1e-9);
  run(b, w, { fwd: 1, strafe: -1, sprint: true }, 2); assert.ok(b.pos.x < -5 && b.pos.z < -5); assert.equal(b.onGround, true); near(b.pos.y, GROUND, 1e-9);
  const bb = body(-0.31, GROUND, -0.31); settle(bb, w); near(bb.pos.y, GROUND, 1e-9);
});

test('real World: chunk borders and negative coordinates', () => {
  const world = new MC.World({ seed: 7, genConfig: { arenas: [{ x0: -40, x1: 40, z0: -40, z1: 40 }], blend: 24 } });
  for (const [sx, sz, yaw] of [[-3.5, 8.5, -Math.PI / 2], [8.5, -3.5, 0], [15.5, 15.5, Math.PI]]) {
    const gy = world.groundWorldY(sx, sz);
    const b = new MC.Body({ x: sx, y: gy + 2, z: sz });
    run(b, world, {}, 1);
    near(b.pos.y, gy, 1e-6); assert.equal(b.onGround, true);
    run(b, world, { fwd: 1, yaw, sprint: true }, 3);
    assert.equal(b.onGround, true); near(b.pos.y, world.groundWorldY(b.pos.x, b.pos.z), 1e-6);
    assert.ok(Math.hypot(b.pos.x - sx, b.pos.z - sz) > 15, 'crossed chunk borders');
    assert.ok(!MC.Body.aabbOverlapsSolid(world, b.aabb()));
  }
});

test('performance: 1000 steps < 5 ms (warm)', () => {
  const w = { getBlock: (x, y, z) => (y <= 0 ? B.STONE : (x === 0 && y === 1 && (z & 3) === 0) ? B.STONE : 0) };
  const mk = () => body(0.5, GROUND, 0.5);
  const go = (b) => { for (let i = 0; i < 1000; i++) b.step(w, { fwd: 1, strafe: (i >> 5) & 1, sprint: true, jump: (i % 20) === 0, yaw: i * 0.003 }, DT); };
  go(mk()); go(mk());
  let best = Infinity;
  for (let k = 0; k < 5; k++) { const b = mk(); const t0 = process.hrtime.bigint(); go(b); best = Math.min(best, Number(process.hrtime.bigint() - t0) / 1e6); }
  assert.ok(best < 5, 'best of 5: ' + best.toFixed(2) + ' ms');
});

test('callbacks that throw are reported, not propagated', () => {
  const w = fake(); const b = body(0.5, 5, 0.5); b.onLand = () => { throw new Error('boom'); };
  MC.clearErrors(); run(b, w, {}, 2); assert.ok(MC.errors.length >= 1); assert.equal(b.onGround, true);
});
