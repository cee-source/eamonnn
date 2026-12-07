#!/usr/bin/env node
// Static checks for the single-file game: syntax + ESLint (no-undef, TDZ-ish use-before-define, redeclare, const assignment...).
// usage: node gow/harness/lint.mjs [html] [--json]   exit 1 on errors
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { ESLint } = createRequire('/opt/node22/lib/node_modules/noop.js')('eslint');

const args = process.argv.slice(2);
const html = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(here, '..', '..', 'index.html'));
const asJson = args.includes('--json');
const text = fs.readFileSync(html, 'utf8');

const scripts = [];
const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
for (let m; (m = re.exec(text));) {
  const start = m.index + m[0].indexOf('>') + 1;
  const lineOffset = text.slice(0, start).split('\n').length - 1;
  scripts.push({ code: m[1], lineOffset });
}

const BROWSER = ['window', 'document', 'navigator', 'console', 'location', 'localStorage', 'sessionStorage', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'innerWidth', 'innerHeight', 'devicePixelRatio', 'AudioContext', 'webkitAudioContext', 'fetch', 'Image', 'Blob', 'URL',
  'alert', 'prompt', 'confirm', 'XMLHttpRequest', 'speechSynthesis', 'SpeechRecognition', 'webkitSpeechRecognition', 'SpeechSynthesisUtterance', 'MediaRecorder', 'FileReader',
  'ImageData', 'OffscreenCanvas', 'TextDecoder', 'TextEncoder', 'getComputedStyle', 'addEventListener', 'removeEventListener', 'history', 'screen', 'Event', 'KeyboardEvent', 'MouseEvent',
  'HTMLElement', 'Element', 'Node', 'DOMParser', 'matchMedia', 'queueMicrotask', 'structuredClone', 'atob', 'btoa', 'crypto', 'screenX', 'screenY', 'scrollX', 'scrollY', 'pageXOffset', 'pageYOffset',
  'Audio', 'AudioBuffer', 'Path2D', 'CustomEvent', 'IntersectionObserver', 'ResizeObserver', 'MutationObserver', 'AbortController', 'Worker', 'indexedDB', 'WebSocket', 'caches', 'Notification'];
const EXTRA = (process.env.LINT_GLOBALS || 'THREE').split(',').filter(Boolean);
const globals = Object.fromEntries([...BROWSER, ...EXTRA].map((n) => [n, 'readonly']));

const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [{
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals },
    rules: {
      'no-undef': 'error', 'no-redeclare': 'error', 'no-const-assign': 'error', 'no-dupe-keys': 'error', 'no-dupe-args': 'error',
      'no-unreachable': 'error', 'no-func-assign': 'error', 'no-self-assign': 'error', 'valid-typeof': 'error', 'no-dupe-else-if': 'error',
      'no-use-before-define': ['error', { functions: false, classes: false, variables: false }],
      'no-unused-vars': ['warn', { args: 'none', vars: 'all', caughtErrors: 'none' }],
    },
  }],
});

const problems = [];
for (let i = 0; i < scripts.length; i++) {
  const { code, lineOffset } = scripts[i];
  try { new vm.Script(code, { filename: `${path.basename(html)}#script${i}` }); } catch (e) {
    const ln = (/:(\d+)/.exec(e.stack || '') || [])[1];
    problems.push({ severity: 'error', rule: 'syntax', line: ln ? lineOffset + Number(ln) : 0, message: e.message });
    continue;
  }
  const res = await eslint.lintText(code, { filePath: `script${i}.js` });
  for (const r of res) for (const m of r.messages) problems.push({ severity: m.severity === 2 ? 'error' : 'warning', rule: m.ruleId || 'parse', line: lineOffset + m.line, column: m.column, message: m.message });
}

const errors = problems.filter((p) => p.severity === 'error');
const warns = problems.filter((p) => p.severity === 'warning');
if (asJson) console.log(JSON.stringify({ html, scripts: scripts.length, errors, warnings: warns.length }, null, 1));
else {
  for (const p of errors) console.log(`${path.basename(html)}:${p.line}:${p.column || 0} error ${p.rule}: ${p.message}`);
  console.log(`${scripts.length} script block(s); ${errors.length} error(s), ${warns.length} warning(s)`);
}
process.exit(errors.length ? 1 : 0);
