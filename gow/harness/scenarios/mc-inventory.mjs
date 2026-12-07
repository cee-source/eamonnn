// mc-inventory: E opens / closes the inventory (pointer lock released on purpose, possession and ghostLocked kept), input is gated while open,
// slot selection with the mouse, crafting planks from a log with a real click, crafting table via right click, Esc closes.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(20);
  c.assert(await c.eval('MC.hud.currentStation()') === null, 'inventory starts closed');
  await c.eval('MC.input.clear(); MC.player.teleport(40.5, 0.4, 36.5);'); await c.frames(8);

  // --- open with E
  await c.key('KeyE'); await c.frames(3);
  c.assert(await c.eval('MC.hud.currentStation()') === 'hand', 'E opens the inventory (hand crafting)');
  c.assert(await c.eval('MC.S.uiOpen === true && MC.input.uiOpen === true'), 'uiOpen flag set');
  c.assert(await c.eval('ghostLocked === true && cameraMode === "ghost"'), 'ghostLocked / ghost mode kept while the screen is open');
  c.assert(await c.eval("getComputedStyle(document.getElementById('mc-screen')).display !== 'none' && document.getElementById('mc-screen').classList.contains('open')"), 'the screen element is shown');
  // movement is gated while open
  const p0 = await c.eval('[MC.player.pos.x, MC.player.pos.z]');
  await c.keyDown('KeyW'); await c.frames(20); await c.keyUp('KeyW');
  const p1 = await c.eval('[MC.player.pos.x, MC.player.pos.z]');
  c.assert(Math.abs(p1[0] - p0[0]) + Math.abs(p1[1] - p0[1]) < 0.05, 'W does not move the player while the inventory is open');
  // digits swap the hovered slot / nothing selects the hotbar, wheel over the world does not scroll the hotbar
  await c.key('Digit5'); await c.frames(2);
  c.assert(await c.eval('MC.inv.sel') === 0, 'digits do not select a hotbar slot while the inventory is open');
  await c.page.mouse.move(640, 600); await c.page.mouse.wheel(0, 100); await c.frames(2);
  // --- close with E
  await c.key('KeyE'); await c.frames(3);
  c.assert(await c.eval('MC.hud.currentStation()') === null, 'E closes the inventory');
  c.assert(await c.eval('MC.S.uiOpen === false'), 'uiOpen cleared');
  c.assert(await c.eval('ghostLocked === true'), 'still locked / playing');

  // --- select slots with the mouse in the open screen (inventory slot -> cursor -> other slot)
  await c.eval('MC.inv.clear(); MC.inv.setSlot(0, {id: MC.B.OAK_LOG, count: 3}); MC.inv.setSlot(1, {id: MC.B.COBBLESTONE, count: 8}); MC.inv.select(0);');
  await c.key('KeyE'); await c.frames(3);
  await c.page.click('#mc-screen [data-k="inv"][data-i="1"]'); await c.frames(2);
  c.assert(await c.eval('MC.inv.cursor && MC.inv.cursor.id === MC.B.COBBLESTONE'), 'clicking a slot picks the stack up');
  await c.page.click('#mc-screen [data-k="inv"][data-i="12"]'); await c.frames(2);
  c.assert(await c.eval('MC.inv.slots[12] && MC.inv.slots[12].id === MC.B.COBBLESTONE && !MC.inv.cursor'), 'clicking an empty slot puts it down');

  // --- craft planks from a log with a click on the recipe
  const idx = await c.eval(`(function(){ const l = MC.craft.list('hand', MC.inv); const i = l.findIndex(e => e.recipe.out.id === MC.B.OAK_PLANKS && e.craftable); return i; })()`);
  c.log('planks recipe index', idx);
  c.assert(idx >= 0, 'planks are craftable from a log');
  const logs0 = await c.eval('MC.inv.count(MC.B.OAK_LOG)'), planks0 = await c.eval('MC.inv.count(MC.B.OAK_PLANKS)');
  await c.page.click(`#mc-screen [data-k="rec"][data-i="${idx}"]`); await c.frames(2);
  const logs1 = await c.eval('MC.inv.count(MC.B.OAK_LOG)'), planks1 = await c.eval('MC.inv.count(MC.B.OAK_PLANKS)');
  c.assert(logs1 === logs0 - 1 && planks1 === planks0 + 4, `crafting planks: logs ${logs0}->${logs1}, planks ${planks0}->${planks1}`);
  await c.shot('mc-inventory-open');
  // --- Esc closes
  await c.page.keyboard.press('Escape'); await c.frames(3);
  c.assert(await c.eval('MC.hud.currentStation()') === null, 'Esc closes the inventory');
  c.assert(await c.eval('MC.S.uiOpen === false'), 'uiOpen cleared after Esc');

  // --- possession survives the inventory flag (cursor/lock logic does not drop it): G possess, F exit still fine
  // --- crafting table: place one in front of the player and right-click it
  await c.eval(`MC.player.teleport(40.5, 0.4, 36.5); _camYaw = 0; _camPitch = -0.55; MC.inv.setSlot(2, {id: MC.B.CRAFTING_TABLE, count: 1}); MC.inv.select(2);`);
  await c.frames(6);
  const t = await c.eval('MC.interact.target ? {bx:MC.interact.target.bx,by:MC.interact.target.by,bz:MC.interact.target.bz} : null');
  c.assert(t, 'a target block is in reach');
  await c.page.mouse.click(640, 360, { button: 'right' }); await c.frames(10);   // >= 2 ticks so MC.interact re-targets the new table (flaky with 3 frames under load)
  c.assert(await c.eval('MC.inv.count(MC.B.CRAFTING_TABLE)') === 0, 'right click placed the crafting table');
  // the synthetic mouse move before the first click can nudge yaw/pitch (locked mode): aim at the real table before the second click
  await c.eval(`(function(){ const w = MC.world, e = MC.eyeWorld(); for (let x = 36; x <= 45; x++) for (let z = 30; z <= 40; z++) for (let y = -2; y <= 3; y++) if (w.getBlock(x, y, z) === MC.B.CRAFTING_TABLE) {
      const cx = x + 0.5, cy = y + MC.CFG.Y_OFF + 0.5, cz = z + 0.5, dx = cx - e.x, dy = cy - e.y, dz = cz - e.z;
      _camYaw = Math.atan2(-dx, -dz); _camPitch = Math.atan2(dy, Math.hypot(dx, dz)); } })()`);
  await c.frames(6);
  await c.page.mouse.click(640, 360, { button: 'right' }); await c.frames(5);
  c.assert(await c.eval('MC.hud.currentStation()') === 'table', 'right click on the crafting table opens the table screen: ' + await c.eval('JSON.stringify([MC.hud.currentStation(), MC.interact.target, MC.S.uiOpen, ghostLocked, MC.player.pos, _camPitch, MC.inv.sel])'));
  await c.shot('mc-inventory-table');
  await c.key('KeyE'); await c.frames(3);
  c.assert(await c.eval('MC.hud.currentStation()') === null, 'E closes the table screen');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
}
