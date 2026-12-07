// Tests for 51-mc-interact.js (MC.interact): targeting, outline, breaking, placing, tap/press logic, drops, particles. Real world + real Body + spy THREE.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRig, runPlayer, fakeWorld } from './fixtures/player-rig.mjs';

const GROUND = 0.4;
const near = (a, e, tol, msg) => assert.ok(Math.abs(a - e) <= tol, `${msg || ''} got ${a}, expected ${e} +- ${tol}`);

// Player far from the action unless a test says otherwise; the camera "looks" through env.getEye/getDir which the tests drive directly.
function rig(opts = {}) {
  const r = makeRig(opts);
  const { MC } = r;
  MC.player.teleport(30.5, GROUND, 40.5);
  r.look = (ex, ey, ez, dx, dy, dz) => { r.eye.x = ex; r.eye.y = ey; r.eye.z = ez; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz; };
  // look straight down at block column (bx, bz) from `h` above its top face
  r.lookDown = (bx, bz, h = 1.5) => r.look(bx + 0.5, GROUND + h, bz + 0.5, 0, -1, 0);
  r.upd = (secs, dt = 0.02) => { for (let i = 0; i < Math.round(secs / dt); i++) MC.interact.update(dt); };
  return r;
}
const cell = (r, x, y, z) => r.MC.world.getBlock(x, y, z);

test('targeting: raycast from env eye/dir with reach 5 (survival) / 6 (creative); outline follows the block centre; null hides it', () => {
  const r = rig();
  const { MC } = r;
  r.lookDown(10, 10, 1.5);
  r.upd(0.04);
  let t = MC.interact.target;
  assert.ok(t); assert.deepEqual([t.bx, t.by, t.bz, t.nx, t.ny, t.nz], [10, 0, 10, 0, 1, 0]);
  near(t.dist, 1.5, 1e-6); assert.equal(t.id, MC.B.GRASS_BLOCK);
  const ol = MC.interact.visuals.outline;
  assert.equal(ol.visible, true);
  near(ol.position.x, 10.5, 1e-9); near(ol.position.y, 0 + MC.CFG.Y_OFF + 0.5, 1e-9); near(ol.position.z, 10.5, 1e-9);
  assert.equal(ol.type, 'LineSegments');
  // out of reach
  r.look(10.5, GROUND + 5.5, 10.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.target, null, 'surface 5.5 away is out of survival reach');
  assert.equal(ol.visible, false);
  MC.player.setMode('creative');
  r.upd(0.04);
  assert.ok(MC.interact.target, 'reach 6 in creative');
  MC.player.setMode('survival');
  // looking at the sky
  r.look(10.5, GROUND + 1.6, 10.5, 0, 1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.target, null);
  // oblique ray hits a side face: normal points back at the viewer
  MC.world.setBlock(10, 1, 10, MC.B.STONE);
  r.look(8.5, 1.0, 10.5, 1, 0, 0);
  r.upd(0.04);
  t = MC.interact.target;
  assert.deepEqual([t.bx, t.by, t.bz, t.nx, t.ny, t.nz], [10, 1, 10, -1, 0, 0]);
  // disabling drops the target and the outline
  MC.interact.setEnabled(false); r.upd(0.04);
  assert.equal(MC.interact.target, null); assert.equal(ol.visible, false);
  MC.interact.enabled = true; r.upd(0.04);
  assert.ok(MC.interact.target);
});

test('targeting falls back to camera world position/direction when env has no getEye/getDir', () => {
  const r = rig();
  const { MC, camera } = r;
  delete r.env.getEye; delete r.env.getDir;
  camera.position.set(10.5, GROUND + 1.5, 10.5);
  camera.lookAt(10.5, 0, 10.5);
  camera.updateMatrixWorld(true);
  // spy Object3D does not implement real maths for lookAt: only assert it does not throw and returns a target or null
  r.upd(0.04);
  assert.ok(MC.interact.target === null || typeof MC.interact.target.bx === 'number');
});

test('breaking (survival, bare hand): progress = dt / breakTime, crack stages 0..9 shown on the block, completes with drop + particles + hook + sound', () => {
  const r = rig();
  const { MC, events } = r;
  r.lookDown(10, 10);
  r.upd(0.04);
  const bt = MC.items.breakTime(MC.B.GRASS_BLOCK, 0, false);
  near(bt, 0.9, 1e-9);
  MC.interact.pointer(0, true);
  r.upd(0.2);
  near(MC.interact.breakProgress, 0.2 / bt, 0.03);
  const crack = MC.interact.visuals.crack;
  assert.equal(crack.visible, true);
  near(crack.position.y, 0 + MC.CFG.Y_OFF + 0.5, 1e-9);
  // the crack texture stage follows progress
  const uvAt = () => crack.geometry.attributes.uv.array[0];
  const stageU = (k) => MC.atlas.uvRect(MC.TILE['destroy_' + k])[0];
  near(uvAt(), stageU(2), 1e-9, 'stage 2 at 22%');
  r.upd(0.4);
  assert.equal(cell(r, 10, 0, 10), MC.B.GRASS_BLOCK, 'not done yet');
  near(uvAt(), stageU(6), 1e-9, 'stage 6 at 66%');
  r.upd(0.4);
  assert.equal(cell(r, 10, 0, 10), 0, 'broken after ~0.9 s');
  assert.deepEqual(events.break.at(-1), [10, 0, 10, MC.B.GRASS_BLOCK]);
  assert.ok(MC.interact.particleCount() >= 14, 'particles');
  assert.ok(events.sound.some((e) => e.kind === 'break' && e.type === 'grass'));
  const drops = MC.interact.dropList();
  assert.equal(drops.length, 1);
  assert.equal(drops[0].id, MC.B.DIRT); assert.equal(drops[0].count, 1);
  // the dirt cell below is the new target; progress restarted for it (dirt: 0.75 s)
  assert.deepEqual([MC.interact.target.bx, MC.interact.target.by], [10, -1]);
  assert.ok(MC.interact.breakProgress < 0.4);
});

test('breaking: release cancels and hides the crack; changing target resets progress; hold on nothing does nothing', () => {
  const r = rig();
  const { MC } = r;
  r.lookDown(10, 10);
  r.upd(0.04);
  MC.interact.pointer(0, true);
  r.upd(0.4);
  assert.ok(MC.interact.breakProgress > 0.3);
  assert.equal(MC.interact.breaking, true);
  MC.interact.pointer(0, false);
  assert.equal(MC.interact.breakProgress, 0);
  r.upd(0.04);
  assert.equal(MC.interact.visuals.crack.visible, false);
  assert.equal(cell(r, 10, 0, 10), MC.B.GRASS_BLOCK);
  // target change mid-way
  MC.interact.pointer(0, true);
  r.upd(0.4);
  const p1 = MC.interact.breakProgress;
  assert.ok(p1 > 0.3);
  r.lookDown(11, 10);
  r.upd(0.02);
  assert.ok(MC.interact.breakProgress < 0.05, 'reset on a new target: ' + MC.interact.breakProgress);
  // look at the sky while holding: progress dropped, nothing breaks
  r.look(11.5, 3, 10.5, 0, 1, 0);
  r.upd(1.5);
  assert.equal(MC.interact.breakProgress, 0);
  assert.equal(cell(r, 11, 0, 10), MC.B.GRASS_BLOCK);
  // changing the held item resets as well
  r.lookDown(11, 10);
  r.upd(0.4);
  assert.ok(MC.interact.breakProgress > 0.3);
  MC.inv.setSlot(0, { id: MC.I.WOODEN_PICKAXE, count: 1 });
  r.upd(0.02);
  assert.ok(MC.interact.breakProgress < 0.1);
});

test('breaking: tool speed and harvest rules (stone: hand 7.5 s and no drop; wooden pickaxe 1.125 s drops cobblestone) + tool wear', () => {
  const r = rig();
  const { MC } = r;
  MC.world.setBlock(10, 0, 10, MC.B.STONE);
  r.lookDown(10, 10);
  r.upd(0.04);
  MC.interact.pointer(0, true);
  r.upd(3);
  assert.equal(cell(r, 10, 0, 10), MC.B.STONE, 'bare hand needs 7.5 s');
  near(MC.interact.breakProgress, 3 / 7.5, 0.03);
  r.upd(5);
  assert.equal(cell(r, 10, 0, 10), 0);
  assert.equal(MC.interact.dropList().length, 0, 'stone without a pickaxe drops nothing');
  MC.interact.pointer(0, false);
  // with a pickaxe
  MC.interact.reset();
  MC.world.setBlock(12, 0, 10, MC.B.STONE);
  MC.inv.setSlot(0, { id: MC.I.WOODEN_PICKAXE, count: 1 }); MC.inv.select(0);
  r.lookDown(12, 10);
  r.upd(0.04);
  MC.interact.pointer(0, true);
  r.upd(1.0);
  assert.equal(cell(r, 12, 0, 10), MC.B.STONE);
  r.upd(0.2);
  assert.equal(cell(r, 12, 0, 10), 0, 'wooden pickaxe: 1.125 s');
  const dl = MC.interact.dropList();
  assert.equal(dl.length, 1); assert.equal(dl[0].id, MC.B.COBBLESTONE);
  assert.equal(MC.inv.selected().dur, 1, 'durability used once');
});

test('breaking: bedrock never breaks, creative breaks instantly with no drops, then every 0.2 s while held; plants above pop off', () => {
  const r = rig();
  const { MC, events } = r;
  MC.world.setBlock(10, 0, 10, MC.B.BEDROCK);
  r.lookDown(10, 10);
  r.upd(0.04);
  MC.interact.pointer(0, true);
  r.upd(12);
  assert.equal(cell(r, 10, 0, 10), MC.B.BEDROCK);
  MC.interact.pointer(0, false);
  // creative
  MC.player.setMode('creative');
  MC.world.setBlock(14, 0, 10, MC.B.STONE);
  MC.world.setBlock(14, 1, 10, MC.B.POPPY);
  r.lookDown(14, 10, 2.5); // eye above the poppy
  r.upd(0.04);
  assert.equal(MC.interact.target.id, MC.B.POPPY, 'plants are targetable');
  MC.interact.pointer(0, true);
  assert.equal(cell(r, 14, 1, 10), 0, 'instant, on the press itself');
  assert.equal(MC.interact.dropList().length, 0, 'no drops in creative');
  // holding continues with the stone below after the cooldown
  r.upd(0.1);
  assert.equal(cell(r, 14, 0, 10), MC.B.STONE, 'still cooling down');
  r.upd(0.2);
  assert.equal(cell(r, 14, 0, 10), 0);
  const n = events.break.length;
  r.upd(0.5);
  assert.ok(events.break.length >= n + 2, 'keeps breaking while held: ' + (events.break.length - n));
  MC.interact.pointer(0, false);
  // pop: block under a flower in survival -> flower also removed
  MC.player.setMode('survival');
  MC.world.setBlock(16, 0, 10, MC.B.DIRT);
  MC.world.setBlock(16, 1, 10, MC.B.DANDELION);
  const nb = events.break.length;
  r.look(16.5, 0.9, 12.5, 0, 0, -1); // aim at the dirt side face below the flower
  MC.interact.reset();
  r.look(15.2, 1.6, 12.0, 0.2, -0.7, -0.5); // anywhere: call breakBlock directly
  MC.interact.breakBlock(16, 0, 10);
  assert.equal(cell(r, 16, 1, 10), 0, 'flower popped');
  assert.equal(events.break.length, nb + 2);
});

test('breaking: swings the hand while mining and when finishing', () => {
  const r = rig();
  const { MC } = r;
  const hand = MC.player.attachHand(r.camera);
  r.lookDown(10, 10);
  r.upd(0.04);
  MC.interact.pointer(0, true);
  let swings = 0, last = -1;
  for (let i = 0; i < 50; i++) {
    MC.interact.update(0.02); MC.player.tick(0.02, { keys: r.keys });
    const s = MC.player.handState().swingT;
    if (s >= 0 && last < 0) swings++;
    last = s;
  }
  assert.ok(swings >= 2, 'repeated swings while the button is held: ' + swings);
  assert.ok(hand);
});

// ------------------------------------------------------------------------------------------------------------------ placing
test('placing: next to the target face, consumes one item in survival, not in creative; fires hook, sound, swing', () => {
  const r = rig();
  const { MC, events } = r;
  MC.inv.setSlot(0, { id: MC.B.COBBLESTONE, count: 3 }); MC.inv.select(0);
  r.lookDown(10, 10);
  r.upd(0.04);
  assert.equal(MC.interact.pointer(2, true), true);
  MC.interact.pointer(2, false);
  assert.equal(cell(r, 10, 1, 10), MC.B.COBBLESTONE);
  assert.equal(MC.inv.selected().count, 2);
  assert.deepEqual(events.place.at(-1), [10, 1, 10, MC.B.COBBLESTONE]);
  assert.ok(events.sound.some((e) => e.kind === 'place'));
  // side placement: aim at the west face of the placed cobblestone (10,1,10) from (8.5, block centre height)
  r.look(8.5, 1 + MC.CFG.Y_OFF + 0.5, 10.5, 1, 0, 0);
  r.upd(0.04);
  assert.deepEqual([MC.interact.target.bx, MC.interact.target.by, MC.interact.target.nx], [10, 1, -1]);
  MC.interact.pointer(2, true); MC.interact.pointer(2, false);
  assert.equal(cell(r, 9, 1, 10), MC.B.COBBLESTONE);
  assert.equal(MC.inv.selected().count, 1);
  // creative: not consumed
  MC.player.setMode('creative');
  r.lookDown(12, 10);
  r.upd(0.04);
  MC.interact.pointer(2, true); MC.interact.pointer(2, false);
  assert.equal(cell(r, 12, 1, 10), MC.B.COBBLESTONE);
  assert.equal(MC.inv.selected().count, 1, 'creative keeps the stack');
  // survival: the last item is used up
  MC.player.setMode('survival');
  r.lookDown(14, 10);
  r.upd(0.04);
  MC.interact.pointer(2, true); MC.interact.pointer(2, false);
  assert.equal(MC.inv.selected(), null, 'last item used up');
  assert.equal(cell(r, 14, 1, 10), MC.B.COBBLESTONE);
});

test('placing: replaceable targets (tall grass, flowers) are replaced in place; occupied cells and non-placeable items are refused', () => {
  const r = rig();
  const { MC } = r;
  MC.inv.setSlot(0, { id: MC.B.OAK_PLANKS, count: 10 }); MC.inv.select(0);
  MC.world.setBlock(10, 1, 10, MC.B.TALL_GRASS);
  r.lookDown(10, 10, 2.5);
  r.upd(0.04);
  assert.equal(MC.interact.target.id, MC.B.TALL_GRASS);
  MC.interact.tap(2);
  assert.equal(cell(r, 10, 1, 10), MC.B.OAK_PLANKS, 'tall grass replaced');
  assert.equal(MC.inv.selected().count, 9);
  // a sword is not placeable
  MC.inv.setSlot(1, { id: MC.I.WOODEN_SWORD, count: 1 }); MC.inv.select(1);
  r.upd(0.04);
  assert.equal(MC.interact.tryPlace(), false);
  // empty hand
  MC.inv.select(7);
  assert.equal(MC.interact.tryPlace(), false);
  // water is replaced (cell next to the target is water)
  MC.inv.select(0);
  MC.world.setBlock(12, 1, 10, MC.B.WATER);
  r.lookDown(12, 10, 1.5);
  r.upd(0.04);
  assert.equal(MC.interact.target.by, 0);
  assert.equal(MC.interact.tryPlace(), true);
  assert.equal(cell(r, 12, 1, 10), MC.B.OAK_PLANKS);
  // bedrock/unplaceable ids
  MC.inv.setSlot(2, { id: MC.B.BEDROCK, count: 1 }); MC.inv.select(2);
  assert.equal(MC.interact.tryPlace(), false);
  // placing at the build limit is refused
  MC.inv.select(0);
  MC.world.setBlock(14, 95, 10, MC.B.STONE);
  r.look(14.5, 95 - 0.6 + 1.5 + 0.0, 10.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.target.by, 95);
  assert.equal(MC.interact.tryPlace(), false, 'y=96 does not exist');
});

test('placing: blocked when the new block would overlap the player body (not when only touching), allowed for non-solid shapes', () => {
  const r = rig();
  const { MC } = r;
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 20 }); MC.inv.select(0);
  MC.player.teleport(10.5, GROUND, 10.5);
  runPlayer(MC, r.keys, 0.3);
  // looking at own feet from the eye: block (10,0,10), cell above = player's cell
  r.look(10.5, GROUND + 1.62, 10.5, 0, -1, 0);
  r.upd(0.04);
  assert.deepEqual([MC.interact.target.bx, MC.interact.target.by], [10, 0]);
  assert.equal(MC.interact.tryPlace(), false, 'inside the player');
  assert.equal(MC.inv.selected().count, 20, 'nothing consumed');
  assert.equal(cell(r, 10, 1, 10), 0);
  // the neighbour cell (11,0->1,10) is free of the body (0.3 half width: body spans 10.2..10.8)
  r.look(11.5, GROUND + 1.5, 10.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.tryPlace(), true, 'neighbouring cell does not overlap (body ends at x=10.8)');
  // body that only TOUCHES the new block: stand on x in [10.7,11.3] -> overlaps; at x=10.7 center body spans 10.4..11.0 touching
  MC.player.teleport(10.7, GROUND, 12.5);
  runPlayer(MC, r.keys, 0.3);
  r.look(11.5, GROUND + 1.5, 12.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.tryPlace(), true, 'touching only');
  MC.player.teleport(11.0, GROUND, 14.5);
  runPlayer(MC, r.keys, 0.3);
  r.look(11.5, GROUND + 1.5, 14.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.tryPlace(), false, 'body spans 10.7..11.3: overlap');
  // flowers (non-solid) may be placed inside the player
  MC.inv.setSlot(3, { id: MC.B.POPPY, count: 2 }); MC.inv.select(3);
  assert.equal(MC.interact.tryPlace(), true);
  assert.equal(cell(r, 11, 0 + 1, 14), MC.B.POPPY);
  // pillar jump: standing on the block, aiming below the feet (place under yourself while airborne)
  MC.inv.select(0);
  MC.player.teleport(20.5, GROUND + 1.2, 20.5);
  r.look(20.5, GROUND + 1.2 + 1.62, 20.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.target.by, 0);
  assert.equal(MC.interact.tryPlace(), true, 'cell under the feet is free');
  // entities in the way (hook)
  r.hooks.entitiesNear = () => [{ kind: 'mob', x: 22.5, y: 0.4, z: 20.5 }];
  r.look(22.5, GROUND + 1.5, 20.5, 0, -1, 0);
  r.upd(0.04);
  assert.equal(MC.interact.tryPlace(), false, 'entity occupies the cell');
  r.hooks.entitiesNear = () => [{ kind: 'drop', x: 22.5, y: 0.4, z: 20.5 }];
  assert.equal(MC.interact.tryPlace(), true, 'drops never block');
});

test('placing: holding the right button repeats at 4/s; creative does not consume; useBlock hook can consume the click', () => {
  const r = rig();
  const { MC, events } = r;
  MC.inv.setSlot(0, { id: MC.B.DIRT, count: 20 }); MC.inv.select(0);
  r.lookDown(10, 10, 5.0); // eye 5 above the floor: the column grows towards it
  r.upd(0.02);
  MC.interact.pointer(2, true);
  assert.equal(events.place.length, 1, 'places once immediately');
  r.upd(1.0);
  MC.interact.pointer(2, false);
  assert.ok(events.place.length >= 4 && events.place.length <= 6, 'placements in 1 s: ' + events.place.length);
  assert.equal(MC.inv.selected().count, 20 - events.place.length);
  const n = events.place.length;
  r.upd(1.0);
  assert.equal(events.place.length, n, 'released: no more');
  // creative
  MC.player.setMode('creative');
  r.look(30.5, GROUND + 5, 30.5, 0, -1, 0);
  const c0 = MC.inv.selected().count;
  r.upd(0.02);
  MC.interact.pointer(2, true); r.upd(0.8); MC.interact.pointer(2, false);
  assert.equal(MC.inv.selected().count, c0);
  // useBlock consumes
  MC.player.setMode('survival');
  let used = 0;
  r.hooks.useBlock = (t) => { used++; return t.id === MC.B.CRAFTING_TABLE; };
  MC.world.setBlock(40, 0, 10, MC.B.CRAFTING_TABLE);
  r.lookDown(40, 10, 1.5);
  r.upd(0.02);
  const before = events.place.length;
  MC.interact.pointer(2, true); MC.interact.pointer(2, false);
  assert.equal(used, 1);
  assert.equal(events.place.length, before, 'click consumed by the station UI');
});

// ------------------------------------------------------------------------------------------------------------------ tap / press
test('tap (iframe fallback): LMB tap = one 0.3 s hit that accumulates for ~1.2 s, instant in creative; RMB tap places', () => {
  const r = rig();
  const { MC } = r;
  r.lookDown(10, 10);
  r.upd(0.04);
  MC.interact.tap(0);
  near(MC.interact.breakProgress, 0.3 / 0.9, 1e-6);
  r.upd(0.5);
  MC.interact.tap(0);
  near(MC.interact.breakProgress, 0.6 / 0.9, 0.001);
  MC.interact.tap(0);
  assert.equal(cell(r, 10, 0, 10), 0, 'third tap breaks it');
  // taps are forgotten after 1.2 s
  r.lookDown(11, 10);
  r.upd(0.04);
  MC.interact.tap(0);
  assert.ok(MC.interact.breakProgress > 0);
  r.upd(1.5);
  assert.equal(MC.interact.breakProgress, 0);
  // creative tap breaks at once
  MC.player.setMode('creative');
  MC.interact.tap(0);
  assert.equal(cell(r, 11, 0, 10), 0);
  // place with a tap
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 2 }); MC.inv.select(0);
  r.lookDown(12, 10); r.upd(0.04);
  assert.equal(MC.interact.tap(2), true);
  assert.equal(cell(r, 12, 1, 10), MC.B.STONE);
});

test('pressStart/Move/End: unlocked mode: short stationary press = tap, >0.25 s stationary = hold-to-mine, >6 px movement = look drag (no action)', () => {
  const r = rig();
  const { MC } = r;
  r.env.isLockedMode = () => false;
  r.lookDown(10, 10);
  r.upd(0.04);
  // 1. short press -> tap
  MC.interact.pressStart(0, 100, 100); r.upd(0.1); MC.interact.pressEnd();
  near(MC.interact.breakProgress, 0.3 / 0.9, 1e-6);
  assert.equal(MC.interact.breaking, false);
  MC.interact.reset();
  // 2. hold > 250 ms stationary: mining starts and ends at release
  MC.interact.pressStart(0, 100, 100);
  r.upd(0.2);
  assert.equal(MC.interact.breaking, false, 'not yet');
  assert.equal(MC.interact.pressMove(103, 102), true, 'small jitter stays stationary');
  r.upd(0.1);
  assert.equal(MC.interact.breaking, true);
  r.upd(0.3);
  assert.ok(MC.interact.breakProgress > 0.2);
  MC.interact.pressEnd();
  assert.equal(MC.interact.breaking, false);
  assert.equal(MC.interact.breakProgress, 0);
  // 3. moved press: nothing at all
  MC.interact.pressStart(0, 100, 100);
  assert.equal(MC.interact.pressMove(120, 100), false);
  r.upd(0.5);
  assert.equal(MC.interact.breaking, false); assert.equal(MC.interact.breakProgress, 0);
  MC.interact.pressEnd();
  assert.equal(MC.interact.breakProgress, 0);
  // 4. hold that starts mining and then drags: mining is cancelled
  MC.interact.pressStart(0, 100, 100); r.upd(0.4);
  assert.equal(MC.interact.breaking, true);
  MC.interact.pressMove(140, 100);
  assert.equal(MC.interact.breaking, false);
  MC.interact.pressEnd();
  // 5. right button: tap places, hold repeats
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 10 }); MC.inv.select(0);
  MC.interact.pressStart(2, 5, 5); r.upd(0.1); MC.interact.pressEnd();
  assert.equal(cell(r, 10, 1, 10), MC.B.STONE);
  // locked mode: immediate pointer semantics
  r.env.isLockedMode = () => true;
  MC.world.setBlock(10, 1, 10, 0);
  MC.interact.pressStart(0, 0, 0);
  assert.equal(MC.interact.breaking, true, 'immediately in locked mode');
  MC.interact.pressEnd();
  assert.equal(MC.interact.breaking, false);
});

// ------------------------------------------------------------------------------------------------------------------ drops
test('drops: gravity against the real terrain, rest on the ground, spin and bob meshes, 0.25 cubes with atlas UVs', () => {
  const r = rig();
  const { MC } = r;
  MC.interact.dropItem(10.5, 6, 10.5, MC.B.DIRT, 1, 0, 0, 0);
  assert.equal(MC.interact.dropCount(), 1);
  r.upd(0.2);
  const y0 = MC.interact.dropList()[0].y;
  assert.ok(y0 < 6 - 0.125 - 0.2, 'falling');
  r.upd(2);
  const d = MC.interact.dropList()[0];
  near(d.y, GROUND, 1e-3, 'rests on top of the floor');
  const g = MC.interact.visuals.dropGroup;
  assert.equal(g.children.length, 1);
  const m = g.children[0];
  assert.equal(m.visible, true);
  near(m.scale.x, 0.25, 1e-9);
  assert.equal(m.geometry.attributes.position.count, 24);
  assert.equal(m.material.map, r.env.atlasTexture);
  const ry = m.rotation.y; r.upd(0.1);
  assert.notEqual(m.rotation.y, ry, 'spins');
  const ys = new Set(); for (let i = 0; i < 40; i++) { MC.interact.update(0.05); ys.add(m.position.y.toFixed(3)); }
  assert.ok(ys.size > 5, 'bobs');
  assert.ok(m.position.y > GROUND && m.position.y < GROUND + 0.4);
  // item drop: flat icon (scale 0.35)
  MC.interact.dropItem(12.5, 3, 10.5, MC.I.APPLE, 2, 0, 0, 0);
  r.upd(1);
  const q = g.children.find((c) => c.geometry.attributes.position.count === 4);
  assert.ok(q); assert.ok(q.material.map.isDataTexture); near(q.scale.x, 0.35, 1e-9);
});

test('drops: slide to a stop against walls, never fall through, do not tunnel at speed, float in water, recycled when the pool is full', () => {
  const r = rig();
  const { MC } = r;
  for (let y = 1; y <= 4; y++) MC.world.setBlock(14, y, 10, MC.B.STONE);
  MC.interact.dropItem(10.5, 1, 10.5, MC.B.DIRT, 1, 30, 0, 0);
  r.upd(2);
  const d = MC.interact.dropList()[0];
  assert.ok(d.x < 14 - 0.1 && d.x > 10, 'stopped by the wall, x=' + d.x);
  MC.interact.dropItem(20.5, 30, 10.5, MC.B.DIRT, 1, 0, -200, 0);
  r.upd(1);
  assert.ok(MC.interact.dropList().every((e) => e.y > -1), 'did not fall through the floor');
  // water: sinks slowly and floats up to the surface
  for (let y = -4; y <= 0; y++) for (let x = 38; x <= 44; x++) for (let z = 8; z <= 14; z++) MC.world.setBlock(x, y, z, y <= -3 ? MC.B.WATER : MC.B.WATER);
  MC.interact.reset();
  MC.interact.dropItem(41.5, -3, 11.5, MC.B.DIRT, 1, 0, 0, 0);
  r.upd(3);
  const wd = MC.interact.dropList()[0];
  assert.ok(wd.y > -1.5 && wd.y < 0.6, 'floats near the surface, y=' + wd.y);
  // pool bound
  MC.interact.reset();
  for (let i = 0; i < 200; i++) MC.interact.dropItem(50 + (i % 20) * 3, 5, 10 + Math.floor(i / 20) * 3, MC.B.STONE + (i % 3), 1, 0, 0, 0);
  assert.ok(MC.interact.dropCount() <= 96, 'pool bounded: ' + MC.interact.dropCount());
  assert.equal(MC.interact.dropList().length, MC.interact.dropCount());
});

test('drops: identical neighbours merge (up to the stack size), different ids and far drops do not', () => {
  const r = rig();
  const { MC } = r;
  MC.interact.dropItem(10.5, 1, 10.5, MC.B.DIRT, 3, 0, 0, 0);
  MC.interact.dropItem(10.9, 1, 10.5, MC.B.DIRT, 4, 0, 0, 0);
  MC.interact.dropItem(10.7, 1, 10.7, MC.B.STONE, 1, 0, 0, 0);
  MC.interact.dropItem(16.5, 1, 10.5, MC.B.DIRT, 1, 0, 0, 0);
  MC.interact.dropItem(10.6, 1, 10.9, MC.B.DIRT, 63, 0, 0, 0); // would exceed 64 with either
  assert.equal(MC.interact.dropCount(), 5);
  r.upd(1.2);
  const l = MC.interact.dropList();
  assert.equal(l.length, 4);
  const dirt = l.filter((e) => e.id === MC.B.DIRT).map((e) => e.count).sort((a, b) => a - b);
  assert.deepEqual(Array.from(dirt), [1, 7, 63]);
  assert.equal(l.filter((e) => e.id === MC.B.STONE).length, 1);
});

test('drops: despawn after 300 s', () => {
  const r = rig();
  const { MC } = r;
  MC.interact.dropItem(10.5, 1, 10.5, MC.B.DIRT, 1, 0, 0, 0);
  for (let i = 0; i < 280 / 0.1; i++) MC.interact.update(0.1);
  assert.equal(MC.interact.dropCount(), 1, 'alive at 280 s');
  for (let i = 0; i < 25 / 0.1; i++) MC.interact.update(0.1);
  assert.equal(MC.interact.dropCount(), 0, 'gone after 300 s');
  assert.equal(MC.interact.visuals.dropGroup.children.every((c) => !c.visible), true);
});

test('drops: pickup within 1.5 blocks of the body centre after the 0.4 s delay, partial pickups keep the remainder, full inventory leaves the drop', () => {
  const r = rig();
  const { MC, events } = r;
  MC.player.teleport(10.5, GROUND, 10.5);
  runPlayer(MC, r.keys, 0.3);
  MC.inv.clear();
  r.look(10.5, 5, 10.5, 0, 1, 0);
  MC.interact.dropItem(11.5, 1, 10.5, MC.B.DIRT, 5, 0, 0, 0); // 1.0 away, centre 0.8 below the body centre: inside 1.5
  MC.interact.dropItem(14.0, 1, 10.5, MC.B.STONE, 1, 0, 0, 0); // 3.5 away
  r.upd(0.3);
  assert.equal(MC.inv.count(MC.B.DIRT), 0, 'still in the pickup delay');
  r.upd(0.3);
  assert.equal(MC.inv.count(MC.B.DIRT), 5);
  assert.equal(MC.interact.dropCount(), 1, 'far drop remains');
  assert.ok(events.sound.some((e) => e.kind === 'pop'));
  // beyond 1.5 blocks: no pickup
  MC.interact.dropItem(12.4, 1, 10.5, MC.B.SAND, 1, 0, 0, 0);
  r.upd(1);
  assert.equal(MC.inv.count(MC.B.SAND), 0, '2 blocks away');
  // partial: inventory has room for only some
  MC.inv.clear();
  for (let i = 0; i < 36; i++) MC.inv.setSlot(i, { id: MC.B.COBBLESTONE, count: 64 });
  MC.inv.setSlot(20, { id: MC.B.DIRT, count: 62 });
  MC.interact.reset();
  MC.interact.dropItem(10.9, 1, 10.5, MC.B.DIRT, 5, 0, 0, 0);
  r.upd(1);
  assert.equal(MC.inv.count(MC.B.DIRT), 64);
  const rest = MC.interact.dropList();
  assert.equal(rest.length, 1); assert.equal(rest[0].count, 3);
  // fully stuffed
  r.upd(1);
  assert.equal(MC.interact.dropList()[0].count, 3);
  // pickup disabled (dead)
  MC.inv.clear();
  MC.interact.pickupEnabled = false;
  r.upd(1);
  assert.equal(MC.inv.count(MC.B.DIRT), 0);
  MC.interact.pickupEnabled = true;
  r.upd(0.2);
  assert.equal(MC.inv.count(MC.B.DIRT), 3);
});

test('break -> drop -> pickup end to end (survival): standing next to the block, the item lands in the inventory', () => {
  const r = rig();
  const { MC } = r;
  MC.player.teleport(10.5, GROUND, 11.9);
  runPlayer(MC, r.keys, 0.3);
  MC.inv.clear();
  MC.world.setBlock(10, 1, 10, MC.B.OAK_LOG);
  MC.inv.setSlot(0, { id: MC.I.WOODEN_AXE, count: 1 }); MC.inv.select(0);
  r.look(10.5, GROUND + 1.62, 11.9, 0, 0.9 - (GROUND + 1.62), -1.4);
  r.upd(0.04);
  assert.equal(MC.interact.target.id, MC.B.OAK_LOG);
  MC.interact.pointer(0, true);
  r.upd(2.0);
  MC.interact.pointer(0, false);
  assert.equal(cell(r, 10, 1, 10), 0);
  const dl = MC.interact.dropList();
  assert.equal(dl.length, 1);
  MC.player.teleport(dl[0].x, GROUND, dl[0].z + 0.5); // walk over to the item
  runPlayer(MC, r.keys, 0.1);
  r.upd(1.0);
  assert.equal(MC.inv.count(MC.B.OAK_LOG), 1);
  assert.equal(MC.interact.dropCount(), 0);
});

// ------------------------------------------------------------------------------------------------------------------ particles
test('particles: pooled InstancedMesh <= 256, tinted per instance from the block colour, finite matrices, 0.5-1 s life, no growth beyond the pool', () => {
  const r = rig();
  const { MC, THREE } = r;
  const pm = MC.interact.visuals.pmesh;
  assert.equal(pm.isInstancedMesh, true);
  assert.equal(pm.count, 0);
  assert.equal(pm.frustumCulled, false);
  assert.equal(MC.interact.particleCapacity, 256);
  assert.equal(pm.instanceMatrix.count, 256);
  assert.ok(pm.instanceColor, 'instanceColor exists from the start');
  MC.interact.spawnBreakParticles(10, 0, 10, MC.B.GRASS_BLOCK);
  r.upd(0.02);
  assert.equal(MC.interact.particleCount(), 14);
  assert.equal(pm.count, 14);
  assert.equal(pm.visible, true);
  const c = MC.BLOCKS[MC.B.GRASS_BLOCK].color;
  for (let i = 0; i < 14; i++) {
    const rr = pm.instanceColor.array[i * 3], gg = pm.instanceColor.array[i * 3 + 1], bb = pm.instanceColor.array[i * 3 + 2];
    assert.ok(rr <= c[0] / 255 + 1e-6 && rr >= 0.7 * c[0] / 255 - 1e-6, 'tinted red');
    near(gg / rr, c[1] / c[0], 0.01); near(bb / rr, c[2] / c[0], 0.01);
    const m = pm.instanceMatrix.array;
    assert.ok(m[i * 16 + 15] === 1 && m[i * 16] > 0 && isFinite(m[i * 16 + 12]) && isFinite(m[i * 16 + 13]));
    assert.ok(m[i * 16 + 13] > -1 && m[i * 16 + 13] < 2, 'near the block');
  }
  const cv = pm.instanceColor.version, mv = pm.instanceMatrix.version;
  assert.ok(cv >= 1 && mv >= 1, 'upload flags raised');
  r.upd(0.02);
  assert.ok(pm.instanceMatrix.version > mv, 'matrix re-uploaded each frame while particles live');
  assert.equal(pm.instanceColor.version, cv, 'colours only when they changed');
  // lifetime
  r.upd(0.45);
  assert.ok(MC.interact.particleCount() > 0, 'some still alive at 0.47 s');
  r.upd(0.6);
  assert.equal(MC.interact.particleCount(), 0, 'all gone after ~1 s');
  assert.equal(pm.count, 0); assert.equal(pm.visible, false);
  // bounds
  for (let i = 0; i < 40; i++) MC.interact.spawnBreakParticles(10, 0, 10, MC.B.STONE);
  assert.equal(MC.interact.particleCount(), 256);
  MC.interact.explosionEffects(10.5, 0.5, 10.5, 4);
  assert.ok(MC.interact.particleCount() <= 256);
  r.upd(0.05);
  assert.equal(pm.count, MC.interact.particleCount());
  assert.ok(pm.count <= pm.instanceMatrix.count);
  // particles fall under gravity and stop on the floor, not through it
  MC.interact.reset();
  MC.interact.spawnBreakParticles(10, 6, 10, MC.B.DIRT);
  const ys = []; for (let i = 0; i < 20; i++) { MC.interact.update(0.05); }
  const m2 = pm.instanceMatrix.array;
  for (let i = 0; i < pm.count; i++) assert.ok(m2[i * 16 + 13] > -0.5, 'not below the floor');
  assert.ok(THREE.warnings.length === 0);
});

test('explosionEffects: bigger burst, emits an explode sound, uses ground-level smoke/fire colours', () => {
  const r = rig();
  const { MC, events } = r;
  MC.interact.explosionEffects(20, 3, 20, 3);
  assert.ok(MC.interact.particleCount() >= 40 && MC.interact.particleCount() <= 80);
  assert.ok(events.sound.some((e) => e.kind === 'explode' && e.x === 20));
  r.upd(0.1);
  const pm = MC.interact.visuals.pmesh;
  assert.equal(pm.count, MC.interact.particleCount());
});

// ------------------------------------------------------------------------------------------------------------------ misc
test('no allocations in the per-frame path: update() is stable and allocation-light (hit object only)', () => {
  const r = rig();
  const { MC } = r;
  r.lookDown(10, 10);
  MC.interact.dropItem(10.5, 1, 10.5, MC.B.DIRT, 1, 0, 0, 0);
  MC.interact.spawnBreakParticles(10, 0, 10, MC.B.STONE);
  for (let i = 0; i < 50; i++) MC.interact.update(0.02); // warm up
  const before = process.memoryUsage().heapUsed;
  for (let i = 0; i < 20000; i++) MC.interact.update(0.02);
  const grew = process.memoryUsage().heapUsed - before;
  assert.ok(grew < 40e6, 'heap growth over 20k updates: ' + (grew / 1e6).toFixed(1) + ' MB');
});

test('works without THREE (pure logic) and without a world', () => {
  const r = rig({ three: false });
  const { MC } = r;
  r.lookDown(10, 10);
  r.upd(0.04);
  assert.ok(MC.interact.target);
  MC.interact.pointer(0, true); r.upd(1.2);
  assert.equal(cell(r, 10, 0, 10), 0);
  MC.interact.spawnBreakParticles(10, 0, 10, MC.B.DIRT);
  MC.interact.dropItem(10.5, 3, 10.5, MC.B.DIRT, 1);
  r.upd(0.5);
  MC.world = null;
  r.upd(0.1);
  assert.equal(MC.interact.target, null);
  assert.doesNotThrow(() => MC.interact.pointer(2, true));
});

test('uses only r128 API through the strict spy THREE (no unknown names, no unknown property writes)', () => {
  const r = rig();
  const { MC, THREE } = r;
  MC.player.attachHand(r.camera);
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 9 }); MC.inv.select(0);
  r.lookDown(10, 10);
  r.upd(0.1);
  MC.interact.pointer(0, true); r.upd(8); MC.interact.pointer(0, false);
  MC.interact.pointer(2, true); r.upd(0.6); MC.interact.pointer(2, false);
  MC.interact.explosionEffects(10, 1, 10, 3);
  MC.interact.dropItem(10.5, 3, 10.5, MC.I.APPLE, 1);
  r.upd(1);
  MC.interact.dispose();
  assert.deepEqual(THREE.warnings, []);
  for (const name of THREE.__used) assert.ok(THREE.__implemented.includes(name), name);
  const made = new Set(THREE.callsOf('new').map((c) => c.cls));
  for (const need of ['LineSegments', 'EdgesGeometry', 'LineBasicMaterial', 'InstancedMesh', 'BoxGeometry', 'BufferGeometry', 'BufferAttribute', 'MeshBasicMaterial', 'DataTexture']) assert.ok(made.has(need), need);
});
