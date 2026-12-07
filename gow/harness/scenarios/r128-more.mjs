// r128-more: legacy units/buildings under the new lighting, deep underwater, new-world screen, real keyboard/mouse direction checks.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'creative'}); MC.renderer.setRenderDistance(5);");
  await c.frames(40);
  const aimAt = async (x, y, z, yaw, pitch, n = 6) => {
    await c.eval(`MC.player.teleport(${x},${y},${z}); _camYaw=${yaw}; _camPitch=${pitch}; camera.quaternion.setFromEuler(new THREE.Euler(${pitch},${yaw},0,'YXZ'));`);
    await c.frames(n);
  };
  const us = await c.eval(`units.map(u=>({t:u.type||u.kind||u.name, p:u.player, x:u.mesh.position.x, y:u.mesh.position.y, z:u.mesh.position.z, tnt:!!u.isTNT}))`);
  c.log('units', JSON.stringify(us.slice(0, 12)));
  const bs = await c.eval(`(typeof buildings!=='undefined'?buildings:[]).slice(0,10).map(b=>({t:b.type, x:b.pos&&b.pos.x, z:b.pos&&b.pos.z}))`);
  c.log('buildings', JSON.stringify(bs));
  // look at the first friendly unit from the side/diagonal, from a spot on the ground
  const u = us.find((q) => q.p === 1 && !q.tnt) || us[0];
  const yawTo = (fx, fz, tx, tz) => Math.atan2(-(tx - fx), -(tz - fz));
  let fx = u.x + 3, fz = u.z + 4;
  await aimAt(fx, 0.4, fz, yawTo(fx, fz, u.x, u.z), -0.1, 30);
  await c.shot('40-unit-close');
  fx = u.x - 5; fz = u.z + 10;
  await aimAt(fx, 0.4, fz, yawTo(fx, fz, u.x, u.z), -0.05, 30);
  await c.shot('41-unit-mid');
  // castle / building shot from spawn side
  if (bs.length) { const b = bs[0]; fx = b.x + 8; fz = b.z + 14; await aimAt(fx, 3, fz, yawTo(fx, fz, b.x, b.z), -0.1, 30); await c.shot('42-building'); }
  // night with units
  await c.eval('_dayT=300'); await aimAt(fx, 3, fz, yawTo(fx, fz, u.x, u.z), -0.1, 30); await c.shot('43-night-units');
  await c.eval('_dayT=20');
  // deep water
  const w = await c.eval(`(function(){ for(let x=-300;x<300;x+=4) for(let z=-300;z<300;z+=4){ if(MC.gen.biomeAt(x,z)==='ocean'){ const g=MC.groundY(x+.5,z+.5); if(g<-3) return [x,z,g]; } } return null; })()`);
  c.log('deep', JSON.stringify(w));
  if (w) {
    await c.eval(`MC.player.teleport(${w[0]}.5, 0.4, ${w[1]}.5)`); await c.frames(60);
    await c.eval(`MC.player.teleport(${w[0]}.5, -2.2, ${w[1]}.5)`); await c.frames(5);
    await c.eval(`_camYaw=0.5; _camPitch=0.0; camera.quaternion.setFromEuler(new THREE.Euler(0,0.5,0,'YXZ'))`); await c.frames(20);
    await c.shot('44-underwater-level');
    await c.eval(`_camPitch=1.2; camera.quaternion.setFromEuler(new THREE.Euler(1.2,0.5,0,'YXZ'))`); await c.frames(15);
    await c.shot('45-underwater-surface');
  }
  c.log('errors', JSON.stringify(await c.eval('MC.errors.map(e=>e.tag+": "+e.message)')));
}
