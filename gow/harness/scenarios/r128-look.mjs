// r128-look: real-three visual tour. usage: smoke.mjs --scenario r128-look --three vendor/three.r128.min.js --w 960 --h 540 --out dir
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(20);
  await c.shot('01-title');
  await c.startGame();
  await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'creative'}); MC.renderer.setRenderDistance(5);");
  await c.frames(60);
  const p0 = await c.eval("[MC.player.pos.x,MC.player.pos.y,MC.player.pos.z]");
  const look = async (name, x, y, z, yaw, pitch, frames = 30) => {
    await c.eval(`MC.player.teleport(${x},${y},${z}); _camYaw=${yaw}; _camPitch=${pitch}; camera.quaternion.setFromEuler(new THREE.Euler(${pitch},${yaw},0,'YXZ'));`);
    await c.frames(frames);
    await c.shot(name);
  };
  const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));   // yaw 0 faces -Z, dir=(-sin y, -cos y)
  // ---- scan for features
  const feat = await c.eval(`(function(){
    const out={}, B=MC.B;
    const bio={};
    for(let x=-400;x<=400;x+=16) for(let z=-400;z<=400;z+=16){ const b=MC.gen.biomeAt(x,z); if(!bio[b]) bio[b]=[x,z]; }
    out.bio=bio;
    // nearest oak log to spawn
    const sx=${p0[0]}, sz=${p0[2]};
    let best=null;
    for(let r=2;r<40&&!best;r++) for(let dx=-r;dx<=r&&!best;dx++) for(let dz=-r;dz<=r&&!best;dz++){ if(Math.max(Math.abs(dx),Math.abs(dz))!==r) continue; const x=Math.floor(sx)+dx,z=Math.floor(sz)+dz,y=MC.world.surfaceY(x,z); if(MC.world.getBlock(x,y+1,z)===B.OAK_LOG) best=[x,y+1,z]; }
    out.log=best;
    return out; })()`);
  c.log('features', JSON.stringify(feat));
  if (feat.log) {
    const l = feat.log;
    await look('05-tree', l[0] + 0.5, (await c.eval(`MC.groundY(${l[0] + 6.5},${l[2] + 0.5})`)), l[2] + 6.5, 0, 0.1, 40);
  }
  // biomes
  for (const b of ['desert', 'snow', 'mountain', 'ocean', 'beach', 'forest']) {
    const q = feat.bio[b];
    if (!q) { c.log('no biome', b); continue; }
    const g = await c.eval(`MC.groundY(${q[0]}.5,${q[1]}.5)`);
    await c.eval(`MC.player.teleport(${q[0]}.5, ${g}, ${q[1]}.5)`);
    await c.frames(70);
    const g2 = await c.eval(`MC.groundY(${q[0]}.5,${q[1]}.5)`);
    await look('06-' + b, q[0] + 0.5, g2 + 0.0, q[1] + 0.5, 0.6, -0.05, 40);
  }
  c.log('stats', JSON.stringify(await c.eval('MC.renderer.stats()')));
}
