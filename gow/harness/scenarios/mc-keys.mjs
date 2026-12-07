// mc-keys: the Integration B key bindings through REAL keyboard / mouse events: digits, wheel, F3, F5 (no reload), F6, Q drop, V radio, G possess,
// E inventory, T chat (+ stuck-key traps), Space jump, blur clears keys, title-screen keys are inert.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(10);
  // --- title screen: keys must not reach the game (F used to grab the pointer there, typing moved the commander)
  await c.eval('window.__sentinel = 1');
  await c.key('KeyF'); await c.key('KeyW', 80);
  c.assert(await c.eval('ghostLocked === false'), 'F on the title screen does not lock the pointer');
  c.assert(await c.eval("!ghostKeys['KeyW']"), 'title screen keys are not recorded');
  await c.startGame();
  await c.frames(20);
  await c.eval('MC.input.clear()');
  const lockInfo = await c.eval('({noLock:_noLock, locked:ghostLocked, mode:MC.player.mode, sel:MC.inv.sel})');
  c.log('lock', JSON.stringify(lockInfo));
  c.assert(lockInfo.locked, 'ghostLocked after start');

  // --- digits / wheel
  await c.key('Digit3');
  c.assert(await c.eval('MC.inv.sel') === 2, 'Digit3 selects slot 3');
  await c.key('Digit9');
  c.assert(await c.eval('MC.inv.sel') === 8, 'Digit9 selects slot 9 (the wand)');
  await c.page.mouse.move(640, 360);
  await c.page.mouse.wheel(0, 100);
  await c.frames(2);
  c.assert(await c.eval('MC.inv.sel') === 0, 'wheel down wraps to slot 1: ' + await c.eval('MC.inv.sel'));
  await c.page.mouse.wheel(0, -100);
  await c.frames(2);
  c.assert(await c.eval('MC.inv.sel') === 8, 'wheel up goes back');
  c.assert(await c.eval("document.body.classList.contains('mc-wand')"), 'wand selected: mana bar visible (body.mc-wand)');
  await c.key('Digit1');
  await c.frames(3);
  c.assert(!(await c.eval("document.body.classList.contains('mc-wand')")), 'other item: mana bar hidden');

  // --- F3 debug, F5 does not reload, F6 saves
  await c.key('F3'); await c.frames(8);
  c.assert(await c.eval('MC.hud.debugVisible()'), 'F3 shows the debug panel');
  const dbg = await c.eval("document.getElementById('mc-dbgL') ? document.getElementById('mc-dbgL').textContent : ''");
  c.log('debug', dbg.slice(0, 160));
  c.assert(/XYZ/.test(dbg) && /Seed/.test(dbg), 'debug panel lists XYZ and the seed');
  await c.key('F3');
  c.assert(!(await c.eval('MC.hud.debugVisible()')), 'F3 again hides it');
  await c.key('F5'); await c.frames(5);
  c.assert(await c.eval('window.__sentinel') === 1, 'F5 did not reload the page');
  await c.eval("localStorage.removeItem('gow_saves')");
  await c.key('F6'); await c.frames(3);
  let saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves')||'[]')");
  c.assert(saves.length === 1 && saves[0].ver === 2 && saves[0].mc && saves[0].mc.seed === await c.eval('MC.S.seed'), 'F6 wrote a ver 2 save with the mc block');
  await c.keyDown('ControlLeft'); await c.keyDown('KeyS'); await c.keyUp('KeyS'); await c.keyUp('ControlLeft'); await c.frames(2);
  saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves')||'[]')");
  c.assert(saves.length === 1, 'plain Ctrl+S while the mouse is captured does not save (sprint + back)');
  await c.keyDown('ControlLeft'); await c.keyDown('Shift'); await c.keyDown('KeyS'); await c.keyUp('KeyS'); await c.keyUp('Shift'); await c.keyUp('ControlLeft'); await c.frames(2);
  saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves')||'[]')");
  c.assert(saves.length === 2, 'Ctrl+Shift+S saves: ' + saves.length);

  // --- Q drops one item
  await c.eval('MC.inv.setSlot(4, {id: MC.B.OAK_PLANKS, count: 16}); MC.inv.select(4);');
  const drops0 = await c.eval('MC.interact.dropCount()');
  await c.key('KeyQ'); await c.frames(2);
  c.assert(await c.eval('MC.inv.slots[4].count') === 15, 'Q dropped one plank');
  c.assert(await c.eval('MC.interact.dropCount()') === drops0 + 1, 'a drop entity exists');

  // --- Space jumps (through MC.player, not the radio)
  await c.eval('MC.input.clear(); MC.player.teleport(40.5, 0.4, 36.5);'); await c.frames(10);
  const y0 = await c.eval('MC.player.pos.y');
  await c.keyDown('Space'); await c.frames(6);
  const y1 = await c.eval('MC.player.pos.y');
  await c.keyUp('Space');
  c.assert(y1 > y0 + 0.3, 'Space jumps ' + y0 + ' -> ' + y1);
  await c.frames(40);

  // --- V radio: no crash, Space no longer transmits
  await c.key('KeyV', 100); await c.frames(2);

  // --- T opens the chat, held keys are released, Enter sends + hands the keyboard back
  await c.keyDown('KeyW'); await c.frames(3);
  c.assert(await c.eval("ghostKeys['KeyW'] === true"), 'W is held');
  await c.keyDown('KeyT'); await c.keyUp('KeyT'); await c.frames(2);
  c.assert(await c.eval("document.activeElement === chatIn"), 'T focuses the chat input');
  c.assert(await c.eval("!ghostKeys['KeyW']"), 'focusing the chat released the held W (stuck key trap)');
  await c.keyUp('KeyW');
  await c.page.keyboard.type('hello');
  c.assert(await c.eval('chatIn.value') === 'hello', 'typed text lands in the chat box, not the game: ' + await c.eval('chatIn.value'));
  c.assert(await c.eval('MC.inv.sel') === 4, 'typing did not change the hotbar');
  await c.page.keyboard.press('Enter'); await c.frames(2);
  c.assert(await c.eval("document.activeElement !== chatIn"), 'Enter sent and blurred the chat box');
  c.assert(await c.eval("chatLog.textContent.includes('hello')"), 'the line reached the chat log');
  await c.key('KeyT'); await c.frames(1);
  c.assert(await c.eval("document.activeElement === chatIn"), 'T opens the chat again');
  await c.page.keyboard.press('Escape'); await c.frames(1);
  c.assert(await c.eval("document.activeElement !== chatIn"), 'Esc closes the chat');

  // --- command menu: restored by the _setHUDVisible fix (it used to stay display:none forever)
  await c.key('Slash'); await c.frames(3);
  c.assert(await c.eval("document.getElementById('cmd-menu').classList.contains('cmd-visible') && getComputedStyle(document.getElementById('cmd-menu')).display !== 'none'"), '/ shows the command menu (trap 3 fixed)');
  await c.shot('mc-cmdmenu');
  await c.key('Digit5'); await c.frames(1);
  c.assert(await c.eval('MC.inv.sel') === 4, 'digits 5-9 do not select the hotbar while the command menu is open');
  await c.key('Escape'); await c.frames(2);
  c.assert(!(await c.eval('_cmdVisible')), 'Esc closes the command menu');

  // --- hidden tab: keys released + autosave written
  await c.keyDown('KeyA'); await c.frames(2);
  await c.eval("localStorage.removeItem('gow_saves'); Object.defineProperty(document, 'hidden', {get: () => true, configurable: true}); document.dispatchEvent(new Event('visibilitychange'));");
  c.assert(await c.eval("!ghostKeys['KeyA']"), 'hiding the tab releases held keys');
  c.assert(await c.eval("JSON.parse(localStorage.getItem('gow_saves')||'[]').some(s => s.slot === 'autosave')"), 'hiding the tab writes the autosave');
  await c.eval("delete document.hidden"); await c.keyUp('KeyA');

  // --- window blur releases keys
  await c.keyDown('KeyD'); await c.frames(2);
  await c.eval("window.dispatchEvent(new Event('blur'))");
  c.assert(await c.eval("!ghostKeys['KeyD']"), 'blur clears held keys');
  await c.keyUp('KeyD');

  // --- G possesses what the crosshair points at (raycast stubbed: the mock has no geometry), F leaves possession, E is not possess any more
  await c.eval(`window.__rc = raycaster.intersectObjects; raycaster.intersectObjects = function(list){ const u = units.find(x=>x.player===1); return [{object:{userData:{unitRef:u}}, distance:4, point:camera.position.clone()}]; };`);
  await c.key('KeyE'); await c.frames(3);
  c.assert(await c.eval("cameraMode") === 'ghost', 'E does not possess any more');
  c.assert(await c.eval('MC.hud.currentStation()') === 'hand', 'E opened the inventory');
  await c.key('KeyE'); await c.frames(3);
  c.assert(await c.eval('MC.hud.currentStation()') === null, 'E closed it again');
  await c.key('KeyG'); await c.frames(3);
  c.assert(await c.eval("cameraMode") === 'possess', 'G possesses the unit under the crosshair');
  c.assert(await c.eval("document.body.classList.contains('possessing')"), 'body.possessing set');
  await c.key('Digit3'); await c.frames(2);
  c.assert(await c.eval('MC.inv.sel') === 4, 'digits do not change the hotbar while possessing');
  await c.key('KeyF'); await c.frames(3);
  c.assert(await c.eval("cameraMode") === 'ghost', 'F leaves possession');
  c.assert(!(await c.eval("document.body.classList.contains('possessing')")), 'body.possessing cleared');
  await c.eval('raycaster.intersectObjects = window.__rc;');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  await c.shot('mc-keys');
}
