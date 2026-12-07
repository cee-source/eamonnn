#!/usr/bin/env node
// Builds the shareable "download page" artifact for the single-file game.
//   node gow/tools/make-download-page.mjs [--game gow/out/game-of-war-minecraft.html] [--out gow/out/download]
// Writes <out>/page.html (the artifact page, filled from gow/download/page.template.html) and copies the game next to it.
// The page art (dirt tile, grass block icon) is rendered from the game's own atlas generator, so it matches the game.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadMC } from '../test/load.mjs';
import { encodePNG } from './png.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const gameSrc = path.resolve(opt('--game', path.join(root, 'gow', 'out', 'game-of-war-minecraft.html')));
const outDir = path.resolve(opt('--out', path.join(root, 'gow', 'out', 'download')));
const FILE_NAME = 'game-of-war-minecraft.html';

const game = fs.readFileSync(gameSrc);
const MC = loadMC(['00-mc-core.js', '01-mc-blocks.js', '02-mc-atlas.js']);

// dirt tile (16x16) from the generated atlas
const atlas = MC.atlas.generatePixels();
const tile = MC.TILE.dirt, N = 16;
const dirt = new Uint8ClampedArray(N * N * 4);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  const src = (((tile >> 4) * N + y) * atlas.width + (tile & 15) * N + x) * 4;
  for (let c = 0; c < 4; c++) dirt[(y * N + x) * 4 + c] = atlas.data[src + c];
}
const grassId = 1; // GRASS_BLOCK
const icon = MC.atlas.iconPixels(grassId, 96);
const b64 = (w, h, rgba) => encodePNG(w, h, new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length)).toString('base64');

const buildId = crypto.createHash('sha256').update(game).digest('hex').slice(0, 7);
const date = new Date().toISOString().slice(0, 10);
const page = fs.readFileSync(path.join(root, 'gow', 'download', 'page.template.html'), 'utf8')
  .replaceAll('{{DIRT_PNG}}', b64(N, N, dirt))
  .replaceAll('{{GRASS_PNG}}', b64(96, 96, icon))
  .replaceAll('{{FILE_NAME}}', FILE_NAME)
  .replaceAll('{{SIZE_KB}}', String(Math.round(game.length / 1024)))
  .replaceAll('{{BUILD_ID}}', buildId)
  .replaceAll('{{BUILD_DATE}}', date);
if (/\{\{[A-Z_]+\}\}/.test(page)) throw new Error('unfilled placeholder in page template');

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'page.html'), page);
fs.writeFileSync(path.join(outDir, FILE_NAME), game);
console.log(`wrote ${path.join(outDir, 'page.html')} (${(page.length / 1024).toFixed(1)} KB) + ${FILE_NAME} (${Math.round(game.length / 1024)} KB, build ${buildId})`);
