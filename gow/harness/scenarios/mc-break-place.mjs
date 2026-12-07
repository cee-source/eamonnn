// mc-break-place: break the block under the crosshair with the shovel (survival), collect the drop, place it back; then creative instant break.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(20);
  // look at the grass ahead, 45 degrees down; shovel is hotbar slot 2 (survival starter kit)
  await c.eval('_camYaw = 0; _camPitch = -0.7; MC.player.teleport(30.5, 0.4, 36.5); MC.inv.select(2);');
  await c.frames(6);
  const t = await c.eval('MC.interact.target ? {bx:MC.interact.target.bx,by:MC.interact.target.by,bz:MC.interact.target.bz,id:MC.interact.target.id,dist:MC.interact.target.dist} : null');
  c.log('target', JSON.stringify(t));
  c.assert(t && t.id === 1 && t.by === 0, 'crosshair targets a grass block of layer 0');
  const dirt0 = await c.eval('MC.inv.count(MC.B.DIRT)');
  // hold LMB until the block is gone (MC.interact.pointer is what the mouse handlers call)
  await c.eval('MC.interact.pointer(0, true)');
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) { await c.frames(3); gone = await c.eval(`MC.world.getBlock(${t.bx},${t.by},${t.bz}) === 0`); }
  await c.eval('MC.interact.pointer(0, false)');
  c.assert(gone, 'block broken after holding LMB');
  c.assert(await c.eval(`MC.interact.dropCount() > 0 || MC.inv.count(MC.B.DIRT) > ${dirt0}`), 'break produced a drop');
  // the drop rests on the floor of the 1-block hole (as in vanilla it is out of reach from above): step into the hole to collect it
  await c.eval(`MC.player.teleport(${t.bx + 0.5}, -0.6, ${t.bz + 0.5}); `);
  await c.frames(30);
  const dirt1 = await c.eval('MC.inv.count(MC.B.DIRT)');
  c.log('dirt', dirt0, '->', dirt1);
  c.assert(dirt1 > dirt0, 'dirt picked up (' + dirt0 + ' -> ' + dirt1 + ')');
  // place a dirt block back where it was: select a hotbar slot holding dirt (put it in slot 3), aim into the hole
  await c.eval(`MC.inv.setSlot(3, {id: MC.B.DIRT, count: 5}); MC.inv.select(3); MC.player.teleport(${t.bx + 0.5}, 0.4, ${t.bz + 2.5}); _camYaw = 0; _camPitch = -0.55;`);
  await c.frames(6);
  const t2 = await c.eval('MC.interact.target ? {bx:MC.interact.target.bx,by:MC.interact.target.by,bz:MC.interact.target.bz,ny:MC.interact.target.ny} : null');
  c.log('target2', JSON.stringify(t2));
  const before = await c.eval('MC.inv.count(MC.B.DIRT)');
  await c.eval('MC.interact.pointer(2, true)'); await c.frames(2); await c.eval('MC.interact.pointer(2, false)');
  await c.frames(3);
  const after = await c.eval('MC.inv.count(MC.B.DIRT)');
  c.assert(after === before - 1, 'placing consumed one dirt: ' + before + ' -> ' + after);
  const placed = await c.eval('(function(){const e=MC.world.exportEdits().edits; return e.filter(x=>x[3]===MC.B.DIRT).length;})()');
  c.assert(placed >= 1, 'a dirt block edit is recorded in the world');
  // creative: instant break, no consumption
  await c.eval(`MC.player.setMode('creative'); MC.inv.starterKit('creative'); MC.inv.select(1); MC.player.teleport(40.5, 0.4, 36.5); _camYaw = 0; _camPitch = -0.7;`);
  await c.frames(6);
  const t3 = await c.eval('MC.interact.target ? {bx:MC.interact.target.bx,by:MC.interact.target.by,bz:MC.interact.target.bz} : null');
  await c.eval('MC.interact.pointer(0, true)'); await c.frames(3); await c.eval('MC.interact.pointer(0, false)');
  c.assert(await c.eval(`MC.world.getBlock(${t3.bx},${t3.by},${t3.bz}) === 0`), 'creative breaks instantly');
  // the broken block remeshes: the dirty chunk is picked up by the renderer within a few frames
  await c.frames(10);
  c.assert(await c.eval('MC.world.dirtyCount === 0'), 'renderer consumed the dirty chunks');
  const errs = await c.eval('MC.errors.map(e=>e.tag+": "+e.message)');
  c.assert(errs.length === 0, 'no MC errors: ' + JSON.stringify(errs));
  await c.shot('mc-break-place');
}
