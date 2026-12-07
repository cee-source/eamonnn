/* 61-mc-hud.js  (owner: UI)  All new DOM of the Minecraft layer: hotbar, hearts, hunger, air, tooltip, F3 panel, damage flash,
 * underwater tint, toasts, inventory / crafting / creative-palette screen.  Depends on 00, 01, (02 for block icons), 60.
 * Nothing touches `document`/`window` at load time: everything happens inside MC.hud.init().
 *
 * MC.hud.init(env)              env = MC.env ({hooks:{onUiOpen(open), onUiClose(open), dropFromInventory(stack, all), ...}}), may be undefined.
 *                               Injects <style id="mc-css"> and <div id="mc-hud"> (no stacking context: its children are position:fixed with their
 *                               own z-index so they interleave correctly with the legacy HUD: hotbar/hearts 12, tooltip 13, flash 14, screen 150).
 *                               Hides the legacy #player-hp-wrap via CSS.
 * MC.hud.update(dt, s)          s = {hp, maxHp, hunger (0..20 half-drumsticks), air, maxAir (default 15 s; >15 is read as ticks=300), mode:'survival'|'creative',
 *                               sel, underwater, possessing, dead}.  Every DOM write is guarded by a change check.  Damage (hp drop) flashes/blinks by itself.
 * MC.hud.setVisible(b) / isVisible()   hide everything (also closes the inventory)
 * MC.hud.isOpen()               inventory/crafting screen open, or the legacy chat input focused
 * MC.hud.openInventory(station) 'hand' | 'table' | 'furnace'  (creative + 'hand' opens on the block palette, other stations on the recipe view)
 * MC.hud.closeInventory() / toggleInventory(station)
 * MC.hud.toggleDebug(b?) / setDebugInfo(fn)   fn() -> string | string[] | {left:string[], right:string[]}; polled at 5 Hz while visible
 * MC.hud.toast(text, ms=2200) / flashDamage() / onSlotSelect(fn)->unsubscribe (clicks on hotbar slots) / refresh() (force repaint) / guiScale()
 * Hooks: opening calls env.hooks.onUiOpen(true); closing calls env.hooks.onUiClose(false) (or onUiOpen(false) when there is no onUiClose).
 *        Q over an inventory slot calls env.hooks.dropFromInventory({id,count,dur}, wholeStack) AFTER removing the items (only when the hook exists).
 */
(function () {
  'use strict';

  const hud = MC.hud = {};

  let env = null, doc = null, win = null;
  let inited = false, visible = true;
  let gs = 2, needScale = false;
  let root = null, styleEl = null;
  const els = {};                       // named elements
  let hbSlots = [];                     // 9 HUD slot objects
  let heartEls = [], foodEls = [], airEls = [];
  const heartState = [], foodState = [], airState = [], heartUp = [];
  let lastHeartUnits = -1, lastFoodUnits = -1, lastAirUnits = -1, lastHp = -1;
  let lastVer = -1, lastSel = -1, lastTipId = -1, lastTipSel = -1;
  let tipTimer = 0, tipState = 0;       // 0 hidden, 1 shown, 2 fading
  let blinkT = 0, shakeT = 0, shaking = false;
  let classState = { creative: null, poss: null, dead: null, water: null, hud: null };
  let debugOn = false, debugFn = null, debugAcc = 0, debugLastL = '', debugLastR = '';
  const selectCbs = [];
  let lastFlashAt = -1e9, clock = 0, lastVh = -1;

  let shakeSeed = 0x2545f491;           // cosmetic LCG (engine sources never use Math.random)
  function shakeRand() { shakeSeed = (Math.imul(shakeSeed, 1664525) + 1013904223) >>> 0; return shakeSeed / 4294967296; }

  const u = function (n) { return 'calc(var(--u) * ' + n + ')'; };

  // ====================================================================================================== pixel sprites (9x9)
  const HEART = [
    '.KKK.KKK.',
    'KRWRKRRRK',
    'KRWRRRRrK',
    'KRRRRRRrK',
    'KRRRRRrrK',
    '.KRRRRrK.',
    '..KRRrK..',
    '...KRK...',
    '....K....'
  ];
  const FOOD = [
    '.....KKK.',
    '...KKBBBK',
    '..KBLLBBK',
    '..KBLBBbK',
    '..KBBBbbK',
    '..KKBbbK.',
    '.KWWKKK..',
    'KWWK.....',
    '.KK......'
  ];
  const BUBBLE = [
    '..BBBBB..',
    '.BWWtttB.',
    'BWtttttdB',
    'BWtttttdB',
    'BtttttttB',
    'BtttttttB',
    'BtttttddB',
    '.BtttddB.',
    '..BBBBB..'
  ];
  const POP = [
    '.........',
    '....W....',
    '..W...W..',
    '.........',
    '.W.....W.',
    '.........',
    '..W...W..',
    '....W....',
    '.........'
  ];
  const P_HEART = { K: [0, 0, 0, 1], R: [255, 19, 19, 1], r: [168, 0, 0, 1], W: [255, 214, 214, 1] };
  const P_HEART_B = { K: [255, 255, 255, 1], R: [255, 19, 19, 1], r: [168, 0, 0, 1], W: [255, 214, 214, 1] };
  const P_HEART_E = { K: [0, 0, 0, 1], R: [70, 14, 14, 1], r: [52, 8, 8, 1], W: [96, 40, 40, 1] };
  const P_HEART_EB = { K: [255, 255, 255, 1], R: [70, 14, 14, 1], r: [52, 8, 8, 1], W: [96, 40, 40, 1] };
  const P_FOOD = { K: [0, 0, 0, 1], B: [186, 98, 44, 1], b: [124, 60, 26, 1], L: [226, 150, 80, 1], W: [244, 240, 228, 1] };
  const P_FOOD_E = { K: [0, 0, 0, 1], B: [58, 36, 30, 1], b: [44, 28, 24, 1], L: [70, 46, 38, 1], W: [96, 92, 84, 1] };
  const P_BUB = { B: [104, 150, 255, 1], t: [180, 214, 255, 0.45], d: [120, 170, 255, 0.55], W: [255, 255, 255, 1] };
  const P_POP = { W: [220, 235, 255, 1] };

  function spriteURL(rows, palA, palB, split) {
    const c = doc.createElement('canvas'); c.width = 9; c.height = 9;
    const g = c.getContext('2d');
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
      const ch = rows[y].charAt(x);
      if (ch === '.') continue;
      const pal = (palB && x >= split) ? palB : palA;
      const col = pal[ch];
      if (!col) continue;
      g.fillStyle = 'rgba(' + col[0] + ',' + col[1] + ',' + col[2] + ',' + col[3] + ')';
      g.fillRect(x, y, 1, 1);
    }
    return c.toDataURL('image/png');
  }

  // ====================================================================================================== CSS
  function buildCss() {
    const U = u;
    const hF = spriteURL(HEART, P_HEART), hH = spriteURL(HEART, P_HEART, P_HEART_E, 5), hE = spriteURL(HEART, P_HEART_E);
    const bF = spriteURL(HEART, P_HEART_B), bH = spriteURL(HEART, P_HEART_B, P_HEART_EB, 5), bE = spriteURL(HEART, P_HEART_EB);
    const fF = spriteURL(FOOD, P_FOOD), fH = spriteURL(FOOD, P_FOOD, P_FOOD_E, 4), fE = spriteURL(FOOD, P_FOOD_E);
    const aF = spriteURL(BUBBLE, P_BUB), aP = spriteURL(POP, P_POP);
    const font = "'Courier New', Courier, monospace";
    return [
      '#player-hp-wrap{display:none !important}',
      '#mc-hud{--u:2px;display:block;position:static;font-family:' + font + ';-webkit-font-smoothing:none;font-smooth:never;}',
      '#mc-hud.mc-off{display:none}',
      '#mc-hud *{box-sizing:border-box;image-rendering:pixelated;-webkit-user-select:none;user-select:none;}',
      '#mc-hud .mc-fix{position:fixed;pointer-events:none}',
      // hotbar
      '#mc-hotbar{left:50%;bottom:' + U(3) + ';width:' + U(182) + ';height:' + U(22) + ';margin-left:' + U(-91) + ';z-index:12;background:rgba(24,24,24,.72);box-shadow:0 0 0 ' + U(1) + ' rgba(0,0,0,.9), inset ' + U(1) + ' ' + U(1) + ' 0 rgba(255,255,255,.16), inset ' + U(-1) + ' ' + U(-1) + ' 0 rgba(0,0,0,.55);}',
      '.mc-hbs{position:absolute;top:' + U(1) + ';width:' + U(20) + ';height:' + U(20) + ';pointer-events:auto;cursor:pointer}',
      '.mc-hbs.mc-slot{position:absolute;border:' + U(1) + ' solid;border-color:rgba(0,0,0,.6) rgba(255,255,255,.22) rgba(255,255,255,.22) rgba(0,0,0,.6);background:rgba(139,139,139,.3);}',
      '.mc-hbs .mc-ic{left:' + U(1) + ';top:' + U(1) + '}',
      '#mc-hsel{position:absolute;left:' + U(-1) + ';top:' + U(-1) + ';width:' + U(24) + ';height:' + U(24) + ';border:' + U(2) + ' solid #fff;box-shadow:inset 0 0 0 ' + U(1) + ' #000, 0 0 0 ' + U(1) + ' #000;z-index:3;}',
      // slots
      '.mc-slot{position:relative;overflow:visible}',
      '.mc-ic{position:absolute;width:' + U(16) + ';height:' + U(16) + ';left:0;top:0}',
      '.mc-cnt{position:absolute;right:' + U(0) + ';bottom:' + U(-1) + ';z-index:2;font-weight:bold;font-size:' + U(9) + ';line-height:1;color:#fff;text-shadow:' + U(1) + ' ' + U(1) + ' 0 #3f3f3f;white-space:nowrap;letter-spacing:' + U(-0.5) + '}',
      '.mc-dur{position:absolute;left:' + U(2) + ';bottom:' + U(1) + ';width:' + U(13) + ';height:' + U(2) + ';background:#000;z-index:2;display:none}',
      '.mc-dur i{display:block;height:' + U(1) + ';width:100%;background:#0f0}',
      // icon rows
      '.mc-row{position:fixed;pointer-events:none;height:' + U(9) + ';width:' + U(81) + ';z-index:12}',
      '.mc-row.mc-hide{display:none}',
      '.mc-ic9{position:absolute;top:0;width:' + U(9) + ';height:' + U(9) + ';background-size:100% 100%;background-repeat:no-repeat;}',
      '.mc-ic9.up{transform:translateY(' + U(-1) + ')}',
      '#mc-hearts{left:50%;margin-left:' + U(-91) + ';bottom:' + U(29) + '}',
      '#mc-food{left:50%;margin-left:' + U(10) + ';bottom:' + U(29) + '}',
      '#mc-air{left:50%;margin-left:' + U(10) + ';bottom:' + U(39) + '}',
      '.hE{background-image:url(' + hE + ')}.hH{background-image:url(' + hH + ')}.hF{background-image:url(' + hF + ')}',
      '.mc-blink .hE{background-image:url(' + bE + ')}.mc-blink .hH{background-image:url(' + bH + ')}.mc-blink .hF{background-image:url(' + bF + ')}',
      '.fE{background-image:url(' + fE + ')}.fH{background-image:url(' + fH + ')}.fF{background-image:url(' + fF + ')}',
      '.aF{background-image:url(' + aF + ')}.aP{background-image:url(' + aP + ')}.aE{background-image:none}',
      // text widgets
      '#mc-tip{left:50%;bottom:' + U(52) + ';transform:translateX(-50%);z-index:13;color:#fff;font-size:' + U(10) + ';font-weight:bold;text-shadow:' + U(1) + ' ' + U(1) + ' 0 #3f3f3f;white-space:nowrap;opacity:0;}',
      '#mc-tip.show{opacity:1}#mc-tip.fade{opacity:0;transition:opacity .45s linear}',
      '#mc-toasts{left:50%;bottom:' + U(66) + ';transform:translateX(-50%);z-index:13;display:flex;flex-direction:column-reverse;align-items:center;gap:' + U(2) + '}',
      '.mc-toast{background:rgba(0,0,0,.55);color:#fff;padding:' + U(2) + ' ' + U(5) + ';font-size:' + U(8) + ';text-shadow:' + U(1) + ' ' + U(1) + ' 0 #3f3f3f;white-space:nowrap;opacity:1;transition:opacity .4s}',
      '.mc-toast.gone{opacity:0}',
      '.mc-dbg{top:8px;z-index:12;font-size:12px;line-height:14px;color:#e0e0e0;font-family:' + font + ';white-space:pre;display:none}',
      '#mc-dbgL{left:8px}#mc-dbgR{right:150px;text-align:right}',
      '.mc-dbg span{display:block;width:max-content;background:rgba(60,60,60,.62);padding:0 3px;margin-bottom:1px}',
      '#mc-dbgR span{margin-left:auto}',
      '#mc-flash{left:0;top:0;right:0;bottom:0;z-index:14;background:radial-gradient(ellipse at center,rgba(200,0,0,.25) 40%,rgba(200,0,0,.62) 100%);opacity:0}',
      '#mc-water{left:0;top:0;right:0;bottom:0;z-index:9;background:rgba(18,50,150,.42);opacity:0;transition:opacity .25s}',
      '#mc-water.on{opacity:1}',
      // visibility classes
      '#mc-hud.mc-creative #mc-hearts,#mc-hud.mc-creative #mc-food,#mc-hud.mc-creative #mc-air{display:none}',
      '#mc-hud.mc-poss #mc-hotbar,#mc-hud.mc-poss #mc-hearts,#mc-hud.mc-poss #mc-food,#mc-hud.mc-poss #mc-air,#mc-hud.mc-poss #mc-tip{display:none}',
      '#mc-hud.mc-dead #mc-hotbar,#mc-hud.mc-dead #mc-food,#mc-hud.mc-dead #mc-air,#mc-hud.mc-dead #mc-tip{display:none}',
      // screen
      '#mc-screen{position:fixed;left:0;top:0;right:0;bottom:0;z-index:150;display:none;background:linear-gradient(rgba(16,16,16,.75),rgba(16,16,16,.82));cursor:default;pointer-events:auto}',
      '#mc-screen.open{display:block}',
      '#mc-panel{position:absolute;left:50%;top:50%;width:' + U(176) + ';height:' + U(166) + ';margin-left:' + U(-88) + ';margin-top:' + U(-83) + ';background:#c6c6c6;box-shadow:inset ' + U(2) + ' ' + U(2) + ' 0 #fff, inset ' + U(-2) + ' ' + U(-2) + ' 0 #555, 0 0 0 ' + U(1) + ' #000;}',
      '#mc-panel:before{content:"";position:absolute;left:0;top:0;width:' + U(2) + ';height:' + U(2) + ';background:#c6c6c6}',
      '.mc-lbl{position:absolute;color:#404040;font-size:' + U(9) + ';line-height:1;white-space:nowrap;font-weight:bold;letter-spacing:' + U(-0.2) + '}',
      '.mc-slot.big{position:absolute;width:' + U(18) + ';height:' + U(18) + ';border:' + U(1) + ' solid;border-color:#373737 #fff #fff #373737;background:#8b8b8b}',
      '.mc-slot.big:hover:after{content:"";position:absolute;left:0;top:0;width:' + U(16) + ';height:' + U(16) + ';background:rgba(255,255,255,.5);z-index:1}',
      '.mc-slot.big .mc-ic{left:0;top:0}',
      '.mc-slot.rec-ok{background:#78a878;border-color:#2f4f2f #d8ffd8 #d8ffd8 #2f4f2f}',
      '.mc-slot.rec-no .mc-ic{opacity:.34}',
      '.mc-slot.rec-no{background:#7a7a7a}',
      '#mc-track{position:absolute;background:#8b8b8b;border:' + U(1) + ' solid;border-color:#373737 #fff #fff #373737;cursor:pointer}',
      '#mc-thumb{position:absolute;left:0;width:100%;background:#c6c6c6;box-shadow:inset ' + U(1) + ' ' + U(1) + ' 0 #fff, inset ' + U(-1) + ' ' + U(-1) + ' 0 #555, 0 0 0 ' + U(1) + ' #000}',
      '#mc-tabs{position:absolute;left:50%;top:50%;margin-left:' + U(-88) + ';margin-top:' + U(-83 - 14) + ';display:none}',
      '#mc-tabs.on{display:block}',
      '.mc-tab{position:absolute;top:0;height:' + U(15) + ';width:' + U(44) + ';background:#9a9a9a;color:#404040;font-size:' + U(8) + ';font-weight:bold;text-align:center;line-height:' + U(13) + ';box-shadow:inset ' + U(1) + ' ' + U(1) + ' 0 #d8d8d8, 0 0 0 ' + U(1) + ' #000;cursor:pointer}',
      '.mc-tab.act{background:#c6c6c6;height:' + U(16) + ';z-index:2;box-shadow:inset ' + U(1) + ' ' + U(1) + ' 0 #fff, 0 0 0 ' + U(1) + ' #000}',
      '#mc-cur{position:fixed;left:0;top:0;width:' + U(16) + ';height:' + U(16) + ';z-index:160;pointer-events:none;display:none}',
      '#mc-tt{position:fixed;left:0;top:0;z-index:161;pointer-events:none;display:none;background:rgba(16,0,16,.94);padding:' + U(3) + ' ' + U(4) + ';box-shadow:0 0 0 ' + U(1) + ' #25025e, 0 0 0 ' + U(2) + ' rgba(16,0,16,.94);color:#fff;font-size:' + U(9) + ';line-height:' + U(11) + ';white-space:nowrap;text-shadow:' + U(1) + ' ' + U(1) + ' 0 #3f3f3f}',
      '#mc-tt div.g{color:#a8a8a8}#mc-tt div.ok{color:#5f5}#mc-tt div.no{color:#f55}'
    ].join('\n');
  }

  // ====================================================================================================== helpers
  function div(parent, cls, id) {
    const d = doc.createElement('div');
    if (cls) d.className = cls;
    if (id) d.id = id;
    if (parent) parent.appendChild(d);
    return d;
  }
  function px(el, name, v) { el.style[name] = v + 'px'; }

  const iconCache = new Map();
  function iconCanvas(id) {
    const key = id * 4 + gs;
    let c = iconCache.get(key);
    if (c) return c;
    const size = 16 * gs;
    c = doc.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    const img = g.createImageData(size, size);
    img.data.set(MC.items.iconPixels(id, size));
    g.putImageData(img, 0, 0);
    iconCache.set(key, c);
    return c;
  }

  /** a slot: element with an icon canvas, a count and a durability bar; paint() is change-guarded */
  function makeSlot(parent, cls, withFrame) {
    const el = div(parent, 'mc-slot ' + cls);
    const cv = doc.createElement('canvas'); cv.className = 'mc-ic';
    el.appendChild(cv);
    const cnt = div(el, 'mc-cnt');
    const dur = div(el, 'mc-dur'); const fill = doc.createElement('i'); dur.appendChild(fill);
    return { el: el, cv: cv, g: cv.getContext('2d'), cnt: cnt, dur: dur, fill: fill, id: -1, count: -1, dmg: -1, gs: 0, showCount: true };
  }
  function paintSlot(S, st) {
    const id = st ? st.id : 0, count = st ? st.count : 0, dmg = st && st.dur ? st.dur : 0;
    if (S.id !== id || S.gs !== gs) {
      if (S.gs !== gs) { S.cv.width = S.cv.height = 16 * gs; }
      S.g.clearRect(0, 0, S.cv.width, S.cv.height);
      if (id) S.g.drawImage(iconCanvas(id), 0, 0);
      S.id = id; S.gs = gs; S.count = -1; S.dmg = -1;
    }
    if (S.count !== count) {
      S.cnt.textContent = (S.showCount && count > 1) ? String(count) : '';
      S.count = count;
    }
    if (S.dmg !== dmg) {
      const max = id ? MC.items.maxDurability(id) : 0;
      if (max > 0 && dmg > 0) {
        const f = Math.max(0, 1 - dmg / max);
        S.dur.style.display = 'block';
        S.fill.style.width = (f * 100).toFixed(1) + '%';
        S.fill.style.background = 'hsl(' + Math.round(f * 120) + ',100%,45%)';
      } else S.dur.style.display = 'none';
      S.dmg = dmg;
    }
  }

  function guiScaleNow() {
    let h = 720, coarse = false;
    try { h = win.innerHeight; } catch (e) { /* ignore */ }
    try { coarse = !!(win.matchMedia && win.matchMedia('(pointer: coarse)').matches); } catch (e) { /* ignore */ }
    return (h >= 560 && !coarse) ? 2 : 1;
  }
  function applyScale() {
    const ng = guiScaleNow();
    needScale = false;
    if (ng === gs && root.style.getPropertyValue('--u') === gs + 'px') return;
    gs = ng;
    root.style.setProperty('--u', gs + 'px');
    iconCache.clear();
    lastVer = -1; // repaint
    scr.dirty = true;
  }

  // ====================================================================================================== init
  hud.init = function (e) {
    if (e) env = e;
    if (inited) return hud;
    doc = typeof document !== 'undefined' ? document : null;
    win = typeof window !== 'undefined' ? window : null;
    if (!doc || !win) return hud;
    inited = true;
    gs = guiScaleNow();

    styleEl = doc.createElement('style'); styleEl.id = 'mc-css';
    styleEl.textContent = buildCss();
    (doc.head || doc.documentElement).appendChild(styleEl);

    root = doc.createElement('div'); root.id = 'mc-hud';
    root.style.setProperty('--u', gs + 'px');
    (doc.body || doc.documentElement).appendChild(root);

    // hotbar
    els.hotbar = div(root, 'mc-fix', 'mc-hotbar');
    for (let i = 0; i < 9; i++) {
      const S = makeSlot(els.hotbar, 'mc-hbs');
      S.el.style.left = u(1 + 20 * i);
      S.el.dataset.i = String(i);
      S.el.addEventListener('mousedown', hotbarDown);
      hbSlots.push(S);
    }
    els.hsel = div(els.hotbar, '', 'mc-hsel');

    // icon rows
    function iconRow(id, n, arr, st) {
      const r = div(root, 'mc-row', id);
      for (let i = 0; i < n; i++) { const d = div(r, 'mc-ic9'); d.style.left = u(8 * i); arr.push(d); st.push(-1); }
      return r;
    }
    els.hearts = iconRow('mc-hearts', 10, heartEls, heartState);
    els.food = iconRow('mc-food', 10, foodEls, foodState);
    els.air = iconRow('mc-air', 10, airEls, airState);
    for (let i = 0; i < 10; i++) heartUp.push(false);

    els.tip = div(root, 'mc-fix', 'mc-tip');
    els.toasts = div(root, 'mc-fix', 'mc-toasts');
    els.dbgL = div(root, 'mc-fix mc-dbg', 'mc-dbgL');
    els.dbgR = div(root, 'mc-fix mc-dbg', 'mc-dbgR');
    els.flash = div(root, 'mc-fix', 'mc-flash');
    els.water = div(root, 'mc-fix', 'mc-water');

    buildScreen();
    win.addEventListener('resize', function () { needScale = true; });
    doc.addEventListener('keydown', onKey, true);
    return hud;
  };

  function hotbarDown(e) {
    if (e.button !== 0) return;
    const i = +e.currentTarget.dataset.i;
    e.preventDefault();
    if (scr.open) return;
    if (selectCbs.length) for (let k = 0; k < selectCbs.length; k++) { try { selectCbs[k](i); } catch (err) { if (MC.reportError) MC.reportError('hud:onSlotSelect', err); } }
    else MC.inv.select(i);
  }

  // ====================================================================================================== per-frame update
  function setClass(key, cls, on) {
    if (classState[key] === on) return;
    classState[key] = on;
    root.classList.toggle(cls, on);
  }

  function updateRow(arr, st, units, prefix) {
    for (let j = 0; j < 10; j++) {
      const p = 9 - j;                       // 0 = rightmost icon
      const v = Math.max(0, Math.min(2, units - 2 * p));
      if (st[j] !== v) { st[j] = v; arr[j].className = 'mc-ic9' + (prefix === 'h' && heartUp[j] ? ' up' : '') + ' ' + prefix + (v === 2 ? 'F' : v === 1 ? 'H' : 'E'); }
    }
  }
  function updateHearts(units) {
    for (let j = 0; j < 10; j++) {   // hearts fill left -> right
      const v = Math.max(0, Math.min(2, units - 2 * j));
      if (heartState[j] !== v) { heartState[j] = v; heartEls[j].className = 'mc-ic9' + (heartUp[j] ? ' up' : '') + ' ' + 'h' + (v === 2 ? 'F' : v === 1 ? 'H' : 'E'); }
    }
  }
  function heartUpSet(j, on) {
    if (heartUp[j] === on) return;
    heartUp[j] = on;
    heartEls[j].classList.toggle('up', on);
  }

  function flash() {
    if (!inited) return;
    const f = els.flash;
    f.style.transition = 'none';
    f.style.opacity = '1';
    void f.offsetWidth;
    f.style.transition = 'opacity .5s ease-out';
    f.style.opacity = '0';
    if (!root.classList.contains('mc-blink')) root.classList.add('mc-blink');
    blinkT = 0.32;
    lastFlashAt = clock;
  }
  hud.flashDamage = flash;

  function showTip(name) {
    els.tip.textContent = name;
    els.tip.className = 'mc-fix show';
    tipState = 1; tipTimer = 0;
  }

  hud.update = function (dt, s) {
    if (!inited || !visible) return;
    s = s || {};
    dt = dt > 0.25 ? 0.25 : (dt > 0 ? dt : 0);
    clock += dt;
    const vh = win.innerHeight;
    if (vh !== lastVh) { lastVh = vh; needScale = true; }
    if (needScale) applyScale();
    const inv = MC.inv;

    const creative = s.mode ? s.mode === 'creative' : !!inv.creative;
    setClass('creative', 'mc-creative', creative);
    setClass('poss', 'mc-poss', !!s.possessing);
    setClass('dead', 'mc-dead', !!s.dead);
    if (s.dead && scr.open) hud.closeInventory();
    const wet = !!s.underwater;
    if (classState.water !== wet) { classState.water = wet; els.water.classList.toggle('on', wet); }

    // hearts / hunger / air (only needed while shown)
    const maxHp = s.maxHp > 0 ? s.maxHp : 100;
    const hp = s.hp === undefined ? maxHp : s.hp;
    const units = hp <= 0 ? 0 : Math.max(1, Math.min(20, Math.ceil(hp / (maxHp / 20) - 1e-9)));
    if (!creative && !s.possessing) {
      if (lastHp >= 0 && hp < lastHp - 1e-6 && clock - lastFlashAt > 0.15) flash();
      if (units !== lastHeartUnits) { updateHearts(units); lastHeartUnits = units; }
      const low = hp > 0 && hp <= maxHp * 0.2;
      if (low) {
        shakeT += dt;
        if (shakeT >= 0.14) {
          shakeT = 0; shaking = true;
          for (let j = 0; j < 10; j++) heartUpSet(j, shakeRand() < 0.4);
        }
      } else if (shaking) { shaking = false; for (let j = 0; j < 10; j++) heartUpSet(j, false); }
      if (s.hunger === undefined) { if (!els.food.classList.contains('mc-hide')) els.food.classList.add('mc-hide'); }
      else {
        if (els.food.classList.contains('mc-hide')) els.food.classList.remove('mc-hide');
        const fu = Math.max(0, Math.min(20, Math.ceil(s.hunger - 1e-9)));
        if (fu !== lastFoodUnits) { updateRow(foodEls, foodState, fu, 'f'); lastFoodUnits = fu; }
      }
      const maxAir = s.maxAir > 0 ? s.maxAir : (s.air > 15 ? 300 : 15);
      const air = s.air === undefined ? maxAir : s.air;
      const showAir = wet || air < maxAir - 1e-6;
      if (showAir) {
        if (els.air.classList.contains('mc-hide')) els.air.classList.remove('mc-hide');
        const full = Math.max(0, Math.ceil(air / maxAir * 10 - 1e-9));       // bubbles incl. the popping one
        const whole = Math.floor(air / maxAir * 10 + 1e-9);
        const key = full * 16 + whole;
        if (key !== lastAirUnits) {
          lastAirUnits = key;
          for (let j = 0; j < 10; j++) {
            const p = 9 - j; let v = 0;                  // 0 empty, 1 pop, 2 full
            if (p < whole) v = 2; else if (p < full) v = 1;
            if (airState[j] !== v) { airState[j] = v; airEls[j].className = 'mc-ic9 ' + (v === 2 ? 'aF' : v === 1 ? 'aP' : 'aE'); }
          }
        }
      } else if (!els.air.classList.contains('mc-hide')) els.air.classList.add('mc-hide');
    }
    lastHp = hp;
    if (blinkT > 0) { blinkT -= dt; if (blinkT <= 0) root.classList.remove('mc-blink'); }

    // hotbar
    const sel = s.sel !== undefined ? s.sel : inv.sel;
    if (!s.possessing) {
      if (inv.version !== lastVer) {
        lastVer = inv.version;
        for (let i = 0; i < 9; i++) paintSlot(hbSlots[i], inv.slots[i]);
        if (scr.open) refreshScreen();
      }
      if (sel !== lastSel) { lastSel = sel; els.hsel.style.transform = 'translateX(' + (20 * sel) * gs + 'px)'; }
      const st = inv.slots[sel], tid = st ? st.id : 0;
      if (sel !== lastTipSel || tid !== lastTipId) {
        lastTipSel = sel; lastTipId = tid;
        if (tid) showTip(MC.items.name(tid));
        else { els.tip.className = 'mc-fix'; tipState = 0; }
      }
      if (tipState === 1) { tipTimer += dt; if (tipTimer > 1.6) { tipState = 2; els.tip.className = 'mc-fix fade'; } }
      else if (tipState === 2) { tipTimer += dt; if (tipTimer > 2.1) tipState = 0; }
    }
    if (scr.dirty && scr.open) refreshScreen();

    if (debugOn && debugFn) {
      debugAcc += dt;
      if (debugAcc >= 0.2) { debugAcc = 0; pollDebug(); }
    }
  };

  // ====================================================================================================== debug / toast / misc
  function setLines(el, lines, key) {
    el.textContent = '';
    for (let i = 0; i < lines.length; i++) { const sp = doc.createElement('span'); sp.textContent = lines[i]; el.appendChild(sp); }
  }
  function pollDebug() {
    let v;
    try { v = debugFn(); } catch (e) { v = ['debug callback error: ' + e.message]; }
    let L = [], R = [];
    if (Array.isArray(v)) L = v; else if (v && typeof v === 'object') { L = v.left || []; R = v.right || []; } else if (v != null) L = String(v).split('\n');
    const lt = L.join('\n'), rt = R.join('\n');
    if (lt !== debugLastL) { debugLastL = lt; setLines(els.dbgL, L); }
    if (rt !== debugLastR) { debugLastR = rt; setLines(els.dbgR, R); }
  }
  hud.toggleDebug = function (b) {
    if (!inited) return false;
    debugOn = b === undefined ? !debugOn : !!b;
    els.dbgL.style.display = els.dbgR.style.display = debugOn ? 'block' : 'none';
    if (debugOn && debugFn) { debugLastL = debugLastR = '\u0000'; pollDebug(); }
    return debugOn;
  };
  hud.setDebugInfo = function (fn) { debugFn = typeof fn === 'function' ? fn : null; debugLastL = debugLastR = '\u0000'; if (debugOn && debugFn) pollDebug(); };
  hud.debugVisible = function () { return debugOn; };
  hud.toast = function (text, ms) {
    if (!inited) return;
    ms = ms > 0 ? ms : 2200;
    const t = div(els.toasts, 'mc-toast');
    t.textContent = String(text);
    while (els.toasts.children.length > 4) els.toasts.removeChild(els.toasts.firstChild);
    setTimeout(function () { t.classList.add('gone'); setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 450); }, ms);
  };
  hud.onSlotSelect = function (fn) {
    selectCbs.push(fn);
    return function () { const i = selectCbs.indexOf(fn); if (i >= 0) selectCbs.splice(i, 1); };
  };
  hud.setVisible = function (b) {
    visible = !!b;
    if (!inited) return;
    root.classList.toggle('mc-off', !visible);
    if (!visible && scr.open) hud.closeInventory();
  };
  hud.isVisible = function () { return visible; };
  hud.guiScale = function () { return gs; };
  hud.isOpen = function () {
    if (scr.open) return true;
    try { const a = doc && doc.activeElement; return !!(a && a.id === 'chat-in'); } catch (e) { return false; }
  };
  hud.refresh = function () { if (!inited) return; needScale = true; lastVer = -1; scr.dirty = true; };
  hud.dom = function () { return root; };

  // ====================================================================================================== inventory screen
  const scr = {
    open: false, station: 'hand', view: 'recipes', dirty: false,
    el: null, panel: null, tabs: null, tabItems: null, tabInv: null, lblTop: null, lblInv: null,
    inv: [], grid: null, track: null, thumb: null, cur: null, curS: null, tt: null,
    hover: null, mx: 0, my: 0, recipes: [], palette: null, dragTrack: false
  };

  function creativeNow() { return !!MC.inv.creative; }

  function makeGrid(cols, rows, x, y, kind) {
    const g = { cols: cols, rows: rows, x: x, y: y, kind: kind, cells: [], items: [], offset: 0 };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const S = makeSlot(scr.panel, 'big');
      S.el.style.left = u(x + 18 * c); S.el.style.top = u(y + 18 * r);
      S.el.dataset.k = kind; S.el.dataset.i = String(r * cols + c);
      g.cells.push(S);
    }
    return g;
  }
  function gridMaxOffset(g) { return Math.max(0, Math.ceil(g.items.length / g.cols) - g.rows); }
  function gridRender(g) {
    for (let k = 0; k < g.cells.length; k++) {
      const S = g.cells[k], it = g.items[g.offset * g.cols + k];
      if (g.kind === 'rec') {
        if (!it) { paintSlot(S, null); setCellClass(S, ''); S.el.style.visibility = 'hidden'; continue; }
        S.el.style.visibility = 'visible';
        paintSlot(S, { id: it.recipe.out.id, count: it.recipe.out.count });
        setCellClass(S, it.craftable ? 'rec-ok' : 'rec-no');
      } else {
        if (it === undefined) { paintSlot(S, null); S.el.style.visibility = 'hidden'; continue; }
        S.el.style.visibility = 'visible';
        S.showCount = false;
        paintSlot(S, { id: it, count: 1 });
      }
    }
    updateTrack();
  }
  function setCellClass(S, c) {
    if (S.cls === c) return;
    if (S.cls) S.el.classList.remove(S.cls);
    if (c) S.el.classList.add(c);
    S.cls = c;
  }

  function buildScreen() {
    const s = scr;
    s.el = div(root, '', 'mc-screen');
    s.tabs = div(s.el, '', 'mc-tabs');
    s.tabItems = div(s.tabs, 'mc-tab'); s.tabItems.textContent = 'Items'; s.tabItems.style.left = u(2); s.tabItems.dataset.t = 'items';
    s.tabInv = div(s.tabs, 'mc-tab'); s.tabInv.textContent = 'Inventory'; s.tabInv.style.left = u(48); s.tabInv.style.width = u(58); s.tabInv.dataset.t = 'recipes';
    s.panel = div(s.el, '', 'mc-panel');
    s.lblTop = div(s.panel, 'mc-lbl'); s.lblTop.style.left = u(8); s.lblTop.style.top = u(6);
    s.lblInv = div(s.panel, 'mc-lbl'); s.lblInv.textContent = 'Inventory'; s.lblInv.style.left = u(8); s.lblInv.style.top = u(72);
    // two grids (only one visible): recipes 8x3, palette 9x6
    s.gridRec = makeGrid(8, 3, 8, 16, 'rec');
    s.gridPal = makeGrid(9, 6, 7, 18, 'pal');
    // inventory slots: 27 main + 9 hotbar
    for (let i = 0; i < 36; i++) {
      const S = makeSlot(s.panel, 'big');
      const col = i % 9;
      const row = i < 9 ? 0 : ((i - 9) / 9) | 0;
      S.el.style.left = u(8 + 18 * col);
      S.el.style.top = u(i < 9 ? 142 : 84 + 18 * row);
      S.el.dataset.k = 'inv'; S.el.dataset.i = String(i);
      s.inv.push(S);
    }
    s.track = div(s.panel, '', 'mc-track');
    s.thumb = div(s.track, '', 'mc-thumb');
    s.cur = div(s.el, '', 'mc-cur');
    s.curS = makeSlot(s.cur, '');
    s.tt = div(s.el, '', 'mc-tt');
    s.tt = els.tt = s.tt;

    s.el.addEventListener('mousedown', onScreenDown);
    s.el.addEventListener('mouseup', function () { scr.dragTrack = false; });
    s.el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    s.el.addEventListener('mousemove', onScreenMove);
    s.el.addEventListener('mouseleave', function () { scr.hover = null; hideTip(); });
    s.el.addEventListener('wheel', onScreenWheel, { passive: false });
  }

  function layoutForView() {
    const s = scr, pal = s.view === 'items';
    s.gridRec.cells.forEach(function (S) { S.el.style.display = pal ? 'none' : 'block'; });
    s.gridPal.cells.forEach(function (S) { S.el.style.display = pal ? 'block' : 'none'; });
    // main inventory (indices 9..35) hidden on the palette view
    for (let i = 9; i < 36; i++) s.inv[i].el.style.display = pal ? 'none' : 'block';
    s.lblInv.style.top = u(pal ? 131 : 72);
    s.lblInv.style.display = 'block';
    if (pal) {
      s.lblTop.textContent = 'Creative Items';
      s.track.style.left = u(170); s.track.style.top = u(18); s.track.style.width = u(5); s.track.style.height = u(108);
    } else {
      s.lblTop.textContent = s.station === 'table' ? 'Crafting Table' : s.station === 'furnace' ? 'Furnace' : 'Crafting';
      s.track.style.left = u(154); s.track.style.top = u(16); s.track.style.width = u(8); s.track.style.height = u(54);
    }
    s.tabs.classList.toggle('on', creativeNow());
    s.tabItems.classList.toggle('act', pal);
    s.tabInv.classList.toggle('act', !pal);
  }

  function activeGrid() { return scr.view === 'items' ? scr.gridPal : scr.gridRec; }

  function updateTrack() {
    const g = activeGrid(), max = gridMaxOffset(g);
    if (max <= 0) { scr.track.style.visibility = 'hidden'; return; }
    scr.track.style.visibility = 'visible';
    const th = scr.track.clientHeight || (g.rows * 18 * gs);
    const inner = th - 2 * gs;
    const h = Math.max(10 * gs, inner * g.rows / Math.ceil(g.items.length / g.cols));
    scr.thumb.style.height = h + 'px';
    scr.thumb.style.top = ((inner - h) * g.offset / max) + 'px';
  }

  function refreshScreen() {
    const s = scr, inv = MC.inv;
    s.dirty = false;
    layoutForView();
    if (s.view === 'items') {
      if (!s.palette) s.palette = MC.items.paletteIds();
      s.gridPal.items = s.palette;
      s.gridPal.offset = Math.min(s.gridPal.offset, gridMaxOffset(s.gridPal));
      gridRender(s.gridPal);
    } else {
      s.recipes = MC.craft.list(s.station, inv);
      s.gridRec.items = s.recipes;
      s.gridRec.offset = Math.min(s.gridRec.offset, gridMaxOffset(s.gridRec));
      gridRender(s.gridRec);
      for (let i = 9; i < 36; i++) paintSlot(s.inv[i], inv.slots[i]);
    }
    for (let i = 0; i < 9; i++) paintSlot(s.inv[i], inv.slots[i]);
    // carried stack
    const c = inv.cursor;
    paintSlot(s.curS, c);
    s.cur.style.display = c ? 'block' : 'none';
    positionCursor();
    if (s.hover) showTipFor(s.hover);
  }

  function positionCursor() {
    scr.cur.style.transform = 'translate(' + (scr.mx - 8 * gs) + 'px,' + (scr.my - 8 * gs) + 'px)';
  }

  // ---- tooltip
  function hideTip() { scr.tt.style.display = 'none'; }
  function tipLine(text, cls) { const d = doc.createElement('div'); if (cls) d.className = cls; d.textContent = text; scr.tt.appendChild(d); }
  function ingName(g) { return g.alt ? 'Any Planks' : MC.items.name(g.id); }
  function showTipFor(el) {
    const s = scr, k = el.dataset.k, i = +el.dataset.i;
    s.tt.textContent = '';
    if (k === 'rec') {
      const e = s.recipes[s.gridRec.offset * s.gridRec.cols + i];
      if (!e) { hideTip(); return; }
      const r = e.recipe;
      tipLine(MC.items.name(r.out.id) + (r.out.count > 1 ? ' x' + r.out.count : ''));
      for (let q = 0; q < r.ingredients.length; q++) {
        const g = r.ingredients[q], have = MC.craft.ingredientCount(MC.inv, g);
        tipLine(g.count + 'x ' + ingName(g) + '  (' + have + ')', have >= g.count ? 'ok' : 'no');
      }
      tipLine(e.craftable ? 'Click to craft (shift: all)' : 'Missing ingredients', 'g');
    } else if (k === 'pal') {
      const id = s.gridPal.items[s.gridPal.offset * s.gridPal.cols + i];
      if (id === undefined) { hideTip(); return; }
      tipLine(MC.items.name(id));
      tipLine('Click: stack, right click: one', 'g');
    } else {
      const st = MC.inv.slots[i];
      if (!st || MC.inv.cursor) { hideTip(); return; }
      tipLine(MC.items.name(st.id));
      const d = MC.items.get(st.id);
      if (d && d.tool) tipLine('Durability: ' + (d.tool.durability - (st.dur || 0)) + ' / ' + d.tool.durability, 'g');
      if (d && d.food) tipLine('Food: +' + d.food.hunger, 'g');
    }
    s.tt.style.display = 'block';
    moveTip();
  }
  function moveTip() {
    const t = scr.tt;
    if (t.style.display !== 'block') return;
    let x = scr.mx + 12 * gs, y = scr.my - 14 * gs;
    const w = t.offsetWidth, h = t.offsetHeight;
    const vw = win.innerWidth, vh = win.innerHeight;
    if (x + w > vw - 4) x = scr.mx - w - 8 * gs;
    if (y + h > vh - 4) y = vh - h - 4;
    if (y < 4) y = 4;
    t.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
  }

  // ---- events
  function slotOf(target) { return target && target.closest ? target.closest('.mc-slot.big') : null; }

  function onScreenMove(e) {
    scr.mx = e.clientX; scr.my = e.clientY;
    if (MC.inv.cursor) positionCursor();
    if (scr.dragTrack) { trackDrag(e); return; }
    const el = slotOf(e.target);
    if (el !== scr.hover) { scr.hover = el; if (el) showTipFor(el); else hideTip(); }
    else if (el) moveTip();
  }

  function trackDrag(e) {
    const g = activeGrid(), max = gridMaxOffset(g);
    if (max <= 0) return;
    const r = scr.track.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    const off = Math.round(f * max);
    if (off !== g.offset) { g.offset = off; gridRender(g); if (scr.hover) showTipFor(scr.hover); }
  }

  function onScreenWheel(e) {
    e.preventDefault();
    const g = activeGrid(), max = gridMaxOffset(g);
    if (max <= 0) return;
    const off = Math.max(0, Math.min(max, g.offset + (e.deltaY > 0 ? 1 : -1)));
    if (off !== g.offset) { g.offset = off; gridRender(g); if (scr.hover) showTipFor(scr.hover); }
  }

  function dropStack(st, whole) {
    if (!st) return false;
    const h = env && env.hooks && env.hooks.dropFromInventory;
    if (!h) return false;
    try { h({ id: st.id, count: st.count, dur: st.dur || 0 }, !!whole); } catch (e) { if (MC.reportError) MC.reportError('hud:dropFromInventory', e); }
    return true;
  }

  function onScreenDown(e) {
    handleDown(e);
    if (scr.open) refreshScreen();
  }

  function handleDown(e) {
    scr.mx = e.clientX; scr.my = e.clientY;
    e.preventDefault();
    const inv = MC.inv, right = e.button === 2;
    if (e.button !== 0 && !right) return;
    const t = e.target;
    if (t.dataset && t.dataset.t) { scr.view = t.dataset.t; scr.dirty = true; refreshScreen(); return; }
    if (t.id === 'mc-track' || t.id === 'mc-thumb') { scr.dragTrack = true; trackDrag(e); return; }
    const el = slotOf(t);
    if (!el) {
      // outside the panel: throw / delete the carried stack
      if (!t.closest || !t.closest('#mc-panel')) {
        if (inv.cursor) {
          const st = inv.cursor;
          if (inv.creative) { inv.cursor = null; inv.touch(); }          // creative: throwing away = deleting
          else if (right && st.count > 1) { if (dropStack({ id: st.id, count: 1, dur: st.dur }, false)) { st.count--; inv.touch(); } }
          else if (dropStack(st, true)) { inv.cursor = null; inv.touch(); }
        }
      }
      return;
    }
    const k = el.dataset.k, i = +el.dataset.i;
    if (k === 'inv') {
      if (e.shiftKey) inv.quickMove(i); else inv.clickSlot(i, right);
    } else if (k === 'rec') {
      const en = scr.recipes[scr.gridRec.offset * scr.gridRec.cols + i];
      if (!en) return;
      let n = 0;
      const max = e.shiftKey ? 64 : 1;
      while (n < max && MC.craft.make(en.recipe, inv)) n++;
      if (n === 0 && !en.craftable) hud.toast('Missing ingredients', 1200);
      else if (n === 0) hud.toast('Inventory full', 1500);
    } else if (k === 'pal') {
      const id = scr.gridPal.items[scr.gridPal.offset * scr.gridPal.cols + i];
      if (id === undefined) return;
      const n = (right && !e.shiftKey) ? 1 : MC.items.stackSize(id);
      const left = inv.add(id, n);
      if (left > 0) hud.toast('Inventory full', 1500);
    }
  }

  function onKey(e) {
    if (!scr.open) return;
    const code = e.code, key = e.key;
    if (code === 'Escape' || code === 'KeyE' || key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) hud.closeInventory();
      return;
    }
    if (/^F\d+$/.test(key) || e.ctrlKey || e.metaKey) return;      // browser / debug keys pass through
    e.stopImmediatePropagation();
    if (e.repeat) { e.preventDefault(); return; }
    const hv = scr.hover;
    if (code === 'KeyQ') {
      e.preventDefault();
      if (hv && hv.dataset.k === 'inv') {
        const inv = MC.inv, i = +hv.dataset.i, st = inv.slots[i];
        if (st && env && env.hooks && env.hooks.dropFromInventory) {
          const whole = e.ctrlKey;
          const n = whole ? st.count : 1;
          const out = { id: st.id, count: n, dur: st.dur || 0 };
          st.count -= n; if (st.count <= 0) inv.slots[i] = null;
          inv.touch();
          dropStack(out, whole);
        }
      }
      return;
    }
    const m = /^Digit([1-9])$/.exec(code);
    if (m && hv && hv.dataset.k === 'inv') { e.preventDefault(); MC.inv.swap(+hv.dataset.i, +m[1] - 1); }
    refreshScreen();
  }

  // ---- open / close
  hud.openInventory = function (station) {
    if (!inited || !visible) return false;
    const s = scr;
    station = (station === 'table' || station === 'furnace') ? station : 'hand';
    const was = s.open;
    if (s.station !== station || !was) { s.gridRec.offset = 0; }
    s.station = station;
    s.view = (creativeNow() && station === 'hand') ? 'items' : 'recipes';
    if (!was) s.palette = null;
    s.open = true;
    s.el.classList.add('open');
    if (needScale) applyScale();
    s.dirty = true;
    s.hover = null; hideTip();
    refreshScreen();
    if (!was) callUi(true);
    return true;
  };
  hud.closeInventory = function () {
    const s = scr;
    if (!inited || !s.open) return false;
    const inv = MC.inv;
    if (inv.cursor) {
      const rest = inv.returnCursor();
      if (rest) { if (!inv.creative) dropStack(rest, true); }
    }
    s.open = false;
    s.el.classList.remove('open');
    s.hover = null; hideTip(); s.dragTrack = false;
    callUi(false);
    return true;
  };
  hud.toggleInventory = function (station) { return scr.open ? hud.closeInventory() : hud.openInventory(station); };
  hud.currentStation = function () { return scr.open ? scr.station : null; };
  function callUi(open) {
    const h = env && env.hooks;
    if (!h) return;
    try {
      if (open) { if (h.onUiOpen) h.onUiOpen(true); }
      else if (h.onUiClose) h.onUiClose(false);
      else if (h.onUiOpen) h.onUiOpen(false);
    } catch (e) { if (MC.reportError) MC.reportError('hud:uiHook', e); }
  }
})();
