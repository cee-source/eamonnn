// mc-boot: the built game boots with the voxel layer on, streams chunks behind the title screen and logs no MC errors.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(20);
  c.assert(await c.eval('MC.on === true'), 'MC.on is true after boot');
  c.assert(await c.eval("gameState === 'TITLE'"), 'starts in TITLE');
  const st = await c.eval('MC.renderer.stats()');
  c.log('stats after boot', JSON.stringify(st));
  c.assert(st.meshedChunks > 0, 'chunks meshed behind the title screen: ' + st.meshedChunks);
  c.assert(await c.eval('chunks.size === 0 && destructibles.length === 0 && craters.length === 0'), 'legacy chunk / destructible / crater containers stay empty');
  c.assert(await c.eval('DAY_LENGTH === 600'), 'day length 600 s');
  c.assert(await c.eval('renderer.shadowMap.enabled === false && sun.castShadow === false'), 'shadows off');
  c.assert(await c.eval('camera.far >= 300'), 'camera far raised');
  c.assert(await c.eval('_skyDome.visible === false && scene.environment === null'), 'legacy sky dome hidden, env map dropped');
  c.assert(await c.eval('towers.some(t=>t.player===1 && t.wx===1.5 && t.wz===1.5)'), 'HQ tower still created');
  c.assert(await c.eval('document.body.classList.contains("mc-on")'), 'body.mc-on css hook');
  const p = await c.eval('[camera.position.x, camera.position.y, camera.position.z, _camYaw]');
  c.log('spawn camera', JSON.stringify(p));
  c.assert(Math.abs(p[0] - 21.5) < 0.01 && Math.abs(p[2] - 29.5) < 0.01 && Math.abs(p[1] - (0.4 + 1.62)) < 0.05, 'spawn eye on the surface at (21,29): ' + JSON.stringify(p));
  c.assert(await c.eval('_camYaw === 0'), 'yaw 0 (faces -Z)');
  // units stand on the surface (flat arena => 0.4) or wade/swim in a lake tile of the home grid (-0.625)
  c.assert(await c.eval('units.every(u=>Math.abs(u.mesh.position.y-0.4)<0.05 || Math.abs(u.mesh.position.y+0.625)<0.05)'), 'units on y=0.4 or swimming at -0.625');
  c.assert(await c.eval('villagers.every(v=>Math.abs(v.mesh.position.y-0.4)<0.05)'), 'villagers on y=0.4');
  await c.startGame();
  await c.frames(40);
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  c.assert(await c.eval("gameState === 'PLAYING'"), 'PLAYING');
  c.assert(await c.eval('MC.player.hand && MC.player.hand.visible'), 'hand visible while playing');
  await c.shot('mc-boot');
}
