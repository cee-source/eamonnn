// Tests for 50-mc-player.js (MC.player): first-person controller through the REAL MC.Body on REAL generated terrain, plus the hand model on the spy THREE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, runPlayer, fakeWorld } from './fixtures/player-rig.mjs';

const GROUND = 0.4;
const SX = 21.5, SZ = 29.5;
const near = (a, e, tol, msg) => assert.ok(Math.abs(a - e) <= tol, `${msg || ''} got ${a}, expected ${e} +- ${tol}`);

function fresh(opts) {
  const r = makeRig(opts);
  r.MC.player.teleport(SX, GROUND, SZ);
  runPlayer(r.MC, r.keys, 0.3); // settle
  return r;
}
const clearKeys = (keys) => { for (const k of Object.keys(keys)) keys[k] = false; };

test('init: body exists, standing on the arena floor, camera at the eye', () => {
  const r = fresh();
  const { MC } = r;
  assert.ok(MC.player.body instanceof MC.Body);
  assert.equal(MC.player.onGround, true);
  near(MC.player.pos.y, GROUND, 1e-6);
  near(r.camera.position.y, GROUND + 1.62, 1e-6, 'eye height');
  assert.equal(MC.player.mode, 'survival');
  assert.equal(MC.player.air, 15);
  const e = MC.player.eye();
  near(e.y, GROUND + 1.62, 1e-6);
});

test('walking: forward is -Z at yaw 0, speed ~5.4 u/s, strafe D is +X, S is backwards', () => {
  const r = fresh();
  const { MC, keys } = r;
  const z0 = MC.player.pos.z;
  keys.KeyW = true; runPlayer(MC, keys, 1);
  const dz = z0 - MC.player.pos.z;
  assert.ok(dz > 4.9 && dz < 5.5, `walked ${dz} in 1 s`);
  near(MC.player.pos.x, SX, 1e-6);
  clearKeys(keys); runPlayer(MC, keys, 0.3);
  const x0 = MC.player.pos.x;
  keys.KeyD = true; runPlayer(MC, keys, 0.5);
  assert.ok(MC.player.pos.x - x0 > 2, 'D moves +X');
  clearKeys(keys); runPlayer(MC, keys, 0.3);
  const z1 = MC.player.pos.z;
  keys.KeyS = true; runPlayer(MC, keys, 0.5);
  assert.ok(MC.player.pos.z - z1 > 2, 'S moves +Z');
});

test('yaw is read from env.getYaw (positive turns left: forward becomes -X at +90deg)', () => {
  const r = fresh();
  const { MC, keys } = r;
  r.yaw.v = Math.PI / 2;
  const x0 = MC.player.pos.x;
  keys.KeyW = true; runPlayer(MC, keys, 0.6);
  assert.ok(x0 - MC.player.pos.x > 2.5, 'moved -X');
  near(MC.player.pos.z, SZ, 0.05);
});

test('jump: apex ~1.25 above the floor, lands again; holding Space repeats the jump', () => {
  const r = fresh();
  const { MC, keys } = r;
  keys.Space = true;
  let apex = 0, jumps = 0, wasGround = true;
  for (let i = 0; i < 60; i++) {
    MC.player.tick(0.02, { keys });
    apex = Math.max(apex, MC.player.pos.y - GROUND);
    if (wasGround && !MC.player.onGround) jumps++;
    wasGround = MC.player.onGround;
  }
  near(apex, 1.25, 0.08, 'apex');
  assert.ok(jumps >= 2, 'held Space jumps repeatedly, got ' + jumps);
  clearKeys(keys); runPlayer(MC, keys, 1);
  assert.equal(MC.player.onGround, true);
});

test('uiOpen / dead: movement keys are ignored but gravity still applies', () => {
  const r = fresh();
  const { MC, keys } = r;
  keys.KeyW = true; keys.Space = true;
  const z0 = MC.player.pos.z;
  runPlayer(MC, keys, 0.5, 0.05, { uiOpen: true });
  near(MC.player.pos.z, z0, 1e-6, 'no movement with UI open');
  near(MC.player.pos.y, GROUND, 1e-6, 'no jump with UI open');
  MC.player.teleport(SX, GROUND + 6, SZ);
  runPlayer(MC, keys, 0.3, 0.05, { dead: true });
  assert.ok(MC.player.pos.y < GROUND + 6 - 0.5, 'still falls while dead');
  near(MC.player.pos.z, SZ, 1e-6);
  runPlayer(MC, keys, 1.5, 0.05, { dead: true });
  assert.equal(MC.player.onGround, true);
  assert.equal(r.damage.length, 0, 'no fall damage while dead');
});

test('sprint with Ctrl: faster, only while moving forward; FOV kick eases to +8 and back, projection updated sparingly', () => {
  const r = fresh();
  const { MC, keys, camera } = r;
  let proj = 0;
  const orig = camera.updateProjectionMatrix.bind(camera);
  camera.updateProjectionMatrix = () => { proj++; orig(); };
  keys.KeyW = true; keys.ControlLeft = true;
  const z0 = MC.player.pos.z;
  runPlayer(MC, keys, 1);
  const dz = z0 - MC.player.pos.z;
  assert.ok(dz > 6.6 && dz < 7.4, 'sprint distance ' + dz);
  assert.equal(MC.player.sprinting, true);
  near(camera.fov, 78, 0.3, 'fov after 1 s of sprint');
  assert.ok(proj > 0 && proj < 40, 'updateProjectionMatrix called ' + proj + ' times');
  // release forward: sprint stops, fov eases back
  keys.KeyW = false; keys.ControlLeft = false;
  runPlayer(MC, keys, 1.5);
  assert.equal(MC.player.sprinting, false);
  near(camera.fov, 70, 0.06);
  // ctrl without forward does not sprint
  keys.ControlLeft = true; runPlayer(MC, keys, 0.2);
  assert.equal(MC.player.sprinting, false);
  const n = proj; runPlayer(MC, keys, 0.5);
  assert.equal(proj, n, 'no projection updates while fov is constant');
});

test('double-tap W within 300 ms sprints until W is released; a slow second tap does not', () => {
  const r = fresh();
  const { MC, keys } = r;
  const tickN = (n) => { for (let i = 0; i < n; i++) MC.player.tick(0.05, { keys }); };
  keys.KeyW = true; tickN(2); keys.KeyW = false; tickN(2); keys.KeyW = true; tickN(2); // 0.2 s between presses
  assert.equal(MC.player.sprinting, true, 'double tap');
  tickN(10);
  assert.equal(MC.player.sprinting, true, 'stays latched while held');
  keys.KeyW = false; tickN(1);
  assert.equal(MC.player.sprinting, false, 'released');
  clearKeys(keys); tickN(10);
  // slow taps
  keys.KeyW = true; tickN(2); keys.KeyW = false; tickN(8); keys.KeyW = true; tickN(4); // 0.4 s gap
  assert.equal(MC.player.sprinting, false, 'slow double tap');
  // sneaking cancels the sprint
  keys.KeyW = false; tickN(10); keys.KeyW = true; tickN(1); keys.KeyW = false; tickN(1); keys.KeyW = true; tickN(2);
  assert.equal(MC.player.sprinting, true);
  keys.ShiftLeft = true; tickN(2);
  assert.equal(MC.player.sprinting, false);
  assert.equal(MC.player.sneaking, true);
});

test('sprinting into a wall drops the double-tap latch', () => {
  const r = fresh();
  const { MC, keys, world } = r;
  for (let y = 1; y <= 3; y++) world.setBlock(21, y, 26, MC.B.STONE);
  MC.player.teleport(SX, GROUND, SZ - 1.0); // right in front of the wall (z=26 occupies [26,27))
  const tickN = (n) => { for (let i = 0; i < n; i++) MC.player.tick(0.05, { keys }); };
  keys.KeyW = true; tickN(1); keys.KeyW = false; tickN(1); keys.KeyW = true; tickN(8);
  assert.equal(MC.player.sprinting, false, 'latch cleared by the wall');
});

test('sneak: lowers the eye to 1.27, slows walking to ~1.7 and never walks off an edge', () => {
  const r = fresh();
  const { MC, keys } = r;
  keys.ShiftLeft = true; runPlayer(MC, keys, 0.6);
  near(r.camera.position.y - MC.player.pos.y, 1.27, 0.01);
  keys.KeyW = true;
  const z0 = MC.player.pos.z; runPlayer(MC, keys, 1);
  near(z0 - MC.player.pos.z, 1.7, 0.15, 'sneak speed');
  // pit edge: remove a 3x3 hole in front of the player
  clearKeys(keys); runPlayer(MC, keys, 0.3);
  const pz = Math.floor(MC.player.pos.z), px = Math.floor(MC.player.pos.x);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -6; dz <= -1; dz++) for (let y = -3; y <= 0; y++) r.world.setBlock(px + dx, y, pz + dz, 0);
  keys.ShiftLeft = true; keys.KeyW = true; runPlayer(MC, keys, 2);
  assert.equal(MC.player.onGround, true, 'did not fall');
  assert.ok(MC.player.pos.z > pz - 0.5 && MC.player.pos.z <= pz + 1, 'stopped at the edge, z=' + MC.player.pos.z);
});

test('creative flight: double-tap Space toggles, Space up / Shift down, fly speed from CFG.phys, survival cannot fly', () => {
  const r = fresh();
  const { MC, keys } = r;
  const tapSpace = () => { keys.Space = true; MC.player.tick(0.05, { keys }); keys.Space = false; MC.player.tick(0.05, { keys }); };
  // survival: double-tap does nothing
  tapSpace(); tapSpace();
  assert.equal(MC.player.flying, false);
  runPlayer(MC, keys, 1);
  MC.player.setMode('creative');
  assert.equal(MC.inv.creative, true, 'inventory follows the mode');
  tapSpace(); tapSpace();
  assert.equal(MC.player.flying, true, 'double tap -> flying');
  keys.Space = true; runPlayer(MC, keys, 0.5);
  assert.ok(MC.player.pos.y > GROUND + 3, 'ascends at ~12 u/s, y=' + MC.player.pos.y);
  keys.Space = false; runPlayer(MC, keys, 0.5);
  const y0 = MC.player.pos.y;
  runPlayer(MC, keys, 1);
  near(MC.player.pos.y, y0, 0.05, 'hovers without gravity');
  keys.ShiftLeft = true; runPlayer(MC, keys, 0.3);
  assert.ok(MC.player.pos.y < y0 - 2, 'Shift descends');
  assert.equal(MC.player.flying, true, 'still flying mid-air');
  keys.ShiftLeft = false;
  // horizontal fly speed
  const z0 = MC.player.pos.z; keys.KeyW = true; runPlayer(MC, keys, 1);
  const dz = z0 - MC.player.pos.z;
  assert.ok(dz > 10.5 && dz < 12.5, 'fly speed ' + dz);
  clearKeys(keys);
  // toggle off with a double-tap
  tapSpace(); tapSpace();
  assert.equal(MC.player.flying, false);
  runPlayer(MC, keys, 4);
  assert.equal(MC.player.onGround, true, 'falls back to the ground');
  assert.equal(r.damage.length, 0, 'creative never takes fall damage');
  // survival switch cancels flight
  tapSpace(); tapSpace();
  assert.equal(MC.player.flying, true);
  MC.player.setMode('survival');
  assert.equal(MC.player.flying, false);
  assert.equal(MC.inv.creative, false);
});

test('flying down onto the ground with Shift ends flight', () => {
  const r = fresh();
  const { MC, keys } = r;
  MC.player.setMode('creative');
  MC.player.setFlying(true);
  MC.player.teleport(SX, GROUND + 3, SZ);
  MC.player.setFlying(true);
  keys.ShiftLeft = true; runPlayer(MC, keys, 1);
  assert.equal(MC.player.onGround, true);
  assert.equal(MC.player.flying, false);
});

test('fall damage (survival): 5 HP per excess block (ceil), nothing up to 3 blocks, cause "fall"', () => {
  const r = fresh();
  const { MC, keys } = r;
  const drop = (h) => { r.damage.length = 0; MC.player.teleport(SX, GROUND + h, SZ); runPlayer(MC, keys, 3, 0.02); return r.damage.slice(); };
  assert.equal(drop(2.5).length, 0, '2.5 blocks');
  assert.equal(drop(3.0).length, 0, 'exactly 3 blocks');
  let d = drop(4.0);
  assert.equal(d.length, 1); assert.equal(d[0].cause, 'fall'); assert.equal(d[0].amount, 5, '4 blocks -> 1 excess -> 5 HP');
  d = drop(10);
  assert.equal(d.length, 1); assert.equal(d[0].amount, 35, '10 blocks -> 7 excess -> 35 HP');
  d = drop(30);
  assert.equal(d[0].amount, 135);
  assert.ok(MC.player.lastFall > 29.9);
});

test('no fall damage when landing in water or in creative', () => {
  const r = makeRig({ real: false });
  const { MC, keys, B } = r;
  const w = fakeWorld(B, {}, -5);
  for (let y = -4; y <= 3; y++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.set(x, y, z, B.WATER);
  MC.world = w;
  MC.player.teleport(0.5, 25, 0.5);
  runPlayer(MC, keys, 4, 0.02);
  assert.equal(MC.player.inWater, true);
  assert.equal(r.damage.length, 0);
  MC.world = fakeWorld(B, {}, 0);
  MC.player.setMode('creative');
  MC.player.teleport(0.5, GROUND + 20, 0.5);
  runPlayer(MC, keys, 4, 0.02);
  assert.equal(r.damage.length, 0);
});

test('drowning: 15 s of air, then 10 HP per second with cause "drown"; air refills when the head is out', () => {
  const r = makeRig({ real: false });
  const { MC, keys, B } = r;
  const w = fakeWorld(B, {}, -5);
  for (let y = -4; y <= 5; y++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.set(x, y, z, B.WATER);
  MC.world = w;
  MC.player.teleport(0.5, -4.6, 0.5);
  let t = 0, first = -1;
  for (let i = 0; i < 400; i++) { MC.player.tick(0.05, { keys }); t += 0.05; if (first < 0 && r.damage.length) first = t; }
  assert.equal(MC.player.headInWater, true);
  near(first, 16, 0.2, 'first damage after air ran out (15 s) + 1 s');
  assert.ok(r.damage.length >= 4 && r.damage.length <= 5, 'damage events in 20 s: ' + r.damage.length);
  assert.ok(r.damage.every((d) => d.amount === 10 && d.cause === 'drown'));
  assert.equal(MC.player.air, 0);
  // surface: teleport out of the water
  r.damage.length = 0;
  MC.world = fakeWorld(B, {}, 0);
  MC.player.teleport(0.5, GROUND, 0.5);
  runPlayer(MC, keys, 2);
  assert.ok(MC.player.air > 6 && MC.player.air < 9, 'refilling 4x faster, air=' + MC.player.air);
  runPlayer(MC, keys, 3);
  assert.equal(MC.player.air, 15);
  assert.equal(r.damage.length, 0);
});

test('drowning is off in creative and while dead', () => {
  const r = makeRig({ real: false });
  const { MC, keys, B } = r;
  const w = fakeWorld(B, {}, -5);
  for (let y = -4; y <= 5; y++) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) w.set(x, y, z, B.WATER);
  MC.world = w;
  MC.player.setMode('creative');
  MC.player.teleport(0.5, -4.6, 0.5);
  runPlayer(MC, keys, 20);
  assert.equal(r.damage.length, 0);
  assert.equal(MC.player.air, 15);
  MC.player.setMode('survival');
  runPlayer(MC, keys, 20, 0.05, { dead: true });
  assert.equal(r.damage.length, 0);
});

test('teleport / respawn / snapshot / restore', () => {
  const r = fresh();
  const { MC, keys } = r;
  MC.player.teleport(40.5, 10, 12.5);
  near(MC.player.pos.x, 40.5, 1e-9); near(MC.player.pos.y, 10, 1e-9);
  near(r.camera.position.x, 40.5, 1e-9); near(r.camera.position.y, 10 + 1.62, 1e-9);
  assert.equal(MC.player.vel.y, 0);
  MC.player.setMode('creative');
  MC.player.setFlying(true);
  MC.player.air = 7;
  const snap = JSON.parse(JSON.stringify(MC.player.snapshot()));
  MC.player.setMode('survival');
  MC.player.respawn(5.5, GROUND, 5.5);
  assert.equal(MC.player.flying, false);
  assert.equal(MC.player.air, 15);
  near(MC.player.pos.x, 5.5, 1e-9);
  MC.player.restore(snap);
  assert.equal(MC.player.mode, 'creative');
  assert.equal(MC.player.flying, true);
  near(MC.player.pos.x, 40.5, 1e-9); near(MC.player.pos.y, 10, 1e-9);
  near(MC.player.air, 7, 1e-9);
  near(r.camera.position.x, 40.5, 1e-9);
  MC.player.restore(null); MC.player.restore({ mode: 'bogus', body: { pos: [NaN, 1, 2] } });
  assert.ok(isFinite(MC.player.pos.x));
  keys.KeyW = false;
});

test('works without THREE and without a camera (pure logic)', () => {
  const r = makeRig({ three: false });
  const { MC, keys } = r;
  MC.player.teleport(SX, GROUND, SZ);
  keys.KeyW = true; runPlayer(MC, keys, 0.5);
  assert.ok(MC.player.pos.z < SZ - 2);
  assert.equal(MC.player.attachHand(r.camera), null);
  MC.player.swing(); MC.player.setHandVisible(false);
});

// ---------------------------------------------------------------------------------------------------------------- hand model
function handRig(opts) {
  const r = fresh(opts);
  r.hand = r.MC.player.attachHand(r.camera);
  return r;
}
const wood = (MC) => MC.I.WOODEN_PICKAXE;

test('hand: group is a child of the camera, camera joins the scene so it renders, attach is idempotent', () => {
  const r = handRig();
  const { MC, camera, scene, THREE } = r;
  assert.ok(r.hand);
  assert.equal(r.hand.parent, camera);
  assert.equal(camera.parent, scene);
  assert.equal(MC.player.attachHand(camera), r.hand);
  assert.equal(camera.children.filter((c) => c === r.hand).length, 1);
  assert.ok(r.hand.position.x > 0 && r.hand.position.y < 0 && r.hand.position.z < 0, 'right-bottom front of the view');
  // re-parent the camera (possession) -> the hand follows because it is the camera's child
  const unit = new THREE.Group(); scene.add(unit); unit.add(camera);
  assert.equal(r.hand.parent, camera);
  // attach to a different camera moves the hand
  const cam2 = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  MC.player.attachHand(cam2);
  assert.equal(r.hand.parent, cam2);
  assert.equal(camera.children.includes(r.hand), false);
  assert.equal(cam2.parent, scene, 'camera without parent is added to env.scene');
});

test('hand: setHandVisible hides/shows, hidden while the inventory is open or dead', () => {
  const r = handRig();
  const { MC, keys } = r;
  MC.player.tick(0.05, { keys });
  assert.equal(r.hand.visible, true);
  MC.player.setHandVisible(false);
  assert.equal(r.hand.visible, false);
  MC.player.tick(0.05, { keys });
  assert.equal(r.hand.visible, false);
  MC.player.setHandVisible(true);
  assert.equal(r.hand.visible, true);
  MC.player.tick(0.05, { keys, uiOpen: true });
  assert.equal(r.hand.visible, false, 'inventory open');
  MC.player.tick(0.05, { keys });
  assert.equal(r.hand.visible, true);
  MC.player.tick(0.05, { keys, dead: true });
  assert.equal(r.hand.visible, false, 'dead');
});

test('hand: shows the selected item (block cube / flat icon / bare arm), equip dip on slot or item change, not on count change', () => {
  const r = handRig();
  const { MC, keys, hand } = r;
  MC.inv.setSlot(0, { id: MC.B.DIRT, count: 5 });
  MC.inv.setSlot(1, { id: wood(MC), count: 1 });
  MC.inv.select(0);
  runPlayer(MC, keys, 0.1);
  let st = MC.player.handState();
  assert.equal(st.itemId, MC.B.DIRT);
  assert.equal(st.phase, 0);
  const cube = hand.children.find((c) => c.visible && c.geometry && c.geometry.attributes.position.count === 24);
  assert.ok(cube, 'a 24-vertex cube is shown for a block');
  assert.equal(cube.material.map, r.env.atlasTexture);
  assert.equal(cube.material.vertexColors, true);
  assert.equal(cube.material.depthTest, false);
  // count change: no equip animation
  MC.inv.setSlot(0, { id: MC.B.DIRT, count: 3 });
  runPlayer(MC, keys, 0.05);
  assert.equal(MC.player.handState().phase, 0, 'count change does not dip');
  // slot change: dip -> swap model at the bottom -> rise
  MC.inv.select(1);
  const seen = new Set(); let swapAt = -1, t = 0;
  for (let i = 0; i < 40; i++) {
    MC.player.tick(0.02, { keys }); t += 0.02;
    const s = MC.player.handState(); seen.add(s.phase);
    if (swapAt < 0 && s.itemId === wood(MC)) swapAt = s.dip;
  }
  assert.ok(seen.has(1) && seen.has(2) && seen.has(0), 'phases lowering/raising/rest were visited');
  assert.ok(swapAt > 0.95, 'model swapped when the hand is down, dip=' + swapAt);
  st = MC.player.handState();
  assert.equal(st.itemId, wood(MC));
  assert.equal(st.dip, 0);
  const quad = hand.children.find((c) => c.visible && c.geometry && c.geometry.attributes.position.count === 4);
  assert.ok(quad, 'flat quad for a tool');
  assert.ok(quad.material.map && quad.material.map.isDataTexture, 'icon is a DataTexture');
  assert.equal(quad.material.map.magFilter, r.THREE.NearestFilter);
  assert.equal(quad.material.side, r.THREE.DoubleSide);
  // empty hand: arm is shown
  MC.inv.select(5);
  runPlayer(MC, keys, 0.6);
  assert.equal(MC.player.handState().itemId, 0);
  assert.equal(hand.children.filter((c) => c.visible).length, 1, 'only the arm');
  // item replaced in the same slot -> dips as well
  MC.inv.setSlot(5, { id: MC.B.STONE, count: 1 });
  MC.player.tick(0.02, { keys });
  assert.equal(MC.player.handState().phase, 1);
  // rapid scrolling never gets stuck
  for (let i = 0; i < 9; i++) { MC.inv.scroll(1); MC.player.tick(0.03, { keys }); }
  runPlayer(MC, keys, 1);
  assert.equal(MC.player.handState().phase, 0);
  const slot = MC.inv.selected();
  assert.equal(MC.player.handState().itemId, slot ? slot.id : 0);
});

test('hand: swing animates for 0.25 s and returns to the rest pose; swing before attach is remembered', () => {
  const r = fresh();
  const { MC, keys } = r;
  MC.player.swing(); // before the hand exists
  const hand = MC.player.attachHand(r.camera);
  assert.ok(MC.player.handState().swingT >= 0, 'pending swing started');
  runPlayer(MC, keys, 0.4);
  assert.equal(MC.player.handState().swingT, -1);
  const rest = { x: hand.position.x, y: hand.position.y, rx: hand.rotation.x };
  MC.player.swing();
  const poses = [];
  for (let i = 0; i < 12; i++) { MC.player.tick(0.02, { keys }); poses.push({ x: hand.position.x, rx: hand.rotation.x, t: MC.player.handState().swingT }); }
  assert.ok(poses.some((p) => Math.abs(p.rx - rest.rx) > 0.5), 'rotates during the swing');
  assert.ok(poses.some((p) => Math.abs(p.x - rest.x) > 0.1), 'moves during the swing');
  assert.ok(MC.player.handState().swingT >= 0 && MC.player.handState().swingT < 1);
  runPlayer(MC, keys, 0.2);
  assert.equal(MC.player.handState().swingT, -1, 'done after ~0.25 s');
  near(hand.rotation.x, rest.rx, 1e-6); near(hand.position.y, rest.y, 0.01);
  // a second swing right after the first half is allowed again
  MC.player.swing(); runPlayer(MC, keys, 0.15); MC.player.swing();
  assert.ok(MC.player.handState().swingT < 0.1, 'restarted');
});

test('hand: walking bob is proportional to horizontal speed and gone when standing/airborne', () => {
  const r = handRig();
  const { MC, keys, hand } = r;
  runPlayer(MC, keys, 0.5);
  assert.equal(MC.player.handState().bob < 0.01, true);
  keys.KeyW = true; runPlayer(MC, keys, 1);
  const walk = MC.player.handState().bob;
  assert.ok(walk > 0.85 && walk <= 1.0, 'walking bob ' + walk);
  keys.ControlLeft = true; runPlayer(MC, keys, 0.5);
  assert.ok(MC.player.handState().bob >= walk - 0.01);
  keys.ControlLeft = false; keys.ShiftLeft = true; runPlayer(MC, keys, 1);
  const sneak = MC.player.handState().bob;
  assert.ok(sneak < 0.5 && sneak > 0.1, 'sneaking bob smaller ' + sneak);
  clearKeys(keys); runPlayer(MC, keys, 1);
  assert.ok(MC.player.handState().bob < 0.02);
  const xs = new Set();
  keys.KeyW = true;
  for (let i = 0; i < 20; i++) { MC.player.tick(0.05, { keys }); xs.add(hand.position.y.toFixed(4)); }
  assert.ok(xs.size > 5, 'pose varies while walking');
});

test('hand: tinted by daylight through hooks.getDaylight (night is darker but never black)', () => {
  const r = handRig();
  const { MC, keys, hooks, hand } = r;
  MC.inv.setSlot(0, { id: MC.B.DIRT, count: 1 }); MC.inv.select(0);
  runPlayer(MC, keys, 0.5);
  const mat = hand.children.find((c) => c.material.vertexColors).material;
  near(mat.color.r, 1, 1e-6);
  hooks.getDaylight = () => 0;
  runPlayer(MC, keys, 0.1);
  near(mat.color.r, 0.4, 1e-6);
  hooks.getDaylight = () => 1;
  runPlayer(MC, keys, 0.1);
  near(mat.color.r, 1, 1e-6);
});

// ---------------------------------------------------------------------------------------------------------------- geometry helpers
test('cube geometry: faces wind CCW from outside, UV rects come from the atlas tiles (top/bottom/side/front), shade per face', () => {
  const r = fresh();
  const { MC } = r;
  const D = MC.B.GRASS_BLOCK, def = MC.BLOCKS[D];
  const d = MC.player.cubeData(def.tiles, 1);
  const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const tiles = [def.tiles.side, def.tiles.side, def.tiles.top, def.tiles.bottom, def.tiles.side, def.tiles.side];
  const shade = [0.6, 0.6, 1, 0.5, 0.8, 0.8];
  for (let f = 0; f < 6; f++) {
    const p = (k) => [d.position[(f * 4 + k) * 3], d.position[(f * 4 + k) * 3 + 1], d.position[(f * 4 + k) * 3 + 2]];
    const a = p(0), b = p(1), c = p(2);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    assert.deepEqual(cr.map((v) => Math.sign(v) + 0), N[f].map((v) => v + 0), 'face ' + f + ' outward');
    const rect = MC.atlas.uvRect(tiles[f]);
    const us = [0, 1, 2, 3].map((k) => d.uv[(f * 4 + k) * 2]), vs = [0, 1, 2, 3].map((k) => d.uv[(f * 4 + k) * 2 + 1]);
    assert.deepEqual([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)].map((v) => +v.toFixed(6)), rect.map((v) => +v.toFixed(6)), 'uv rect face ' + f);
    near(d.color[(f * 4) * 3], shade[f], 1e-6);
    // side faces: texture up = +Y (higher vertex => larger v)
    if (f < 2 || f > 3) { assert.ok(vs[3] > vs[0] && p(3)[1] > p(0)[1]); assert.ok(us[1] > us[0]); }
  }
  // top face: texture up = -Z (north)
  const pz = (k) => d.position[(2 * 4 + k) * 3 + 2];
  assert.ok(pz(3) < pz(0));
  // a table: front tile on +Z
  const t = MC.player.cubeData(MC.BLOCKS[MC.B.CRAFTING_TABLE].tiles, 1);
  const fr = MC.atlas.uvRect(MC.BLOCKS[MC.B.CRAFTING_TABLE].tiles.front);
  near(t.uv[(4 * 4) * 2], fr[0], 1e-9);
  // geometry caches: same object twice, cross blocks get a double-sided quad material
  const g1 = MC.player.blockGeometry(MC.B.STONE), g2 = MC.player.blockGeometry(MC.B.STONE);
  assert.equal(g1, g2);
  assert.equal(g1.attributes.position.count, 24);
  const gp = MC.player.blockGeometry(MC.B.POPPY);
  assert.equal(gp.attributes.position.count, 4);
  assert.equal(MC.player.itemMaterial(MC.B.POPPY, false).side, r.THREE.DoubleSide);
  assert.equal(MC.player.itemMaterial(MC.B.STONE, false).depthTest, true);
  assert.equal(MC.player.itemMaterial(MC.B.STONE, true).depthTest, false);
  assert.equal(MC.player.itemMaterial(MC.B.STONE, true), MC.player.itemMaterial(MC.B.STONE, true));
});

test('uses only r128 API: nothing the strict spy THREE rejects, only implemented names touched', () => {
  const r = handRig();
  const { MC, keys, THREE } = r;
  MC.inv.setSlot(0, { id: MC.B.TORCH, count: 1 }); MC.inv.select(0);
  runPlayer(MC, keys, 0.5);
  MC.player.swing(); runPlayer(MC, keys, 0.4);
  MC.inv.select(1); runPlayer(MC, keys, 0.5);
  assert.deepEqual(THREE.warnings, []);
  for (const name of THREE.__used) assert.ok(THREE.__implemented.includes(name), name);
  const newAll = new Set(THREE.callsOf('new').map((c) => c.cls));
  for (const forbidden of ['Geometry', 'Math']) assert.ok(!newAll.has(forbidden));
});
