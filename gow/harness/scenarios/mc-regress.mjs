// mc-regress (verify): browser-level regressions for the defects fixed in the VERIFY pass (see gow/test/regression.test.mjs).
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(10);
  const ev = (s) => c.eval(s);

  // R5: with the voxel layer off (legacy fallback) "Create New World" must skip the mode / seed screen (it would do nothing)
  await c.page.evaluate(() => localStorage.setItem('gow_mc', '0'));
  await c.page.reload();
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(5);
  c.assert(await ev('MC.on') === false, 'gow_mc=0 keeps the legacy game');
  await ev(`tsNav('ts-world'); tsOpenNewWorld()`);
  c.assert(await ev(`document.getElementById('ts-ctrl-pick').classList.contains('ts-active')`), 'legacy: New World goes straight to the controls picker');
  await c.page.evaluate(() => localStorage.removeItem('gow_mc'));
  await c.page.reload();
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(5);
  c.assert(await ev('MC.on') === true, 'voxel layer back on');
  await ev(`tsNav('ts-world'); tsOpenNewWorld()`);
  c.assert(await ev(`document.getElementById('ts-newworld').classList.contains('ts-active')`), 'MC: New World opens the options screen');

  await c.startGame();
  await c.frames(20);

  // R4: a corrupt save must not teleport the commander to NaN
  await ev(`MC.deserialize({seed: 5, mode: 'survival', pos: [NaN, 0, NaN], yaw: NaN, pitch: NaN}, null)`);
  await c.frames(5);
  const p = await ev('({x: MC.player.pos.x, y: MC.player.pos.y, z: MC.player.pos.z, cy: camera.position.y, yaw: _camYaw, pitch: _camPitch})');
  c.assert([p.x, p.y, p.z, p.cy, p.yaw, p.pitch].every(Number.isFinite), 'NaN save position/yaw/pitch falls back to the spawn: ' + JSON.stringify(p));
  await ev(`MC.deserialize({seed: 5, mode: 'survival', pos: [1e30, 0, 1e30], yaw: 1, pitch: 9}, null)`);
  await c.frames(5);
  const q = await ev('({x: MC.player.pos.x, z: MC.player.pos.z, pitch: _camPitch})');
  c.assert(Math.abs(q.x) < 1000 && Math.abs(q.z) < 1000 && Math.abs(q.pitch) <= 1.56, 'absurd save coordinates / pitch are clamped: ' + JSON.stringify(q));

  // seeds: 0, negative and huge ones create a playable world at the spawn
  for (const seed of ['0', '-7', '-2147483648', '4294967295', '99999999999999999999', 'hello world']) {
    const s = await ev(`MC.parseSeed(${JSON.stringify(seed)})`);
    await ev(`MC.newWorld({seed: ${s}, mode: 'creative'})`);
    await c.frames(4);
    const r = await ev('({ground: MC.player.onGround, y: MC.player.pos.y, gy: MC.groundY(MC.player.pos.x, MC.player.pos.z)})');
    c.assert(Number.isFinite(r.y) && Math.abs(r.y - r.gy) < 0.3, 'seed ' + seed + ' (' + s + ') spawns on the ground: ' + JSON.stringify(r));
  }

  // R3: the hand meshes (children of the camera, hence children of a possessed unit) are invisible to raycasts
  await ev(`MC.newWorld({seed: 1337, mode: 'survival'})`); await c.frames(5);
  const hits = await ev(`(function(){
    const u = units.find(x => x.player === 1 && !x.isTNT); possessUnit(u);
    const h = MC.player.hand, list = []; h.traverse(o => { if (o.isMesh) list.push(o); });
    let n = 0; list.forEach(m => { if (!String(m.raycast).includes('never hit by rays')) n++; });   // n = hand meshes that still have a real raycast
    // and the cached hit meshes of the possessed unit still resolve to the unit
    const own = _meshesOf(u).filter(m => m.userData && m.userData.unitRef === u).length;
    exitPossession();
    return { meshes: list.length, hits: n, own };
  })()`);
  c.assert(hits.meshes >= 2 && hits.hits === 0, 'hand meshes have a no-op raycast (the real THREE.Raycaster is mocked here; the spy-THREE unit test covers the semantics): ' + JSON.stringify(hits));
  c.assert(hits.own > 0, 'unit meshes still carry unitRef');

  // explosions / scorch at absurd coordinates used to spin forever (cell loops never advance at |x| > 2^53)
  const t0 = Date.now();
  await ev(`MC.explode(1e30, 0, 1e30, 4.5, {drop: true, scorch: 8}); MC.explodeTNT({x: -1e300, y: 0.4, z: 5e20}); MC.scorch(1e30, 1e30, 8); MC.explode(NaN, 0, NaN, 4.5, {}); MC.explode(10, 0, 10, 1e9, {})`);
  c.assert(Date.now() - t0 < 5000, 'absurd explosions return immediately: ' + (Date.now() - t0) + ' ms');

  const errs = await ev('MC.errors.map(e => e.tag + ": " + e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
}
