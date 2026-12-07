// mc-title: Minecraft title screen: dirt background, new-world screen (mode / seed / render distance), settings persisted in gow_settings,
// world creation applies the seed + mode before the game starts; death screen + respawn; unified mouse dispatcher (possess / wand / eat).
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.eval("localStorage.removeItem('gow_settings')");
  await c.frames(10);
  c.assert(await c.eval("/url\\(/.test(document.getElementById('title-screen').style.backgroundImage)"), 'title screen has the dirt data-URL background');
  c.assert(!(await c.eval("document.getElementById('game-canvas').classList.contains('menu-blur')")), 'no CSS blur pass in MC mode');
  await c.shot('title-main');
  // --- settings
  await c.page.click('text=Settings'); await c.frames(2);
  c.assert(await c.eval("document.getElementById('ts-settings').classList.contains('ts-active')"), 'settings screen opens');
  await c.eval("tsSetting('fov', 90); tsSetting('mouseSens', 1.5); tsSettingToggle('clouds'); tsSettingCycle('renderDistance');");
  const st = await c.eval("JSON.parse(localStorage.getItem('gow_settings'))");
  c.log('settings', JSON.stringify(st));
  c.assert(st.fov === 90 && st.mouseSens === 1.5 && st.clouds === false && st.renderDistance === 7, 'settings persisted to gow_settings');
  c.assert(await c.eval('camera.fov') === 90 && await c.eval('MC.sens()') === 1.5, 'fov and sensitivity applied live');
  c.assert(await c.eval("document.getElementById('st-fov-l').textContent") === 'FOV: 90', 'labels follow');
  await c.shot('title-settings');
  await c.eval("tsNav('ts-main'); tsSetting('renderDistance', 5); tsSetting('clouds', true); tsSetting('fov', 70); tsSetting('mouseSens', 1);");
  // --- new world: creative + seed
  await c.eval("tsNav('ts-world'); tsOpenNewWorld();");
  c.assert(await c.eval("document.getElementById('ts-newworld').classList.contains('ts-active')"), 'new world screen is active');
  c.assert(await c.eval("document.getElementById('ts-rd-btn').textContent") === 'Render Distance: 5 chunks', 'render distance follows settings');
  await c.page.click('#ts-mode-btn');
  c.assert(await c.eval("document.getElementById('ts-mode-btn').textContent") === 'Game Mode: Creative', 'mode button cycles to Creative');
  await c.page.click('#ts-rd-btn'); await c.page.click('#ts-rd-btn');
  c.assert(await c.eval("document.getElementById('ts-rd-btn').textContent") === 'Render Distance: 7 chunks', 'render distance cycles');
  await c.page.fill('#ts-seed', 'cheese');
  await c.page.keyboard.press('KeyW');
  c.assert(await c.eval("!ghostKeys['KeyW']"), 'typing in the seed box does not feed the game');
  await c.shot('title-newworld');
  await c.page.click('#ts-newworld button:has-text("Create New World")');
  c.assert(await c.eval("document.getElementById('ts-ctrl-pick').classList.contains('ts-active')"), 'Create goes to the controls picker');
  await c.page.click('#ts-ctrl-pick .ts-ctrl-card >> nth=0');
  await c.page.waitForFunction("gameState === 'PLAYING'", null, { timeout: 10000 });
  await c.frames(10);
  const seed = await c.eval('MC.S.seed'), expect = await c.eval("MC.parseSeed('cheesew')");   // the W key press above typed into the seed box
  c.assert(seed === expect && await c.eval('MC.world.seed') === expect, 'seed "cheese" applied before play: ' + seed + ' expected ' + expect);
  c.assert(await c.eval("MC.player.mode") === 'creative' && await c.eval('MC.inv.creative'), 'creative mode applied');
  c.assert(await c.eval('MC.settings.get("renderDistance")') === 7 && await c.eval('MC.S.rd') === 7, 'render distance applied');
  const spawn = await c.eval('({y:MC.player.pos.y, g:MC.groundY(MC.player.pos.x, MC.player.pos.z), onGround: MC.player.onGround})');
  c.assert(Math.abs(spawn.y - spawn.g) < 0.05, 'the player stands on the new world: ' + JSON.stringify(spawn));
  // --- creative: no damage, hearts full
  await c.eval('damagePlayer(50)');
  c.assert(await c.eval('playerHP') === 100, 'creative takes no damage');

  // --- survival death + respawn
  await c.eval("MC.player.setMode('survival'); MC.inv.starterKit('survival'); MC.resetSurvival(); playerHP = 100;");
  await c.frames(5);
  await c.eval('damagePlayer(30)');
  c.assert(await c.eval('playerHP') === 70, 'survival takes damage');
  await c.eval('damagePlayer(500)'); await c.frames(3);
  c.assert(await c.eval('MC.S.dead === true && _gameOver === false'), 'death sets playerDead, not the castle game over');
  c.assert(await c.eval("getComputedStyle(document.getElementById('mc-death')).display") === 'flex', 'death screen is shown');
  c.assert(await c.eval('MC.inv.slots.every(s => !s)') && await c.eval('MC.interact.dropCount()') > 0, 'the inventory fell out as item drops');
  await c.shot('mc-death');
  // input is ignored while dead
  await c.key('Digit5'); await c.keyDown('KeyW'); await c.frames(10); await c.keyUp('KeyW');
  await c.page.click('text=Respawn'); await c.frames(5);
  c.assert(await c.eval('MC.S.dead === false && playerHP === 100'), 'respawn restores full health');
  c.assert(await c.eval("getComputedStyle(document.getElementById('mc-death')).display") === 'none', 'death screen hidden again');
  c.assert(await c.eval('MC.inv.count(MC.I.MAGIC_WAND) >= 1 && MC.inv.count(MC.I.WOODEN_PICKAXE) >= 1'), 'respawn kit: pickaxe, sword, wand (+ the dropped items when standing on them)');
  c.assert(await c.eval('MC.survival.hunger === 20'), 'hunger reset');
  c.assert(await c.eval('_gameOver') === false, 'game continues');

  // --- hunger drains with sprinting and refills by eating
  await c.eval('MC.survival.exh = 3.9; MC.survival.sat = 0; MC.survival.hunger = 20; MC.survival.exh += 0.5;'); await c.frames(3);
  c.assert(await c.eval('MC.survival.hunger') === 19, 'exhaustion eats a hunger point: ' + await c.eval('MC.survival.hunger'));
  await c.eval("MC.inv.setSlot(5, {id: MC.I.APPLE, count: 2}); MC.inv.select(5); MC.survival.hunger = 10; MC.survival.sat = 0;");
  await c.page.mouse.click(640, 360, { button: 'right' }); await c.frames(3);
  c.assert(await c.eval('MC.survival.hunger') === 14 && await c.eval('MC.inv.slots[5].count') === 1, 'right click eats an apple: hunger ' + await c.eval('MC.survival.hunger'));

  // --- wand: left click fires the mana bolt
  await c.eval('MC.inv.select(MC.inv.slots.findIndex(s => s && s.id === MC.I.MAGIC_WAND)); playerMana = 100;');
  const shots0 = await c.eval('playerShots.length');
  await c.page.mouse.click(640, 360); await c.frames(2);
  c.assert(await c.eval('playerShots.length') === shots0 + 1 || await c.eval('playerMana') < 100, 'LMB with the wand fires a mana bolt');

  // --- LMB on a friendly unit possesses it, LMB on an enemy in reach hits it, RMB on a villager talks (raycast stubbed: the mock has no geometry)
  await c.eval(`window.__rc = raycaster.intersectObjects; window.__hit = null; raycaster.intersectObjects = function(list){ return window.__hit ? [window.__hit] : []; };`);
  await c.eval(`window.__hit = {object:{userData:{unitRef: units.find(x=>x.player===1)}}, distance: 12, point: camera.position.clone()};`);
  await c.page.mouse.click(640, 360); await c.frames(3);
  c.assert(await c.eval('cameraMode') === 'possess', 'LMB on a friendly unit possesses it');
  await c.key('KeyF'); await c.frames(3);
  c.assert(await c.eval('cameraMode') === 'ghost', 'F leaves possession');
  await c.eval('MC.player.teleport(40.5, 0.4, 36.5); MC.env.setYawPitch(0, 0);'); await c.frames(5);
  await c.eval('MC.inv.setSlot(0, {id: MC.I.IRON_SWORD || MC.I.WOODEN_SWORD, count: 1}); MC.inv.select(0);');
  await c.eval(`window.__en = units.find(x=>x.player===2); window.__hp0 = window.__en.hp; window.__hit = {object:{userData:{unitRef: window.__en}}, distance: 2.5, point: camera.position.clone()};`);
  await c.page.mouse.click(640, 360); await c.frames(3);
  const dmg = await c.eval('window.__hp0 - window.__en.hp');
  c.assert(dmg >= 15, 'LMB with a sword damages the enemy unit in reach on the 0..100 scale: ' + dmg);
  await c.eval(`window.__hit = {object:{userData:{unitRef: window.__en}}, distance: 9, point: camera.position.clone()}; window.__hp1 = window.__en.hp;`);
  await c.page.mouse.click(640, 360); await c.frames(3);
  c.assert(await c.eval('window.__en.hp') === await c.eval('window.__hp1'), 'enemy beyond melee reach is not hit');
  await c.eval('raycaster.intersectObjects = window.__rc;');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  await c.shot('mc-title-end');
}
