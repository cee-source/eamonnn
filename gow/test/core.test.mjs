import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadMC, loadMCContext, srcFiles, bundleSource, SRC_DIR } from './load.mjs';

const core = ['00-mc-core.js'];
const quiet = () => ({ console: { error() {}, log() {}, warn() {} } });
const fresh = (globals) => loadMC(core, Object.assign(quiet(), globals));

test('MC global shape and CFG', () => {
  const MC = fresh();
  assert.equal(MC.VERSION, 1);
  assert.equal(MC.on, false);
  assert.deepEqual({ ...MC.CFG, phys: undefined, gen: undefined }, {
    CHUNK: 16, HEIGHT: 128, YMIN: -32, YMAX: 95, SEA: 0, Y_OFF: -0.6, TILE_PX: 16, ATLAS_TILES: 16, REACH: 5, RENDER_RADIUS: 6, GEN_MARGIN: 1,
    phys: undefined, gen: undefined
  });
  assert.equal(typeof MC.CFG.phys, 'object');
  assert.equal(typeof MC.CFG.gen, 'object');
});

test('wy/by round trips incl. negative and fractional', () => {
  const MC = fresh();
  for (let b = -64; b <= 140; b++) {
    assert.equal(MC.by(MC.wy(b)), b, 'by(wy(' + b + '))');
    assert.equal(MC.by(MC.wy(b) + 0.5), b);
    assert.equal(MC.by(MC.wy(b) + 0.999), b);
    assert.equal(MC.by(MC.wy(b) - 0.001), b - 1);
  }
  assert.equal(MC.wy(0), -0.6);
  assert.ok(Math.abs(MC.wy(1) - 0.4) < 1e-12, 'top face of layer 0 is legacy ground height 0.4');
  assert.equal(MC.by(0.4), 1);
  assert.equal(MC.by(-0.1), 0);
  assert.equal(MC.by(-0.7), -1);
  assert.equal(MC.by(-1.6), -1);
  assert.equal(MC.by(-1.7), -2);
});

test('cx/lx for negatives', () => {
  const MC = fresh();
  assert.equal(MC.cx(0), 0); assert.equal(MC.cx(15), 0); assert.equal(MC.cx(16), 1);
  assert.equal(MC.cx(-1), -1); assert.equal(MC.cx(-16), -1); assert.equal(MC.cx(-17), -2);
  assert.equal(MC.lx(-1), 15); assert.equal(MC.lx(-16), 0); assert.equal(MC.lx(-17), 15); assert.equal(MC.lx(17), 1);
  for (let b = -100; b < 100; b++) assert.equal(MC.cx(b) * 16 + MC.lx(b), b);
  assert.equal(MC.chunkKey(-3, 7), '-3,7');
  assert.deepEqual(Array.from(MC.parseKey('-3,7')), [-3, 7]);
});

test('idx layout and bounds', () => {
  const MC = fresh();
  assert.equal(MC.idx(0, 0, 0), 0);
  assert.equal(MC.idx(0, 1, 0), 1, 'y is fastest');
  assert.equal(MC.idx(0, 0, 1), 128);
  assert.equal(MC.idx(1, 0, 0), 16 * 128);
  assert.equal(MC.idx(15, 127, 15), 16 * 16 * 128 - 1);
  const seen = new Uint8Array(16 * 16 * 128);
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) for (let y = 0; y < 128; y++) { const i = MC.idx(x, y, z); assert.equal(seen[i], 0); seen[i] = 1; }
  assert.equal(MC.VOLUME, seen.length);
});

test('clamp/lerp/smoothstep', () => {
  const MC = fresh();
  assert.equal(MC.clamp(5, 0, 3), 3); assert.equal(MC.clamp(-1, 0, 3), 0); assert.equal(MC.clamp(2, 0, 3), 2);
  assert.equal(MC.lerp(2, 4, 0.5), 3);
  assert.equal(MC.smoothstep(0, 1, -1), 0); assert.equal(MC.smoothstep(0, 1, 2), 1); assert.equal(MC.smoothstep(0, 1, 0.5), 0.5);
  assert.equal(MC.smoothstep(2, 4, 3), 0.5);
});

test('hash determinism and range', () => {
  const MC = fresh();
  assert.equal(MC.hash2(3, -4, 99), MC.hash2(3, -4, 99));
  assert.equal(MC.hash3(3, 5, -4, 99), MC.hash3(3, 5, -4, 99));
  assert.notEqual(MC.hash2(3, -4, 99), MC.hash2(3, -4, 100));
  assert.notEqual(MC.hash2(3, 4, 1), MC.hash2(4, 3, 1));
  assert.notEqual(MC.hash3(1, 2, 3, 1), MC.hash3(3, 2, 1, 1));
  for (const v of [MC.hash2(-1, -1, -1), MC.hash3(1e9, -1e9, 7, 0)]) { assert.ok(Number.isInteger(v) && v >= 0 && v <= 0xffffffff); }
  const f = MC.hashFloat(12, 34, 5);
  assert.ok(f >= 0 && f < 1);
});

test('hash distribution sanity', () => {
  const MC = fresh();
  const bins = new Array(16).fill(0); let sum = 0; const N = 64 * 64;
  const dupes = new Set();
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) {
    const f = MC.hashFloat(x, z, 1234); bins[(f * 16) | 0]++; sum += f; dupes.add(MC.hash2(x, z, 1234));
  }
  assert.ok(Math.abs(sum / N - 0.5) < 0.02, 'mean ' + sum / N);
  for (const b of bins) assert.ok(Math.abs(b - N / 16) < 0.2 * N / 16, 'bin ' + b);
  assert.ok(dupes.size > N - 4, 'few collisions');
  // low-bit parity of adjacent cells must not be a checkerboard
  let par = 0; for (let x = 0; x < 64; x++) for (let z = 0; z < 64; z++) par += MC.hash2(x, z, 7) & 1;
  assert.ok(Math.abs(par / N - 0.5) < 0.04);
});

test('rng determinism and range', () => {
  const MC = fresh();
  const a = MC.rng(42), b = MC.rng(42), c = MC.rng(43);
  const sa = [], sb = [], sc = [];
  for (let i = 0; i < 100; i++) { sa.push(a()); sb.push(b()); sc.push(c()); }
  assert.deepEqual(sa, sb); assert.notDeepEqual(sa, sc);
  let sum = 0; for (const v of sa) { assert.ok(v >= 0 && v < 1); sum += v; }
  assert.ok(Math.abs(sum / 100 - 0.5) < 0.12);
  const r = MC.rng(-5); assert.ok(r() < 1);
  assert.equal(MC.rng(1)(), MC.rng(1)());
});

test('bus: on/off/emit and error isolation', () => {
  const MC = fresh();
  const got = [];
  const off1 = MC.bus.on('x', (a, b) => got.push(['a', a, b]));
  MC.bus.on('x', () => { throw new Error('boom'); });
  MC.bus.on('x', (a) => got.push(['c', a]));
  MC.bus.emit('x', 1, 2);
  assert.deepEqual(got, [['a', 1, 2], ['c', 1]]);
  assert.equal(MC.errors.length, 1);
  assert.equal(MC.errors[0].tag, 'bus:x');
  off1(); got.length = 0;
  MC.bus.emit('x', 9);
  assert.deepEqual(got, [['c', 9]]);
  MC.bus.emit('nobody', 1); // no listeners: fine
  const f = () => got.push('f'); MC.bus.on('y', f); MC.bus.off('y', f); MC.bus.off('y', f); MC.bus.off('zz', f);
  got.length = 0; MC.bus.emit('y'); assert.deepEqual(got, []);
  // listener added during emit is not called in the same emit
  MC.bus.on('z', () => MC.bus.on('z', () => got.push('late')));
  MC.bus.emit('z'); assert.deepEqual(got, []);
});

test('safe() returns value/fallback and de-duplicates errors', () => {
  const calls = [];
  const MC = fresh({ console: { error: (...a) => calls.push(a), log() {}, warn() {} } });
  assert.equal(MC.safe('t', () => 5, 0), 5);
  assert.equal(MC.errors.length, 0);
  for (let i = 0; i < 3; i++) assert.equal(MC.safe('t', () => { throw new Error('same'); }, 'fb'), 'fb');
  assert.equal(MC.errors.length, 1);
  assert.equal(MC.errors[0].count, 3);
  assert.equal(calls.length, 1, 'console.error once per unique message');
  MC.safe('t', () => { throw new Error('other'); });
  MC.safe('t2', () => { throw new Error('same'); });
  assert.equal(MC.errors.length, 3);
  assert.equal(calls.length, 3);
  const w = MC.wrap('w', function (a) { if (a) throw new TypeError('bad'); return this.k; }, -1);
  assert.equal(w.call({ k: 7 }, 0), 7); assert.equal(w(1), -1);
  MC.safe('s', () => { throw 'a string'; }); assert.equal(MC.errors.at(-1).message, 'a string');
  MC.safe('s', () => { throw null; }); MC.safe('s', () => { throw undefined; });
});

test('errors capped at 50 and reportError never throws', () => {
  const MC = fresh();
  for (let i = 0; i < 80; i++) MC.reportError('cap', new Error('m' + i));
  assert.equal(MC.errors.length, 50);
  assert.equal(MC.errors[0].message, 'm30');
  assert.equal(MC.errors.at(-1).message, 'm79');
  MC.reportError('cap', new Error('m0')); // evicted earlier => counted as new again
  assert.equal(MC.errors.length, 50);
  const evil = { get message() { throw new Error('nope'); }, toString() { throw new Error('nope'); } };
  assert.doesNotThrow(() => MC.reportError('evil', evil));
  assert.doesNotThrow(() => MC.reportError(undefined, undefined));
  MC.clearErrors(); assert.equal(MC.errors.length, 0);
});

function fakeDocument() {
  const mk = () => ({ style: {}, textContent: '', parentNode: null, id: '' });
  const doc = { body: { children: [], appendChild(el) { el.parentNode = this; this.children.push(el); } }, created: 0,
    createElement() { doc.created++; return mk(); }, getElementById(id) { return doc.body.children.find((e) => e.id === id) || null; } };
  return doc;
}

test('overlay: nothing at load, lazily created, max 6 lines, pointer-events none', () => {
  const doc = fakeDocument();
  const MC = fresh({ document: doc });
  assert.equal(doc.created, 0, 'no DOM at load time');
  MC.reportError('a', new Error('first'));
  assert.equal(doc.created, 1);
  const el = doc.body.children[0];
  assert.equal(el.id, 'mc-errors');
  assert.match(el.style.cssText, /position:fixed/); assert.match(el.style.cssText, /left:8px/); assert.match(el.style.cssText, /bottom:8px/);
  assert.match(el.style.cssText, /pointer-events:none/); assert.match(el.style.cssText, /z-index:9999/); assert.match(el.style.cssText, /monospace/);
  assert.equal(el.textContent, 'MC error [a] first');
  MC.reportError('a', new Error('first')); MC.reportError('a', new Error('first'));
  assert.equal(el.textContent, 'MC error [a] first x3');
  for (let i = 0; i < 10; i++) MC.reportError('b', new Error('e' + i));
  assert.equal(el.textContent.split('\n').length, 6);
  assert.match(el.textContent, /e9/); assert.doesNotMatch(el.textContent, /first/);
  assert.equal(doc.created, 1, 'overlay reused');
});

test('overlay: survives a hostile document and a missing body', () => {
  const MC = fresh({ document: { body: null } });
  assert.doesNotThrow(() => MC.reportError('x', new Error('y')));
  const MC2 = fresh({ document: { body: {}, createElement() { throw new Error('dom dead'); } } });
  assert.doesNotThrow(() => MC2.reportError('x', new Error('y')));
  assert.equal(MC2.errors.length, 1);
});

test('loader: sandbox isolation, bundle matches build banners, errors', () => {
  const a = loadMC(core, quiet()), b = loadMC(core, quiet());
  assert.notEqual(a, b);
  a.marker = 1; assert.equal(b.marker, undefined);
  a.reportError('iso', new Error('only a'));
  assert.equal(b.errors.length, 0);
  const { MC, ctx } = loadMCContext(core, quiet());
  assert.equal(typeof globalThis.MC, 'undefined', 'host global untouched');
  assert.equal(typeof ctx.MC, 'undefined', 'const MC is a lexical, not a property of the global object');
  assert.equal(MC.VERSION, 1);
  const files = srcFiles();
  assert.ok(files.includes('00-mc-core.js'));
  assert.deepEqual(files, [...files].sort());
  const src = bundleSource(core);
  assert.ok(src.startsWith('"use strict";\n// ═══ MC MODULE 00-mc-core.js ═══\nconst MC = '));
  assert.ok(src.trimEnd().endsWith('// ═══ END 00-mc-core.js ═══'));
  assert.throws(() => loadMC(['99-nope.js']), /no such source file/);
  assert.throws(() => loadMC([]), /did not define the global MC/);
  const ext = loadMC(core, Object.assign(quiet(), { document: { body: null } }));
  assert.equal(ext.VERSION, 1);
  assert.doesNotThrow(() => loadMC(['00-mc-core.js', '01-mc-blocks.js'], quiet()));
});

test('no Math.random in any engine source', () => {
  for (const f of srcFiles()) {
    const code = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
    const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    assert.doesNotMatch(noComments, /Math\s*\.\s*random|Math\s*\[\s*['"]random/, f + ' uses Math.random');
  }
});

test('core fragment does not touch the DOM at load (loads with no document/window at all)', () => {
  const { ctx } = loadMCContext(core, quiet());
  for (const n of ['document', 'window', 'performance', 'THREE']) assert.equal(typeof ctx[n], 'undefined');
});
