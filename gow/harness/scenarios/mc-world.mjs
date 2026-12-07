// mc-world: possession + return, TNT crater, build placement on voxels, arrows stopping on blocks, day/night, minimap colours.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(20);
  const hp0 = await c.eval('playerHP');

  // ---- possession: the camera moves into the unit, eye world position follows the unit, hand hidden; leaving puts the body on the ground ----
  const u = await c.eval('(function(){ const u = units.find(x=>x.player===1 && !x.isTNT && Math.abs(x.mesh.position.y-0.4)<0.05); possessUnit(u); return u.mesh.position.toArray(); })()');
  await c.frames(8);
  const e = await c.eval('({mode:cameraMode, eye:MC.eyeWorld().toArray(), hand:MC.player.hand.visible, uy:possessedUnit.mesh.position.y})');
  c.log('possessed', JSON.stringify(e));
  c.assert(e.mode === 'possess', 'possessing');
  c.assert(Math.abs(e.eye[0] - u[0]) < 0.5 && Math.abs(e.eye[2] - u[2]) < 0.5 && Math.abs(e.eye[1] - (e.uy + 1.5)) < 0.01, 'eyeWorld follows the unit (not the local camera offset)');
  c.assert(e.hand === false, 'hand hidden while possessing');
  await c.keyDown('KeyW'); await c.frames(20); await c.keyUp('KeyW');
  c.assert(await c.eval('Math.abs(possessedUnit.mesh.position.y-0.4)<0.05 || Math.abs(possessedUnit.mesh.position.y+0.625)<0.05'), 'possessed unit stays on the surface');
  await c.eval('exitPossession()');
  await c.frames(10);
  const x = await c.eval('({mode:cameraMode, y:MC.player.pos.y, g:MC.groundY(MC.player.pos.x,MC.player.pos.z), hp:playerHP, hand:MC.player.hand.visible, cam:camera.position.y})');
  c.log('after exit', JSON.stringify(x));
  c.assert(x.mode === 'ghost' && x.hand, 'back in ghost mode with the hand');
  c.assert(Math.abs(x.y - x.g) < 0.05 || x.y < x.g + 0.1, 'commander body on the surface below the unit');
  c.assert(x.hp >= hp0 - 0.01, 'no fall damage when leaving the unit');

  // ---- TNT crater ----
  await c.eval('MC.player.teleport(60.5, 0.4, 30.5)');
  const before = await c.eval('MC.world.exportEdits().edits.length');
  const tnt = await c.eval('(function(){ const t = units.find(x=>x.isTNT && x.player===1); t.mesh.position.set(60.5, 0.4, 20.5); t.fuseActive=false; explode(t); return units.indexOf(t); })()');
  await c.frames(4);
  c.assert(tnt === -1, 'the TNT unit died in its own blast');
  const after = await c.eval('MC.world.exportEdits().edits.length');
  c.log('edits', before, '->', after);
  c.assert(after > before + 40, 'explosion carved blocks (' + (after - before) + ' edits)');
  c.assert(await c.eval('MC.world.getBlock(60,0,20) === 0 && MC.world.getBlock(60,-1,20) === 0'), 'crater under the blast centre');
  c.assert(await c.eval('craters.length === 0'), 'no legacy crater disc');
  c.assert(await c.eval('(function(){ let n=0; for (let x=52;x<=68;x++) for (let z=12;z<=28;z++){ const id=MC.world.getBlock(x, MC.world.surfaceY(x,z), z); if(id===MC.B.BLACK_WOOL||id===MC.B.GRAVEL) n++; } return n; })() > 20'), 'soot scorch around the crater');
  await c.frames(15);
  c.assert(await c.eval('MC.world.dirtyCount === 0'), 'chunks remeshed');

  // ---- build blueprint: placement snaps to the voxel surface, completion levels the ground ----
  await c.eval('MC.player.teleport(30.5, 0.4, 36.5); _camYaw = 0; _camPitch = -0.45;');
  await c.frames(4);
  const gp = await c.eval('(function(){ const p = getGhostPlacementPos(); return p.toArray(); })()');
  c.log('ghost pos', JSON.stringify(gp));
  c.assert(Math.abs(gp[0] - Math.floor(gp[0]) - 0.5) < 1e-6 && Math.abs(gp[1] - 0.4) < 1e-6, 'placement snapped to block centre on the surface');
  await c.eval('playerGold = 500; placeGhost("wall", getGhostPlacementPos());');
  c.assert(await c.eval('ghosts.length === 1 && Math.abs(ghosts[0].mesh.position.y-0.4)<1e-6'), 'blueprint placed');
  // raise one block inside the footprint, then complete: the foundation is levelled up to it
  const gx = Math.floor(gp[0]), gz = Math.floor(gp[2]);
  await c.eval(`MC.world.setBlock(${gx}, 1, ${gz}, MC.B.DIRT); MC.world.setBlock(${gx}, 2, ${gz}, MC.B.DIRT);`);
  await c.eval('completeBuilding(ghosts[0])');
  const wy = await c.eval(`({y: ghosts[0].pos.y, top: MC.groundY(${gx + 0.5}, ${gz + 0.5}), n: scene.children.length})`);
  c.log('built', JSON.stringify(wy));
  c.assert(Math.abs(wy.y - 1.4) < 1e-6 || Math.abs(wy.y - 2.4) < 1e-6, 'building stands on the levelled floor y=' + wy.y);

  // ---- arrows stop on blocks ----
  await c.eval('arrows.length = 0; spawnArrow(new THREE.Vector3(36.5, 3, 40.5), new THREE.Vector3(0,-1,0), 1);');
  await c.frames(40);
  c.assert(await c.eval('arrows.length === 0'), 'arrow removed after hitting the ground');

  // ---- day / night ----
  await c.eval('_dayT = DAY_LENGTH/2;');
  await c.frames(6);
  const night = await c.eval('({dl: MC.S.dl, sky: MC.S.colors.sky.slice(), amb: _ambLight.intensity, sunI: sun.intensity, fd: scene.fog.density})');
  c.log('night', JSON.stringify(night));
  c.assert(night.dl < 0.01 && night.sky[0] + night.sky[1] + night.sky[2] < 0.2 && night.sunI < 0.01, 'midnight is dark');
  await c.eval('_dayT = 0;');
  await c.frames(6);
  const day = await c.eval('({dl: MC.S.dl, sky: MC.S.colors.sky.slice(), amb: _ambLight.intensity, sunI: sun.intensity, fd: scene.fog.density})');
  c.log('day', JSON.stringify(day));
  c.assert(day.dl > 0.99 && Math.abs(day.sky[0] - 0.47) < 0.02 && Math.abs(day.sky[2] - 1) < 0.02 && day.sunI > 0.5, 'noon is bright blue');
  c.assert(day.fd > 0.008 && day.fd < 0.02, 'fog density retuned: ' + day.fd);

  // ---- minimap colours ----
  const col = await c.eval('[MC.mapColor(21,29), MC.mapColor(21,25), MC.mapColor(300,300)]');
  c.log('mapcolor', JSON.stringify(col));
  c.assert(col[0].startsWith('rgb(') && col[1] !== col[0], 'grass and lake differ on the minimap');

  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  await c.shot('mc-world');
}
