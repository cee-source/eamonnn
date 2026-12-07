// HUD / inventory-screen preview: injects the concatenated fragments into a game-like page, drives MC.hud through typical
// states and saves screenshots.  Usage: node gow/tools/hud-preview.mjs [outDir]   (default: scratchpad ui-img)
// Exits non-zero when the page throws or logs console errors.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { bundleSource } from '../test/load.mjs';

const require = createRequire('/opt/node22/lib/node_modules/noop.js');
const { chromium } = require('playwright');

const OUT = process.argv[2] || '/tmp/claude-0/-home-user-eamonnn/2133e82a-e57f-544d-9ebf-6957e1997dfa/scratchpad/ui-img';
fs.mkdirSync(OUT, { recursive: true });

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '60-mc-inventory.js', '61-mc-hud.js'];
const bundle = bundleSource(FILES);

const html = `<!doctype html><html><head><meta charset="utf-8"><title>hud preview</title>
<style>
html,body{margin:0;height:100%;overflow:hidden;background:#222}
#world{position:fixed;inset:0;background:
  linear-gradient(180deg,#6fa8e8 0%,#a9d3f4 48%,#58903a 48%,#44742c 62%,#7a5a3a 62%,#5b4128 100%);}
#world:before{content:"";position:absolute;left:12%;top:20%;width:90px;height:34px;background:#fff;box-shadow:60px 10px 0 #fff,140px -6px 0 #fff;opacity:.85}
#world:after{content:"";position:absolute;left:55%;top:40%;width:140px;height:120px;background:linear-gradient(#6b4a2a,#4e3520);box-shadow:inset 0 22px 0 #5b9b34}
#player-hp-wrap{position:fixed;right:160px;bottom:18px;z-index:10;color:#fff;background:#a00;padding:6px}
#hud{position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:10;color:#fff;font:13px monospace;background:rgba(0,0,0,.5);padding:6px 12px}
#minimap-wrap{position:fixed;right:14px;top:14px;width:120px;height:133px;background:rgba(0,0,0,.5);z-index:10}
</style></head><body>
<div id="world"></div><div id="hud">GAME OF WAR (legacy HUD pill)</div><div id="minimap-wrap"></div>
<div id="player-hp-wrap">LEGACY HP BAR (must be hidden)</div>
<script>${bundle}</script>
</body></html>`;

const HTML_PATH = path.join(OUT, 'hud-preview.html');
fs.writeFileSync(HTML_PATH, html);

const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', args: ['--no-sandbox'] });
const errors = [];
const saved = [];

async function run(width, height, tag) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${tag}] console.error: ${m.text()}`); });
  await page.goto('file://' + HTML_PATH);
  await page.evaluate(() => {
    window.__ui = []; window.__drops = [];
    MC.env = { hooks: { onUiOpen: (o) => window.__ui.push('open:' + o), onUiClose: (o) => window.__ui.push('close:' + o), dropFromInventory: (s, w) => window.__drops.push([s.id, s.count, !!w]) } };
    MC.hud.init(MC.env);
    window.__tick = (s, n = 6, dt = 0.05) => { for (let i = 0; i < n; i++) MC.hud.update(dt, s); };
    window.__state = (o) => Object.assign({ hp: 100, maxHp: 100, hunger: 20, air: 15, mode: 'survival', sel: MC.inv.sel, underwater: false, possessing: false, dead: false }, o || {});
    window.__survival = () => {
      const inv = MC.inv; inv.starterKit('survival');
      inv.slots[0].dur = 20;
      inv.add(MC.B.COBBLESTONE, 137); inv.add(MC.B.OAK_LOG, 7); inv.add(MC.I.STICK, 23); inv.add(MC.I.COAL, 12); inv.add(MC.I.IRON_INGOT, 5);
      inv.add(MC.B.SAND, 8); inv.add(MC.B.IRON_ORE, 3); inv.add(MC.I.RAW_PORKCHOP, 4); inv.add(MC.B.BIRCH_LOG, 2); inv.add(MC.I.DIAMOND, 2);
      inv.add(MC.B.GLASS, 5); inv.add(MC.B.TNT, 2); inv.add(MC.I.STONE_PICKAXE, 1);
    };
  });
  const shot = async (name, clip) => {
    if (!name.includes('flash')) await page.waitForTimeout(350); // let CSS transitions settle
    const f = path.join(OUT, `${name}-${tag}.png`);
    await page.screenshot({ path: f, ...(clip ? { clip } : {}) });
    saved.push(f);
  };

  // 1. survival, full health
  await page.evaluate(() => { __survival(); __tick(__state({ sel: 0 }), 10); });
  await shot('hud-survival');
  // selected-item tooltip fades
  await page.evaluate(() => { MC.inv.select(3); __tick(__state({ sel: 3 }), 2); });
  await shot('hud-tooltip');
  await page.evaluate(() => { __tick(__state({ sel: 3 }), 60); });
  await shot('hud-tooltip-faded', { x: 0, y: height - 170, width, height: 170 });

  // 2. low health + damage flash (hp drop auto-detected)
  await page.evaluate(() => { __tick(__state({ hp: 100 }), 2); __tick(__state({ hp: 13, hunger: 7 }), 1); });
  await shot('hud-lowhp-flash');
  await page.waitForTimeout(700);
  await page.evaluate(() => { __tick(__state({ hp: 13, hunger: 7 }), 8); });
  await shot('hud-lowhp', { x: width / 2 - 230, y: height - 150, width: 460, height: 150 });

  // 3. underwater with partly drained air
  await page.evaluate(() => { __tick(__state({ hp: 70, hunger: 15, air: 6.2, underwater: true }), 8); });
  await shot('hud-underwater');

  // 4. creative
  await page.evaluate(() => { MC.inv.starterKit('creative'); __tick(__state({ mode: 'creative', underwater: false }), 6); });
  await shot('hud-creative');

  // 5. possessing
  await page.evaluate(() => { __survival(); __tick(__state({ possessing: true }), 6); });
  await shot('hud-possessing');
  await page.evaluate(() => { __tick(__state({}), 6); });

  // 6. debug panel + toast
  await page.evaluate(() => {
    MC.hud.setDebugInfo(() => ({ left: ['Game of War MC (voxel) 0.1', 'XYZ: 21.50 / 3.40 / 29.50', 'Chunk: 1, 1  Facing: -Z (yaw 0)', 'FPS: 60  chunks: 113  tris: 84213', 'Biome: plains  Light: 15'], right: ['Mem: 118 MB', 'Seed: 1337'] }));
    MC.hud.toggleDebug(true); __tick(__state({}), 8); MC.hud.toast('Game saved', 5000);
  });
  await shot('hud-debug');
  await page.evaluate(() => { MC.hud.toggleDebug(false); });

  // 7. inventory screens
  const open = async (station, name, setup) => {
    await page.evaluate(([st, su]) => { __survival(); if (su) eval(su); MC.hud.openInventory(st); __tick(__state({}), 3); }, [station, setup || '']);
    await shot(name);
  };
  await open('hand', 'inv-hand');
  // hover a craftable recipe (first cell) + carry a stack
  const cell = await page.evaluate(() => { const e = document.querySelector('.mc-slot.big[data-k="rec"]'); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(cell[0], cell[1]);
  await shot('inv-hand-hover');
  await page.evaluate(() => { MC.hud.closeInventory(); });
  await open('table', 'inv-table', 'MC.inv.add(MC.B.OAK_PLANKS, 20)');
  const cell2 = await page.evaluate(() => { const e = document.querySelectorAll('.mc-slot.big[data-k="rec"]')[11]; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(cell2[0], cell2[1]);
  await shot('inv-table-hover');
  // pick up a stack with the mouse and carry it
  const inv0 = await page.evaluate(() => { const e = document.querySelector('.mc-slot.big[data-k="inv"][data-i="10"]'); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await page.mouse.move(inv0[0], inv0[1]);
  await page.mouse.down(); await page.mouse.up();
  await page.mouse.move(inv0[0] + 90, inv0[1] - 70);
  await shot('inv-table-carry');
  await page.evaluate(() => { MC.hud.closeInventory(); });
  await open('furnace', 'inv-furnace');
  await page.evaluate(() => { MC.hud.closeInventory(); });

  // creative palette + inventory tab
  await page.evaluate(() => { MC.inv.starterKit('creative'); MC.hud.openInventory('hand'); __tick(__state({ mode: 'creative' }), 3); });
  await shot('inv-creative');
  await page.evaluate(() => { document.querySelector('.mc-tab[data-t="recipes"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })); __tick(__state({ mode: 'creative' }), 2); });
  await shot('inv-creative-inventory');
  await page.evaluate(() => { MC.hud.closeInventory(); });

  const ui = await page.evaluate(() => window.__ui.join(','));
  return ui;
}

const results = {};
results.big = await run(1280, 720, '1280x720');
results.small = await run(800, 600, '800x600');
results.tiny = await run(900, 520, '900x520');
await browser.close();

console.log('screenshots:\n' + saved.join('\n'));
console.log('ui hook calls:', JSON.stringify(results));
if (errors.length) { console.error('PAGE ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('no page errors');
