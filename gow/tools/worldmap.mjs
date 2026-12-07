// worldmap.mjs : top-down maps and vertical cross-sections of the voxel world generator (pure Node, writes PNGs).
//
//   node gow/tools/worldmap.mjs                         default: top map x -150..250, z -150..150 + sections z=20 and x=20
//   node gow/tools/worldmap.mjs --seed 7 --x0 -300 --x1 300 --z0 -200 --z1 200 --scale 1 --name big
//   node gow/tools/worldmap.mjs --section z=-60 --sx0 -100 --sx1 200   (cross-sections only along the given line)
//
// Options: --seed N  --x0 --x1 --z0 --z1 (top map, blocks)  --scale K (pixels per block, default 2)  --out DIR  --name PREFIX
//          --section z=N | x=N (repeatable)  --sx0 --sx1 (extent of a section along its axis, default = map extent)
//          --ymax N (top of the section, default 70)  --nosection / --notop
// Importable: renderTop(MC, opts) / renderSection(MC, opts) return {w,h,rgba}.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMC } from '../test/load.mjs';
import { writePNG, scaleNearest } from './png.mjs';

export const DEFAULT_ARENAS = [{ x0: -20, x1: 60, z0: -20, z1: 50 }, { x0: 60, x1: 115, z0: -10, z1: 50 }];
export const RAW_MAP = [[4,0,0,0,0,0,3,3,0,0,0,0,0,0],[0,1,0,2,2,0,0,0,2,2,0,1,0,0],[0,0,0,2,2,2,3,3,2,2,2,0,0,0],[0,2,0,0,1,0,0,1,0,0,3,0,2,0],[3,0,0,1,0,2,2,2,2,1,0,0,0,3],[3,0,2,0,1,0,0,0,0,1,0,2,0,3],[0,0,0,1,0,0,0,0,0,0,1,0,0,0],[0,1,0,0,0,2,0,0,2,0,0,0,1,0],[0,0,0,0,0,0,2,2,0,0,0,0,0,0],[0,0,0,0,0,0,3,3,0,0,0,0,0,0]];
export const DEFAULT_HOME = { originX: 0, originZ: 0, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T: { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 } };
export const DEFAULT_OUT = '/tmp/claude-0/-home-user-eamonnn/2133e82a-e57f-544d-9ebf-6957e1997dfa/scratchpad/engine-img';

export function configureDefault(MC, seed = 1337) {
  MC.gen.configure({ seed, arenas: DEFAULT_ARENAS, home: DEFAULT_HOME, blend: 24 });
}

/** Chunk cache over MC.gen: returns { blocks, heights } per chunk, with getters for single blocks. */
export function makeSampler(MC) {
  const cache = new Map();
  function chunk(cx, cz) {
    const k = cx + ',' + cz;
    let c = cache.get(k);
    if (!c) {
      const blocks = new Uint8Array(16 * 16 * 128);
      const r = MC.gen.generateChunk(cx, cz, blocks);
      c = { blocks, heights: r.heights };
      cache.set(k, c);
    }
    return c;
  }
  return {
    chunk,
    block(x, y, z) {
      if (y < -32 || y > 95) return 0;
      const c = chunk(x >> 4, z >> 4);
      return c.blocks[(((x & 15) << 4) + (z & 15)) * 128 + (y + 32)];
    },
    height(x, z) { return chunk(x >> 4, z >> 4).heights[((x & 15) << 4) + (z & 15)]; },
    topNonAir(x, z) {   // highest non-air block y
      const c = chunk(x >> 4, z >> 4), base = (((x & 15) << 4) + (z & 15)) * 128;
      for (let ly = 127; ly >= 0; ly--) if (c.blocks[base + ly] !== 0) return ly - 32;
      return -32;
    },
    cache,
  };
}

const SKY = [150, 195, 240];

export function renderTop(MC, S, o) {
  const W = o.x1 - o.x0 + 1, H = o.z1 - o.z0 + 1;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const colOf = (id) => (MC.BLOCKS[id] && MC.BLOCKS[id].color) || [255, 0, 255];
  const WATER = MC.B.WATER, ICE = MC.B.ICE;
  const topY = new Int16Array((W + 1) * (H + 1));
  const topId = new Uint8Array((W + 1) * (H + 1));
  const depth = new Int16Array((W + 1) * (H + 1));
  // surface = top non-air, non-cross block (so tall grass/flowers show the ground colour, trees show leaves)
  for (let z = o.z0 - 1; z <= o.z1; z++) {
    for (let x = o.x0 - 1; x <= o.x1; x++) {
      const c = S.chunk(x >> 4, z >> 4), base = (((x & 15) << 4) + (z & 15)) * 128;
      let ly = 127;
      while (ly > 0) { const id = c.blocks[base + ly]; if (id !== 0 && MC.SHAPE[id] !== 2) break; ly--; }
      const id = c.blocks[base + ly];
      let d = 0, y = ly;
      if (id === WATER || id === ICE) { while (y > 0 && (c.blocks[base + y] === WATER || c.blocks[base + y] === ICE)) { y--; d++; } }
      const i = (z - o.z0 + 1) * (W + 1) + (x - o.x0 + 1);
      topY[i] = (id === WATER ? ly : ly) - 32; topId[i] = id; depth[i] = d;
    }
  }
  for (let z = o.z0; z <= o.z1; z++) {
    for (let x = o.x0; x <= o.x1; x++) {
      const i = (z - o.z0 + 1) * (W + 1) + (x - o.x0 + 1);
      const id = topId[i];
      let col = colOf(id).slice();
      let h = topY[i];
      if (id === WATER) {
        const dk = Math.min(1, depth[i] / 12);
        col = [col[0] * (1 - 0.55 * dk), col[1] * (1 - 0.5 * dk), col[2] * (1 - 0.3 * dk)];
        h = 0;
      }
      // relief shading from the height difference to the west / north neighbour (light from NW)
      const hw = id === WATER ? 0 : topY[i - 1], hn = id === WATER ? 0 : topY[i - (W + 1)];
      let sh = 1 + 0.07 * ((hw - h) + (hn - h));
      if (sh > 1.35) sh = 1.35; if (sh < 0.6) sh = 0.6;
      // gentle height tint so valleys and peaks read
      const tint = 0.92 + 0.0035 * Math.max(0, Math.min(40, h));
      const k = (z - o.z0) * W + (x - o.x0);
      rgba[k * 4] = col[0] * sh * tint; rgba[k * 4 + 1] = col[1] * sh * tint; rgba[k * 4 + 2] = col[2] * sh * tint; rgba[k * 4 + 3] = 255;
    }
  }
  let img = { w: W, h: H, rgba };
  if (o.scale > 1) img = scaleNearest(W, H, rgba, o.scale);
  // arena outlines (drawn after scaling so lines are crisp)
  if (o.outlines !== false) {
    const cfg = MC.gen.config(), s = o.scale;
    const rect = (r, c) => {
      const px0 = (r.x0 - o.x0) * s, px1 = (r.x1 + 1 - o.x0) * s - 1, pz0 = (r.z0 - o.z0) * s, pz1 = (r.z1 + 1 - o.z0) * s - 1;
      const put = (px, pz) => { if (px < 0 || pz < 0 || px >= img.w || pz >= img.h) return; const j = (pz * img.w + px) * 4; img.rgba[j] = c[0]; img.rgba[j + 1] = c[1]; img.rgba[j + 2] = c[2]; img.rgba[j + 3] = 255; };
      for (let x = px0; x <= px1; x++) { put(x, pz0); put(x, pz1); }
      for (let z = pz0; z <= pz1; z++) { put(px0, z); put(px1, z); }
    };
    for (let i = 0; i < cfg.arenas.length; i++) rect(cfg.arenas[i], [255, 40, 40]);
    if (cfg.home) rect({ x0: cfg.home.originX, x1: cfg.home.originX + cfg.home.cs * cfg.home.cols - 1, z0: cfg.home.originZ, z1: cfg.home.originZ + cfg.home.cs * cfg.home.rows - 1 }, [255, 230, 40]);
  }
  return img;
}

/** Vertical cross-section along z=line (axis 'z' fixed, x runs) or x=line. 4 px per block by default. */
export function renderSection(MC, S, o) {
  const a0 = o.a0, a1 = o.a1, ymin = -32, ymax = o.ymax;
  const sc = o.scale, W = (a1 - a0 + 1), H = ymax - ymin + 1;
  const rgba = new Uint8ClampedArray(W * H * 4);
  const colOf = (id) => (MC.BLOCKS[id] && MC.BLOCKS[id].color) || [255, 0, 255];
  const cfg = MC.gen.config();
  for (let a = a0; a <= a1; a++) {
    const x = o.axis === 'z' ? a : o.line, z = o.axis === 'z' ? o.line : a;
    const c = S.chunk(x >> 4, z >> 4), base = (((x & 15) << 4) + (z & 15)) * 128;
    // is the sky visible down to the first non-air block? (everything below it that is air is a cave)
    const top = c.heights[((x & 15) << 4) + (z & 15)] - ymin;   // air above the highest solid is sky (leaf canopies included)
    for (let y = ymin; y <= ymax; y++) {
      const ly = y - ymin, id = c.blocks[base + ly];
      let col;
      if (id === 0) {
        col = ly > top ? SKY : [28, 24, 30];              // cave interior dark, sky bright
        if (ly > top && y <= 0) col = SKY;
      } else {
        col = colOf(id);
        const shade = 0.9 + 0.1 * (((x * 7 + y * 13 + z * 3) & 3) / 3);
        col = [col[0] * shade, col[1] * shade, col[2] * shade];
        if (id === MC.B.WATER) col = [col[0], col[1], col[2]];
      }
      const px = a - a0, py = ymax - y;
      const j = (py * W + px) * 4;
      rgba[j] = col[0]; rgba[j + 1] = col[1]; rgba[j + 2] = col[2]; rgba[j + 3] = 255;
    }
  }
  let img = { w: W, h: H, rgba };
  if (sc > 1) img = scaleNearest(W, H, rgba, sc);
  // sea level line (y = 0 top face) and arena extents along the axis
  const lineRow = (ymax - 0 + 1) * sc - 1;
  for (let x = 0; x < img.w; x += 4) { const j = (lineRow * img.w + x) * 4; if (lineRow >= 0 && lineRow < img.h) { img.rgba[j] = 255; img.rgba[j + 1] = 255; img.rgba[j + 2] = 255; } }
  for (const r of cfg.arenas) {
    const lo = o.axis === 'z' ? r.x0 : r.z0, hi = o.axis === 'z' ? r.x1 : r.z1;
    const inLine = o.axis === 'z' ? (o.line >= r.z0 && o.line <= r.z1) : (o.line >= r.x0 && o.line <= r.x1);
    if (!inLine) continue;
    for (const e of [lo, hi + 1]) {
      const px = (e - a0) * sc; if (px < 0 || px >= img.w) continue;
      for (let y = 0; y < Math.min(img.h, 6 * sc); y++) { const j = (y * img.w + px) * 4; img.rgba[j] = 255; img.rgba[j + 1] = 40; img.rgba[j + 2] = 40; }
    }
  }
  return img;
}

function parseArgs(argv) {
  const o = { sections: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const k = a.slice(2);
    if (k === 'nosection' || k === 'notop') { o[k] = true; continue; }
    const v = argv[++i];
    if (k === 'section') o.sections.push(v); else o[k] = v;
  }
  return o;
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const num = (v, d) => (v === undefined ? d : Number(v));
  const seed = num(a.seed, 1337), x0 = num(a.x0, -150), x1 = num(a.x1, 250), z0 = num(a.z0, -150), z1 = num(a.z1, 150);
  const scale = num(a.scale, 2), outDir = a.out || DEFAULT_OUT, name = a.name || 'world', ymax = num(a.ymax, 70);
  const MC = loadMC();
  configureDefault(MC, seed);
  const S = makeSampler(MC);
  const t0 = Date.now();
  const files = [];
  if (!a.notop) {
    const img = renderTop(MC, S, { x0, x1, z0, z1, scale });
    files.push(writePNG(path.join(outDir, name + '-top.png'), img.w, img.h, img.rgba));
  }
  if (!a.nosection) {
    const secs = a.sections.length ? a.sections : ['z=20', 'x=20'];
    for (const s of secs) {
      const m = /^([xz])=(-?\d+)$/.exec(s);
      if (!m) continue;
      const axis = m[1] === 'z' ? 'z' : 'x'; // fixed coordinate name -> runs along the other axis
      const run = axis === 'z' ? 'x' : 'z';
      const a0 = num(a.sx0, run === 'x' ? x0 : z0), a1 = num(a.sx1, run === 'x' ? x1 : z1);
      const img = renderSection(MC, S, { axis, line: Number(m[2]), a0, a1, ymax, scale: Math.max(2, Math.min(4, scale + 1)) });
      files.push(writePNG(path.join(outDir, `${name}-section-${m[1]}${m[2]}.png`), img.w, img.h, img.rgba));
    }
  }
  console.log(files.join('\n'));
  console.log('chunks generated:', S.cache.size, 'in', Date.now() - t0, 'ms');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
