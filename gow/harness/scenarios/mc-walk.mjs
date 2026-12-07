// mc-walk: hold W east along the flat corridor row: the commander moves, stays on MC.groundY, jumps with Space.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(10);
  await c.startGame();
  await c.frames(20);
  // face +X (yaw -90 deg), stay on row z=29.5 (plain tiles after the arena conversion)
  await c.eval('_camYaw = -Math.PI/2; _camPitch = 0;');
  await c.frames(5);
  const a = await c.eval('({x:MC.player.pos.x, y:MC.player.pos.y, z:MC.player.pos.z, ground:MC.player.onGround})');
  c.log('start', JSON.stringify(a));
  c.assert(a.ground, 'commander stands on the ground at start');
  await c.keyDown('KeyW');
  await c.frames(60);
  await c.keyUp('KeyW');
  await c.frames(10);
  const b = await c.eval('({x:MC.player.pos.x, y:MC.player.pos.y, z:MC.player.pos.z, ground:MC.player.onGround, gy:MC.groundY(MC.player.pos.x, MC.player.pos.z), cam:[camera.position.x,camera.position.y,camera.position.z]})');
  c.log('after W', JSON.stringify(b));
  c.assert(b.x - a.x > 4, 'moved east: dx=' + (b.x - a.x).toFixed(2));
  c.assert(Math.abs(b.z - a.z) < 0.5, 'stayed on the row');
  c.assert(b.ground && Math.abs(b.y - b.gy) < 0.02, 'feet on MC.groundY: y=' + b.y + ' ground=' + b.gy);
  c.assert(Math.abs(b.cam[1] - (b.y + 1.62)) < 0.05, 'camera at eye height');
  // jump
  await c.keyDown('Space');
  await c.frames(6);
  const j = await c.eval('MC.player.pos.y');
  await c.keyUp('Space');
  c.log('jump y', j);
  c.assert(j > b.y + 0.3, 'Space jumps (y ' + b.y + ' -> ' + j + ')');
  await c.frames(40);
  c.assert(await c.eval('MC.player.onGround'), 'lands again');
  // sprint (double tap W is latched; Ctrl also sprints)
  await c.keyDown('ControlLeft'); await c.keyDown('KeyW'); await c.frames(20);
  c.assert(await c.eval('MC.player.sprinting'), 'Ctrl+W sprints');
  await c.keyUp('KeyW'); await c.keyUp('ControlLeft');
  // water: the lake tile (6,8)/(7,8) at x 18..24, z 24..27 is swimmable and the camera dips below the surface
  await c.eval('MC.player.teleport(21.5, 0.4, 28.6); _camYaw = 0;');
  await c.keyDown('KeyW'); await c.frames(45); await c.keyUp('KeyW');
  const w = await c.eval('({y:MC.player.pos.y, inWater:MC.player.inWater, z:MC.player.pos.z})');
  c.log('lake', JSON.stringify(w));
  c.assert(w.z < 27.5, 'walked into the lake rows (z=' + w.z.toFixed(2) + ')');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  await c.shot('mc-walk');
}
