// r128-perf: JS frame time (SwiftShader makes GPU time meaningless; compares main-thread cost) while streaming chunks by flying.
export default async function (c) {
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.startGame(); await c.frames(10);
  await c.eval("MC.newWorld({seed:12345, mode:'creative'}); MC.renderer.setRenderDistance(6);");
  await c.frames(60);
  const r = await c.eval(`new Promise(res => {
    const rT = renderer.render.bind(renderer); let renderMs = [], n = 0;
    renderer.render = function (s, cam) { const t0 = performance.now(); rT(s, cam); renderMs.push(performance.now() - t0); };
    const tk = MC.tick; const tickMs = []; MC.tick = function (dt) { const t0 = performance.now(); tk.call(MC, dt); tickMs.push(performance.now() - t0); };
    MC.player.teleport(MC.player.pos.x, 30, MC.player.pos.z);
    _camYaw = 0; _camPitch = -0.2; MC.player.body.setFlying && MC.player.body.setFlying(true);
    const dts = []; let last = performance.now(); const t00 = last;
    keyHold('KeyW');
    function f(){ const t = performance.now(); dts.push(t - last); last = t; if (t - t00 < 8000) requestAnimationFrame(f); else { keyRelease('KeyW'); renderer.render = rT; MC.tick = tk; res({dts, renderMs, tickMs, st: MC.renderer.stats(), z: MC.player.pos.z}); } }
    window.keyHold = window.keyHold; requestAnimationFrame(f);
  })`.replace(/keyHold\('KeyW'\);/, "window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w'})); document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',key:'w'}));").replace(/keyRelease\('KeyW'\);/, "window.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',key:'w'})); document.dispatchEvent(new KeyboardEvent('keyup',{code:'KeyW',key:'w'}));").replace("window.keyHold = window.keyHold; ", ""));
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
  const sum = (n, a) => n + ': n=' + a.length + ' mean=' + (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) + ' p50=' + q(a, 0.5).toFixed(1) + ' p95=' + q(a, 0.95).toFixed(1) + ' max=' + Math.max(...a).toFixed(1);
  c.log(sum('frame dt ms', r.dts)); c.log(sum('renderer.render ms (CPU side of WebGL calls)', r.renderMs)); c.log(sum('MC.tick ms', r.tickMs));
  c.log('stats', JSON.stringify(r.st), 'z', r.z);
}
