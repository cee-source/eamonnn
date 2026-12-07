// Regressions for the defects found and fixed in the VERIFY pass (each test names the defect; all fail on the pre-fix code).
//  V1  touch controls could only walk and look (no jump / mine / place / inventory)        -> template buttons + MC.input.touchAction
//  V2  game over / victory left the voxel HUD on screen (MC.tick does not run when frozen)  -> MC.onGameOver
//  V3  hand meshes (children of the camera) swallowed rays once a unit was possessed        -> no-op raycast on the hand meshes
//  V4  corrupt save position / yaw / pitch teleported the commander to NaN (page stuck)     -> MC.newWorld validation
//  V5  explosion / scorch at absurd coordinates spun forever; NaN explosions made the sound layer throw
//  V6  legacy fallback (?legacy=1) showed the useless new-world options screen
//  V7  mc-inventory smoke scenario was flaky (stale placement target after a synthetic mouse move)
// Browser-level checks run the real smoke scenarios (mc-regress, mc-touch, mc-inventory) when Chromium + playwright are installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeRig } from './fixtures/player-rig.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const gow = path.join(here, '..');
const template = fs.readFileSync(path.join(gow, 'index.template.html'), 'utf8');
const integrateSrc = fs.readFileSync(path.join(gow, 'src', '90-mc-integrate.js'), 'utf8');

// ---------------------------------------------------------------------------------------------------------------- V1 touch buttons
test('V1: touch mode has jump / mine / place / inventory buttons wired to the keyboard and mouse code paths', () => {
  for (const id of ['mmc-jump', 'mmc-mine', 'mmc-place', 'mmc-inv']) assert.ok(template.includes('id="' + id + '"'), 'button #' + id);
  assert.match(template, /_mmc\('mmc-jump',\s*\(\)=>\{ ghostKeys\.Space=true; \}/, 'jump holds Space (MC.player reads it through ghostKeys)');
  assert.match(template, /MC\.input\.touchAction\(0,true\)/);
  assert.match(template, /MC\.input\.touchAction\(2,true\)/);
  assert.match(template, /MC\.hud\.toggleInventory\('hand'\)/);
  // the buttons only exist in MC mode (legacy touch UI is untouched)
  const init = template.slice(template.indexOf('function _initMobileControls'));
  assert.ok(init.indexOf('if(MC.on){') > 0 && init.indexOf("_mmc('mmc-jump'") > init.indexOf('if(MC.on){'), 'wired inside an MC.on guard');
  assert.match(integrateSrc, /IN\.touchAction = function \(btn, down\)/);
});

// ---------------------------------------------------------------------------------------------------------------- V2 game over HUD
test('V2: the frozen game-over branch of animate() hides the voxel HUD once', () => {
  assert.match(template, /if\(_gameOver\)\{ if\(MC\.on\) MC\.onGameOver\(\);/);
  assert.match(integrateSrc, /MC\.onGameOver = function \(\)[\s\S]*?hud\.setVisible\(false\)[\s\S]*?IN\.clear\(\)/);
});

// ---------------------------------------------------------------------------------------------------------------- V3 hand raycast
test('V3: hand meshes never intersect a ray (the camera is a child of a possessed unit, so they are part of its mesh tree)', () => {
  const r = makeRig();
  const hand = r.MC.player.attachHand(r.camera);
  assert.ok(hand);
  const meshes = [];
  hand.traverse((o) => { if (o.isMesh) meshes.push(o); });
  assert.ok(meshes.length >= 2, 'held item + arm');
  for (const m of meshes) {
    const out = [];
    m.raycast({ ray: { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } }, near: 0, far: 1e9, params: {} }, out);
    assert.equal(out.length, 0, 'no intersections');
    assert.ok(Object.prototype.hasOwnProperty.call(m, 'raycast'), 'own no-op raycast, not the prototype one');
  }
});

// ---------------------------------------------------------------------------------------------------------------- V4 corrupt save
test('V4: MC.newWorld validates the saved position / yaw / pitch (source contract)', () => {
  assert.match(integrateSrc, /Array\.isArray\(opts\.pos\) && isFinite\(opts\.pos\[0\]\) && isFinite\(opts\.pos\[2\]\)/);
  assert.match(integrateSrc, /isFinite\(opts\.yaw\) && opts\.yaw !== null/);
  assert.match(integrateSrc, /max\(-1\.55, min\(1\.55, \+opts\.pitch\)\)/);
});

// ---------------------------------------------------------------------------------------------------------------- V5 absurd explosions
test('V5: World.explode at absurd coordinates / radius returns at once (child process with a timeout: the old code never returned)', () => {
  const code = `
    import { makeRig } from ${JSON.stringify(path.join(here, 'fixtures', 'player-rig.mjs'))};
    const { MC } = makeRig(); const w = MC.world;
    const t0 = Date.now();
    const a = w.explode(1e30, 0, 1e30, 4.5, {}), b = w.explode(NaN, 0, NaN, 4.5, {}), c = w.explode(-1e300, 0, 5e20, 4.5, {});
    const d = w.explode(10, 0, 10, 1e9, {});             // radius is capped, the call stays cheap
    console.log(JSON.stringify({ a: a.length, b: b.length, c: c.length, d: d.length > 0, ms: Date.now() - t0 }));`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 30000 }).toString().trim();
  const j = JSON.parse(out.split('\n').pop());
  assert.deepEqual([j.a, j.b, j.c], [0, 0, 0]);
  assert.ok(j.ms < 15000, 'finished in ' + j.ms + ' ms');
});

test('V5: MC.explode / MC.scorch / sound layer guard non-finite and absurd positions (source contract)', () => {
  assert.match(integrateSrc, /if \(!\(abs\(x\) < 1e9 && abs\(y\) < 1e9 && abs\(z\) < 1e9 && r > 0\)\) return NO_HITS;/);
  assert.match(integrateSrc, /if \(!\(abs\(x\) < 1e9 && abs\(z\) < 1e9 && R > 0\)\) return 0;/);
  assert.match(integrateSrc, /if \(!\(d < 1e9\)\) return;/);
});

// ---------------------------------------------------------------------------------------------------------------- V6 legacy new world
test('V6: tsOpenNewWorld skips the options screen when the voxel layer is off', () => {
  assert.match(template, /function tsOpenNewWorld\(\)\{\n  if\(!MC\.on\)\{ tsNav\('ts-ctrl-pick'\); return; \}/);
});

// ---------------------------------------------------------------------------------------------------------------- browser level
const CHROME = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const haveBrowser = fs.existsSync(CHROME) && fs.existsSync('/opt/node22/lib/node_modules/playwright');
const built = path.join(gow, 'out', 'index.html');

function runScenario(name) {
  // always rebuild so the scenario sees the current sources
  execFileSync(process.execPath, [path.join(gow, 'build.mjs'), '--out', built], { timeout: 60000 });
  const out = path.join(gow, 'harness', 'out', 'regress-' + name);
  const r = spawnSync(process.execPath, [path.join(gow, 'harness', 'smoke.mjs'), '--html', built, '--scenario', path.join(gow, 'harness', 'scenarios', name + '.mjs'), '--out', out],
    { timeout: 110000, encoding: 'utf8' });
  return r;
}

for (const name of ['mc-regress', 'mc-touch', 'mc-inventory']) {
  test('browser: scenario ' + name + ' passes (V1 V2 V3 V4 V5 V6 V7)', { skip: haveBrowser ? false : 'chromium/playwright not installed', timeout: 130000 }, () => {
    const r = runScenario(name);
    assert.equal(r.status, 0, (r.stdout || '').slice(0, 1500) + (r.stderr || '').slice(0, 500));
  });
}
