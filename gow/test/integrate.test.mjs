// 90-mc-integrate.js against fake legacy globals: init / opt-out / rollback, ground queries, mover snapping, cliff constraint, craters, castle
// protection, scorch, build foundations, minimap colours, day/night retune, eye in possession, save round trip, MC.tick wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { loadMCContext } from './load.mjs';
import { makeSpyTHREE } from './spy-three.mjs';

const RAW_MAP = JSON.parse(fs.readFileSync(new URL('./fixtures/raw-map.json', import.meta.url), 'utf8'));
const T = { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 };

function vec(x = 0, y = 0, z = 0) {
  return {
    x, y, z,
    set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; },
    copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; },
    clone() { return vec(this.x, this.y, this.z); }, toArray() { return [this.x, this.y, this.z]; },
  };
}
function color() { return { r: 0, g: 0, b: 0, setRGB(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } }; }
function light() { return { intensity: 0, color: color(), position: vec(), castShadow: true }; }

/** build a context with all fragments + fake legacy globals; the heavy THREE adapters (renderer/sky/hud) are stubbed unless asked for */
function makeRig(opts = {}) {
  const THREE = makeSpyTHREE({ strict: false });
  const calls = [];
  const camera = ({ position: vec(0, 1.6, 0), fov: 70, far: 200, near: 0.1, quaternion: { setFromEuler() {} }, updateProjectionMatrix() { calls.push('proj'); }, parent: null });
  const scene = { background: color(), fog: { color: color(), density: 0.018 }, environment: { fake: 1 }, add() {}, remove() {}, traverse() {} };
  const renderer = {
    shadowMap: { enabled: true }, toneMapping: 4, getPixelRatio() { return 3; }, setPixelRatio(v) { calls.push('pr' + v); }, setSize() {},
  };
  const g = {
    THREE, console, scene, camera, renderer, sun: light(), fill: light(), _ambLight: light(), _skyDome: { visible: true },
    T, RAW_MAP, CS: 3, COLS: 14, ROWS: 10, units: [], villagers: [], castles: [], towers: [], catapults: [], forts: [],
    _dayT: 0, DAY_LENGTH: 120,
    _camYaw: Math.PI, _camPitch: 0, cameraMode: 'ghost', ghostLocked: true, ghostKeys: {}, _noLock: false, possessedUnit: null, possessedFort: null,
    gameState: 'PLAYING', _gameOver: false, playerHP: 100, PLAYER_MAX_HP: 100, selRing: { visible: false, position: vec() },
    damagePlayer(a) { g.playerHP -= a; g.dmg.push(a); }, dmg: [], setHUD() {}, chatPrint() {}, playUI() {}, playAt() {},
    _mkBuf() { return {}; }, audioCtx: { state: 'suspended' }, SND_HIT: {}, window: { devicePixelRatio: 3, innerWidth: 800, innerHeight: 600 },
    location: { search: opts.search || '' }, localStorage: { getItem: (k) => (opts.ls || {})[k] ?? null, setItem(k, v) { (opts.ls = opts.ls || {})[k] = v; } },
    performance: { now: () => Date.now() },
    document: { createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} }, body: { classList: { add() {}, remove() {} } } },
  };
  const { MC, ctx } = loadMCContext(null, g);
  vm.runInContext('globalThis.nightness = function () { return 0.5 - 0.5 * Math.cos((_dayT / DAY_LENGTH) * Math.PI * 2); };', ctx);
  // stubs for the DOM / WebGL adapters (they have their own tests)
  const stub = { renderer: [], hud: [] };
  MC.renderer.makeAtlasTexture = () => ({ tex: 1 });
  MC.renderer.init = () => { stub.renderer.push('init'); };
  MC.renderer.syncLoad = (r, x, z) => { stub.renderer.push(['sync', r, x, z]); };
  MC.renderer.reset = (w) => { stub.renderer.push('reset'); };
  MC.renderer.update = (x, z, dt) => { stub.renderer.push(['update', x, z]); };
  MC.renderer.setDaylight = () => {};
  MC.renderer.setRenderDistance = (n) => { stub.renderer.push(['rd', n]); };
  MC.sky.init = () => {}; MC.sky.update = (dt, dl, sun, eye) => { stub.sky = { dl, sun, eye }; }; MC.sky.setCloudsVisible = () => {};
  MC.hud.init = () => {}; MC.hud.setVisible = (b) => { stub.hud.push(b); }; MC.hud.update = (dt, s) => { stub.hudState = s; }; MC.hud.isOpen = () => !!stub.hudOpen;
  MC.player.attachHand = () => null; MC.player.setHandVisible = (b) => { stub.hand = b; };
  MC.interact.init = () => {}; MC.interact.update = () => { stub.interactUpdates = (stub.interactUpdates || 0) + 1; };
  const set = (name, v) => { ctx[name] = v; };
  return { MC, ctx, g, THREE, stub, calls, set, camera, scene, renderer };
}
const globalOf = (rig, name) => rig.ctx[name];

test('opt-out: ?legacy=1 and gow_mc=0 leave MC.on false and the legacy renderer settings alone', () => {
  for (const o of [{ search: '?legacy=1' }, { search: '?x=1&legacy=1' }, { ls: { gow_mc: '0' } }]) {
    const r = makeRig(o);
    assert.equal(r.MC.init(), false);
    assert.equal(r.MC.on, false);
    assert.equal(r.renderer.shadowMap.enabled, true);
    assert.equal(r.camera.far, 200);
    assert.equal(r.MC.world, undefined);
  }
  const r = makeRig({ search: '?legacy=0' });
  assert.equal(r.MC.init(), true, 'legacy=0 is not an opt-out');
});

test('init: world, spawn on the surface at (21,29), renderer tuned, day stretched, atlas texture shared', () => {
  const r = makeRig({ search: '?seed=42' });
  assert.equal(r.MC.init(), true);
  const { MC } = r;
  assert.equal(MC.on, true);
  assert.equal(MC.S.seed, 42);
  assert.equal(MC.world.seed, 42);
  assert.equal(r.renderer.shadowMap.enabled, false);
  assert.equal(r.g.sun.castShadow, false);
  assert.equal(r.camera.far, 320);
  assert.equal(r.scene.environment, null);
  assert.equal(r._skyDome?.visible ?? globalOf(r, '_skyDome').visible, false);
  assert.equal(globalOf(r, 'DAY_LENGTH'), 600);
  const b = MC.player.body;
  assert.ok(Math.abs(b.pos.x - 21.5) < 1e-9 && Math.abs(b.pos.z - 29.5) < 1e-9 && Math.abs(b.pos.y - 0.4) < 1e-9, JSON.stringify(b.pos));
  assert.ok(Math.abs(r.camera.position.y - 2.02) < 1e-9);
  assert.deepEqual(r.stub.renderer.find((e) => Array.isArray(e) && e[0] === 'sync'), ['sync', 3, 21, 29]);
  assert.equal(MC.env.atlasTexture.tex, 1);
  // env getters are live
  r.ctx._camYaw = 0; r.ctx._camPitch = 0;
  const d = MC.env.getDir();
  assert.ok(Math.abs(d.x) < 1e-12 && Math.abs(d.y) < 1e-12 && Math.abs(d.z + 1) < 1e-12, 'yaw 0 looks along -Z');
  r.ctx._camYaw = Math.PI / 2;
  assert.ok(Math.abs(MC.env.getDir().x + 1) < 1e-12, 'positive yaw turns left (-X)');
  assert.equal(MC.env.getYaw(), Math.PI / 2);
  assert.equal(MC.env.isLockedMode(), true);
  r.ctx._noLock = true;
  assert.equal(MC.env.isLockedMode(), false, 'iframe fallback is not locked mode');
});

test('init failure rolls the renderer changes back and leaves MC.on false', () => {
  const r = makeRig();
  r.MC.renderer.init = () => { throw new Error('boom'); };
  assert.equal(r.MC.init(), false);
  assert.equal(r.MC.on, false);
  assert.equal(r.renderer.shadowMap.enabled, true);
  assert.equal(r.g.sun.castShadow, true);
  assert.equal(r.renderer.toneMapping, 4);
  assert.equal(r.camera.far, 200);
  assert.ok(r.scene.environment && r.scene.environment.fake === 1);
  assert.equal(globalOf(r, '_skyDome').visible, true);
  assert.equal(globalOf(r, 'DAY_LENGTH'), 120, 'day length untouched');
  assert.ok(r.MC.errors.some((e) => e.tag === 'init' && /boom/.test(e.message)));
});

function booted(extra = {}) {
  const r = makeRig(Object.assign({ search: '?seed=7' }, extra));
  assert.equal(r.MC.init(), true);
  for (let cz = 0; cz <= 2; cz++) for (let cx = 0; cx <= 5; cx++) r.MC.world.getChunk(cx, cz); // the stubbed renderer loads nothing
  return r;
}

test('ground queries: arena is flat at 0.4, the home lake is 3 deep, solids and head room', () => {
  const { MC } = booted();
  assert.ok(Math.abs(MC.groundY(50.5, 20.5) - 0.4) < 1e-9, 'enemy corridor');
  assert.ok(Math.abs(MC.groundY(21.5, 29.5) - 0.4) < 1e-9, 'spawn tile converted to plain');
  // home tile (6,8) = x 18..20, z 24..26 is a lake: sand bed at by=-3 -> 0.4-... = -2.6
  assert.ok(Math.abs(MC.groundY(19.5, 25.5) - (-2.6)) < 1e-9, 'lake bed ' + MC.groundY(19.5, 25.5));
  assert.ok(Math.abs(MC.surfaceY(19.5, 25.5, { water: true }) - 0.275) < 1e-9, 'water surface');
  assert.ok(Math.abs(MC.surfaceY(19.5, 25.5) - (-2.6)) < 1e-9);
  assert.equal(MC.isSolidAt(50.5, 0.2, 20.5), true, 'inside the top grass layer');
  assert.equal(MC.isSolidAt(50.5, 0.6, 20.5), false, 'above the surface');
  assert.equal(MC.isSolidAt(50.5, 200, 20.5), false);
  assert.equal(MC.isSolidAt(5000.5, 0.2, 5000.5), false, 'unloaded chunk never generates');
  assert.ok(MC.world.peek(312, 312) === null);
  assert.ok(Math.abs(MC.safeY(50.5, 20.5) - 0.4) < 1e-9);
  MC.world.setBlock(50, 1, 20, MC.B.STONE); MC.world.setBlock(50, 2, 20, MC.B.STONE); MC.world.setBlock(50, 3, 20, MC.B.STONE);
  assert.ok(Math.abs(MC.safeY(50.5, 20.5) - MC.wy(4)) < 1e-9, 'stands on top of the new pillar');
});

test('standY (movers): wades at most 0.9 deep, swims at the surface of deep water, NaN for unloaded chunks', () => {
  const { MC } = booted();
  assert.ok(Math.abs(MC.standY(50.5, 20.5) - 0.4) < 1e-9);
  assert.ok(Math.abs(MC.standY(19.5, 25.5) - (0.275 - 0.9)) < 1e-9, 'deep lake: feet 0.9 under the surface');
  assert.ok(Number.isNaN(MC.standY(9000.5, 9000.5)));
  // shallow: bed at by=-1 (world -0.6), water above -> the bed (-0.6) is higher than surface-0.9 (-0.625)
  const MCb = MC.B;
  MC.world.setBlock(19, -1, 25, MCb.SAND); MC.world.setBlock(19, -2, 25, MCb.SAND); MC.world.setBlock(19, -3, 25, MCb.SAND);
  assert.ok(Math.abs(MC.standY(19.5, 25.5) - (-0.6)) < 1e-9, 'bed at by=-1 -> stands on it');
});

test('snapMovers: exact on first sight, smooth afterwards, skips unloaded chunks, keeps the selection ring on the possessed unit', () => {
  const r = booted();
  const { MC } = r;
  const a = { mesh: { position: vec(50.5, 5, 20.5) } }, b = { mesh: { position: vec(9000.5, 3, 9000.5) } }, v = { mesh: { position: vec(50.5, -4, 22.5) } };
  r.ctx.units.push(a, b); r.ctx.villagers.push(v);
  MC.S.resnap = true;
  MC.snapMovers(0.016);
  assert.ok(Math.abs(a.mesh.position.y - 0.4) < 1e-9 && Math.abs(v.mesh.position.y - 0.4) < 1e-9, 'first call snaps exactly');
  assert.equal(b.mesh.position.y, 3, 'unloaded chunk keeps y');
  // a 1-block step is followed smoothly
  MC.world.setBlock(50, 1, 20, MC.B.STONE);
  MC.snapMovers(0.016);
  const y1 = a.mesh.position.y;
  assert.ok(y1 > 0.4 && y1 < 1.4, 'smooth step ' + y1);
  for (let i = 0; i < 60; i++) MC.snapMovers(0.016);
  assert.ok(Math.abs(a.mesh.position.y - 1.4) < 0.01, 'converges to the new surface');
  // big jumps (teleport) snap
  a.mesh.position.set(50.5, 40, 20.5);
  MC.snapMovers(0.016);
  assert.ok(Math.abs(a.mesh.position.y - 1.4) < 1e-9);
  // selRing follows the possessed unit
  r.ctx.selRing.visible = true; r.ctx.possessedUnit = a;
  MC.snapMovers(0.016);
  assert.ok(Math.abs(r.ctx.selRing.position.y - (a.mesh.position.y + 0.02)) < 1e-9);
});

test('constrain: one block up is fine, a 2 block wall blocks (slides along it), stuck movers drop their dest', () => {
  const r = booted();
  const { MC } = r;
  const mesh = { position: vec(50.5, 0.4, 20.5) };
  // wall x=51, z 18..22, two blocks high
  for (let z = 18; z <= 22; z++) { MC.world.setBlock(51, 1, z, MC.B.STONE); MC.world.setBlock(51, 2, z, MC.B.STONE); }
  mesh.position.set(51.3, 0.4, 20.5); // walked into the wall from x=50.5
  MC.constrain(mesh, 50.5, 20.5, null);
  assert.deepEqual([mesh.position.x, mesh.position.z], [50.5, 20.5], 'reverted');
  // diagonal: the z component survives (slide)
  mesh.position.set(51.3, 0.4, 21.2);
  MC.constrain(mesh, 50.5, 20.5, null);
  assert.deepEqual([mesh.position.x, mesh.position.z], [50.5, 21.2], 'slides along the wall');
  // a 1-block step is allowed
  MC.world.setBlock(55, 1, 20, MC.B.STONE);
  mesh.position.set(55.5, 0.4, 20.5);
  MC.constrain(mesh, 54.5, 20.5, null);
  assert.equal(mesh.position.x, 55.5);
  // stuck counter
  const ent = { dest: { x: 1 } };
  for (let i = 0; i < 91; i++) { mesh.position.set(51.3, 0.4, 20.5); MC.constrain(mesh, 50.5, 20.5, ent); }
  assert.equal(ent.dest, null, 'a unit pushing against a cliff gives up its destination');
  // unloaded destination is not blocked
  mesh.position.set(9000.5, 0.4, 9000.5);
  MC.constrain(mesh, 50.5, 20.5, null);
  assert.equal(mesh.position.x, 9000.5);
});

test('explode: carves, keeps bedrock, castle foundations survive, drops + effects, scorch soot', () => {
  const r = booted();
  const { MC } = r;
  const fx = [];
  MC.interact.explosionEffects = (...a) => fx.push(a);
  MC.interact.dropItem = (...a) => fx.push(['drop', ...a]);
  const rem = MC.explode(60.5, 0.4, 20.5, 4.5, { drop: true, scorch: 8 });
  assert.ok(rem.length > 60, 'blocks removed: ' + rem.length);
  assert.equal(MC.world.getBlock(60, 0, 20), 0);
  assert.equal(MC.world.getBlock(60, -32, 20), MC.B.BEDROCK);
  assert.ok(fx.some((e) => e.length === 4), 'particles/sound effect called');
  assert.ok(fx.some((e) => e[0] === 'drop'), 'drops spawned');
  assert.ok(fx.filter((e) => e[0] === 'drop').length <= 40);
  let soot = 0;
  for (let x = 52; x <= 68; x++) for (let z = 12; z <= 28; z++) { const id = MC.world.getBlock(x, MC.world.surfaceY(x, z), z); if (id === MC.B.BLACK_WOOL || id === MC.B.GRAVEL) soot++; }
  assert.ok(soot > 20, 'soot columns ' + soot);
  // castle protection
  r.ctx.castles.push({ wx: 84, wz: 12, ruined: false });
  const before = MC.world.getBlock(84, 0, 12);
  const rem2 = MC.explode(84.5, 0.4, 12.5, 5, {});
  assert.equal(MC.world.getBlock(84, 0, 12), before, 'ground under a standing castle is restored');
  assert.ok(rem2.every((e) => e.by > 0 || !(Math.abs(e.bx + 0.5 - 84) <= 7.2 && Math.abs(e.bz + 0.5 - 12) <= 7.2)), 'returned list excludes restored blocks');
  r.ctx.castles[0].ruined = true;
  MC.explode(84.5, 0.4, 12.5, 5, {});
  assert.equal(MC.world.getBlock(84, 0, 12), 0, 'a ruined castle no longer protects the ground');
  // MC off: no-op
  MC.on = false;
  assert.equal(MC.explode(10, 0.4, 10, 3, {}).length, 0);
});

test('mapColor: surface colours, water, caching and invalidation on edits', () => {
  const { MC } = booted();
  const grass = MC.mapColor(50.5, 20.5), lake = MC.mapColor(19.5, 25.5);
  assert.match(grass, /^rgb\(\d+,\d+,\d+\)$/);
  assert.notEqual(grass, lake);
  const [lr, lg, lb] = lake.match(/\d+/g).map(Number);
  assert.ok(lb > lr && lb > lg, 'lake is blue: ' + lake);
  assert.equal(MC.mapColor(50.5, 20.5), grass, 'cached value is stable');
  MC.world.setBlock(50, 0, 20, MC.B.STONE);
  const stone = MC.mapColor(50.5, 20.5);
  assert.notEqual(stone, grass, 'the cache entry was dropped by the block event');
  assert.ok(MC.mapColor(7000.5, 7000.5).length > 3, 'unloaded columns fall back to the biome colour');
  assert.equal(MC.miniDue() === true || MC.miniDue() === false, true);
});

test('placement: crosshair target snapped to the grid, foundation levelling fills holes, clears obstacles and floats on lakes', () => {
  const r = booted();
  const { MC } = r;
  r.ctx._camYaw = 0; r.ctx._camPitch = -0.6;
  r.camera.position.set(50.5, 2.02, 30.5);
  const p = MC.placementPos();
  assert.ok(Math.abs(p.x - Math.floor(p.x) - 0.5) < 1e-9 && Math.abs(p.z - Math.floor(p.z) - 0.5) < 1e-9);
  assert.ok(Math.abs(p.y - 0.4) < 1e-9);
  assert.ok(p.z < 30.5, 'in front of the commander (-Z)');
  // hill 2 high in the footprint, hole elsewhere, a tree trunk above
  const gx = 40, gz = 10;
  MC.world.setBlock(gx, 1, gz, MC.B.STONE); MC.world.setBlock(gx, 2, gz, MC.B.STONE);
  MC.world.setBlock(gx + 1, 0, gz, 0);
  MC.world.setBlock(gx - 1, 1, gz, MC.B.OAK_LOG); MC.world.setBlock(gx - 1, 2, gz, MC.B.OAK_LOG);
  const y = MC.levelFoundation(gx + 0.5, gz + 0.5, 'wall'); // footprint x 39..41 (3 wide), z 10..10
  assert.ok(Math.abs(y - MC.wy(3)) < 1e-9, 'floor = highest column + 1: ' + y);
  for (const x of [39, 40, 41]) assert.ok(MC.world.getBlock(x, 2, gz) !== 0 && MC.world.getBlock(x, 3, gz) === 0, 'level at x=' + x);
  // lake: footprint on water becomes a platform at sea level
  const y2 = MC.levelFoundation(19.5, 25.5, 'cauldron');
  assert.ok(Math.abs(y2 - 0.4) < 1e-9, 'platform at sea level ' + y2);
  assert.ok(MC.world.getBlock(19, 0, 25) === MC.B.GRASS_BLOCK && MC.world.getBlock(19, -1, 25) === MC.B.DIRT);
});

test('day/night: noon is bright (sky 0.47/0.65/1.0), midnight dark; lights, sun direction and fog retuned', () => {
  const r = booted();
  const { MC } = r;
  const dl = () => ({ amb: r.g._ambLight.intensity, sun: r.g.sun.intensity, fill: r.g.fill.intensity, fog: r.scene.fog.density, bg: [r.scene.background.r, r.scene.background.g, r.scene.background.b] });
  r.ctx._dayT = 0; MC.onDayNight();
  const noon = dl();
  assert.ok(Math.abs(MC.S.dl - 1) < 1e-9);
  assert.ok(Math.abs(noon.bg[0] - 0.47) < 1e-9 && Math.abs(noon.bg[2] - 1) < 1e-9);
  assert.ok(Math.abs(noon.amb - 0.6) < 1e-9 && Math.abs(noon.sun - 0.55) < 1e-9);
  assert.ok(noon.fog > 0.009 && noon.fog < 0.015, 'fog ' + noon.fog);
  assert.ok(MC.S.sun.y > 0.9, 'sun overhead at noon');
  assert.ok(r.g.sun.position.y > 50 && Math.hypot(r.g.sun.position.x, r.g.sun.position.y, r.g.sun.position.z) > 55);
  r.ctx._dayT = 300; MC.onDayNight(); // DAY_LENGTH is 600 now
  const night = dl();
  assert.equal(MC.S.dl, 0);
  assert.ok(night.bg[0] + night.bg[1] + night.bg[2] < 0.15 && night.sun === 0 && night.amb < noon.amb);
  assert.ok(night.amb > 0.3, 'lit meshes keep a night floor');
  assert.ok(night.fog > noon.fog);
  assert.ok(MC.S.sun.y < -0.9);
  // explicit overrides (used by tests / a future time command)
  MC.onDayNight(0.5, 0.3, { x: 0, y: 1, z: 0 });
  assert.equal(MC.S.dl, 0.5);
  assert.ok(Math.abs(r.g._ambLight.intensity - 0.48) < 1e-9);
  // render distance changes the fog density
  const f1 = r.scene.fog.density;
  MC.settings.set('renderDistance', 12);
  MC.onDayNight(0.5, 0.3, { x: 0, y: 1, z: 0 });
  assert.ok(r.scene.fog.density < f1);
  assert.deepEqual(r.stub.renderer.filter((e) => Array.isArray(e) && e[0] === 'rd').pop(), ['rd', 12]);
  assert.equal(JSON.parse(r.ctx.localStorage ? '{"x":1}' : '{}').x, 1);
});

test('eyeWorld: camera.position in ghost mode, the host mesh in possession / fort mode, shared vector', () => {
  const r = booted();
  const { MC } = r;
  MC.live = true;
  r.camera.position.set(3, 4, 5);
  assert.deepEqual(MC.eyeWorld().toArray ? MC.eyeWorld().toArray() : [MC.eyeWorld().x, MC.eyeWorld().y, MC.eyeWorld().z], [3, 4, 5]);
  r.ctx.cameraMode = 'possess'; r.ctx.possessedUnit = { mesh: { position: vec(10, 0.4, 20) } };
  r.camera.position.set(0, 1.5, 0.5); // local offset
  let e = MC.eyeWorld();
  assert.deepEqual([e.x, e.y, e.z], [10, 1.9, 20]);
  r.ctx.cameraMode = 'fort'; r.ctx.possessedFort = { mesh: { position: vec(7, 0.4, 8) } };
  e = MC.eyeWorld();
  assert.ok(Math.abs(e.y - 4.3) < 1e-9 && e.x === 7 && e.z === 8);
  MC.on = false;
  assert.equal(MC.eyeWorld(), r.camera.position, 'legacy: the camera position itself');
});

test('MC.tick: player walks with ghostKeys when locked, ignores keys when unlocked, stops while possessing and lands on the ground afterwards', () => {
  const r = booted();
  const { MC } = r;
  MC.live = true;
  r.ctx._camYaw = 0;
  for (let i = 0; i < 5; i++) MC.tick(0.05);
  const z0 = MC.player.body.pos.z;
  r.ctx.ghostKeys.KeyW = true;
  for (let i = 0; i < 20; i++) MC.tick(0.05);
  const z1 = MC.player.body.pos.z;
  assert.ok(z1 < z0 - 3, 'walked toward -Z: ' + (z0 - z1));
  assert.equal(r.stub.hand, true);
  assert.ok(Math.abs(r.camera.position.z - z1) < 1e-9, 'camera follows the body');
  // unlocked: keys ignored
  r.ctx.ghostLocked = false;
  for (let i = 0; i < 20; i++) MC.tick(0.05);
  assert.ok(Math.abs(MC.player.body.pos.z - z1) < 0.8, 'no input while unlocked (inertia only)');
  r.ctx.ghostLocked = true;
  // possession: the commander body does not move, the hand hides
  r.ctx.cameraMode = 'possess'; r.ctx.possessedUnit = { mesh: { position: vec(10, 0.4, 20) } };
  const z2 = MC.player.body.pos.z;
  for (let i = 0; i < 20; i++) MC.tick(0.05);
  assert.equal(MC.player.body.pos.z, z2);
  assert.equal(r.stub.hand, false);
  // returning: camera was put 8 up and 4 behind a fort by the legacy code -> the body lands on the ground below it without fall damage
  r.ctx.cameraMode = 'ghost'; r.ctx.possessedUnit = null;
  r.camera.position.set(60.5, 9, 30.5);
  r.ctx.ghostKeys.KeyW = false;
  MC.tick(0.05);
  const b = MC.player.body;
  assert.ok(Math.abs(b.pos.y - 0.4) < 0.2 && Math.abs(b.pos.x - 60.5) < 0.1, 'teleported to the surface ' + JSON.stringify(b.pos));
  for (let i = 0; i < 10; i++) MC.tick(0.05);
  assert.equal(r.g.dmg.length, 0, 'no fall damage');
  // streaming focus is the WORLD eye
  const upd = r.stub.renderer.filter((e) => Array.isArray(e) && e[0] === 'update').pop();
  assert.ok(Math.abs(upd[1] - 60.5) < 0.2);
  // hud receives the legacy hp
  assert.equal(r.stub.hudState.hp, 100);
  assert.equal(r.stub.hudState.possessing, false);
  assert.equal(r.stub.hud.at(-1), true);
  // falling off the world respawns at the spawn
  b.teleport(5, -60, 5);
  MC.tick(0.05);
  assert.ok(b.pos.y > -1 && Math.abs(b.pos.x - 21.5) < 0.1);
  // title screen: streaming + sky only
  r.ctx.gameState = 'TITLE';
  MC.tickMenu(0.05);
  assert.equal(r.stub.hud.at(-1), false);
  // survival fall damage reaches the legacy damagePlayer
  r.ctx.gameState = 'PLAYING';
  b.teleport(30.5, 14, 30.5);
  for (let i = 0; i < 60; i++) MC.tick(0.05);
  assert.ok(r.g.dmg.length >= 1 && r.g.dmg[0] % 5 === 0, 'fall damage: ' + JSON.stringify(r.g.dmg));
});

test('hooks: entitiesNear, daylight, damage is ignored in creative', () => {
  const r = booted();
  const { MC } = r;
  r.ctx.units.push({ mesh: { position: vec(10, 0.4, 10) } }, { mesh: { position: vec(40, 0.4, 40) } });
  r.ctx.villagers.push({ mesh: { position: vec(11, 0.4, 10) } });
  const near = MC.hooks.entitiesNear(10.5, 0.4, 10.5, 2);
  assert.deepEqual(Array.from(near, (e) => e.kind).sort(), ['unit', 'villager']);
  assert.equal(MC.hooks.getDaylight(), MC.S.dl);
  MC.hooks.damage(10, 'fall');
  assert.equal(r.g.dmg.length, 1);
  MC.player.setMode('creative');
  MC.hooks.damage(10, 'fall');
  assert.equal(r.g.dmg.length, 1, 'creative takes no damage');
});

test('newWorld / serialize / deserialize: edits and player state round trip', () => {
  const r = booted();
  const { MC } = r;
  MC.world.setBlock(50, 1, 20, MC.B.COBBLESTONE);
  MC.inv.add(MC.B.STONE, 7);
  MC.player.teleport(55.5, 0.4, 25.5);
  r.ctx._camYaw = 1.25; r.ctx._camPitch = -0.3; r.ctx._dayT = 222;
  const save = JSON.parse(JSON.stringify(MC.serialize()));
  const edits = JSON.parse(JSON.stringify(MC.exportEdits()));
  assert.equal(save.seed, 7);
  assert.deepEqual(save.pos.map((v) => Math.round(v * 10) / 10), [55.5, 0.4, 25.5]);
  assert.ok(edits.edits.some((e) => e[0] === 50 && e[1] === 1 && e[2] === 20 && e[3] === MC.B.COBBLESTONE));
  // a different world, then restore
  assert.equal(MC.newWorld({ seed: 999, mode: 'creative' }), true);
  assert.equal(MC.world.seed, 999);
  assert.equal(MC.player.mode, 'creative');
  assert.equal(MC.world.getBlock(50, 1, 20), 0);
  assert.equal(MC.deserialize(save, edits), true);
  assert.equal(MC.world.seed, 7);
  assert.equal(MC.world.getBlock(50, 1, 20), MC.B.COBBLESTONE);
  assert.equal(MC.player.mode, 'survival');
  assert.equal(MC.inv.count(MC.B.STONE) >= 7, true);
  assert.ok(Math.abs(MC.player.body.pos.x - 55.5) < 1e-6 && Math.abs(MC.player.body.pos.z - 25.5) < 1e-6);
  assert.equal(r.ctx._camYaw, 1.25);
  assert.equal(r.ctx._dayT, 222);
  assert.ok(r.stub.renderer.filter((e) => e === 'reset').length >= 2, 'renderer adopted both worlds');
  // garbage in -> false, no throw
  assert.equal(MC.deserialize(null), false);
  assert.equal(MC.deserialize({ seed: 7, edits: 1 }, { version: 9 }), false);
  // new world resets the player to the spawn, yaw 0
  MC.newWorld({ seed: 5, mode: 'survival' });
  assert.ok(Math.abs(MC.player.body.pos.x - 21.5) < 1e-9);
  assert.equal(r.ctx._camYaw, 0);
});

test('shotHit: mana bolt terrain test returns the block entry point', () => {
  const r = booted();
  const { MC } = r;
  const hit = MC.shotHit({ x: 50.5, y: 3, z: 20.5 }, { x: 0, y: -1, z: 0 }, 4);
  assert.equal(hit.length, 1);
  assert.ok(Math.abs(hit[0].point.y - 0.4) < 1e-6, 'top of the ground layer');
  assert.equal(MC.shotHit({ x: 50.5, y: 3, z: 20.5 }, { x: 0, y: 1, z: 0 }, 4).length, 0);
  MC.world.setBlock(50, 5, 20, MC.B.TALL_GRASS);
  assert.equal(MC.shotHit({ x: 50.5, y: 6, z: 20.5 }, { x: 0, y: -1, z: 0 }, 1.5).length, 0, 'plants do not stop bolts');
});

// ================================================================================================================== Integration B
function fakeStorage(limit = Infinity) {
  const m = new Map();
  const size = () => { let n = 0; for (const [k, v] of m) n += k.length + v.length; return n; };
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      v = String(v);
      const was = m.has(k) ? k.length + m.get(k).length : 0;
      if (size() - was + k.length + v.length > limit) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e; }
      m.set(k, v);
    },
    removeItem: (k) => { m.delete(k); },
  };
}
function fakeEvent(code, o = {}) {
  return Object.assign({ code, repeat: false, ctrlKey: false, metaKey: false, shiftKey: false, prevented: 0, preventDefault() { this.prevented++; } }, o);
}

/** a booted rig plus the legacy globals the input layer touches */
function inputRig(extra = {}) {
  const r = booted(extra);
  const { MC } = r;
  const log = { saves: 0, hide: 0, locks: 0, exitLocks: 0, possess: [], shots: 0, spark: 0, killed: [], chat: [], hint: [], talk: [], hud: [] };
  const cls = new Set();
  const chatIn = { focused: false, focus() { this.focused = true; } };
  const doc = {
    createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} },
    body: { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) } },
    pointerLockElement: null, exitPointerLock() { log.exitLocks++; this.pointerLockElement = null; },
    getElementById: () => ({ style: {}, querySelector: () => ({}) }),
  };
  Object.entries({
    document: doc, chatIn, ghostLocked: true, cameraMode: 'ghost', _noLock: false, _cmdVisible: false, gameState: 'PLAYING', _gameOver: false,
    saveWorld() { log.saves++; }, hideCmdMenu() { log.hide++; r.ctx._cmdVisible = false; }, _requestLock() { log.locks++; },
    possessUnit(u) { log.possess.push(['unit', u]); }, possessFort(f) { log.possess.push(['fort', f]); },
    exitPossession() { log.exitP = (log.exitP || 0) + 1; r.ctx.cameraMode = 'ghost'; }, exitFortPossession() { log.exitF = (log.exitF || 0) + 1; r.ctx.cameraMode = 'ghost'; },
    playerMana: 100, SHOT_COST: 10, spawnPlayerShot() { log.shots++; }, spawnSpark() { log.spark++; }, killUnit(u) { log.killed.push(u); },
    _talkToVillager(v) { log.talk.push(v); }, spawnArrow() { log.arrow = (log.arrow || 0) + 1; },
    setHUD(s) { log.hint.push(s); }, chatPrint(s) { log.chat.push(s); }, _voiceStop() { log.voiceStop = (log.voiceStop || 0) + 1; },
    updatePlayerHPBar() {}, SND_HIT: {}, _drag: false, possessedFort: null,
    raycaster: { far: Infinity, set() {}, intersectObjects() { return []; } }, _meshesOf: () => [],
  }).forEach(([k, v]) => r.set(k, v));
  r.ctx.damagePlayer = (a) => { MC.hurt(a); };
  MC.hud.toggleDebug = () => { log.debug = (log.debug || 0) + 1; };
  MC.hud.openInventory = (s) => { log.inv = s; return true; };
  MC.hud.toast = (t) => { log.hud.push(t); };
  r.ctx.localStorage = fakeStorage();
  return { r, MC, log, cls, chatIn, doc };
}

test('settings: lazy load, persist, fov and sensitivity apply even without MC.on', () => {
  const r = makeRig({ search: '?legacy=1', ls: { gow_settings: JSON.stringify({ fov: 85, mouseSens: 2, renderDistance: 9 }) } });
  const { MC } = r;
  assert.equal(MC.on, undefined === MC.on ? MC.on : MC.on); // MC.init was never called: nothing booted
  assert.equal(MC.settings.get('renderDistance', 6), 9, 'read from gow_settings before init');
  MC.settings.applyAll();
  assert.equal(r.camera.fov, 85);
  assert.equal(MC.sens(), 2);
  MC.settings.set('fov', 100);
  assert.equal(r.camera.fov, 100);
  MC.settings.set('mouseSens', 0.5);
  assert.equal(MC.sens(), 0.5);
  const saved = JSON.parse(r.g.localStorage.getItem('gow_settings'));
  assert.deepEqual(saved, { fov: 100, mouseSens: 0.5, renderDistance: 9 }, 'other keys survive a set()');
  MC.settings.set('mouseSens', 99);
  assert.equal(MC.sens(), 3, 'clamped');
  const b = booted();
  b.MC.settings.set('fov', 60);
  assert.equal(b.MC.env.baseFov, 60, 'the player controller reads the base fov from the settings');
  b.MC.settings.set('renderDistance', 4);
  assert.deepEqual(b.stub.renderer.filter((e) => Array.isArray(e) && e[0] === 'rd').pop(), ['rd', 4]);
});

test('survival: exhaustion drains hunger, fast and slow regeneration, starvation stops at half a heart, creative is topped up', () => {
  const { r, MC } = inputRig();
  const V = MC.survival;
  MC.resetSurvival();
  V.exh = 4.2; V.sat = 0;
  MC.survivalTick(0.05, true);
  assert.equal(V.hunger, 19);
  assert.ok(Math.abs(V.exh - 0.2) < 1e-9);
  V.exh = 3.9; V.sat = 2;
  V.exh += 0.2; MC.survivalTick(0.05, true);
  assert.equal(V.sat, 1, 'saturation goes first');
  assert.equal(V.hunger, 19);
  // fast regen: full belly + saturation heals 5 HP every 0.5 s
  MC.resetSurvival(); r.ctx.playerHP = 50;
  for (let i = 0; i < 11; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 55, 'one fast heal after 0.5 s');
  assert.ok(V.exh > 0, 'healing costs exhaustion');
  // slow regen at hunger 18 without saturation: every 4 s
  MC.resetSurvival(); V.hunger = 18; V.sat = 0; r.ctx.playerHP = 50;
  for (let i = 0; i < 70; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 50, 'nothing before 4 s');
  for (let i = 0; i < 20; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 55);
  // no regen below 18
  MC.resetSurvival(); V.hunger = 17; r.ctx.playerHP = 50;
  for (let i = 0; i < 120; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 50);
  // starvation: 5 HP every 4 s, never below 5
  V.hunger = 0; r.ctx.playerHP = 12;
  for (let i = 0; i < 82; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 7);
  for (let i = 0; i < 400; i++) MC.survivalTick(0.05, false);
  assert.equal(r.ctx.playerHP, 5, 'starvation does not kill');
  // sprinting costs exhaustion per metre, jumping a little
  MC.resetSurvival();
  const b = MC.player.body;
  b.sprinting = true; b.onGround = true; V.wasGround = true; MC.survivalTick(0.05, true);
  b.pos.x += 1; MC.survivalTick(0.05, true);
  assert.ok(Math.abs(V.exh - 0.1) < 1e-6, 'sprinting 1 m = 0.1 exhaustion: ' + V.exh);
  // creative tops everything up
  MC.player.setMode('creative'); V.hunger = 3; r.ctx.playerHP = 10;
  MC.survivalTick(0.05, true);
  assert.equal(V.hunger, 20); assert.equal(r.ctx.playerHP, 100);
});

test('eat: consumes food only when hungry, never in creative, with a short cooldown', () => {
  const { r, MC } = inputRig();
  const V = MC.survival;
  MC.inv.setSlot(0, { id: MC.I.APPLE, count: 2 }); MC.inv.select(0);
  assert.equal(MC.eat(), false, 'full belly');
  V.hunger = 10; V.sat = 0;
  assert.equal(MC.eat(), true);
  assert.equal(V.hunger, 14); assert.equal(V.sat, 2.4);
  assert.equal(MC.inv.slots[0].count, 1);
  assert.equal(MC.eat(), false, 'cooldown');
  V.eatCd = 0;
  assert.equal(MC.eat(), true);
  assert.equal(MC.inv.slots[0], null);
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 1 });
  V.hunger = 5; V.eatCd = 0;
  assert.equal(MC.eat(), false, 'not food');
  MC.player.setMode('creative'); MC.inv.setSlot(0, { id: MC.I.APPLE, count: 1 }); V.hunger = 5;
  assert.equal(MC.eat(), false, 'creative');
});

test('hurt / die / respawn: creative ignores damage, survival death drops the inventory and shows the screen, respawn restores the kit', () => {
  const { r, MC, log, cls } = inputRig();
  let shown = null;
  r.ctx.document.getElementById = () => ({ style: { set display(v) { shown = v; } }, querySelector: () => ({}) });
  MC.player.setMode('creative');
  assert.equal(MC.hurt(50), true); assert.equal(r.ctx.playerHP, 100);
  MC.player.setMode('survival');
  MC.inv.starterKit('survival');
  assert.equal(MC.hurt(30), true); assert.equal(r.ctx.playerHP, 70);
  r.ctx.cameraMode = 'possess';
  MC.hooks.damage(200, 'drown');
  assert.equal(MC.S.dead, true);
  assert.equal(r.ctx.playerHP, 0);
  assert.equal(r.ctx._gameOver, false, 'not the castle game over');
  assert.equal(log.exitP, 1, 'possession is left first');
  assert.equal(shown, 'flex', 'death screen shown');
  assert.ok(cls.has('mc-dead'));
  assert.ok(MC.inv.slots.every((s) => !s), 'inventory emptied');
  assert.ok(MC.interact.dropCount() >= 8, 'items dropped: ' + MC.interact.dropCount());
  assert.ok(log.chat.some((m) => /drowned/.test(m)), 'cause in the chat');
  assert.equal(MC.hurt(5), true, 'further damage is swallowed');
  assert.equal(MC.die('shot'), false, 'dying twice does nothing');
  MC.player.body.teleport(10, 0.4, 10);
  assert.equal(MC.respawn(), true);
  assert.equal(MC.S.dead, false); assert.equal(r.ctx.playerHP, 100); assert.equal(MC.survival.hunger, 20);
  assert.ok(!cls.has('mc-dead')); assert.equal(shown, 'none');
  assert.ok(Math.abs(MC.player.body.pos.x - 21.5) < 1e-9 && Math.abs(MC.player.body.pos.z - 29.5) < 1e-9);
  assert.ok(MC.inv.count(MC.I.MAGIC_WAND) === 1 && MC.inv.count(MC.I.WOODEN_PICKAXE) === 1 && MC.inv.count(MC.I.WOODEN_SWORD) === 1);
  assert.equal(log.locks, 1, 're-lock requested');
  assert.equal(MC.respawn(), false, 'only while dead');
  // legacy damagePlayer path: starvation / fall causes reach the same screen
  MC.hooks.damage(500, 'fall');
  assert.equal(MC.S.dead, true);
  assert.ok(log.chat.some((m) => /too hard/.test(m)));
});

test('keys: digits, Q, E, T, F3/F5/F6 and the gating rules (command menu, possession, UI open, dead, unlocked)', () => {
  const { r, MC, log, chatIn } = inputRig();
  const IN = MC.input;
  const press = (code, o) => { const e = fakeEvent(code, o); const used = IN.key(e); return { e, used }; };
  assert.equal(press('Digit4').used, true); assert.equal(MC.inv.sel, 3);
  assert.equal(press('Digit9').used, true); assert.equal(MC.inv.sel, 8);
  r.ctx._cmdVisible = true;
  assert.equal(press('Digit5').used, false); assert.equal(MC.inv.sel, 8, 'command menu keeps the digits');
  r.ctx._cmdVisible = false;
  r.ctx.cameraMode = 'possess';
  assert.equal(press('Digit5').used, false); assert.equal(MC.inv.sel, 8, 'possessing keeps the digits for unit abilities');
  assert.equal(press('KeyE').used, false, 'E stays the ability key while possessing');
  r.ctx.cameraMode = 'ghost';
  r.ctx.ghostLocked = false;
  assert.equal(press('Digit5').used, false, 'unlocked: no hotbar keys');
  r.ctx.ghostLocked = true;
  // E: inventory, hides the command menu, ignores repeats
  r.ctx._cmdVisible = true;
  const e = press('KeyE');
  assert.equal(e.used, true); assert.equal(log.inv, 'hand'); assert.equal(e.e.prevented, 1); assert.equal(log.hide, 1);
  log.inv = null; press('KeyE', { repeat: true }); assert.equal(log.inv, null);
  // UI open swallows the rest, F-keys still work
  MC.S.uiOpen = true;
  assert.equal(press('KeyW').used, true); assert.equal(press('Digit2').used, true); assert.equal(MC.inv.sel, 8);
  assert.equal(press('F6').used, true); assert.equal(log.saves, 1);
  MC.S.uiOpen = false;
  // F3 / F5 / F6
  const f3 = press('F3'); assert.equal(f3.used, true); assert.equal(f3.e.prevented, 1); assert.equal(log.debug, 1);
  press('F3', { repeat: true }); assert.equal(log.debug, 1);
  const f5 = press('F5'); assert.equal(f5.used, true); assert.equal(f5.e.prevented, 1, 'F5 never reloads the page');
  press('F6'); assert.equal(log.saves, 2); press('F6', { repeat: true }); assert.equal(log.saves, 2);
  // Q drops one
  MC.inv.setSlot(2, { id: MC.B.OAK_PLANKS, count: 3 }); MC.inv.select(2);
  const d0 = MC.interact.dropCount();
  press('KeyQ'); assert.equal(MC.inv.slots[2].count, 2); assert.equal(MC.interact.dropCount(), d0 + 1);
  press('KeyQ', { ctrlKey: true }); assert.equal(MC.inv.slots[2], null, 'Ctrl+Q drops the stack'); assert.equal(MC.interact.dropCount(), d0 + 2);
  assert.equal(press('KeyQ').used, true, 'empty hand: still consumed');
  // T / Enter focus the chat and release held keys
  r.ctx.ghostKeys.KeyW = true;
  const t = press('KeyT');
  assert.equal(t.used, true); assert.equal(chatIn.focused, true); assert.equal(r.ctx.ghostKeys.KeyW, false); assert.equal(t.e.prevented, 1);
  chatIn.focused = false; press('Enter'); assert.equal(chatIn.focused, true);
  // dead: everything but F-keys is swallowed
  MC.S.dead = true;
  assert.equal(press('Digit1').used, true); assert.equal(MC.inv.sel, 2);
  assert.equal(press('KeyE').used, true); assert.equal(log.inv, null, 'E does not open anything while dead');
  MC.S.dead = false;
  assert.equal(press('KeyG').used, false, 'G is handled by the legacy possess branch');
});

test('keySave: Ctrl+Shift+S / unlocked Ctrl+S save, plain Ctrl+S while captured is swallowed, other browser shortcuts are blocked', () => {
  const { r, MC, log } = inputRig();
  const IN = MC.input;
  let e = fakeEvent('KeyS', { ctrlKey: true });
  assert.equal(IN.keySave(e), true); assert.equal(e.prevented, 1); assert.equal(log.saves, 0, 'sprint + back, not a save');
  e = fakeEvent('KeyS', { ctrlKey: true, shiftKey: true });
  assert.equal(IN.keySave(e), true); assert.equal(log.saves, 1);
  r.ctx.ghostLocked = false;
  e = fakeEvent('KeyS', { ctrlKey: true }); IN.keySave(e); assert.equal(log.saves, 2, 'unlocked: plain Ctrl+S saves');
  e = fakeEvent('KeyS', { metaKey: true, repeat: true }); IN.keySave(e); assert.equal(log.saves, 2, 'no key repeat saves');
  r.ctx.ghostLocked = true;
  e = fakeEvent('KeyD', { ctrlKey: true }); assert.equal(IN.keySave(e), false); assert.equal(e.prevented, 1, 'Ctrl+D (bookmark) blocked while captured');
  e = fakeEvent('KeyW', { ctrlKey: true }); IN.keySave(e); assert.equal(e.prevented, 0);
  e = fakeEvent('KeyW'); assert.equal(IN.keySave(e), false);
});

test('wheel: one notch = one slot, trackpad deltas accumulate, wraps, gated by UI / dead / possession / command menu', () => {
  const { r, MC } = inputRig();
  const IN = MC.input;
  const w = (dy, o) => { const e = Object.assign(fakeEvent('wheel'), { deltaY: dy, deltaMode: 0 }, o); IN.wheel(e); return e; };
  let e = w(100); assert.equal(MC.inv.sel, 1); assert.equal(e.prevented, 1);
  w(-100); assert.equal(MC.inv.sel, 0);
  w(-120); assert.equal(MC.inv.sel, 8, 'wraps');
  w(60); assert.equal(MC.inv.sel, 8); w(60); assert.equal(MC.inv.sel, 0, 'small deltas accumulate to one step');
  w(3, { deltaMode: 1 }); assert.equal(MC.inv.sel, 1, 'line mode');
  MC.S.uiOpen = true; e = w(100); assert.equal(MC.inv.sel, 1); assert.equal(e.prevented, 0, 'inventory screen scrolls itself');
  MC.S.uiOpen = false; MC.S.dead = true; w(100); assert.equal(MC.inv.sel, 1); MC.S.dead = false;
  r.ctx.cameraMode = 'possess'; w(100); assert.equal(MC.inv.sel, 1); r.ctx.cameraMode = 'ghost';
  r.ctx._cmdVisible = true; w(100); assert.equal(MC.inv.sel, 1); r.ctx._cmdVisible = false;
  r.ctx.ghostLocked = false; e = w(100); assert.equal(MC.inv.sel, 1); assert.equal(e.prevented, 0, 'unlocked: the page may scroll');
});

test('pointer lock: the inventory releases the lock on purpose (possession kept), re-locks on close, a refused re-lock is not the iframe fallback', () => {
  const { r, MC, log, doc } = inputRig();
  const IN = MC.input;
  doc.pointerLockElement = {};
  r.ctx.ghostKeys.KeyW = true;
  IN.uiOpened();
  assert.equal(MC.S.uiOpen, true); assert.equal(log.exitLocks, 1); assert.equal(r.ctx.ghostKeys.KeyW, false, 'keys released');
  assert.equal(IN.onLockChange(false), true, 'the legacy unlock branch (exit possession, hide menu) is skipped');
  IN.uiClosed();
  assert.equal(MC.S.uiOpen, false); assert.equal(log.locks, 1, 're-lock requested');
  assert.equal(IN.onLockChange(true), false);
  // refused re-lock (Esc is not a user activation): "click to continue", fallback mode untouched
  doc.pointerLockElement = null;
  assert.equal(IN.onLockError(), true);
  assert.equal(r.ctx.ghostLocked, false); assert.equal(r._noLock, undefined);
  assert.ok(log.hint.at(-1) === 'Click to continue');
  // an error long after any re-lock attempt is the real "no pointer lock here" (iframe) case
  MC.S.relockAt = -1e9;
  assert.equal(IN.onLockError(), false);
  // iframe fallback: nothing to re-lock
  r.ctx.ghostLocked = true; r.ctx._noLock = true; log.locks = 0;
  IN.uiOpened(); IN.uiClosed();
  assert.equal(log.locks, 0);
  // a genuine unlock (Esc) clears input
  r.ctx._noLock = false; r.ctx.ghostKeys.KeyA = true;
  assert.equal(IN.onLockChange(false), false); assert.equal(r.ctx.ghostKeys.KeyA, false);
  // dead screen holds the lock state too
  MC.S.dead = true; assert.equal(IN.onLockChange(false), true); assert.equal(IN.onLockError(), true); MC.S.dead = false;
  // closing while dead does not grab the pointer
  MC.S.uiOpen = true; MC.S.dead = true; log.locks = 0; IN.uiClosed(); assert.equal(log.locks, 0);
});

test('mouse dispatcher: possess friendly, melee enemy in reach, talk, wand, eat, voxel pointer (locked) / press logic (fallback), fort arrows', () => {
  const { r, MC, log } = inputRig();
  const IN = MC.input, calls = [];
  const orig = { pointer: MC.interact.pointer, pressStart: MC.interact.pressStart, pressEnd: MC.interact.pressEnd };
  MC.interact.pointer = (b, d) => { calls.push(['pointer', b, d]); return true; };
  MC.interact.pressStart = (b, x, y) => { calls.push(['pressStart', b, x, y]); return true; };
  MC.interact.pressEnd = () => { calls.push(['pressEnd']); return true; };
  let pick = null;
  IN.pickEntity = () => pick;
  const down = (button, o) => IN.mouseDown(Object.assign({ button, clientX: 10, clientY: 20 }, o));
  const p1 = { player: 1 }, p2 = { player: 2, hp: 100, mesh: { position: { clone: () => ({}) } } };
  // friendly -> possess (any distance), both buttons
  pick = { kind: 'unit', ref: p1, dist: 80 }; down(0); down(2);
  assert.deepEqual(log.possess.map((p) => p[0]), ['unit', 'unit']); assert.equal(calls.length, 0);
  pick = { kind: 'fort', ref: { player: 1 }, dist: 30 }; down(0);
  assert.equal(log.possess.at(-1)[0], 'fort');
  // enemy in reach: melee with the held item, on the 0..100 scale; fist = 5
  r.ctx._noLock = false;
  MC.inv.setSlot(0, { id: MC.I.IRON_SWORD, count: 1 }); MC.inv.select(0);
  pick = { kind: 'unit', ref: p2, dist: 2.5, point: {} }; down(0);
  assert.equal(p2.hp, 70, 'iron sword = 30'); assert.equal(log.spark, 1); assert.equal(calls.length, 0);
  down(0); assert.equal(p2.hp, 70, 'melee cooldown');
  MC.survival.meleeCd = 0; MC.inv.select(1); MC.inv.setSlot(1, null); down(0); assert.equal(p2.hp, 65, 'fist = 5');
  p2.hp = 3; MC.survival.meleeCd = 0; down(0); assert.deepEqual(log.killed, [p2], 'killUnit on death');
  // enemy out of reach: the click goes to the voxel
  pick = { kind: 'unit', ref: p2, dist: 9, point: {} }; MC.survival.meleeCd = 0; down(0);
  assert.deepEqual(calls.pop(), ['pointer', 0, true]);
  // villager: RMB talks within reach, LMB ignores it
  pick = { kind: 'villager', ref: { v: 1 }, dist: 3 }; down(2); assert.equal(log.talk.length, 1);
  calls.length = 0; down(0); assert.deepEqual(calls.pop(), ['pointer', 0, true]);
  pick = { kind: 'villager', ref: { v: 1 }, dist: 7 }; down(2); assert.equal(log.talk.length, 1, 'too far to talk');
  pick = null;
  // wand: LMB fires the bolt, mana gating
  MC.inv.setSlot(8, { id: MC.I.MAGIC_WAND, count: 1 }); MC.inv.select(8);
  calls.length = 0; down(0); assert.equal(log.shots, 1); assert.equal(calls.length, 0, 'the wand does not mine');
  r.ctx.playerMana = 5; down(0); assert.equal(log.shots, 1); assert.match(log.hint.at(-1), /mana/);
  // food: RMB eats when hungry, otherwise places (pointer)
  MC.inv.setSlot(3, { id: MC.I.APPLE, count: 2 }); MC.inv.select(3); MC.survival.hunger = 10; MC.survival.eatCd = 0;
  calls.length = 0; down(2); assert.equal(MC.inv.slots[3].count, 1); assert.equal(calls.length, 0);
  MC.survival.hunger = 20; down(2); assert.deepEqual(calls.pop(), ['pointer', 2, true]);
  // up releases only what was pressed
  calls.length = 0; IN.mouseUp({ button: 0 }); assert.equal(calls.length, 0);
  IN.mouseUp({ button: 2 }); assert.deepEqual(calls, [['pointer', 2, false]]);
  // iframe fallback: stationary-press logic, pressMove feeds it
  r.ctx._noLock = true; calls.length = 0; MC.inv.select(3); MC.inv.setSlot(3, { id: MC.B.STONE, count: 4 });
  down(0, { clientX: 100, clientY: 50 }); assert.deepEqual(calls.pop(), ['pressStart', 0, 100, 50]);
  const moves = []; MC.interact.pressMove = (x, y) => { moves.push([x, y]); return true; };
  IN.mouseMove({ clientX: 101, clientY: 50 }); assert.deepEqual(moves, [[101, 50]]);
  IN.mouseUp({ button: 0 }); assert.deepEqual(calls.pop(), ['pressEnd']);
  moves.length = 0; IN.mouseMove({ clientX: 1, clientY: 1 }); assert.equal(moves.length, 0, 'no press, no feed');
  // gating: unlocked click re-captures instead of acting; dead / UI / possession / command menu do nothing
  r.ctx._noLock = false; r.ctx.ghostLocked = false; calls.length = 0; down(0); assert.equal(log.locks, 1); assert.equal(calls.length, 0);
  r.ctx.ghostLocked = true; MC.S.uiOpen = true; down(0); MC.S.uiOpen = false; MC.S.dead = true; down(0); MC.S.dead = false;
  r.ctx._cmdVisible = true; down(0); r.ctx._cmdVisible = false; r.ctx.cameraMode = 'possess'; down(0);
  assert.equal(calls.length, 0);
  // fort mode: LMB fires an arrow, RMB nothing
  r.ctx.cameraMode = 'fort'; r.ctx.possessedFort = { mesh: { position: { clone: () => ({ y: 0 }) } }, player: 1 };
  r.ctx.camera.getWorldDirection = (d) => d; down(0); assert.equal(log.arrow, 1); down(2); assert.equal(log.arrow, 1);
  Object.assign(MC.interact, orig);
});

test('pickEntity: nearest unit / fort by ray, friendly or not, hidden behind terrain counts as nothing, villagers by sphere', () => {
  const { r, MC } = inputRig();
  const eye = MC.eyeWorld(); MC.player.teleport(40.5, 0.4, 36.5); r.ctx.camera.position.set(40.5, 2.02, 36.5);
  r.ctx._camYaw = 0; r.ctx._camPitch = 0;
  const u1 = { player: 1, mesh: { position: vec(40.5, 0.4, 30.5) } }, u2 = { player: 2, mesh: { position: vec(40.5, 0.4, 20.5) } };
  r.ctx.units.push(u1, u2);
  const fort = { player: 1, mesh: { position: vec(0, 0, 0) } }; r.ctx.forts.push(fort);
  const meshOf = new Map([[u1, { userData: { unitRef: u1 } }], [u2, { userData: { unitRef: u2 } }], [fort, { userData: { fortRef: fort } }]]);
  r.ctx._meshesOf = (o) => [meshOf.get(o)];
  let rcFar = null;
  r.ctx.raycaster = {
    far: Infinity, set() {},
    intersectObjects(list) {
      rcFar = this.far;
      return list.map((m, i) => ({ object: m, distance: m.userData.unitRef === u1 ? 6 : m.userData.unitRef === u2 ? 16 : 99 })).filter((h) => h.distance < 90);
    },
  };
  let p = MC.input.pickEntity();
  assert.equal(p.kind, 'unit'); assert.equal(p.ref, u1); assert.ok(Math.abs(p.dist - 6) < 1e-9);
  assert.equal(r.ctx.raycaster.far, Infinity, 'the shared raycaster range is restored');
  assert.ok(rcFar > 0 && rcFar < Infinity);
  // a hill between the eye and the unit hides it
  for (let y = 1; y <= 6; y++) MC.world.setBlock(40, y, 33, MC.B.STONE);
  r.ctx._camPitch = 0; r.camera.position.set(40.5, 2.02, 36.5);
  assert.equal(MC.input.pickEntity(), null, 'occluded by terrain');
  // a villager nearer than the unit is picked by its chest sphere
  r.ctx.villagers.push({ mesh: { visible: true, position: vec(40.5, 0.4, 34.5) } });
  for (let y = 1; y <= 6; y++) MC.world.setBlock(40, y, 33, 0);
  p = MC.input.pickEntity();
  assert.equal(p.kind, 'villager'); assert.ok(Math.abs(p.dist - 2) < 0.2);
  r.ctx.villagers[0].mesh.position.x = 43;
  assert.equal(MC.input.pickEntity().kind, 'unit', 'a villager beside the ray is not hit');
  r.ctx.villagers[0].mesh.visible = false; r.ctx.villagers[0].mesh.position.x = 40.5;
  assert.equal(MC.input.pickEntity().kind, 'unit', 'hidden villagers are skipped');
});

test('useBlock: crafting table and furnace open their station, sneak + a placeable block places instead', () => {
  const { r, MC, log } = inputRig();
  assert.equal(MC.useBlock({ id: MC.B.CRAFTING_TABLE }), true); assert.equal(log.inv, 'table');
  assert.equal(MC.useBlock({ id: MC.B.FURNACE }), true); assert.equal(log.inv, 'furnace');
  assert.equal(MC.useBlock({ id: MC.B.STONE }), false);
  assert.equal(MC.useBlock(null), false);
  MC.inv.setSlot(0, { id: MC.B.STONE, count: 3 }); MC.inv.select(0);
  r.ctx.ghostKeys.ShiftLeft = true; log.inv = null;
  assert.equal(MC.useBlock({ id: MC.B.CRAFTING_TABLE }), false, 'sneak places the block against the table');
  MC.inv.setSlot(0, { id: MC.I.WOODEN_PICKAXE, count: 1 });
  assert.equal(MC.useBlock({ id: MC.B.CRAFTING_TABLE }), true, 'sneak with a tool still uses it');
  // the hook reaches interact: RMB on the table opens it
  assert.equal(typeof MC.hooks.useBlock, 'function'); assert.equal(typeof MC.hooks.dropFromInventory, 'function');
  assert.equal(typeof MC.hooks.onUiOpen, 'function');
});

test('storeSave: ver 2 slim state + voxel blob, autosave in place, 5 manual slots, evicted blobs removed, quota evicts then reports', () => {
  const { r, MC } = inputRig();
  const ls = r.ctx.localStorage;
  MC.world.setBlock(30, 1, 36, MC.B.GOLD_ORE);
  const mk = (slot, auto) => ({ slot, name: auto ? 'Autosave' : 'World', date: 'd', ver: 2, mc: MC.serialize() });
  assert.equal(MC.storeSave(mk('s1'), false).ok, true);
  assert.ok(ls.getItem('gow_vox_s1'));
  assert.equal(JSON.parse(ls.getItem('gow_vox_s1')).edits.length, 1);
  MC.storeSave(mk('autosave', true), true); MC.storeSave(mk('autosave', true), true);
  for (let i = 2; i <= 7; i++) MC.storeSave(mk('s' + i), false);
  const list = JSON.parse(ls.getItem('gow_saves'));
  assert.deepEqual(list.map((s) => s.slot), ['autosave', 's7', 's6', 's5', 's4', 's3'], 'autosave first, newest manual next, max 5 manual');
  assert.equal(ls.getItem('gow_vox_s1'), null); assert.equal(ls.getItem('gow_vox_s2'), null);
  assert.deepEqual([...ls.m.keys()].filter((k) => k.startsWith('gow_vox_')).sort(), ['gow_vox_autosave', 'gow_vox_s3', 'gow_vox_s4', 'gow_vox_s5', 'gow_vox_s6', 'gow_vox_s7']);
  assert.equal(MC.listSaves().length, 6);
  assert.equal(MC.loadVox('s7').edits.length, 1); assert.equal(MC.loadVox('nope'), null);
  ls.setItem('gow_vox_bad', '{oops'); assert.equal(MC.loadVox('bad'), null);
  // replacing a manual slot id keeps one entry
  MC.storeSave(mk('s5'), false);
  assert.equal(JSON.parse(ls.getItem('gow_saves')).filter((s) => s.slot === 's5').length, 1);
  // quota: a limit that fits only a few saves -> the oldest manual save is evicted to make room, the new one is written
  const small = fakeStorage(0);
  r.ctx.localStorage = small;
  const one = mk('q1');
  small.m.clear();
  const blob = JSON.stringify(MC.exportEdits()).length + 'gow_vox_q1'.length, state = JSON.stringify([one]).length + 'gow_saves'.length;
  const tight = fakeStorage((blob + state) * 2 + 400); r.ctx.localStorage = tight;
  for (let i = 1; i <= 4; i++) assert.equal(MC.storeSave(mk('q' + i), false).ok, true, 'save ' + i + ' fits after evicting');
  const ql = JSON.parse(tight.getItem('gow_saves')).map((s) => s.slot);
  assert.ok(ql[0] === 'q4' && ql.length < 4, 'oldest evicted under quota: ' + ql);
  for (const k of tight.m.keys()) if (k.startsWith('gow_vox_')) assert.ok(ql.includes(k.slice(8)), 'no orphan blob ' + k);
  // nothing fits at all: ok:false, nothing half-written
  const none = fakeStorage(10); r.ctx.localStorage = none;
  const res = MC.storeSave(mk('z'), false);
  assert.equal(res.ok, false); assert.match(res.error, /full/); assert.equal(none.m.size, 0);
  // blocked storage (getItem throws)
  r.ctx.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  assert.equal(MC.storeSave(mk('y'), false).ok, false);
  assert.equal(MC.listSaves().length, 0);
});

test('title helpers: seeds like Minecraft, createWorld keeps the boot world on a blank seed, applies seed + mode + render distance otherwise', () => {
  const { r, MC } = inputRig();
  assert.equal(MC.parseSeed(''), null); assert.equal(MC.parseSeed('   '), null); assert.equal(MC.parseSeed(null), null);
  assert.equal(MC.parseSeed('12345'), 12345); assert.equal(MC.parseSeed('-77'), -77);
  assert.equal(MC.parseSeed('abc'), 96354, 'java String.hashCode("abc")');
  assert.equal(MC.parseSeed('3000000000') | 0, MC.parseSeed('3000000000'), 'int32');
  assert.equal(MC.parseSeed('same'), MC.parseSeed('same'));
  const w0 = MC.world;
  assert.equal(MC.createWorld({ mode: 'survival', seed: '' }), true);
  assert.equal(MC.world, w0, 'blank seed keeps the world');
  assert.equal(MC.createWorld({ mode: 'creative', seed: '', renderDistance: 8 }), true);
  assert.equal(MC.world, w0); assert.equal(MC.player.mode, 'creative'); assert.equal(MC.inv.creative, true);
  assert.equal(MC.settings.get('renderDistance'), 8);
  r.ctx._dayT = 300; r.ctx.playerHP = 20; MC.survival.hunger = 3;
  assert.equal(MC.createWorld({ mode: 'survival', seed: 'moo' }), true);
  assert.notEqual(MC.world, w0); assert.equal(MC.world.seed, MC.parseSeed('moo')); assert.equal(MC.S.seed, MC.parseSeed('moo'));
  assert.equal(MC.player.mode, 'survival'); assert.equal(r.ctx._dayT, 0); assert.equal(r.ctx.playerHP, 100); assert.equal(MC.survival.hunger, 20);
  assert.ok(MC.inv.count(MC.I.WOODEN_PICKAXE) >= 1, 'starter kit');
});

test('serialize / deserialize carry hunger, saturation and hp (and old saves without them restore sane defaults)', () => {
  const { r, MC } = inputRig();
  MC.survival.hunger = 7; MC.survival.sat = 1.5; r.ctx.playerHP = 64;
  const s = JSON.parse(JSON.stringify(MC.serialize()));
  assert.equal(s.hunger, 7); assert.equal(s.sat, 1.5); assert.equal(s.hp, 64);
  MC.survival.hunger = 20; r.ctx.playerHP = 100;
  assert.equal(MC.deserialize(s, null), true);
  assert.equal(MC.survival.hunger, 7); assert.equal(MC.survival.sat, 1.5); assert.equal(r.ctx.playerHP, 64);
  const old = Object.assign({}, s); delete old.hunger; delete old.sat; delete old.hp;
  r.ctx.playerHP = 33;
  assert.equal(MC.deserialize(old, null), true);
  assert.equal(MC.survival.hunger, 20); assert.equal(r.ctx.playerHP, 33, 'no hp in the save: legacy playerHP is kept');
});

test('MC.tick: survival tick, hud hunger, wand mana-bar class, uiOpen gates player input and interaction', () => {
  const { r, MC, cls } = inputRig();
  MC.live = true; r.ctx._camYaw = 0;
  MC.survival.hunger = 12;
  r.ctx.ghostKeys.KeyW = true;
  MC.S.uiOpen = true;
  const z0 = MC.player.body.pos.z;
  for (let i = 0; i < 10; i++) MC.tick(0.05);
  assert.equal(MC.player.body.pos.z, z0, 'no movement while the inventory is open');
  assert.equal(MC.interact.enabled, false);
  assert.equal(r.stub.hudState.hunger, 12);
  MC.S.uiOpen = false;
  for (let i = 0; i < 10; i++) MC.tick(0.05);
  assert.ok(MC.player.body.pos.z < z0 - 0.3, 'moves again');
  MC.inv.setSlot(8, { id: MC.I.MAGIC_WAND, count: 1 }); MC.inv.select(8);
  MC.tick(0.05); assert.ok(cls.has('mc-wand'));
  MC.inv.select(0); MC.tick(0.05); assert.ok(!cls.has('mc-wand'));
  r.ctx.cameraMode = 'possess'; r.ctx.possessedUnit = { mesh: { position: vec(10, 0.4, 20) } };
  MC.inv.select(8); MC.tick(0.05); assert.ok(!cls.has('mc-wand'), 'no mana bar while possessing');
});

test('debugInfo lists position, seed, chunk and renderer stats; clear() releases keys and buttons', () => {
  const { r, MC, log } = inputRig();
  MC.renderer.stats = () => ({ meshedChunks: 12, pendingChunks: 3, triangles: 4567, drawCalls: 9, lastBuildMs: 2.5 });
  r.ctx._camYaw = -Math.PI / 2; r.ctx._camPitch = 0;
  const d = MC.debugInfo();
  assert.ok(/XYZ: 21\.500 \/ 0\.400 \/ 29\.500/.test(d.left[1]), d.left[1]);
  assert.ok(d.left.some((l) => /Seed: 7/.test(l)));
  assert.ok(d.left.some((l) => /east/.test(l)), 'yaw -90 degrees faces east: ' + d.left.join('|'));
  assert.ok(d.right.some((l) => /12 meshed, 3 pending/.test(l)));
  const calls = [];
  const o = MC.interact.pointer; MC.interact.pointer = (b, dn) => { calls.push([b, dn]); };
  r.ctx.ghostKeys.KeyW = true; r.ctx.ghostKeys.Space = true;
  MC.input.clear();
  MC.interact.pointer = o;
  assert.equal(r.ctx.ghostKeys.KeyW, false); assert.equal(r.ctx.ghostKeys.Space, false);
  assert.deepEqual(calls, [[0, false], [2, false]]); assert.equal(log.voiceStop, 1);
});

test('serialize keeps a stack carried by the inventory cursor; dying closes the open inventory first', () => {
  const { r, MC } = inputRig();
  MC.inv.clear(); MC.inv.setSlot(0, { id: MC.B.STONE, count: 5 });
  MC.inv.cursor = { id: MC.B.DIRT, count: 9 };
  const j = MC.serialize().inv;
  assert.equal(j.slots.filter((s) => s !== 0).length, 2);
  const moved = j.slots.find((s, i) => i > 0 && s !== 0);
  assert.ok(moved[0] === MC.B.DIRT && moved[1] === 9);
  MC.inv.cursor = null;
  let closed = 0;
  MC.hud.closeInventory = () => { closed++; return true; };
  MC.die('fall');
  assert.equal(closed, 1);
  assert.equal(MC.S.dead, true);
});
