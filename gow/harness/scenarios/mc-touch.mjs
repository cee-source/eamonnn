// mc-touch (verify): the touch control mode in MC mode: joystick moves the commander, the look area turns the camera,
// the jump / mine / place / inventory buttons work, and the HUD is hidden on game over.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(10);
  await c.startGame('touch');
  await c.frames(20);
  const ev = (s) => c.eval(s);
  c.assert(await ev('controlMode') === 'touch' && await ev('MC.on'), 'touch mode with the voxel layer');
  // generic synthetic touch helper: one finger per element
  await ev(`window.__touch = function(id, type, x, y){ const el = document.getElementById(id); const t = new Touch({identifier: 7, target: el, clientX: x, clientY: y});
    el.dispatchEvent(new TouchEvent(type, {touches: type === 'touchend' ? [] : [t], targetTouches: [t], changedTouches: [t], bubbles: true, cancelable: true})); }`);
  // joystick
  const a = await ev('MC.player.pos.z');
  const box = await c.page.evaluate(() => { const r = document.getElementById('mjoy-outer').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  await ev(`__touch('mjoy-outer', 'touchstart', ${box[0]}, ${box[1]}); __touch('mjoy-outer', 'touchmove', ${box[0]}, ${box[1] - 40})`);
  await c.frames(40);
  await ev(`__touch('mjoy-outer', 'touchend', ${box[0]}, ${box[1]})`);
  await c.frames(5);
  const b = await ev('MC.player.pos.z');
  c.assert(b < a - 2, 'joystick moves the commander north: ' + a + ' -> ' + b);
  // look area
  const yaw0 = await ev('_camYaw');
  await ev(`__touch('mobile-look-area', 'touchstart', 800, 300); __touch('mobile-look-area', 'touchmove', 700, 300); __touch('mobile-look-area', 'touchend', 700, 300)`);
  c.assert(Math.abs(await ev('_camYaw') - yaw0) > 0.1, 'look area rotates the camera');
  // jump button
  c.assert(await ev(`getComputedStyle(document.getElementById('mmc-jump')).display`) === 'flex', 'jump button is visible in touch mode');
  await ev('MC.player.teleport(60.5, MC.groundY(60.5, 29.5), 29.5)'); await c.frames(10);   // dry land (the joystick walk ended in a lake)
  const y0 = await ev('MC.player.pos.y');
  await ev(`__touch('mmc-jump', 'touchstart', 5, 5)`); await c.frames(8);
  const y1 = await ev('MC.player.pos.y');
  await ev(`__touch('mmc-jump', 'touchend', 5, 5)`); await c.frames(40);
  c.assert(y1 > y0 + 0.3, 'jump button jumps: ' + y0 + ' -> ' + y1);
  c.assert(await ev('ghostKeys.Space') === false, 'jump key released');
  // mine: aim at the ground block ahead, tap breaks progress, hold mines it (creative = instant)
  await ev(`MC.player.setMode('creative'); _camPitch = -0.7; MC.inv.select(0)`); await c.frames(8);
  const t = await ev('MC.interact.target ? [MC.interact.target.bx, MC.interact.target.by, MC.interact.target.bz] : null');
  c.assert(t, 'a target block is in reach');
  if (t) {
    await ev(`__touch('mmc-mine', 'touchstart', 5, 5)`); await c.frames(3); await ev(`__touch('mmc-mine', 'touchend', 5, 5)`); await c.frames(3);
    c.assert(await ev(`MC.world.getBlock(${t[0]}, ${t[1]}, ${t[2]})`) === 0, 'mine button breaks the targeted block (creative tap)');
    await ev(`MC.inv.setSlot(1, {id: MC.B.STONE, count: 1}); MC.inv.select(1)`); await c.frames(4);
    await ev(`__touch('mmc-place', 'touchstart', 5, 5)`); await c.frames(3); await ev(`__touch('mmc-place', 'touchend', 5, 5)`); await c.frames(3);
    c.assert(await ev(`MC.world.getBlock(${t[0]}, ${t[1]}, ${t[2]})`) !== 0, 'place button puts a block back');
  }
  // inventory button toggles the screen
  await ev(`__touch('mmc-inv', 'touchstart', 5, 5); __touch('mmc-inv', 'touchend', 5, 5)`); await c.frames(3);
  c.assert(await ev('MC.hud.isOpen()') === true, 'inventory button opens the inventory');
  await ev(`__touch('mmc-inv', 'touchstart', 5, 5); __touch('mmc-inv', 'touchend', 5, 5)`); await c.frames(3);
  c.assert(await ev('MC.hud.isOpen()') === false, 'inventory button closes it again');
  // game over freezes the loop: the voxel HUD must go away and no errors appear
  await ev('triggerGameOver()'); await c.frames(10);
  c.assert(await ev(`getComputedStyle(document.getElementById('mc-hud')).display`) === 'none', 'HUD hidden on game over');
  const errs = await ev('MC.errors.map(e => e.tag + ": " + e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
}
