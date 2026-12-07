/* 10-mc-noise.js : seeded gradient noise (pure, deterministic, no unseeded randomness)
 *
 * MC.noise.create(seed) -> {
 *   n2(x,z)            improved-Perlin style 2D gradient noise, approx range [-1,1]
 *   n3(x,y,z)          improved Perlin 3D, approx range [-1,1]
 *   fbm2(x,z,oct,lac,gain)    normalised fractal sum, approx [-1,1]   (defaults 4, 2, 0.5)
 *   fbm3(x,y,z,oct,lac,gain)  same in 3D
 *   ridged2(x,z,oct,lac,gain) ridged multifractal, range [0,1] (1 on the ridge lines)
 * }
 * MC.noise.hash2(seed,x,z) / hash3(seed,x,y,z) -> uint32 integer hashes of integer coordinates
 * MC.noise.u01(h) -> float in [0,1) from such a hash.
 *
 * Design notes (decisions where the contract is silent):
 *  - The permutation table is built from the seed with a private mulberry32 stream (self-contained so this
 *    file has no load-time or call-time dependency on MC.rng's exact signature).
 *  - Every instance also gets a seed-derived coordinate offset so noise(0,0) is not the trivial lattice zero.
 *  - 2D gradients are unit vectors taken from a 256-entry angle table (less axis-aligned than 8 gradients).
 *  - fbm adds a per-octave lattice offset so octaves do not share lattice zeros.
 */
(function () {
  'use strict';

  // Math.* looked up once: global lookups are slow inside node:vm contexts (test loader) and harmless elsewhere
  const M_floor = Math.floor, M_imul = Math.imul, M_abs = Math.abs, M_cos = Math.cos, M_sin = Math.sin;

  function mulberry32(a) {
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = M_imul(a ^ (a >>> 15), 1 | a);
      t = (t + M_imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(seed, x, z) {
    let h = (seed | 0) ^ M_imul(x | 0, 0x27d4eb2d) ^ M_imul(z | 0, 0x165667b1);
    h = M_imul(h ^ (h >>> 15), 0x85ebca6b);
    h = M_imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function hash3(seed, x, y, z) {
    let h = (seed | 0) ^ M_imul(x | 0, 0x27d4eb2d) ^ M_imul(z | 0, 0x165667b1) ^ M_imul(y | 0, 0x9e3779b1);
    h = M_imul(h ^ (h >>> 15), 0x85ebca6b);
    h = M_imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function u01(h) { return (h >>> 0) / 4294967296; }

  // shared angle table for 2D gradients (unit vectors)
  const GX = new Float32Array(256), GZ = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = (i / 256) * Math.PI * 2; GX[i] = M_cos(a); GZ[i] = M_sin(a); }
  const S2 = 1.41421356; // unit-gradient 2D perlin peaks at ~0.707

  function create(seed) {
    seed = seed | 0;
    const rnd = mulberry32(seed ^ 0x5bd1e995);
    const perm = new Uint8Array(512);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = p[i]; p[i] = p[j]; p[j] = t; }
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const ox = 1000 + rnd() * 4000, oy = 1000 + rnd() * 4000, oz = 1000 + rnd() * 4000;

    function n2(x, z) {
      x += ox; z += oz;
      const xf = M_floor(x), zf = M_floor(z);
      const xi = xf & 255, zi = zf & 255;
      x -= xf; z -= zf;
      const u = x * x * x * (x * (x * 6 - 15) + 10);
      const v = z * z * z * (z * (z * 6 - 15) + 10);
      const a = perm[xi] + zi, b = perm[xi + 1] + zi;
      const h00 = perm[a], h01 = perm[a + 1], h10 = perm[b], h11 = perm[b + 1];
      const x1 = x - 1, z1 = z - 1;
      const n00 = GX[h00] * x + GZ[h00] * z;
      const n10 = GX[h10] * x1 + GZ[h10] * z;
      const n01 = GX[h01] * x + GZ[h01] * z1;
      const n11 = GX[h11] * x1 + GZ[h11] * z1;
      const l0 = n00 + u * (n10 - n00);
      const l1 = n01 + u * (n11 - n01);
      return (l0 + v * (l1 - l0)) * S2;
    }

    function g3(h, x, y, z) {
      h &= 15;
      const u = h < 8 ? x : y;
      const v = h < 4 ? y : (h === 12 || h === 14 ? x : z);
      return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
    }

    function n3(x, y, z) {
      x += ox; y += oy; z += oz;
      const xf = M_floor(x), yf = M_floor(y), zf = M_floor(z);
      const X = xf & 255, Y = yf & 255, Z = zf & 255;
      x -= xf; y -= yf; z -= zf;
      const u = x * x * x * (x * (x * 6 - 15) + 10);
      const v = y * y * y * (y * (y * 6 - 15) + 10);
      const w = z * z * z * (z * (z * 6 - 15) + 10);
      const A = perm[X] + Y, AA = perm[A] + Z, AB = perm[A + 1] + Z;
      const B = perm[X + 1] + Y, BA = perm[B] + Z, BB = perm[B + 1] + Z;
      const x1 = x - 1, y1 = y - 1, z1 = z - 1;
      const a0 = g3(perm[AA], x, y, z), b0 = g3(perm[BA], x1, y, z);
      const c0 = g3(perm[AB], x, y1, z), d0 = g3(perm[BB], x1, y1, z);
      const a1 = g3(perm[AA + 1], x, y, z1), b1 = g3(perm[BA + 1], x1, y, z1);
      const c1 = g3(perm[AB + 1], x, y1, z1), d1 = g3(perm[BB + 1], x1, y1, z1);
      const e0 = a0 + u * (b0 - a0), f0 = c0 + u * (d0 - c0);
      const e1 = a1 + u * (b1 - a1), f1 = c1 + u * (d1 - c1);
      const g0 = e0 + v * (f0 - e0), g1 = e1 + v * (f1 - e1);
      return (g0 + w * (g1 - g0)) * 0.9;
    }

    function fbm2(x, z, oct, lac, gain) {
      if (oct === undefined) oct = 4;
      if (lac === undefined) lac = 2;
      if (gain === undefined) gain = 0.5;
      let sum = 0, amp = 1, norm = 0;
      for (let i = 0; i < oct; i++) {
        sum += amp * n2(x, z);
        norm += amp;
        amp *= gain;
        x = x * lac + 31.7; z = z * lac + 17.3;
      }
      return sum / norm;
    }

    function fbm3(x, y, z, oct, lac, gain) {
      if (oct === undefined) oct = 3;
      if (lac === undefined) lac = 2;
      if (gain === undefined) gain = 0.5;
      let sum = 0, amp = 1, norm = 0;
      for (let i = 0; i < oct; i++) {
        sum += amp * n3(x, y, z);
        norm += amp;
        amp *= gain;
        x = x * lac + 31.7; y = y * lac + 11.9; z = z * lac + 17.3;
      }
      return sum / norm;
    }

    // ridged multifractal: sharp crests where the base noise crosses zero; each octave is weighted by the
    // previous one so valleys stay smooth and crests get detail.
    function ridged2(x, z, oct, lac, gain) {
      if (oct === undefined) oct = 4;
      if (lac === undefined) lac = 2;
      if (gain === undefined) gain = 0.5;
      let sum = 0, amp = 1, norm = 0, wgt = 1;
      for (let i = 0; i < oct; i++) {
        let r = 1 - M_abs(n2(x, z) * 1.15);
        if (r < 0) r = 0;
        r *= r;
        sum += amp * r * wgt;
        norm += amp;
        wgt = r * 1.6; if (wgt > 1) wgt = 1;
        amp *= gain;
        x = x * lac + 31.7; z = z * lac + 17.3;
      }
      return sum / norm;
    }

    return { seed: seed, n2: n2, n3: n3, fbm2: fbm2, fbm3: fbm3, ridged2: ridged2 };
  }

  MC.noise = { create: create, hash2: hash2, hash3: hash3, u01: u01, mulberry32: mulberry32 };
})();
