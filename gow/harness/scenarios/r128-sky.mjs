// r128-sky: day / sunset / night / sunrise views with sun, moon, stars, clouds.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame();
  await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'creative'}); MC.renderer.setRenderDistance(5);");
  await c.frames(40);
  const p = await c.eval("[MC.player.pos.x,MC.player.pos.y,MC.player.pos.z]");
  const aim = async (name, t, toSun, pitch, frames = 25) => {
    await c.eval(`_dayT=${t}; MC.player.teleport(${p[0]},${p[1]},${p[2]});`);
    await c.frames(frames);
    const yaw = await c.eval(`(function(){ const s=MC.sky&&MC.sky.state?MC.sky.state:null; const ph=(_dayT/DAY_LENGTH)*Math.PI*2; let sx=Math.sin(ph)*0.85, sz=0.35; if(${toSun}<0){sx=-sx;sz=-sz;} return Math.atan2(-sx,-sz); })()`);
    await c.eval(`_camYaw=${yaw}; _camPitch=${pitch}; camera.quaternion.setFromEuler(new THREE.Euler(${pitch},${yaw},0,'YXZ'));`);
    await c.frames(6);
    await c.shot(name);
  };
  await aim('10-noon-sun', 20, 1, 0.9);
  await aim('11-noon-clouds', 20, 1, 0.5);
  await aim('12-sunset', 150, 1, 0.15);
  await aim('13-dusk', 175, 1, 0.1);
  await aim('14-night-moon', 300, -1, 0.7);
  await aim('15-night-stars', 300, 1, 1.0);
  await aim('16-night-ground', 300, 1, 0.0);
  await aim('17-sunrise', 450, -1, 0.1);
}
