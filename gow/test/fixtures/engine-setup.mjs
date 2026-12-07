// Shared wiring for the E2E test and the bench: the real fragments, the legacy home grid, the two arenas.
import fs from 'node:fs';
import { loadMC } from '../load.mjs';

export const RAW_MAP = JSON.parse(fs.readFileSync(new URL('./raw-map.json', import.meta.url), 'utf8'));
export const GENCFG = {
  arenas: [{ x0: -20, x1: 60, z0: -20, z1: 50 }, { x0: 60, x1: 115, z0: -10, z1: 50 }],
  home: { originX: 0, originZ: 0, cs: 3, cols: 14, rows: 10, map: RAW_MAP, T: { PLAIN: 0, FOREST: 1, WATER: 2, MOUNTAIN: 3, HQ: 4 } },
  blend: 24,
};
// 11x11 chunk areas (centre chunk): around the origin and around block (82,15)
export const AREAS = [{ name: 'origin', ccx: 0, ccz: 0 }, { name: 'arena2', ccx: 5, ccz: 0 }];

export function makeEngine(seed = 20240607, files = null) {
  const MC = loadMC(files);
  const world = new MC.World({ seed, genConfig: GENCFG });
  return { MC, world };
}

/** generate (R+1)-radius area so the meshed (R) inner area has all neighbours; returns list of inner chunk coords */
export function generateArea(world, ccx, ccz, R = 5) {
  const inner = [];
  for (let dz = -R - 1; dz <= R + 1; dz++) for (let dx = -R - 1; dx <= R + 1; dx++) {
    world.getChunk(ccx + dx, ccz + dz);
    if (Math.abs(dx) <= R && Math.abs(dz) <= R) inner.push([ccx + dx, ccz + dz]);
  }
  return inner;
}

export function meshOne(MC, world, padded, cx, cz, opts) {
  MC.mesher.fillPadded(padded, (x, z) => world.peek(x, z), cx, cz);
  return MC.mesher.meshChunk(padded, opts);
}

export function meshBytes(m) {
  let b = 0;
  for (const g of [m.solid, m.water]) b += g.position.byteLength + g.uv.byteLength + g.color.byteLength + g.index.byteLength;
  return b;
}

/**
 * Decode a geometry into quads (4 consecutive vertices each). Returns array of
 * {q, n:[nx,ny,nz]|null (axis-aligned face normal or null for diagonal), c:[cx,cy,cz] centre (chunk-local)}.
 */
export function decodeQuads(g) {
  const out = [];
  const p = g.position, nq = g.vertexCount >> 2;
  for (let q = 0; q < nq; q++) {
    const o = q * 12;
    let n = null;
    for (let a = 0; a < 3; a++) {
      const v = p[o + a];
      if (p[o + 3 + a] === v && p[o + 6 + a] === v && p[o + 9 + a] === v) {
        // face plane perpendicular to axis a; sign from the winding cross product
        const e1 = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]];
        const e2 = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        n = [0, 0, 0]; n[a] = cr[a] > 0 ? 1 : -1;
        break;
      }
    }
    const c = [(p[o] + p[o + 3] + p[o + 6] + p[o + 9]) / 4, (p[o + 1] + p[o + 4] + p[o + 7] + p[o + 10]) / 4, (p[o + 2] + p[o + 5] + p[o + 8] + p[o + 11]) / 4];
    out.push({ q, n, c });
  }
  return out;
}
