// Shared Node loader for the MC engine fragments.
//
// Mirrors gow/build.mjs: every gow/src/*.js (sorted by filename) is trimmed of trailing whitespace, wrapped in the same
// "MC MODULE" banners and concatenated, then evaluated as ONE classic script in a fresh node:vm context, with
// 'use strict' prepended (the game's page script is strict, so fragments are tested under strict mode).
// The fragment's top-level `const MC` is a global lexical binding of the context; it is read back with runInContext("MC").
//
// Realm note: typed arrays / Maps / Arrays created inside the context belong to the context's realm, so
// `instanceof Uint8Array` against the HOST's Uint8Array is false. Use ArrayBuffer.isView(x), x.constructor.name, or
// pass the context-realm constructors (vm.runInContext('Uint8Array', ctx)) when needed. loadMCContext() returns ctx.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SRC_DIR = path.join(here, '..', 'src');

/** Sorted list of the engine source filenames (basenames) in gow/src, e.g. ['00-mc-core.js', ...]. */
export function srcFiles() {
  if (!fs.existsSync(SRC_DIR)) return [];
  return fs.readdirSync(SRC_DIR).filter((f) => f.endsWith('.js')).sort();
}

/** The exact concatenated script text for the given files (null/undefined = all). Same banners as gow/build.mjs. */
export function bundleSource(files) {
  const list = files == null ? srcFiles() : files.map((f) => path.basename(String(f)));
  const parts = list.map((f) => {
    const p = path.join(SRC_DIR, f);
    if (!fs.existsSync(p)) throw new Error(`loadMC: no such source file gow/src/${f}`);
    const code = fs.readFileSync(p, 'utf8').replace(/\s+$/, '');
    if (/<\/script/i.test(code)) throw new Error(`${f}: contains "</script"`);
    return `// ═══ MC MODULE ${f} ═══\n${code}\n// ═══ END ${f} ═══\n`;
  });
  return '"use strict";\n' + parts.join('\n');
}

/**
 * Like loadMC but returns { MC, ctx } so tests can poke the context (globals, other realm constructors).
 * @param {string[]|null} files  src filenames (basenames or paths); null = all gow/src/*.js in sorted order
 * @param {object} [globals]     extra globals for the vm context (e.g. { document: fakeDoc, console: stub })
 */
export function loadMCContext(files, globals) {
  const sandbox = Object.assign({ console }, globals || {});
  const ctx = vm.createContext(sandbox);
  const code = bundleSource(files);
  vm.runInContext(code, ctx, { filename: 'gow-src-bundle.js' });
  let MC;
  try {
    MC = vm.runInContext('MC', ctx);
  } catch (e) {
    throw new Error('loadMC: the loaded fragments did not define the global MC (is 00-mc-core.js included?): ' + e.message);
  }
  return { MC, ctx };
}

/** Evaluate the fragments in a fresh vm context and return that context's MC object. */
export function loadMC(files, globals) {
  return loadMCContext(files, globals).MC;
}
