// Shared rig for player.test.mjs / interact.test.mjs: real fragments + spy THREE + real MC.World (flat arena around the spawn).
import { loadMC } from '../load.mjs';
import { makeSpyTHREE } from '../spy-three.mjs';

// flat arena only (no home-grid features): by=0 grass everywhere in x[-20,115] z[-20,50]
export const GENCFG = {
  arenas: [{ x0: -20, x1: 60, z0: -20, z1: 50 }, { x0: 60, x1: 115, z0: -10, z1: 50 }],
  blend: 24,
};
export const FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '10-mc-noise.js', '11-mc-worldgen.js', '30-mc-world.js', '40-mc-body.js',
  '50-mc-player.js', '51-mc-interact.js', '60-mc-inventory.js'];

/** fake world with a floor (stone for by <= floorTop) and an override map "x,y,z" -> id; getBlock/setBlock/raycast-free */
export function fakeWorld(B, over = {}, floorTop = 0) {
  const m = new Map(Object.entries(over));
  return {
    set(x, y, z, id) { m.set(x + ',' + y + ',' + z, id); },
    getBlock(x, y, z) { const o = m.get(x + ',' + y + ',' + z); if (o !== undefined) return o; return y <= floorTop ? B.STONE : 0; },
  };
}

/**
 * opts: {three:bool (default true), real:bool (real MC.World, default true), seed}
 * returns {MC, THREE, env, camera, scene, world, keys, yaw:{v}, damage:[{amount,cause}], hooks, B}
 */
export function makeRig(opts = {}) {
  const THREE = opts.three === false ? null : makeSpyTHREE();
  const MC = loadMC(FILES, THREE ? { THREE } : {});
  const B = MC.B;
  const keys = {};
  const yaw = { v: 0 };
  const damage = [];
  const events = { break: [], place: [], sound: [] };
  const eye = { x: 0, y: 0, z: 0 }, dir = { x: 0, y: -1, z: 0 };
  const hooks = {
    damage(amount, cause) { damage.push({ amount, cause }); },
    getDaylight() { return 1; },
    onBlockBreak(bx, by, bz, id) { events.break.push([bx, by, bz, id]); },
    onBlockPlace(bx, by, bz, id) { events.place.push([bx, by, bz, id]); },
  };
  MC.bus.on('sound', (e) => events.sound.push(e));
  const scene = THREE ? new THREE.Scene() : null;
  const camera = THREE ? new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000) : { fov: 70, position: { set() {} }, updateProjectionMatrix() {} };
  const env = {
    THREE, scene, camera, ghostKeys: keys, getYaw: () => yaw.v, getEye: () => eye, getDir: () => dir,
    isLockedMode: () => true, hooks,
    atlasTexture: THREE ? new THREE.CanvasTexture({ width: 256, height: 256 }) : null,
  };
  MC.env = env;
  let world = null;
  if (opts.real !== false) {
    world = new MC.World({ seed: opts.seed || 20240607, genConfig: GENCFG });
    MC.world = world;
  }
  MC.inv.clear();
  MC.inv.creative = false;
  MC.player.init(env);
  MC.interact.init(env);
  return { MC, THREE, env, camera, scene, world, keys, yaw, damage, hooks, events, eye, dir, B };
}

/** step the player n times of dt */
export function runPlayer(MC, keys, secs, dt = 0.05, input = {}) {
  const n = Math.round(secs / dt);
  for (let i = 0; i < n; i++) MC.player.tick(dt, Object.assign({ keys }, input));
}
