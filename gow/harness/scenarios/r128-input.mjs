// r128-input: real keyboard/mouse in headless Chromium with real three: movement directions, mouse look, jump, LMB/RMB, hotbar keys + wheel.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'creative'}); MC.renderer.setRenderDistance(4); MC.player.setMode('survival');");
  await c.frames(40);
  const pos = () => c.eval('[camera.position.x, camera.position.y, camera.position.z, _camYaw, _camPitch]');
  c.log('locked?', await c.eval('ghostLocked'), 'noLock', await c.eval('_noLock'));
  await c.page.mouse.click(480, 300); await c.frames(5);
  c.log('after click locked?', await c.eval('ghostLocked'), 'noLock', await c.eval('_noLock'));
  const a = await pos();
  await c.keyDown('KeyW'); await c.frames(30); await c.keyUp('KeyW'); await c.frames(5);
  const b = await pos();
  c.log('W (yaw0): dx,dz', (b[0] - a[0]).toFixed(2), (b[2] - a[2]).toFixed(2));
  c.assert(b[2] - a[2] < -0.5 && Math.abs(b[0] - a[0]) < 0.3, 'W moves toward -Z at yaw 0');
  await c.keyDown('KeyD'); await c.frames(30); await c.keyUp('KeyD'); await c.frames(5);
  const d = await pos();
  c.log('D: dx,dz', (d[0] - b[0]).toFixed(2), (d[2] - b[2]).toFixed(2));
  c.assert(d[0] - b[0] > 0.5, 'D strafes toward +X');
  await c.keyDown('KeyS'); await c.frames(30); await c.keyUp('KeyS'); await c.frames(5);
  const s = await pos();
  c.assert(s[2] - d[2] > 0.5, 'S moves toward +Z');
  // mouse look
  const y0 = (await pos())[3];
  await c.page.mouse.move(480, 300); await c.page.mouse.move(580, 300, { steps: 5 }); await c.frames(5);
  const y1 = (await pos())[3];
  c.log('mouse right: yaw', y0.toFixed(3), '->', y1.toFixed(3));
  const p0 = (await pos())[4];
  await c.page.mouse.move(580, 400, { steps: 5 }); await c.frames(5);
  const p1 = (await pos())[4];
  c.log('mouse down: pitch', p0.toFixed(3), '->', p1.toFixed(3));
  c.assert(y1 < y0 - 0.05, 'mouse right decreases yaw (turns right)');
  c.assert(p1 < p0 - 0.05, 'mouse down looks down (pitch decreases)');
  // forward after yaw (open ground, flying so trees/walls cannot block): W moves along (-sin yaw, -cos yaw)
  for (const yw of [1, -2, 3]) {
    await c.eval(`MC.player.teleport(120.5, 5, 40.5); _camYaw=${yw}; _camPitch=0; MC.player.body.setFlying && MC.player.body.setFlying(true)`);
    await c.frames(10);
    const a = await c.eval('[MC.player.pos.x, MC.player.pos.z]');
    await c.keyDown('KeyW'); await c.frames(20); await c.keyUp('KeyW');
    const b = await c.eval('[MC.player.pos.x, MC.player.pos.z]');
    c.assert((b[0] - a[0]) * -Math.sin(yw) + (b[1] - a[1]) * -Math.cos(yw) > 2, 'W follows yaw ' + yw);
  }
  await c.eval('MC.player.body.setFlying && MC.player.body.setFlying(false); MC.player.teleport(120.5, 2, 40.5)');
  // jump
  await c.frames(20);
  const j0 = await c.eval('MC.player.pos.y');
  await c.keyDown('Space'); await c.frames(8); const j1 = await c.eval('MC.player.pos.y'); await c.keyUp('Space');
  c.assert(j1 > j0 + 0.2, 'Space jumps ' + j0.toFixed(2) + ' -> ' + j1.toFixed(2));
  // hotbar keys + wheel
  await c.page.keyboard.press('Digit3'); await c.frames(3);
  c.assert(await c.eval('MC.inv.sel') === 2 || await c.eval('MC.inv.sel') === 3, 'digit key selects slot (' + await c.eval('MC.inv.sel') + ')');
  const s0 = await c.eval('MC.inv.sel');
  await c.page.mouse.wheel(0, 100); await c.frames(3);
  const s1 = await c.eval('MC.inv.sel');
  c.log('wheel down', s0, '->', s1);
  c.assert(s1 !== s0, 'wheel changes slot');
  // LMB / RMB with real mouse
  await c.eval('_camPitch=-0.7; camera.quaternion.setFromEuler(new THREE.Euler(-0.7,_camYaw,0,"YXZ")); MC.inv.select(1)'); await c.frames(8);
  const t = await c.eval('MC.interact.target ? [MC.interact.target.bx,MC.interact.target.by,MC.interact.target.bz] : null');
  c.log('target', JSON.stringify(t));
  await c.page.mouse.down({ button: 'left' }); await c.frames(80); await c.page.mouse.up({ button: 'left' });
  c.assert(t && await c.eval(`MC.world.getBlock(${t[0]},${t[1]},${t[2]}) === 0`), 'LMB hold breaks the block');
  await c.eval('MC.inv.setSlot(4,{id:MC.B.DIRT,count:5}); MC.inv.select(4)'); await c.frames(5);
  const n0 = await c.eval('MC.inv.count(MC.B.DIRT)');
  await c.page.mouse.down({ button: 'right' }); await c.frames(3); await c.page.mouse.up({ button: 'right' }); await c.frames(3);
  c.assert(await c.eval('MC.inv.count(MC.B.DIRT)') === n0 - 1, 'RMB places');
}
