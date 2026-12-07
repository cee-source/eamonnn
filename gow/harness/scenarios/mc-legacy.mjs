// mc-legacy: ?legacy=1 keeps the old game: MC.on false, legacy terrain and renderer settings, the game runs without errors.
import { pathToFileURL } from 'node:url';
export default async function (c) {
  const url = pathToFileURL(c.report.html).href + '?legacy=1';
  await c.page.goto(url, { waitUntil: 'load', timeout: 30000 });
  await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 30000 });
  await c.frames(20);
  c.assert(await c.eval('MC.on === false'), 'MC.on is false with ?legacy=1');
  c.assert(await c.eval('chunks.size > 0'), 'legacy chunks are built: ' + (await c.eval('chunks.size')));
  c.assert(await c.eval('envGroup.children.length > 100'), 'legacy home grid cells exist');
  c.assert(await c.eval('renderer.shadowMap.enabled === true && sun.castShadow === true'), 'legacy shadows still on');
  c.assert(await c.eval('DAY_LENGTH === 120 && camera.far === 200'), 'legacy day length / far plane');
  c.assert(await c.eval('_camYaw === Math.PI'), 'legacy yaw');
  c.assert(await c.eval('_skyDome.visible === true && scene.environment !== null'), 'legacy sky dome and env map');
  c.assert(await c.eval('!document.body.classList.contains("mc-on") && !document.getElementById("mc-hud")'), 'no MC css/hud');
  await c.startGame();
  await c.frames(30);
  await c.keyDown('KeyW'); await c.frames(30); await c.keyUp('KeyW');
  c.assert(await c.eval("gameState === 'PLAYING'"), 'legacy game plays');
  c.assert(await c.eval('typeof MC.world === "undefined" || MC.world === null || MC.world === undefined'), 'no voxel world');
  c.assert(await c.eval('MC.errors.length === 0'), 'no MC errors');
  // opt-out through localStorage as well
  await c.page.evaluate(() => localStorage.setItem('gow_mc', '0'));
  await c.page.goto(pathToFileURL(c.report.html).href, { waitUntil: 'load', timeout: 30000 });
  await c.page.waitForFunction("typeof tsNav === 'function'", null, { timeout: 30000 });
  await c.frames(5);
  c.assert(await c.eval('MC.on === false'), 'MC.on is false with localStorage gow_mc=0');
  await c.page.evaluate(() => localStorage.removeItem('gow_mc'));
  await c.shot('mc-legacy');
}
