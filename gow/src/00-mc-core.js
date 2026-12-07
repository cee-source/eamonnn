const MC = { VERSION: 1, on: false };
/* 00-mc-core.js  (owner: CORE)  The only file that creates a top-level name. Everything else hangs off MC.
 *
 * Provides: MC.CFG, coordinate helpers (wy/by/cx/lx/idx/chunkKey), clamp/lerp/smoothstep, deterministic hashing + RNG,
 * MC.bus (event emitter), MC.safe / MC.wrap / MC.reportError (+ MC.errors, optional on-screen overlay div#mc-errors).
 *
 * Decisions where the contract is silent:
 *  - MC.safe(tag, fn, fallback) CALLS fn() immediately and returns its result, or `fallback` (returned as-is, even if it is
 *    a function) after reporting the error. MC.wrap(tag, fn, fallback) returns a guarded function instead (this/args kept).
 *  - MC.chunkKey(cx,cz) returns the string "cx,cz" (same key the World uses for its Map). MC.parseKey(k) -> [cx,cz].
 *  - wy/by/idx read Y_OFF/HEIGHT constants captured at load; MC.CFG is documented as read-only for those fields.
 *  - Hash functions truncate inputs with |0 (so pass integers; fractional values hash as their truncation).
 *  - reportError never throws and never touches the DOM at load time; the overlay is created lazily on the first error
 *    that happens when document.body exists, and shows the 6 most recently seen unique errors.
 *  - MC.clearErrors() resets MC.errors/overlay (used by tests and by a future "dismiss" key).
 */
(function () {
  'use strict';

  MC.CFG = {
    CHUNK: 16, HEIGHT: 128, YMIN: -32, YMAX: 95, SEA: 0, Y_OFF: -0.6,
    TILE_PX: 16, ATLAS_TILES: 16, REACH: 5, RENDER_RADIUS: 6, GEN_MARGIN: 1,
    phys: {}, // MC.Body overrides (PHYSICS task)
    gen: {}   // worldgen overrides (WORLDGEN task)
  };
  MC.VOLUME = 16 * 16 * 128; // blocks per chunk array

  const HEIGHT = 128, Y_OFF = -0.6;

  // ---- coordinates -----------------------------------------------------------------------------------------------
  /** block layer -> world y of the block's BOTTOM face */
  MC.wy = function (by) { return by + Y_OFF; };
  /** world y -> block layer containing it */
  MC.by = function (wy) { return Math.floor(wy - Y_OFF); };
  /** block x/z -> chunk coordinate (floor division, correct for negatives) */
  MC.cx = function (bx) { return bx >> 4; };
  /** block x/z -> local 0..15 */
  MC.lx = function (bx) { return bx & 15; };
  /** index into a chunk Uint8Array; ly is already offset by -YMIN (ly = by - YMIN) */
  MC.idx = function (lx, ly, lz) { return (((lx << 4) + lz) * HEIGHT) + ly; };
  MC.chunkKey = function (cx, cz) { return cx + ',' + cz; };
  MC.parseKey = function (k) { const i = k.indexOf(','); return [parseInt(k.slice(0, i), 10), parseInt(k.slice(i + 1), 10)]; };

  // ---- math ------------------------------------------------------------------------------------------------------
  MC.clamp = function (v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); };
  MC.lerp = function (a, b, t) { return a + (b - a) * t; };
  MC.smoothstep = function (e0, e1, x) {
    let t = (x - e0) / (e1 - e0);
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    return t * t * (3 - 2 * t);
  };

  // ---- deterministic hashing / RNG (never Math.random in engine code) ----------------------------------------------
  function fmix(h) { // murmur3 finaliser -> uint32
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16; return h >>> 0;
  }
  /** uint32 hash of integer (x,z) and seed */
  MC.hash2 = function (x, z, seed) {
    let h = fmix(((seed | 0) + 0x9e3779b9) ^ Math.imul(x | 0, 0x27d4eb2d));
    h = fmix(h ^ Math.imul(z | 0, 0x165667b1));
    return h;
  };
  /** uint32 hash of integer (x,y,z) and seed */
  MC.hash3 = function (x, y, z, seed) {
    let h = fmix(((seed | 0) + 0x9e3779b9) ^ Math.imul(x | 0, 0x27d4eb2d));
    h = fmix(h ^ Math.imul(y | 0, 0x85ebca77));
    h = fmix(h ^ Math.imul(z | 0, 0x165667b1));
    return h;
  };
  /** hash2 mapped to [0,1) */
  MC.hashFloat = function (x, z, seed) { return MC.hash2(x, z, seed) / 4294967296; };
  /** mulberry32: returns () => float in [0,1) */
  MC.rng = function (seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // ---- error reporting -------------------------------------------------------------------------------------------
  MC.errors = []; // newest last; {tag, message, count, stack, seq}; max 50 unique entries
  const MAX_ERRORS = 50, OVERLAY_LINES = 6;
  const errMap = Object.create(null);
  let seq = 0, overlay = null;

  function renderOverlay() {
    try {
      if (typeof document === 'undefined' || !document || !document.body) return;
      if (!overlay || overlay.parentNode !== document.body) {
        overlay = document.getElementById ? document.getElementById('mc-errors') : null;
        if (!overlay) {
          overlay = document.createElement('div');
          overlay.id = 'mc-errors';
          overlay.style.cssText = 'position:fixed;left:8px;bottom:8px;max-width:90vw;pointer-events:none;z-index:9999;' +
            'font:11px monospace;white-space:pre;overflow:hidden;color:#ff5a5a;background:rgba(0,0,0,0.65);padding:3px 6px;';
          document.body.appendChild(overlay);
        }
      }
      const recent = MC.errors.slice().sort(function (a, b) { return b.seq - a.seq; }).slice(0, OVERLAY_LINES).reverse();
      const lines = [];
      for (let i = 0; i < recent.length; i++) {
        const e = recent[i];
        let m = e.message.length > 160 ? e.message.slice(0, 157) + '...' : e.message;
        lines.push('MC error [' + e.tag + '] ' + m.replace(/\s+/g, ' ') + (e.count > 1 ? ' x' + e.count : ''));
      }
      overlay.textContent = lines.join('\n');
      overlay.style.display = lines.length ? 'block' : 'none';
    } catch (e) { /* the overlay must never throw */ }
  }

  /** Record an error once per unique tag+message (count the repeats). Never throws. */
  MC.reportError = function (tag, err) {
    try {
      let message;
      try { message = (err && err.message !== undefined) ? String(err.message) : String(err); } catch (e) { message = '(unprintable error)'; }
      tag = String(tag);
      const key = tag + '\u0000' + message;
      let ent = errMap[key];
      if (ent) {
        ent.count++; ent.seq = ++seq;
      } else {
        ent = { tag: tag, message: message, count: 1, stack: (err && err.stack) ? String(err.stack) : '', seq: ++seq };
        errMap[key] = ent;
        MC.errors.push(ent);
        if (MC.errors.length > MAX_ERRORS) {
          const old = MC.errors.shift();
          delete errMap[old.tag + '\u0000' + old.message];
        }
        try { if (typeof console !== 'undefined' && console && console.error) console.error('MC error [' + tag + '] ' + message, err); } catch (e) { /* ignore */ }
      }
      renderOverlay();
    } catch (e) { /* ignore */ }
  };
  /** Run fn(); on a throw report it and return `fallback` (as-is). */
  MC.safe = function (tag, fn, fallback) {
    try { return fn(); } catch (e) { MC.reportError(tag, e); return fallback; }
  };
  /** Guarded version of fn: a function that never throws and returns `fallback` on error. */
  MC.wrap = function (tag, fn, fallback) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { MC.reportError(tag, e); return fallback; }
    };
  };
  MC.clearErrors = function () {
    MC.errors.length = 0;
    for (const k in errMap) delete errMap[k];
    seq = 0;
    try { if (overlay) { overlay.textContent = ''; overlay.style.display = 'none'; } } catch (e) { /* ignore */ }
  };

  // ---- event bus -------------------------------------------------------------------------------------------------
  const listeners = Object.create(null);
  MC.bus = {
    /** subscribe; returns an unsubscribe function */
    on: function (name, fn) {
      listeners[name] = (listeners[name] || []).concat([fn]); // copy-on-write: safe during emit
      return function () { MC.bus.off(name, fn); };
    },
    off: function (name, fn) {
      const l = listeners[name];
      if (!l) return;
      const i = l.indexOf(fn);
      if (i >= 0) { const c = l.slice(); c.splice(i, 1); listeners[name] = c; } // copy-on-write: safe during emit
    },
    /** call every listener with (...args); a throwing listener is reported and does not stop the others */
    emit: function (name /*, ...args */) {
      const l = listeners[name];
      if (!l || !l.length) return;
      const args = Array.prototype.slice.call(arguments, 1);
      for (let i = 0; i < l.length; i++) {
        try { l[i].apply(null, args); } catch (e) { MC.reportError('bus:' + name, e); }
      }
    }
  };
})();
