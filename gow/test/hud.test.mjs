// HUD tests.  Part 1 runs in plain Node (the fragment must load and no-op without a DOM).
// Part 2 drives the real DOM in headless Chromium (Playwright) and is skipped when Chromium is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { loadMC, bundleSource } from './load.mjs';

const FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '60-mc-inventory.js', '61-mc-hud.js'];

test('61-mc-hud.js loads without a DOM and every entry point is a safe no-op', () => {
  const MC = loadMC(FILES, { console: { error() {}, log() {}, warn() {} } });
  const h = MC.hud;
  for (const f of ['init', 'update', 'setVisible', 'isOpen', 'openInventory', 'closeInventory', 'toggleDebug', 'setDebugInfo', 'toast', 'flashDamage', 'onSlotSelect'])
    assert.equal(typeof h[f], 'function', f);
  assert.doesNotThrow(() => h.update(0.016, { hp: 50 }));
  assert.doesNotThrow(() => h.toast('x'));
  assert.doesNotThrow(() => h.flashDamage());
  assert.equal(h.openInventory('table'), false);
  assert.equal(h.isOpen(), false);
  assert.doesNotThrow(() => h.init({ hooks: {} }), 'init without document returns quietly');
  assert.equal(typeof h.onSlotSelect(() => {}), 'function');
});

const CHROME = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
let chromium = null;
try { chromium = createRequire('/opt/node22/lib/node_modules/noop.js')('playwright').chromium; } catch (e) { /* no playwright */ }
const haveBrowser = !!chromium && fs.existsSync(CHROME);
const skip = haveBrowser ? false : 'Playwright/Chromium not available';

const html = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#468">
<div id="player-hp-wrap" style="position:fixed;right:10px;bottom:10px">HP</div>
<script>${bundleSource(FILES)}</script></body></html>`;

let browser = null;
test.before(async () => { if (haveBrowser) browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] }); });
test.after(async () => { if (browser) await browser.close(); });

async function newPage(w = 1280, h = 720) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.setContent(html);
  await page.evaluate(() => {
    window.calls = []; window.drops = [];
    MC.env = { hooks: { onUiOpen: (o) => calls.push('open:' + o), onUiClose: (o) => calls.push('close:' + o), dropFromInventory: (s, w) => drops.push([s.id, s.count, !!w]) } };
    MC.hud.init(MC.env);
    window.S = (o) => Object.assign({ hp: 100, maxHp: 100, hunger: 20, air: 15, mode: 'survival', sel: MC.inv.sel, underwater: false, possessing: false, dead: false }, o || {});
    window.T = (s, n = 3) => { for (let i = 0; i < n; i++) MC.hud.update(0.05, s); };
    window.down = (sel, o) => document.querySelector(sel).dispatchEvent(new MouseEvent('mousedown', Object.assign({ bubbles: true, cancelable: true, button: 0 }, o || {})));
    window.key = (code, key) => document.dispatchEvent(new KeyboardEvent('keydown', { code, key: key || code, bubbles: true, cancelable: true }));
    window.cls = (sel) => document.querySelector(sel).className;
    window.shown = (sel) => getComputedStyle(document.querySelector(sel)).display !== 'none';
  });
  return { page, errors };
}
const run = (page, fn, arg) => page.evaluate(fn, arg);

test('init builds the DOM once, injects CSS, hides the legacy hp bar', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    MC.hud.init(MC.env); MC.hud.init(MC.env);
    const hp = getComputedStyle(document.getElementById('player-hp-wrap')).display;
    return {
      styles: document.querySelectorAll('#mc-css').length, huds: document.querySelectorAll('#mc-hud').length,
      hotbar: document.querySelectorAll('#mc-hotbar .mc-hbs').length, hearts: document.querySelectorAll('#mc-hearts .mc-ic9').length,
      food: document.querySelectorAll('#mc-food .mc-ic9').length, hp,
      screenZ: getComputedStyle(document.getElementById('mc-screen')).zIndex, hotbarZ: getComputedStyle(document.getElementById('mc-hotbar')).zIndex,
      hudPos: getComputedStyle(document.getElementById('mc-hud')).position, font: getComputedStyle(document.getElementById('mc-hud')).fontFamily,
      pixelated: getComputedStyle(document.querySelector('#mc-hotbar canvas')).imageRendering
    };
  });
  assert.equal(r.styles, 1); assert.equal(r.huds, 1); assert.equal(r.hotbar, 9); assert.equal(r.hearts, 10); assert.equal(r.food, 10);
  assert.equal(r.hp, 'none');
  assert.equal(r.screenZ, '150'); assert.ok(+r.hotbarZ < 150 && +r.hotbarZ > 10);
  assert.equal(r.hudPos, 'static', 'container must not create a stacking context');
  assert.ok(/monospace|Courier/i.test(r.font));
  assert.equal(r.pixelated, 'pixelated');
  assert.deepEqual(errors, []);
  await page.close();
});

test('update only writes the DOM when something changed', { skip }, async () => {
  const { page, errors } = await newPage();
  const n = await run(page, () => {
    MC.inv.starterKit('survival');
    const st = S({ hp: 80, hunger: 14 });
    T(st, 60);                                         // settle (the item-name tooltip fades after 2 s)
    const root = document.getElementById('mc-hud');
    const obs = new MutationObserver(() => {}); obs.observe(root, { subtree: true, attributes: true, childList: true, characterData: true });
    T(st, 20);                                          // 1 s of identical frames
    const a = obs.takeRecords().length;
    MC.inv.add(MC.I.APPLE, 3); T(st, 1);                // a change must write
    const b = obs.takeRecords().length;
    T(st, 5);
    const c = obs.takeRecords().length;
    return { a, b, c };
  });
  assert.equal(n.a, 0, 'identical frames wrote the DOM');
  assert.ok(n.b > 0, 'a real change must be reflected');
  assert.equal(n.c, 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hearts: half-heart granularity, creative/possessing visibility, hunger and air rows', { skip }, async () => {
  const { page, errors } = await newPage();
  const count = (sel) => run(page, (s) => document.querySelectorAll(s).length, sel);
  await run(page, () => T(S({ hp: 100 })));
  assert.equal(await count('#mc-hearts .hF'), 10);
  await run(page, () => T(S({ hp: 55 })));              // ceil(55/5) = 11 half hearts
  assert.equal(await count('#mc-hearts .hF'), 5); assert.equal(await count('#mc-hearts .hH'), 1); assert.equal(await count('#mc-hearts .hE'), 4);
  await run(page, () => T(S({ hp: 1 })));                // anything > 0 keeps a half heart
  assert.equal(await count('#mc-hearts .hH'), 1); assert.equal(await count('#mc-hearts .hF'), 0);
  assert.equal(await run(page, () => document.querySelector('#mc-hearts .mc-ic9').className.includes('hH')), true, 'first (leftmost) heart holds the half');
  await run(page, () => T(S({ hp: 0 })));
  assert.equal(await count('#mc-hearts .hE'), 10);
  await run(page, () => T(S({ hp: 200, maxHp: 200 })));
  assert.equal(await count('#mc-hearts .hF'), 10);
  // hunger fills from the right
  await run(page, () => T(S({ hunger: 7 })));
  assert.equal(await count('#mc-food .fF'), 3); assert.equal(await count('#mc-food .fH'), 1);
  assert.equal(await run(page, () => document.querySelectorAll('#mc-food .mc-ic9')[9].className.includes('fF')), true);
  assert.equal(await run(page, () => shown('#mc-food')), true);
  await run(page, () => T(S({ hunger: undefined })));
  assert.equal(await run(page, () => shown('#mc-food')), false);
  // air: hidden on land, shown underwater, bubbles pop from the left
  await run(page, () => T(S({ hunger: 20, air: 15 })));
  assert.equal(await run(page, () => shown('#mc-air')), false);
  await run(page, () => T(S({ air: 7.5, underwater: true })));
  assert.equal(await run(page, () => shown('#mc-air')), true);
  assert.equal(await count('#mc-air .aF'), 5); assert.equal(await count('#mc-air .aP'), 0);
  await run(page, () => T(S({ air: 6.9, underwater: true })));
  assert.equal(await count('#mc-air .aF'), 4); assert.equal(await count('#mc-air .aP'), 1);
  assert.equal(await run(page, () => document.querySelectorAll('#mc-air .mc-ic9')[9].className.includes('aF')), true);
  assert.equal(await run(page, () => document.getElementById('mc-water').classList.contains('on')), true, 'underwater tint');
  await run(page, () => T(S({ air: 15, underwater: false })));
  assert.equal(await run(page, () => shown('#mc-air')), false);
  assert.equal(await run(page, () => document.getElementById('mc-water').classList.contains('on')), false);
  // creative hides hearts / hunger / air
  await run(page, () => { MC.inv.starterKit('creative'); T(S({ mode: 'creative', underwater: true, air: 3 })); });
  assert.equal(await run(page, () => [shown('#mc-hearts'), shown('#mc-food'), shown('#mc-air'), shown('#mc-hotbar')]).then((a) => a.join()), 'false,false,false,true');
  // possessing hides the hotbar too
  await run(page, () => { MC.inv.starterKit('survival'); T(S({ possessing: true })); });
  assert.equal(await run(page, () => [shown('#mc-hearts'), shown('#mc-hotbar')]).then((a) => a.join()), 'false,false');
  await run(page, () => T(S({})));
  assert.equal(await run(page, () => [shown('#mc-hearts'), shown('#mc-hotbar')]).then((a) => a.join()), 'true,true');
  assert.deepEqual(errors, []);
  await page.close();
});

test('damage flash / blink on hp drop, low-health shake, explicit flashDamage', { skip }, async () => {
  const { page, errors } = await newPage();
  await run(page, () => T(S({ hp: 100 }), 4));
  assert.equal(await run(page, () => document.getElementById('mc-hud').classList.contains('mc-blink')), false);
  await run(page, () => T(S({ hp: 60 }), 1));
  assert.equal(await run(page, () => document.getElementById('mc-hud').classList.contains('mc-blink')), true, 'blink after a drop');
  await run(page, () => T(S({ hp: 60 }), 12));          // 0.6 s
  assert.equal(await run(page, () => document.getElementById('mc-hud').classList.contains('mc-blink')), false, 'blink ends');
  // healing does not flash
  await run(page, () => T(S({ hp: 90 }), 1));
  assert.equal(await run(page, () => document.getElementById('mc-hud').classList.contains('mc-blink')), false);
  // explicit flash
  await run(page, () => MC.hud.flashDamage());
  assert.equal(await run(page, () => document.getElementById('mc-hud').classList.contains('mc-blink')), true);
  // shake only at <= 20 %
  await run(page, () => T(S({ hp: 90 }), 30));
  const ups = () => run(page, () => document.querySelectorAll('#mc-hearts .up').length);
  assert.equal(await ups(), 0);
  let seen = 0;
  await run(page, () => T(S({ hp: 18 }), 1));
  for (let i = 0; i < 12; i++) { await run(page, () => T(S({ hp: 18 }), 3)); seen += await ups(); }
  assert.ok(seen > 0, 'hearts shake at low health');
  await run(page, () => T(S({ hp: 100 }), 3));
  assert.equal(await ups(), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('GUI scale is 2 from 560 px height and recomputed on resize', { skip }, async () => {
  const { page, errors } = await newPage(1280, 720);
  const u = () => run(page, () => { T(S({})); return [MC.hud.guiScale(), document.getElementById('mc-hud').style.getPropertyValue('--u'), document.getElementById('mc-hotbar').getBoundingClientRect().width]; });
  assert.deepEqual(await u(), [2, '2px', 364]);
  await page.setViewportSize({ width: 900, height: 520 });
  assert.deepEqual(await u(), [1, '1px', 182]);
  await page.setViewportSize({ width: 900, height: 560 });
  assert.deepEqual(await u(), [2, '2px', 364]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hotbar: icons, counts, durability bar, selection frame, selected-item tooltip', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    MC.inv.starterKit('survival'); MC.inv.slots[0].dur = 30;
    T(S({ sel: 0 }), 2);
    const slots = [...document.querySelectorAll('#mc-hotbar .mc-hbs')];
    const painted = slots.map((s) => { const c = s.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; });
    const counts = slots.map((s) => s.querySelector('.mc-cnt').textContent);
    const dur = slots.map((s) => getComputedStyle(s.querySelector('.mc-dur')).display);
    const tip = [document.getElementById('mc-tip').textContent, document.getElementById('mc-tip').className];
    T(S({ sel: 4 }), 1);
    const sel = document.getElementById('mc-hsel').style.transform;
    const tip2 = document.getElementById('mc-tip').textContent;
    T(S({ sel: 4 }), 45);                                // > 2 s -> faded
    const tip3 = document.getElementById('mc-tip').className;
    return { painted, counts, dur, tip, sel, tip2, tip3, canvasW: slots[0].querySelector('canvas').width };
  });
  assert.equal(r.painted.length, 9);
  assert.ok(r.painted.every((n) => n > 40), 'every hotbar slot has an icon ' + r.painted);
  assert.deepEqual(r.counts, ['', '', '', '', '16', '', '8', '6', '']);
  assert.equal(r.dur[0], 'block'); assert.ok(r.dur.slice(1).every((d) => d === 'none'));
  assert.equal(r.tip[0], 'Wooden Pickaxe'); assert.ok(r.tip[1].includes('show'));
  assert.equal(r.sel, 'translateX(160px)');
  assert.equal(r.tip2, 'Oak Planks');
  assert.ok(r.tip3.includes('fade'));
  assert.equal(r.canvasW, 32);
  assert.deepEqual(errors, []);
  await page.close();
});

test('hotbar click selects through onSlotSelect (or MC.inv.select without listeners)', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    T(S({}), 2);
    down('#mc-hotbar .mc-hbs[data-i="5"]');
    const a = MC.inv.sel;
    const got = []; const off = MC.hud.onSlotSelect((i) => got.push(i));
    down('#mc-hotbar .mc-hbs[data-i="2"]');
    const b = MC.inv.sel; off();
    down('#mc-hotbar .mc-hbs[data-i="7"]');
    return { a, got, b, c: MC.inv.sel };
  });
  assert.deepEqual(r, { a: 5, got: [2], b: 5, c: 7 });
  assert.deepEqual(errors, []);
  await page.close();
});

test('inventory screen: open/close, hooks, Esc/E, state', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    MC.inv.starterKit('survival'); T(S({}), 2);
    const out = [];
    out.push(MC.hud.isOpen());
    out.push(MC.hud.openInventory('table'), MC.hud.isOpen(), MC.hud.currentStation(), shown('#mc-screen'));
    const lbl = document.querySelector('#mc-panel .mc-lbl').textContent;
    const rect = document.getElementById('mc-panel').getBoundingClientRect();
    key('Escape'); out.push(MC.hud.isOpen(), shown('#mc-screen'));
    MC.hud.openInventory('hand'); out.push(MC.hud.isOpen()); key('KeyE'); out.push(MC.hud.isOpen());
    MC.hud.openInventory('furnace'); const lbl2 = document.querySelector('#mc-panel .mc-lbl').textContent;
    MC.hud.setVisible(false); out.push(MC.hud.isOpen(), MC.hud.isVisible()); MC.hud.setVisible(true);
    out.push(MC.hud.toggleInventory('hand'), MC.hud.toggleInventory('hand'));
    return { out, calls: calls.slice(), lbl, lbl2, w: rect.width, h: rect.height };
  });
  assert.deepEqual(r.out, [false, true, true, 'table', true, false, false, true, false, false, false, true, true]);
  assert.deepEqual(r.calls, ['open:true', 'close:false', 'open:true', 'close:false', 'open:true', 'close:false', 'open:true', 'close:false']);
  assert.equal(r.lbl, 'Crafting Table'); assert.equal(r.lbl2, 'Furnace');
  assert.equal(r.w, 352); assert.equal(r.h, 332);
  assert.deepEqual(errors, []);
  await page.close();
});

test('inventory screen: pick up / place / half / shift-click / Q / number swap / close returns the cursor', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    const inv = MC.inv; inv.clear(); inv.creative = false;
    inv.setSlot(9, { id: MC.B.COBBLESTONE, count: 40 });
    inv.setSlot(10, { id: MC.B.DIRT, count: 5 });
    MC.hud.openInventory('hand'); T(S({}), 2);
    const out = {};
    down('.mc-slot.big[data-k="inv"][data-i="9"]');                    // pick up whole
    out.cur1 = inv.cursor && inv.cursor.count; out.src1 = inv.slots[9];
    out.curShown = shown('#mc-cur');
    down('.mc-slot.big[data-k="inv"][data-i="11"]', { button: 2 });    // right = place one
    out.s11 = inv.slots[11] && inv.slots[11].count; out.cur2 = inv.cursor.count;
    down('.mc-slot.big[data-k="inv"][data-i="9"]');                    // put the rest back
    out.back = inv.slots[9].count; out.cur3 = inv.cursor;
    down('.mc-slot.big[data-k="inv"][data-i="10"]', { button: 2 });    // right = take half (ceil)
    out.half = inv.cursor.count; out.left = inv.slots[10].count;
    MC.hud.closeInventory();                                           // cursor goes back to the inventory
    out.afterClose = inv.cursor === null; out.dirt = inv.count(MC.B.DIRT);
    // shift-click moves main -> hotbar
    MC.hud.openInventory('hand');
    down('.mc-slot.big[data-k="inv"][data-i="9"]', { shiftKey: true });
    out.hot = inv.slots[0] && inv.slots[0].id; out.mainEmpty = inv.slots[9] === null;
    // number key over a slot swaps with the hotbar
    inv.setSlot(12, { id: MC.B.STONE, count: 3 });
    document.querySelector('.mc-slot.big[data-k="inv"][data-i="12"]').dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
    key('Digit3', '3');
    out.swap = [inv.slots[2] && inv.slots[2].id, inv.slots[12]];
    // Q drops one through the hook, Ctrl+Q... only when hovering; the items are removed first
    document.querySelector('.mc-slot.big[data-k="inv"][data-i="0"]').dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 }));
    const before = inv.slots[0].count; key('KeyQ');
    out.q = [before - inv.slots[0].count, drops.slice()];
    // dropping the cursor outside the panel
    inv.cursor = { id: MC.B.DIRT, count: 2 }; inv.touch();
    document.getElementById('mc-screen').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    out.outside = [inv.cursor, drops.slice(-1)[0]];
    MC.hud.closeInventory();
    return out;
  });
  if (process.env.DBG) console.log(JSON.stringify(r));
  assert.equal(r.cur1, 40); assert.equal(r.src1, null); assert.equal(r.curShown, true);
  assert.equal(r.s11, 1); assert.equal(r.cur2, 39);
  assert.equal(r.back, 39); assert.equal(r.cur3, null);
  assert.equal(r.half, 3); assert.equal(r.left, 2);
  assert.equal(r.afterClose, true); assert.equal(r.dirt, 5);
  assert.equal(r.hot, 4 /* COBBLESTONE */); assert.equal(r.mainEmpty, true);
  assert.equal(r.swap[0], 3); assert.equal(r.swap[1], null);
  assert.equal(r.q[0], 1); assert.deepEqual(r.q[1].slice(0, 1), [[4, 1, false]]);
  assert.equal(r.outside[0], null); assert.deepEqual(r.outside[1], [2, 2, true]);
  assert.deepEqual(errors, []);
  await page.close();
});

test('crafting panel: highlights craftable recipes, click and shift-click craft through MC.craft', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    const inv = MC.inv; inv.clear(); inv.creative = false;
    inv.add(MC.B.OAK_LOG, 3);
    MC.hud.openInventory('hand'); T(S({}), 2);
    const cells = [...document.querySelectorAll('.mc-slot.big[data-k="rec"]')].filter((c) => c.style.visibility !== 'hidden' && c.style.display !== 'none');
    const ok = cells.filter((c) => c.classList.contains('rec-ok')).length, no = cells.filter((c) => c.classList.contains('rec-no')).length;
    const first = cells[0]; // oak planks recipe
    down('.mc-slot.big[data-k="rec"][data-i="0"]');
    const afterOne = [inv.count(MC.B.OAK_LOG), inv.count(MC.B.OAK_PLANKS)];
    down('.mc-slot.big[data-k="rec"][data-i="0"]', { shiftKey: true });
    const afterAll = [inv.count(MC.B.OAK_LOG), inv.count(MC.B.OAK_PLANKS)];
    // furnace station lists only furnace recipes
    MC.hud.closeInventory(); inv.add(MC.B.SAND, 2); inv.add(MC.I.COAL, 1);
    MC.hud.openInventory('furnace'); T(S({}), 2);
    const furn = [...document.querySelectorAll('.mc-slot.big[data-k="rec"]')].filter((c) => c.style.visibility !== 'hidden');
    const glass = furn.filter((c) => c.classList.contains('rec-ok')).length;
    down('.mc-slot.big[data-k="rec"][data-i="3"]');                   // smelt_glass is the 4th furnace recipe
    return { ok, no, total: cells.length, afterOne, afterAll, furn: furn.length, glass, glassCount: inv.count(MC.B.GLASS) };
  });
  assert.ok(r.ok >= 1 && r.no >= 3 && r.ok + r.no === r.total);
  assert.deepEqual(r.afterOne, [2, 4]); assert.deepEqual(r.afterAll, [0, 12]);
  assert.equal(r.furn, 7); assert.equal(r.glass, 1); assert.equal(r.glassCount, 1);
  assert.deepEqual(errors, []);
  await page.close();
});

test('creative: palette tab lists all placeable blocks and items; click gives a stack; tabs switch view', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    const inv = MC.inv; inv.starterKit('creative'); inv.clear(); inv.creative = true;
    MC.hud.openInventory('hand'); T(S({ mode: 'creative' }), 2);
    const out = {};
    out.tabs = shown('#mc-tabs');
    out.label = document.querySelector('#mc-panel .mc-lbl').textContent;
    const pal = MC.items.paletteIds();
    out.palLen = pal.length;
    const cells = [...document.querySelectorAll('.mc-slot.big[data-k="pal"]')].filter((c) => c.style.display !== 'none');
    out.cells = cells.length;
    down('.mc-slot.big[data-k="pal"][data-i="0"]');                    // grass block stack
    out.got = [inv.slots[0].id, inv.slots[0].count, pal[0]];
    down('.mc-slot.big[data-k="pal"][data-i="1"]', { button: 2 });     // right click = one
    out.one = [inv.slots[1].id, inv.slots[1].count];
    // scroll the palette by wheel: the first visible id changes
    const el = document.getElementById('mc-screen');
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    const g0 = document.querySelector('.mc-slot.big[data-k="pal"][data-i="0"] canvas');
    out.scrolledTip = true;
    // tab to inventory view
    document.querySelector('.mc-tab[data-t="recipes"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    out.inventoryView = [shown('.mc-slot.big[data-k="inv"][data-i="20"]'), shown('.mc-slot.big[data-k="pal"][data-i="0"]')];
    document.querySelector('.mc-tab[data-t="items"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    out.itemsView = [shown('.mc-slot.big[data-k="inv"][data-i="20"]'), shown('.mc-slot.big[data-k="pal"][data-i="0"]')];
    // wand and tools are in the palette
    out.hasWand = pal.includes(MC.I.MAGIC_WAND) && pal.includes(MC.I.DIAMOND_PICKAXE) && pal.includes(MC.B.TNT) && !pal.includes(MC.B.BEDROCK) && !pal.includes(MC.B.WATER);
    // crafting table station opens the recipe view in creative
    MC.hud.closeInventory(); MC.hud.openInventory('table'); out.tableView = shown('.mc-slot.big[data-k="rec"][data-i="0"]');
    MC.hud.closeInventory();
    // survival has no tabs
    inv.creative = false; MC.hud.openInventory('hand'); out.survTabs = shown('#mc-tabs');
    return out;
  });
  assert.equal(r.tabs, true); assert.equal(r.label, 'Creative Items');
  assert.ok(r.palLen > 60); assert.equal(r.cells, 54);
  assert.equal(r.got[0], r.got[2]); assert.equal(r.got[1], 64);
  assert.equal(r.one[1], 1);
  assert.deepEqual(r.inventoryView, [true, false]); assert.deepEqual(r.itemsView, [false, true]);
  assert.equal(r.hasWand, true); assert.equal(r.tableView, true); assert.equal(r.survTabs, false);
  assert.deepEqual(errors, []);
  await page.close();
});

test('F3 debug panel polls its callback, toast appears and expires', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    let n = 0;
    MC.hud.setDebugInfo(() => { n++; return ['line A', 'line B ' + Math.floor(n / 1000)]; });
    const hidden = !shown('#mc-dbgL');
    MC.hud.toggleDebug(true); T(S({}), 10);
    const lines = [...document.querySelectorAll('#mc-dbgL span')].map((s) => s.textContent);
    const polls = n;
    MC.hud.toggleDebug(false);
    const hidden2 = !shown('#mc-dbgL');
    MC.hud.setDebugInfo(() => ({ left: ['L'], right: ['R1', 'R2'] })); MC.hud.toggleDebug(true); T(S({}), 6);
    const right = [...document.querySelectorAll('#mc-dbgR span')].map((s) => s.textContent);
    MC.hud.toast('Hello toast', 60);
    return { hidden, lines, polls, hidden2, right, toasts: document.querySelectorAll('.mc-toast').length };
  });
  assert.equal(r.hidden, true); assert.deepEqual(r.lines, ['line A', 'line B 0']); assert.ok(r.polls >= 2 && r.polls <= 4, 'polled at ~5 Hz, not per frame: ' + r.polls);
  assert.equal(r.hidden2, true); assert.deepEqual(r.right, ['R1', 'R2']); assert.equal(r.toasts, 1);
  await page.waitForTimeout(700);
  assert.equal(await run(page, () => document.querySelectorAll('.mc-toast').length), 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('dead player closes the inventory; key events are swallowed while it is open', { skip }, async () => {
  const { page, errors } = await newPage();
  const r = await run(page, () => {
    let leaked = 0; window.addEventListener('keydown', () => leaked++);   // bubble phase, like the legacy handler
    MC.hud.openInventory('hand');
    key('KeyW'); key('Space'); key('Digit1', '1');
    const swallowed = leaked === 0;
    MC.hud.closeInventory(); key('KeyW');
    const passes = leaked === 1;
    MC.hud.openInventory('hand'); T(S({ dead: true }), 1);
    return { swallowed, passes, open: MC.hud.isOpen() };
  });
  assert.deepEqual(r, { swallowed: true, passes: true, open: false });
  assert.deepEqual(errors, []);
  await page.close();
});
