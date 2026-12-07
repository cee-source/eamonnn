#!/usr/bin/env node
// Smoke-test the single-file game headlessly with the offline three.js mock (see mock-three.js).
// usage: node gow/harness/smoke.mjs [--html <file>] [--scenario boot|play|<path.mjs>] [--out <dir>] [--w 1280 --h 720] [--three <real three.min.js>]
// Exit code 1 on any page error, console error or failed assertion. Screenshots show DOM/HUD only (the mock draws no 3D).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire('/opt/node22/lib/node_modules/noop.js')('playwright');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const html = path.resolve(opt('--html', path.join(here, '..', '..', 'index.html')));
const scenarioArg = opt('--scenario', 'play');
const out = path.resolve(opt('--out', path.join(here, 'out', 'smoke')));
const W = +opt('--w', 1280), H = +opt('--h', 720);
fs.mkdirSync(out, { recursive: true });

// --three <file>: serve a REAL three.js build (e.g. a downloaded r128 three.min.js) instead of the offline mock.
const threeFile = opt('--three', null);
const mockSrc = fs.readFileSync(threeFile ? path.resolve(threeFile) : path.join(here, 'mock-three.js'), 'utf8');
const report = { ok: true, html, scenario: scenarioArg, pageErrors: [], consoleErrors: [], consoleWarnings: [], failedRequests: [], asserts: [], shots: [], logs: [] };

const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
  headless: true,
  args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width: W, height: H } });
const page = await context.newPage();

await page.route('**/*', (route) => {
  const url = route.request().url();
  if (/three(\.min)?\.js/.test(url)) return route.fulfill({ contentType: 'application/javascript', body: mockSrc });
  if (url.startsWith('file:') || url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return route.continue();
  return route.abort();
});
const seenErr = new Map();
const pushUnique = (arr, msg) => { const k = arr === report.pageErrors ? 'p:' + msg.split('\n').slice(0, 2).join('|') : 'c:' + msg; if (seenErr.has(k)) { seenErr.set(k, seenErr.get(k) + 1); return; } seenErr.set(k, 1); arr.push(msg); };
page.on('pageerror', (e) => pushUnique(report.pageErrors, String(e.stack || e.message || e).slice(0, 800)));
page.on('console', (m) => {
  if (m.type() === 'error') pushUnique(report.consoleErrors, m.text().slice(0, 500));
  else if (m.type() === 'warning') report.consoleWarnings.push(m.text().slice(0, 300));
  else if (m.type() === 'log' && m.text().startsWith('[smoke]')) report.logs.push(m.text());
});
page.on('requestfailed', (r) => { if (!/three|fonts|favicon/.test(r.url())) report.failedRequests.push(r.url().slice(0, 200)); });

const ctx = {
  page,
  out,
  report,
  log: (...a) => report.logs.push(a.join(' ')),
  assert(cond, msg) { report.asserts.push({ ok: !!cond, msg }); if (!cond) report.ok = false; },
  eval: (fn, arg) => page.evaluate(fn, arg),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  frames: (n) => page.evaluate((k) => new Promise((res) => { let i = 0; const f = () => (++i >= k ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n),
  async key(code, holdMs = 50) { await page.keyboard.down(code); await ctx.sleep(holdMs); await page.keyboard.up(code); },
  keyDown: (code) => page.keyboard.down(code),
  keyUp: (code) => page.keyboard.up(code),
  async shot(name) { const f = path.join(out, name + '.png'); await page.screenshot({ path: f }); report.shots.push(f); return f; },
  async startGame(control = 'keyboard') {
    await page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 15000 });
    await page.evaluate((c) => { tsNav('ts-world'); tsNav('ts-ctrl-pick'); tsPickControl(c); }, control);
    await page.waitForFunction("gameState === 'PLAYING'", null, { timeout: 10000 });
  },
};

const scenarios = {
  async boot(c) {
    await c.page.waitForFunction("typeof tsNav === 'function' && typeof gameState === 'string'", null, { timeout: 15000 });
    await c.frames(30);
    c.assert(await c.eval('gameState') === 'TITLE', 'starts in TITLE state');
    await c.shot('boot-title');
  },
  async play(c) {
    await scenarios.boot(c);
    await c.startGame();
    await c.frames(30);
    c.assert(await c.eval('gameState') === 'PLAYING', 'reaches PLAYING');
    const p0 = await c.eval('[camera.position.x, camera.position.y, camera.position.z]');
    await c.keyDown('KeyW'); await c.frames(60); await c.keyUp('KeyW');
    const p1 = await c.eval('[camera.position.x, camera.position.y, camera.position.z]');
    c.log('camera before/after W', JSON.stringify(p0), JSON.stringify(p1));
    await c.shot('play-1');
  },
};

let status = 0;
try {
  await page.goto(pathToFileURL(html).href, { waitUntil: 'load', timeout: 30000 });
  const fn = scenarios[scenarioArg] || (await import(pathToFileURL(path.resolve(scenarioArg)).href)).default;
  await fn(ctx);
  await ctx.frames(10);
} catch (e) {
  report.ok = false;
  report.pageErrors.push('RUNNER: ' + String(e.stack || e).slice(0, 800));
}
try { report.mockTHREEnames = await page.evaluate(() => (window.__mockThreeUsed ? window.__mockThreeUsed() : [])); } catch { /* page may be gone */ }
report.errorRepeatCounts = Object.fromEntries([...seenErr].filter(([, n]) => n > 1));
if (report.pageErrors.length || report.consoleErrors.length) report.ok = false;
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: report.ok, pageErrors: report.pageErrors, consoleErrors: report.consoleErrors, failedAsserts: report.asserts.filter((a) => !a.ok), shots: report.shots, logs: report.logs, mockedThreeNames: (report.mockTHREEnames || []).length }, null, 1));
await browser.close();
process.exit(report.ok ? 0 : 1);
