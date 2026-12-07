// Renders the procedural atlas for visual inspection.
//   node gow/tools/atlas-sheet.mjs [outDir]
// Writes atlas4x.png (4x nearest, magenta background so transparent texels show, tile index grid + numbers),
// icons.png (all placeable blocks as 48px isometric icons on a grey background, labelled with the block id),
// tiles-N.png crops (8x, a few rows at a time) for close inspection.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMC } from '../test/load.mjs';
import { writePNG, scaleNearest, flatten } from './png.mjs';

const OUT = process.argv[2] || '/tmp/claude-0/-home-user-eamonnn/2133e82a-e57f-544d-9ebf-6957e1997dfa/scratchpad/engine-img';
const MC = loadMC();
const px = MC.atlas.generatePixels();

// 3x5 digit font
const FONT = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001001001001', 8: '111101111101111', 9: '111101111001111' };
function text(buf, w, str, x, y, k, col) {
  for (let ci = 0; ci < str.length; ci++) {
    const g = FONT[str[ci]]; if (!g) continue;
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r * 3 + c] === '1') {
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
        const X = x + (ci * 4 + c) * k + dx, Y = y + r * k + dy, i = (Y * w + X) * 4;
        buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
      }
    }
  }
}

// ---- atlas 4x with grid ----
const K = 4;
const flat = flatten(px.data, [255, 0, 255]);
const big = scaleNearest(256, 256, flat, K);
const W = big.w;
for (let i = 0; i <= 16; i++) for (let t = 0; t < W; t++) {
  const a = Math.min(W - 1, i * 16 * K);
  let o = (a * W + t) * 4; big.rgba[o] = 0; big.rgba[o + 1] = 255; big.rgba[o + 2] = 255;
  o = (t * W + a) * 4; big.rgba[o] = 0; big.rgba[o + 1] = 255; big.rgba[o + 2] = 255;
}
for (let n = 0; n < 256; n++) {
  if (!Object.values(MC.TILE).includes(n)) continue;
  const x = (n & 15) * 16 * K + 2, y = (n >> 4) * 16 * K + 2;
  text(big.rgba, W, String(n), x + 1, y + 1, 1, [0, 0, 0]);
  text(big.rgba, W, String(n), x, y, 1, [255, 255, 0]);
}
console.log(writePNG(path.join(OUT, 'atlas4x.png'), W, W, big.rgba));

// ---- 8x crops of populated rows (rows 0-3 are block tiles, row 15 holds destroy + ui) ----
function crop(name, rows) {
  const w = 256, h = rows.length * 16;
  const sub = new Uint8ClampedArray(w * h * 4);
  rows.forEach((r, i) => sub.set(px.data.subarray(r * 256 * 16 * 4, (r + 1) * 256 * 16 * 4), i * 256 * 16 * 4));
  const s = scaleNearest(w, h, flatten(sub, [255, 0, 255]), 6);
  for (let i = 1; i < 16; i++) for (let t = 0; t < s.h; t++) { const o = (t * s.w + i * 96) * 4; s.rgba[o] = 0; s.rgba[o + 1] = 255; s.rgba[o + 2] = 255; }
  console.log(writePNG(path.join(OUT, name), s.w, s.h, s.rgba));
}
crop('tiles-row0-1.png', [0, 1]);
crop('tiles-row2-3.png', [2, 3]);
crop('tiles-row15.png', [15]);

// ---- icon contact sheet ----
const ICON = 48, PAD = 6, COLS = 12;
const ids = [];
for (let id = 1; id < MC.BLOCK_COUNT; id++) if (MC.BLOCKS[id].placeable) ids.push(id);
const rowsN = Math.ceil(ids.length / COLS);
const cw = ICON + PAD * 2, ch = ICON + PAD * 2 + 8;
const SW = cw * COLS, SH = ch * rowsN;
const sheet = new Uint8ClampedArray(SW * SH * 4);
for (let i = 0; i < sheet.length; i += 4) { sheet[i] = 96; sheet[i + 1] = 100; sheet[i + 2] = 108; sheet[i + 3] = 255; }
ids.forEach((id, n) => {
  const ic = MC.atlas.iconPixels(id, ICON);
  const ox = (n % COLS) * cw + PAD, oy = ((n / COLS) | 0) * ch + PAD;
  for (let y = 0; y < ICON; y++) for (let x = 0; x < ICON; x++) {
    const s = (y * ICON + x) * 4, d = ((oy + y) * SW + ox + x) * 4, a = ic[s + 3] / 255;
    for (let c = 0; c < 3; c++) sheet[d + c] = ic[s + c] * a + sheet[d + c] * (1 - a);
  }
  text(sheet, SW, String(id), ox, oy + ICON + 2, 1, [255, 255, 255]);
});
console.log(writePNG(path.join(OUT, 'icons.png'), SW, SH, sheet));
// larger icons (96px) for a few representative blocks
const big96 = [1, 3, 8, 9, 22, 35, 36, 11, 19, 21, 24, 26];
const IS = 96, BW = IS * big96.length, bsheet = new Uint8ClampedArray(BW * IS * 4);
for (let i = 0; i < bsheet.length; i += 4) { bsheet[i] = 96; bsheet[i + 1] = 100; bsheet[i + 2] = 108; bsheet[i + 3] = 255; }
big96.forEach((id, n) => {
  const ic = MC.atlas.iconPixels(id, IS);
  for (let y = 0; y < IS; y++) for (let x = 0; x < IS; x++) {
    const s = (y * IS + x) * 4, d = (y * BW + n * IS + x) * 4, a = ic[s + 3] / 255;
    for (let c = 0; c < 3; c++) bsheet[d + c] = ic[s + c] * a + bsheet[d + c] * (1 - a);
  }
});
console.log(writePNG(path.join(OUT, 'icons96.png'), BW, IS, bsheet));
