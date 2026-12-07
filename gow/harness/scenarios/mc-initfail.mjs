// mc-initfail: an exception inside MC.init (forced with ?mcfail=1 after the renderer was already retuned) must roll everything back:
// the legacy game boots and plays exactly as with ?legacy=1, and the failure is reported in MC.errors.
import { pathToFileURL } from 'node:url';
export default async function (c) {
  await c.page.goto(pathToFileURL(c.report.html).href + '?mcfail=1', { waitUntil: 'load', timeout: 30000 });
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(20);
  c.assert(await c.eval('MC.on === false'), 'MC.on false after a failed init');
  c.assert(await c.eval('MC.errors.some(e=>e.tag==="init" && /forced/.test(e.message))'), 'failure recorded');
  c.assert(await c.eval('renderer.shadowMap.enabled === true && sun.castShadow === true && camera.far === 200'), 'renderer settings rolled back');
  c.assert(await c.eval('_skyDome.visible === true && scene.environment !== null && DAY_LENGTH === 120'), 'sky dome / env map / day length rolled back');
  c.assert(await c.eval('!document.body.classList.contains("mc-on") && !document.getElementById("mc-hud") && !document.getElementById("mc-integrate-css")'), 'css + hud removed');
  c.assert(await c.eval('chunks.size > 0 && _camYaw === Math.PI'), 'legacy terrain + yaw');
  await c.startGame();
  await c.frames(30);
  await c.keyDown('KeyW'); await c.frames(30); await c.keyUp('KeyW');
  c.assert(await c.eval("gameState === 'PLAYING'"), 'legacy game plays');
  c.assert(await c.eval('MC.on === false && document.getElementById("mc-errors") !== null'), 'error overlay shows the failure');
  // the forced failure is expected: drop it from the runner's console-error list (anything else still fails the run)
  const expected = c.report.consoleErrors.filter((m) => /forced init failure/.test(m));
  c.assert(expected.length === 1, 'exactly one forced-failure console error');
  c.report.consoleErrors = c.report.consoleErrors.filter((m) => !/forced init failure/.test(m));
}
