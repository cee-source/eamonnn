#!/usr/bin/env node
// Assembles the single-file game: gow/index.template.html + gow/src/*.js  ->  ../index.html
// usage: node gow/build.mjs [--out <file>] [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };

const MARK = '/*@MC-MODULES@*/';
const tpl = fs.readFileSync(path.join(here, 'index.template.html'), 'utf8');
if (tpl.split(MARK).length !== 2) throw new Error(`template must contain exactly one ${MARK}`);

const srcDir = path.join(here, 'src');
const files = fs.existsSync(srcDir) ? fs.readdirSync(srcDir).filter((f) => f.endsWith('.js')).sort() : [];
const parts = files.map((f) => {
  const code = fs.readFileSync(path.join(srcDir, f), 'utf8').replace(/\s+$/, '');
  if (/<\/script/i.test(code)) throw new Error(`${f}: contains "</script" which would terminate the page script`);
  return `// ═══ MC MODULE ${f} ═══\n${code}\n// ═══ END ${f} ═══\n`;
});

const out = tpl.replace(MARK, () => parts.join('\n'));
const dest = path.resolve(opt('--out') || path.join(here, '..', 'index.html'));
fs.writeFileSync(dest, out);
const lines = out.split('\n').length;
console.log(`built ${dest}: ${lines} lines, ${(out.length / 1024).toFixed(0)} KB, ${files.length} module(s): ${files.join(', ') || '(none)'}`);

if (flag('--check')) {
  const lint = path.join(here, 'harness', 'lint.mjs');
  if (!fs.existsSync(lint)) { console.log('lint.mjs not present yet, skipping --check'); process.exit(0); }
  const r = spawnSync('node', [lint, dest], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
