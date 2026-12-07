// mc-save-load: create a creative world with a seed, edit blocks, change the inventory and position, save (F6 + autosave), reload the page,
// load from the title screen: seed, mode, edits, inventory, position and unit heights are restored. Also: save rotation + vox cleanup,
// old (pre-MC) saves still load, no duplicate Legacy row, quota errors do not throw.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.eval("localStorage.clear()");
  await c.frames(5);
  // --- create: creative, seed 777
  await c.eval("tsNav('ts-world'); tsOpenNewWorld(); tsCycleMode(); document.getElementById('ts-seed').value = '777'; tsCreateWorld(); tsPickControl('keyboard');");
  await c.page.waitForFunction("gameState === 'PLAYING'", null, { timeout: 10000 });
  await c.frames(15);
  c.assert(await c.eval('MC.S.seed') === 777 && await c.eval('MC.player.mode') === 'creative', 'new world: seed 777, creative');
  // --- edits + state
  await c.eval(`const B = MC.B, w = MC.world;
    w.setBlock(30, 0, 36, B.AIR); w.setBlock(30, 5, 36, B.GOLD_ORE); w.setBlock(31, 1, 36, B.TNT); w.setBlock(32, 0, 36, B.AIR);
    MC.inv.setSlot(3, {id: B.DIAMOND_ORE, count: 7}); MC.inv.select(3);
    MC.player.teleport(50.5, MC.groundY(50.5, 33.5), 33.5); MC.env.setYawPitch(1.2, -0.3);
    window.__u = units.find(u => u.player === 1 && !u.isBuilder); window.__u.mesh.position.set(61.2, 5, 30.1); window.__u.hp = 33; window.__u.dest = null; playerGold = 321;`);
  await c.frames(5);
  const saved = await c.eval('({pos:[MC.player.pos.x, MC.player.pos.y, MC.player.pos.z], yaw:_camYaw, pitch:_camPitch, ux: 0, uz: 0, ui: units.indexOf(window.__u)})');
  await c.key('F6'); await c.frames(3);
  let saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves'))");
  c.assert(saves.length === 1 && saves[0].ver === 2 && saves[0].mc.seed === 777 && saves[0].mc.mode === 'creative', 'manual save has ver 2 + mc block');
  const slot = saves[0].slot;
  saved.ux = saves[0].units[saved.ui].x; saved.uz = saves[0].units[saved.ui].z;   // what the save recorded (units keep walking between frames)
  c.assert(Math.abs(saved.ux - 61.2) < 3, 'the unit was saved near where it was put: ' + saved.ux);
  const vox = await c.eval(`JSON.parse(localStorage.getItem('gow_vox_${slot}'))`);
  c.assert(vox && vox.edits.length >= 4, 'voxel edits stored under gow_vox_<slot>: ' + (vox && vox.edits.length));
  c.assert(await c.eval("localStorage.getItem('gow_save') === null"), 'the duplicate gow_save mirror is no longer written');
  // --- autosave slot is rewritten in place and never evicts manual saves
  await c.eval('autoSave()'); await c.eval('autoSave()'); await c.frames(2);
  saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves'))");
  c.assert(saves.length === 2 && saves[0].slot === 'autosave' && saves[1].slot === slot, 'autosave entry first, rewritten in place: ' + saves.map(s => s.slot).join(','));
  c.assert(await c.eval("localStorage.getItem('gow_vox_autosave') !== null"), 'autosave has its own voxel blob');
  // --- rotation: 7 more manual saves keep max 5 manual + autosave, evicted vox blobs are deleted
  for (let i = 0; i < 7; i++) { await c.key('F6'); await c.sleep(8); await c.frames(1); }
  saves = await c.eval("JSON.parse(localStorage.getItem('gow_saves'))");
  const manual = saves.filter(s => s.slot !== 'autosave');
  const voxKeys = await c.eval("Object.keys(localStorage).filter(k => k.startsWith('gow_vox_')).length");
  c.log('slots', saves.map(s => s.slot).join(','), 'vox keys', voxKeys);
  c.assert(saves[0].slot === 'autosave' && manual.length === 5, 'max 5 manual saves + autosave: ' + manual.length);
  c.assert(voxKeys === saves.length, 'evicted slots lose their voxel blob (' + voxKeys + ' blobs for ' + saves.length + ' saves)');
  // --- reload the page (fresh game, random world) and load from the title screen
  await c.page.reload({ waitUntil: 'load' });
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(10);
  c.assert(await c.eval('gameState') === 'TITLE' && await c.eval('MC.S.seed') !== 777, 'fresh page: title screen, different random seed');
  c.assert(!(await c.eval("document.getElementById('ts-load-btn').classList.contains('ts-disabled')")), 'Load Past World is enabled');
  await c.eval('tsLoadWorld()');
  const rows = await c.eval("Array.from(document.querySelectorAll('#ts-save-list .ts-save-item')).map(e => e.textContent)");
  c.log('rows', JSON.stringify(rows));
  c.assert(rows.length === 6 && /Autosave/.test(rows[0]) && /Creative/.test(rows[1]) && /seed 777/.test(rows[1]), 'six rows (autosave + 5), with mode and seed');
  c.assert(!rows.some(r => /Legacy/.test(r)), 'no duplicate Legacy Save row');
  await c.shot('mc-load-list');
  // load synchronously and read the unit before the next frame (legacy AI walks units away from where they were saved)
  const UI0 = saved.ui;
  const unit0 = await c.eval(`(function(){ tsLoadSlot(${JSON.stringify(manual[0].slot)}); const m = units[${UI0}].mesh.position; return {x: m.x, y: m.y, z: m.z, g: MC.groundY(m.x, m.z)}; })()`);
  await c.page.waitForFunction("gameState === 'PLAYING'", null, { timeout: 15000 });
  await c.frames(15);
  c.assert(await c.eval('MC.S.seed') === 777 && await c.eval('MC.world.seed') === 777, 'seed restored');
  c.assert(await c.eval("MC.player.mode") === 'creative' && await c.eval('MC.inv.creative'), 'mode restored');
  const UI = saved.ui;
  const r = await c.eval(`({a: MC.world.getBlock(30,0,36), g: MC.world.getBlock(30,5,36), t: MC.world.getBlock(31,1,36), a2: MC.world.getBlock(32,0,36),
    s3: MC.inv.slots[3], sel: MC.inv.sel, pos:[MC.player.pos.x, MC.player.pos.y, MC.player.pos.z], yaw:_camYaw, pitch:_camPitch, gold: playerGold,
    ux: units[${UI}].mesh.position.x, uy: units[${UI}].mesh.position.y, uz: units[${UI}].mesh.position.z,
    ground: MC.groundY(61.2, 30.1), GOLD: MC.B.GOLD_ORE, TNT: MC.B.TNT, DIA: MC.B.DIAMOND_ORE})`);
  c.log('restored', JSON.stringify(r));
  c.assert(r.a === 0 && r.a2 === 0, 'removed blocks are still removed');
  c.assert(r.g === r.GOLD && r.t === r.TNT, 'placed blocks are still there');
  c.assert(r.s3 && r.s3.id === r.DIA && r.s3.count === 7 && r.sel === 3, 'inventory + selected slot restored');
  c.assert(Math.abs(r.pos[0] - saved.pos[0]) < 0.2 && Math.abs(r.pos[2] - saved.pos[2]) < 0.2 && Math.abs(r.pos[1] - saved.pos[1]) < 0.5, 'player position restored ' + JSON.stringify(r.pos) + ' vs ' + JSON.stringify(saved.pos));
  c.assert(Math.abs(r.yaw - saved.yaw) < 1e-6 && Math.abs(r.pitch - saved.pitch) < 1e-6, 'view direction restored');
  const rec = manual[0].units[UI0];   // the loaded slot is a later save: the unit had walked on
  c.assert(Math.abs(unit0.x - rec.x) < 0.01 && Math.abs(unit0.z - rec.z) < 0.01, 'unit x/z restored: ' + JSON.stringify(unit0));
  c.assert(Math.abs(unit0.y - unit0.g) < 1.0, 'unit y follows the voxel ground (' + unit0.y + ' vs ' + unit0.g + ')');
  c.assert(r.gold === 321, 'gold restored');
  let errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors after load: ' + JSON.stringify(errs));
  // --- quota: a failing setItem produces a chat warning, no exception
  await c.eval(`window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = function(){ const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; };`);
  const ok = await c.eval('saveWorld()');
  await c.eval('Storage.prototype.setItem = window.__setItem;');
  c.assert(ok === false, 'saveWorld reports failure');
  c.assert(await c.eval("chatLog.textContent.includes('full') || chatLog.textContent.includes('Could not save')"), 'quota failure is reported in the chat');
  // --- old (pre-MC) save: no mc block, still loads and starts the game
  await c.page.reload({ waitUntil: 'load' });
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.eval(`localStorage.clear(); localStorage.setItem('gow_saves', JSON.stringify([{slot:'old1', name:'World', date:'1/1/2020', controlMode:'keyboard', gold:555, playerHP:77, units:[{player:1,x:10,z:12,hp:50,maxHp:100,type:'normal'}], revealed:['1,1']}]));`);
  await c.eval('tsLoadWorld()');
  const rows2 = await c.eval("Array.from(document.querySelectorAll('#ts-save-list .ts-save-item')).map(e => e.textContent)");
  c.assert(rows2.length === 1 && /World/.test(rows2[0]), 'old save is listed');
  await c.page.click('#ts-save-list .ts-save-item >> nth=0');
  await c.page.waitForFunction("gameState === 'PLAYING'", null, { timeout: 15000 });
  await c.frames(10);
  c.assert(await c.eval('playerGold') === 555 && await c.eval('MC.on'), 'old save restored gold and the MC game runs');
  c.assert(await c.eval("(function(){ const u = units.find(u => u.player === 1 && !u.isTNT && !u.isWizard && !u.isCook && !u.isSpy && !u.isRanger && !u.isAssassin && !u.isFunny && !u.isBuilder && !u.isShieldMan && !u.isMedic); return Math.abs(u.mesh.position.x - 10) < 0.01 && Math.abs(u.mesh.position.y - MC.groundY(10, 12)) < 1.0; })()"), 'old save unit placed on the voxel ground');
  // --- legacy single save row only when no slots exist
  await c.page.reload({ waitUntil: 'load' });
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.eval(`localStorage.clear(); localStorage.setItem('gow_save', JSON.stringify({gold: 9, units: [], revealed: []}));`);
  await c.eval('tsLoadWorld()');
  const rows3 = await c.eval("Array.from(document.querySelectorAll('#ts-save-list .ts-save-item')).map(e => e.textContent)");
  c.assert(rows3.length === 1 && /Legacy/.test(rows3[0]), 'a lone legacy gow_save shows one Legacy row');
  errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors at the end');
}
