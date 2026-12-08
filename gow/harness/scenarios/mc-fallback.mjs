// mc-fallback: the iframe (no pointer lock) mode: drag looks, a stationary press held > 250 ms mines, a tap hits once / places, RMB drag looks, RMB tap places.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(15);
  // emulate the sandboxed artifact: no lock element, fallback flags as pointerlockerror sets them
  await c.eval('document.exitPointerLock(); _noLock = true; ghostLocked = true; MC.input.clear();');
  await c.frames(5);
  await c.eval('MC.player.teleport(30.5, 0.4, 36.5); _camYaw = 0; _camPitch = -0.7; MC.inv.select(2);'); // shovel
  await c.frames(8);
  const t = await c.eval('MC.interact.target ? {bx:MC.interact.target.bx, by:MC.interact.target.by, bz:MC.interact.target.bz} : null');
  c.assert(t, 'a block is targeted');
  // --- stationary press > 250 ms mines
  await c.page.mouse.move(640, 360);
  await c.page.mouse.down({ button: 'left' });
  await c.sleep(120); await c.frames(2);
  c.assert(await c.eval('MC.interact.breakProgress') === 0 || !(await c.eval('MC.interact.breaking')), 'a short press is not mining yet');
  await c.sleep(450); await c.frames(3);
  c.assert(await c.eval('MC.interact.breaking'), 'press held > 250 ms without moving mines');
  c.assert((await c.eval('MC.interact.breakProgress')) > 0 || (await c.eval(`MC.world.getBlock(${t.bx},${t.by},${t.bz}) === 0`)), 'break progress grows (or the block already broke on slow real-GL frames): ' + await c.eval('MC.interact.breakProgress'));
  await c.page.mouse.up({ button: 'left' }); await c.frames(3);
  c.assert(!(await c.eval('MC.interact.breaking')), 'release stops mining');
  // --- drag looks and does not mine
  const yaw0 = await c.eval('_camYaw');
  await c.page.mouse.move(640, 360);
  await c.page.mouse.down({ button: 'left' });
  for (let i = 1; i <= 10; i++) { await c.page.mouse.move(640 + i * 12, 360); await c.sleep(30); }
  await c.sleep(350); await c.frames(3);
  c.assert(!(await c.eval('MC.interact.breaking')), 'a dragging press never mines');
  await c.page.mouse.up({ button: 'left' }); await c.frames(3);
  const yaw1 = await c.eval('_camYaw');
  c.assert(Math.abs(yaw1 - yaw0) > 0.1, 'dragging with LMB looks around: ' + yaw0 + ' -> ' + yaw1);
  // RMB drag looks too
  await c.page.mouse.move(640, 360);
  await c.page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 8; i++) { await c.page.mouse.move(640 - i * 10, 360); await c.sleep(25); }
  await c.page.mouse.up({ button: 'right' }); await c.frames(3);
  c.assert(Math.abs(await c.eval('_camYaw') - yaw1) > 0.08, 'RMB drag looks');
  // --- tap places (RMB) with a block in hand, tap hits once (LMB)
  await c.eval('_camYaw = 0; _camPitch = -0.7; MC.inv.setSlot(3, {id: MC.B.COBBLESTONE, count: 5}); MC.inv.select(3);'); await c.frames(6);
  const before = await c.eval('MC.inv.count(MC.B.COBBLESTONE)');
  await c.page.mouse.move(640, 360);
  await c.page.mouse.down({ button: 'right' }); await c.sleep(60); await c.page.mouse.up({ button: 'right' }); await c.frames(3);
  c.assert(await c.eval('MC.inv.count(MC.B.COBBLESTONE)') === before - 1, 'RMB tap places one block');
  await c.eval('MC.inv.select(2);'); await c.frames(3);
  await c.page.mouse.down({ button: 'left' }); await c.sleep(70); await c.page.mouse.up({ button: 'left' }); await c.frames(3);
  c.assert(await c.eval('MC.interact.breakProgress') > 0, 'LMB tap lands one hit worth of progress');
  c.assert(await c.eval('ghostLocked && _noLock'), 'still in fallback mode');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
}
