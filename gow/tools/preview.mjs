// WebGL preview of the REAL engine pipeline (MC.gen -> MC.mesher -> raw WebGL2 in headless Chromium/SwiftShader) for visual QA.
//   node gow/tools/preview.mjs --scene <arena|lake|forest|mountain|desert|tree|cave|blocks|all> --out <dir> [--seed N] [--w 960 --h 540]
// Writes <dir>/preview-<scene>-<view>.png (and prints the camera + log lines).  Look at the images with the Read tool.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { bundleSource } from '../test/load.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(process.env.NODE_ROOT || '/opt/node22/lib/node_modules', '/'));
const { chromium } = require('playwright');

const ENGINE_FILES = ['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js', '10-mc-noise.js', '11-mc-worldgen.js', '20-mc-mesher.js'];
const SCENES = ['arena', 'lake', 'forest', 'mountain', 'desert', 'tree', 'cave', 'blocks'];

function args() {
  const a = { scene: 'all', out: path.join(here, '..', 'out'), seed: 1337, w: 960, h: 540 };
  const v = process.argv.slice(2);
  for (let i = 0; i < v.length; i++) {
    const k = v[i].replace(/^--/, '');
    if (k in a) { a[k] = typeof a[k] === 'number' ? Number(v[++i]) : v[++i]; }
  }
  return a;
}

const opts = args();
fs.mkdirSync(opts.out, { recursive: true });
const list = opts.scene === 'all' ? SCENES : opts.scene.split(',');
for (const s of list) if (!SCENES.includes(s)) { console.error('unknown scene ' + s); process.exit(2); }

const bundle = bundleSource(ENGINE_FILES);
const html = fs.readFileSync(path.join(here, 'preview-page.html'), 'utf8').replace('<!--MC_BUNDLE-->', () => '<script>\n' + bundle + '\n</script>');

const browser = await chromium.launch({
  headless: true,
  args: ['--use-angle=swiftshader', '--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--enable-webgl']
});
let failed = 0;
try {
  const page = await browser.newPage({ viewport: { width: opts.w, height: opts.h } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page ' + m.type() + ']', m.text()); });
  page.on('pageerror', (e) => { console.log('[pageerror]', e.message); });
  await page.setContent(html, { waitUntil: 'load' });
  for (const scene of list) {
    try {
      const res = await page.evaluate(([s, o]) => window.__preview(s, o), [scene, { seed: opts.seed, w: opts.w, h: opts.h }]);
      for (const l of res.log) console.log('  ' + l);
      for (const im of res.images) {
        const file = path.join(opts.out, `preview-${scene}-${im.name}.png`);
        fs.writeFileSync(file, Buffer.from(im.png.replace(/^data:image\/png;base64,/, ''), 'base64'));
        console.log(`  ${file}  eye=${im.eye} target=${im.target}`);
      }
    } catch (e) {
      failed++;
      console.error(`scene ${scene} failed: ${e.message}`);
    }
  }
} finally {
  await browser.close();
}
process.exit(failed ? 1 : 0);
