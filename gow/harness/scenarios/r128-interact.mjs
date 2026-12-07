// r128-interact: crack overlay, outline, particles, hand items, inventory, F3, legacy units, TNT crater, underwater (real three).
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'survival'}); MC.renderer.setRenderDistance(5);");
  await c.frames(40);
  const aimAt = async (x, y, z, yaw, pitch, n = 6) => {
    await c.eval(`MC.player.teleport(${x},${y},${z}); _camYaw=${yaw}; _camPitch=${pitch}; camera.quaternion.setFromEuler(new THREE.Euler(${pitch},${yaw},0,'YXZ'));`);
    await c.frames(n);
  };
  const p = await c.eval("[MC.player.pos.x,MC.player.pos.y,MC.player.pos.z]");
  // stone slab: build a small stone wall in front and mine it slowly
  await c.eval(`for(let y=0;y<3;y++)for(let x=-2;x<=2;x++) MC.world.setBlock(${Math.floor(p[0])}+x, y, ${Math.floor(p[2])}-4, MC.B.STONE); MC.inv.select(1);`);
  await aimAt(p[0], p[1], p[2], 0, 0.0, 15);
  await c.shot('20-outline-hand-pick');
  await c.eval('MC.interact.pointer(0, true)');
  await c.frames(14);
  await c.shot('21-crack');
  for (let i = 0; i < 60; i++) { await c.frames(2); if (await c.eval('MC.interact.dropCount() > 0')) break; }
  await c.shot('22-broken-particles');
  await c.eval('MC.interact.pointer(0, false)');
  await c.frames(40);
  await c.shot('23-drop-entity');
  // place a block
  await c.eval('MC.inv.setSlot(2,{id:MC.B.TNT,count:5}); MC.inv.select(2)');
  await c.eval('MC.interact.pointer(2, true)'); await c.frames(2); await c.eval('MC.interact.pointer(2, false)'); await c.frames(10);
  await c.shot('24-placed-tnt-hand');
  // wand slot
  await c.eval('MC.inv.select(8)'); await c.frames(10);
  await c.shot('25-wand');
  // inventory + F3
  await c.key('KeyE', 80); await c.frames(15);
  await c.shot('26-inventory');
  await c.key('KeyE', 80); await c.frames(5);
  await c.key('F3', 80); await c.frames(10);
  await c.shot('27-f3');
  await c.key('F3', 80); await c.frames(3);
  // legacy units / castle
  const u = await c.eval('(function(){ const u = units.filter(x=>x.player===1)[0]; return u? u.mesh.position.toArray(): null })()');
  c.log('unit', JSON.stringify(u));
  if (u) { await aimAt(u[0], 0.4, u[2] + 9, 0, -0.05, 20); await c.shot('28-units'); }
  // TNT crater
  await c.eval(`(function(){ const t = units.find(x=>x.isTNT && x.player===1); if(t){ const q=MC.player.pos; t.mesh.position.set(${p[0]}+8.5, 0.4, ${p[2]}-12.5); t.fuseActive=false; explode(t);} })()`);
  await c.frames(30);
  await aimAt(p[0] + 8.5, 4, p[2] - 4, 0, -0.5, 25);
  await c.shot('29-crater');
  // underwater: find an ocean water column
  const w = await c.eval(`(function(){ for(let x=-300;x<300;x+=8) for(let z=-300;z<300;z+=8){ if(MC.gen.biomeAt(x,z)==='ocean') return [x,z]; } return null; })()`);
  if (w) {
    const g = await c.eval(`MC.groundY(${w[0]}.5, ${w[1]}.5)`);
    await c.eval(`MC.player.teleport(${w[0]}.5, ${g}, ${w[1]}.5)`);
    await c.frames(70);
    const g2 = await c.eval(`MC.groundY(${w[0]}.5, ${w[1]}.5)`);
    await aimAt(w[0] + 0.5, g2 + 0.2, w[1] + 0.5, 0.5, 0.15, 30);
    await c.shot('30-underwater-level');
    await aimAt(w[0] + 0.5, g2 + 0.2, w[1] + 0.5, 0.5, 1.2, 30);
    await c.shot('31-underwater-up');
    const wl = await c.eval(`(function(){ for(let y=0;y<10;y++) if(MC.world.getBlock(${w[0]},y,${w[1]})===0) return y; return null; })()`);
    c.log('water ground', g2, 'first air y', wl);
    await aimAt(w[0] + 0.5, (wl || 1) + 12, w[1] + 0.5, 0.5, -1.4, 40);
    await c.shot('32-water-above');
  }
  c.log('errors', JSON.stringify(await c.eval('MC.errors.map(e=>e.tag+": "+e.message)')));
}
