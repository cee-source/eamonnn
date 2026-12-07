/* 20-mc-mesher.js  (owner: MESHER)  Pure chunk mesher.  Needs 00-mc-core + 01-mc-blocks; uses MC.atlas.uvRect when 02-mc-atlas is loaded.
 *
 * API (MC.mesher):
 *   makePadded()                          -> { blocks:Uint8Array(18*18*128), heights:Int16Array(18*18), missing:0 }  (reusable buffers)
 *   fillPadded(padded, chunkAt, cx, cz)   -> padded   copies the 3x3 chunks around (cx,cz).  chunkAt(cx,cz) -> {blocks,heights}|null.
 *   meshChunk(padded, opts?)              -> { solid, water }  each {position,uv,color,index,vertexCount,indexCount}, exact-size arrays.
 *                                            opts: { ao:false } disables ambient occlusion, { sky:false } disables the skylight term.
 *   MC.mesher.PAD = 18, MC.mesher.paddedIndex(px,py,pz)  index helper, MC.mesher.FACES = ['+X','-X','+Y','-Y','+Z','-Z']
 *
 * Padded layout (contract): blocks[((px*18)+pz)*128 + py], px = lx+1, pz = lz+1, py = ly = by - YMIN; heights[px*18+pz].
 * Output positions are chunk-local: x,z in [0,16], y = by + Y_OFF (world y), so a THREE mesh at (cx*16, 0, cz*16) is right.
 *
 * Decisions where the contract is silent (all deliberate, all covered by tests):
 *  - Missing neighbour chunks are written into the padded array as the private id 255.  255 is "opaque" for culling (no border
 *    faces) but does NOT occlude for AO, so a chunk edge next to an unloaded chunk is not darkened.  Below the world floor is also
 *    255 (the bottom face of layer 0 is never drawn), above the world top is air (the top face of layer 127 is drawn).
 *  - Ambient occlusion: 0fps rule on OPAQUE cells only.  ao = 0 if both sides occluded, else 3 - (side1+side2+corner), light factor
 *    [0.45,0.65,0.82,1.0][ao].  The quad diagonal is flipped when ao[1]+ao[3] > ao[0]+ao[2] (diagonal 1-3 instead of 0-2), so the
 *    triangulation always runs across the two brighter vertices and a single dark corner stays local.
 *    No AO on glass, ice, liquid, cross plants and light emitters (glowstone, torch): those are drawn with face shade only (emitters:
 *    constant 1.0, torches/glowstone ignore skylight too).
 *  - Sky term: 1.0 when the face's outside cell y is above its column height, else max(0.18, 1 - 0.11*(height - y)).  The heights
 *    array excludes leaves (gen convention), so tree shade does not darken the ground; caves darken with depth.
 *  - Cross plants: two diagonal planes inset 0.1 from the cell corners, each plane has both sides = 4 quads, full-bright (1.0)
 *    times the sky of their own cell; no AO; the tile used is tiles.side.  Torches are drawn as crosses as well (contract).
 *  - Cube faces of non-opaque blocks (leaves, glass, ice, cactus) are drawn toward any non-opaque neighbour except the same id when
 *    cullSame.  tiles.front (crafting table / furnace) is ignored: every side face uses tiles.side.
 *  - Water: its own geometry.  Draws top (lowered by 0.125 unless water is directly above it), and the four sides, only toward
 *    cells that are neither liquid nor SOLID (air, cross plants).  Deviation from the literal "non-water non-opaque": water never
 *    draws a face against leaves/glass/ice, because those blocks draw their own face toward the water and the two faces would be
 *    coplanar (z-fight).  No bottom faces (the renderer should draw the water pass DoubleSide so the underside of the surface is
 *    visible from below).  Water sides use the part of the tile that corresponds to the lowered height.  No AO on water.
 *  - Index type: Uint16Array when vertexCount <= 65535 else Uint32Array.  Empty geometry has zero-length arrays.
 *  - Scratch buffers are module-private and grow by doubling; steady state allocates only the final exact-size copies.
 *  - A private working copy of the padded blocks with one extra layer below and above the world is made per call, so the AO/culling
 *    lookups never need bounds checks (about 40 KB memcpy-like loop, ~0.05 ms).
 */
(function () {
  'use strict';

  const CW = 18, HT = 128;
  const STRIDE = HT + 2;                 // working-copy column stride (one pad layer below and above)
  const DXW = CW * STRIDE, DZW = STRIDE; // index deltas in the working copy (x, z); y is 1
  const MISSING = 255;                   // private id for "no chunk here" / below the world floor

  // ---- face geometry tables (built once, no MC dependency) -----------------------------------------------------------------
  // face order +X,-X,+Y,-Y,+Z,-Z ; R = texture-right, U = texture-up direction on the face (see header of ENGINE.md: sides upright,
  // top texture up = -Z, bottom texture up = +Z).  Vertex k = (u,v) in (0,0),(1,0),(1,1),(0,1) is CCW seen from outside.
  const FN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const FR = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [1, 0, 0], [1, 0, 0], [-1, 0, 0]];
  const FU = [[0, 1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [0, 1, 0], [0, 1, 0]];
  const KU = [0, 1, 1, 0], KV = [0, 0, 1, 1];
  const FP = new Float32Array(6 * 12);    // unit-cube vertex offsets per face
  const FUF = new Float32Array(6 * 4);    // u flag per vertex (0/1) -> picks u0/u1
  const FVF = new Float32Array(6 * 4);    // v flag per vertex -> picks v0/v1
  const AOO = new Int32Array(6 * 12);     // per face, per vertex: working-copy delta of side1, side2, corner relative to the OUTSIDE cell
  const FD = new Int32Array(6);           // working-copy delta to the neighbour in each face direction
  const FS = new Float32Array([0.6, 0.6, 1.0, 0.5, 0.8, 0.8]);   // face shade
  const AOT = new Float32Array([0.45, 0.65, 0.82, 1.0]);
  const SKY = new Float32Array(256);
  for (let d = 0; d < 256; d++) SKY[d] = Math.max(0.18, 1 - 0.11 * d);

  function dvec(v) { return v[0] * DXW + v[2] * DZW + v[1]; }
  (function buildFaces() {
    for (let f = 0; f < 6; f++) {
      const n = FN[f], r = FR[f], u = FU[f];
      FD[f] = dvec(n);
      for (let k = 0; k < 4; k++) {
        const uu = KU[k], vv = KV[k];
        for (let a = 0; a < 3; a++) {
          let c;
          if (n[a] !== 0) c = n[a] > 0 ? 1 : 0;
          else c = (r[a] > 0 ? uu : (r[a] < 0 ? 1 - uu : 0)) + (u[a] > 0 ? vv : (u[a] < 0 ? 1 - vv : 0));
          FP[f * 12 + k * 3 + a] = c;
        }
        FUF[f * 4 + k] = uu; FVF[f * 4 + k] = vv;
        const sr = uu ? 1 : -1, su = vv ? 1 : -1;
        const s1 = [r[0] * sr, r[1] * sr, r[2] * sr], s2 = [u[0] * su, u[1] * su, u[2] * su];
        AOO[f * 12 + k * 3] = dvec(s1);
        AOO[f * 12 + k * 3 + 1] = dvec(s2);
        AOO[f * 12 + k * 3 + 2] = dvec([s1[0] + s2[0], s1[1] + s2[1], s1[2] + s2[2]]);
      }
    }
  })();

  // cross plant quads: 4 quads x 4 vertices x xyz, vertex order BL,BR,TR,TL as seen from the quad's front (CCW)
  const CA = 0.1, CB = 0.9;
  const CROSS = new Float32Array([
    CB, 0, CB, CA, 0, CA, CA, 1, CA, CB, 1, CB,   // plane A, faces (+1,0,-1)
    CA, 0, CA, CB, 0, CB, CB, 1, CB, CA, 1, CA,   // plane A, faces (-1,0,+1)
    CA, 0, CB, CB, 0, CA, CB, 1, CA, CA, 1, CB,   // plane B, faces (+1,0,+1)
    CB, 0, CA, CA, 0, CB, CA, 1, CB, CB, 1, CA    // plane B, faces (-1,0,-1)
  ]);

  // ---- per-MC lookup tables (rebuilt when the block registry size changes) --------------------------------------------------
  const TT = new Uint8Array(256), TB = new Uint8Array(256), TS = new Uint8Array(256);
  const UVR = new Float32Array(256 * 4);
  const AOB = new Uint8Array(256);       // block gets AO
  const EMIT = new Uint8Array(256);      // light emitter: constant full brightness, no AO / sky
  const CULLOP = new Uint8Array(256), OCC = new Uint8Array(256), WSKIP = new Uint8Array(256);
  let builtFor = -1, builtAtlas = false;
  let YBASE = -32.6;                     // world y of the bottom of layer 0

  function buildTables() {
    const blocks = MC.BLOCKS, atlas = MC.atlas;
    builtFor = blocks.length; builtAtlas = !!(atlas && atlas.uvRect);
    YBASE = MC.CFG.YMIN + MC.CFG.Y_OFF;
    TT.fill(0); TB.fill(0); TS.fill(0); AOB.fill(0); EMIT.fill(0);
    for (let id = 0; id < blocks.length; id++) {
      const b = blocks[id];
      TT[id] = b.tiles.top; TB[id] = b.tiles.bottom; TS[id] = b.tiles.side;
      const emits = b.light > 0;
      EMIT[id] = emits ? 1 : 0;
      AOB[id] = (b.shape === 'cube' && !emits && b.name !== 'glass' && b.name !== 'ice') ? 1 : 0;
    }
    for (let t = 0; t < 256; t++) {
      let r;
      if (builtAtlas) r = atlas.uvRect(t);
      else { const col = t & 15, row = t >> 4, e = 0.5 / 256, s = 1 / 16; r = [col * s + e, 1 - (row + 1) * s + e, (col + 1) * s - e, 1 - row * s - e]; }
      UVR[t * 4] = r[0]; UVR[t * 4 + 1] = r[1]; UVR[t * 4 + 2] = r[2]; UVR[t * 4 + 3] = r[3];
    }
  }

  // ---- scratch geometry ---------------------------------------------------------------------------------------------------
  function makeGeo(cap) {
    return { cap: cap, n: 0, pos: new Float32Array(cap * 12), uv: new Float32Array(cap * 8), col: new Float32Array(cap * 12), idx: new Uint32Array(cap * 6) };
  }
  function growGeo(g) {
    const cap = g.cap * 2, pos = new Float32Array(cap * 12), uv = new Float32Array(cap * 8), col = new Float32Array(cap * 12), idx = new Uint32Array(cap * 6);
    pos.set(g.pos); uv.set(g.uv); col.set(g.col); idx.set(g.idx);
    g.cap = cap; g.pos = pos; g.uv = uv; g.col = col; g.idx = idx;
  }
  const GS = makeGeo(4096), GW = makeGeo(512);
  const W = new Uint8Array(CW * CW * STRIDE);      // working copy with vertical padding
  const COLLO = new Int16Array(256), COLHI = new Int16Array(256);

  function finish(g) {
    const n = g.n, vc = n * 4, ic = n * 6;
    const idx = vc <= 65535 ? new Uint16Array(ic) : new Uint32Array(ic);
    const src = g.idx;
    for (let i = 0; i < ic; i++) idx[i] = src[i];
    return {
      position: g.pos.slice(0, vc * 3), uv: g.uv.slice(0, vc * 2), color: g.col.slice(0, vc * 3), index: idx,
      vertexCount: vc, indexCount: ic
    };
  }

  /** one cube face; h scales the y extent (water). tile = atlas tile index; c0..c3 = vertex light */
  function emitFace(g, f, x, y, z, tile, c0, c1, c2, c3, flip, h) {
    if (g.n === g.cap) growGeo(g);
    const q = g.n++, vb = q * 4, p = q * 12, t = q * 8, o = f * 12, fo = f * 4, ro = tile * 4;
    const pos = g.pos, uv = g.uv, col = g.col, idx = g.idx;
    const u0 = UVR[ro], v0 = UVR[ro + 1], u1 = UVR[ro + 2];
    let v1 = UVR[ro + 3];
    if (h < 1 && (f < 2 || f > 3)) v1 = v0 + (v1 - v0) * h;
    for (let k = 0; k < 4; k++) {
      pos[p + k * 3] = x + FP[o + k * 3];
      pos[p + k * 3 + 1] = y + FP[o + k * 3 + 1] * h;
      pos[p + k * 3 + 2] = z + FP[o + k * 3 + 2];
      uv[t + k * 2] = FUF[fo + k] ? u1 : u0;
      uv[t + k * 2 + 1] = FVF[fo + k] ? v1 : v0;
    }
    col[p] = col[p + 1] = col[p + 2] = c0;
    col[p + 3] = col[p + 4] = col[p + 5] = c1;
    col[p + 6] = col[p + 7] = col[p + 8] = c2;
    col[p + 9] = col[p + 10] = col[p + 11] = c3;
    const i = q * 6;
    if (flip) { idx[i] = vb + 1; idx[i + 1] = vb + 2; idx[i + 2] = vb + 3; idx[i + 3] = vb + 1; idx[i + 4] = vb + 3; idx[i + 5] = vb; }
    else { idx[i] = vb; idx[i + 1] = vb + 1; idx[i + 2] = vb + 2; idx[i + 3] = vb; idx[i + 4] = vb + 2; idx[i + 5] = vb + 3; }
  }

  function emitCrossQuad(g, qi, x, y, z, tile, c) {
    if (g.n === g.cap) growGeo(g);
    const q = g.n++, vb = q * 4, p = q * 12, t = q * 8, o = qi * 12, ro = tile * 4;
    const pos = g.pos, uv = g.uv, col = g.col, idx = g.idx;
    const u0 = UVR[ro], v0 = UVR[ro + 1], u1 = UVR[ro + 2], v1 = UVR[ro + 3];
    for (let k = 0; k < 4; k++) {
      pos[p + k * 3] = x + CROSS[o + k * 3];
      pos[p + k * 3 + 1] = y + CROSS[o + k * 3 + 1];
      pos[p + k * 3 + 2] = z + CROSS[o + k * 3 + 2];
      uv[t + k * 2] = KU[k] ? u1 : u0;
      uv[t + k * 2 + 1] = KV[k] ? v1 : v0;
      col[p + k * 3] = col[p + k * 3 + 1] = col[p + k * 3 + 2] = c;
    }
    const i = q * 6;
    idx[i] = vb; idx[i + 1] = vb + 1; idx[i + 2] = vb + 2; idx[i + 3] = vb; idx[i + 4] = vb + 2; idx[i + 5] = vb + 3;
  }

  function aoVal(o, b) {
    const s1 = OCC[W[o + AOO[b]]], s2 = OCC[W[o + AOO[b + 1]]];
    if (s1 && s2) return 0;
    return 3 - s1 - s2 - OCC[W[o + AOO[b + 2]]];
  }

  // ---- public: padded buffers ---------------------------------------------------------------------------------------------
  function makePadded() {
    return { blocks: new Uint8Array(CW * CW * HT), heights: new Int16Array(CW * CW), missing: 0 };
  }

  function fallbackHeight(blocks, base) {
    // used only when a chunk object has no heights: highest solid non-leaf block, like gen
    for (let y = HT - 1; y >= 0; y--) {
      const id = blocks[base + y];
      if (MC.SOLID[id] && !(MC.CUTOUT[id] && !MC.OPAQUE[id] && MC.CULLSAME[id] && MC.SHAPE[id] === 1 && MC.BLOCKS[id].name.indexOf('leaves') >= 0)) return y + MC.CFG.YMIN;
    }
    return MC.CFG.YMIN;
  }

  function fillPadded(padded, chunkAt, cx, cz) {
    if (!padded) padded = makePadded();
    const pb = padded.blocks, ph = padded.heights, ymin = MC.CFG.YMIN;
    let missing = 0;
    for (let dx = -1; dx <= 1; dx++) {
      const pxa = dx < 0 ? 0 : (dx > 0 ? 17 : 1), pxb = dx < 0 ? 0 : (dx > 0 ? 17 : 16);
      for (let dz = -1; dz <= 1; dz++) {
        const pza = dz < 0 ? 0 : (dz > 0 ? 17 : 1), pzb = dz < 0 ? 0 : (dz > 0 ? 17 : 16);
        const c = chunkAt(cx + dx, cz + dz);
        const cb = c ? c.blocks : null, ch = c ? c.heights : null;
        if (!cb) missing++;
        for (let px = pxa; px <= pxb; px++) {
          const lx = (px - 1) & 15;
          for (let pz = pza; pz <= pzb; pz++) {
            const lz = (pz - 1) & 15, dst = ((px * CW) + pz) * HT;
            if (cb) {
              const src = ((lx << 4) + lz) * HT;
              for (let y = 0; y < HT; y++) pb[dst + y] = cb[src + y];
              ph[px * CW + pz] = ch ? ch[(lx << 4) + lz] : fallbackHeight(cb, src);
            } else {
              pb.fill(MISSING, dst, dst + HT);
              ph[px * CW + pz] = ymin;
            }
          }
        }
      }
    }
    padded.missing = missing;
    return padded;
  }

  // ---- public: meshing ----------------------------------------------------------------------------------------------------
  function meshChunk(padded, opts) {
    if (builtFor !== MC.BLOCKS.length || builtAtlas !== !!(MC.atlas && MC.atlas.uvRect)) buildTables();
    const useAO = !(opts && opts.ao === false), useSky = !(opts && opts.sky === false);
    const OP = MC.OPAQUE, SH = MC.SHAPE, LQ = MC.LIQUID, SD = MC.SOLID, CS = MC.CULLSAME;
    for (let i = 0; i < 256; i++) {
      CULLOP[i] = OP[i]; OCC[i] = OP[i]; WSKIP[i] = (LQ[i] | SD[i] | OP[i]) ? 1 : 0;
    }
    CULLOP[MISSING] = 1; OCC[MISSING] = 0; WSKIP[MISSING] = 1;

    const pb = padded.blocks, ph = padded.heights;
    // working copy with padding layers; also the non-air range of each interior column
    for (let px = 0; px < CW; px++) {
      for (let pz = 0; pz < CW; pz++) {
        const s = ((px * CW) + pz) * HT, d = ((px * CW) + pz) * STRIDE;
        W[d] = MISSING; W[d + HT + 1] = 0;
        const interior = px > 0 && px < 17 && pz > 0 && pz < 17;
        let lo = HT, hi = -1;
        for (let y = 0; y < HT; y++) {
          const id = pb[s + y];
          W[d + 1 + y] = id;
          if (interior && id !== 0) { if (y < lo) lo = y; hi = y; }
        }
        if (interior) { const ci = (px - 1) * 16 + (pz - 1); COLLO[ci] = lo; COLHI[ci] = hi; }
      }
    }

    GS.n = 0; GW.n = 0;
    const TILES_T = TT, TILES_B = TB, TILES_S = TS, YMN = MC.CFG.YMIN;
    for (let lx = 0; lx < 16; lx++) {
      for (let lz = 0; lz < 16; lz++) {
        const ci = lx * 16 + lz, hi = COLHI[ci];
        if (hi < 0) continue;
        const colBase = ((lx + 1) * CW + (lz + 1)) * STRIDE + 1;
        const hcol = (lx + 1) * CW + (lz + 1);
        for (let ly = COLLO[ci]; ly <= hi; ly++) {
          const i = colBase + ly, id = W[i];
          if (id === 0) continue;
          const shape = SH[id];
          const y = YBASE + ly;
          if (shape === 1) {
            const emits = EMIT[id], aoOn = useAO && AOB[id] === 1, csame = CS[id];
            for (let f = 0; f < 6; f++) {
              const nb = W[i + FD[f]];
              if (CULLOP[nb]) continue;
              if (csame && nb === id) continue;
              const tile = f === 2 ? TILES_T[id] : (f === 3 ? TILES_B[id] : TILES_S[id]);
              let c0, c1, c2, c3, flip = false;
              if (emits) { c0 = c1 = c2 = c3 = 1; } else {
                let sky = 1;
                if (useSky) {
                  const nh = ph[hcol + (f === 0 ? CW : (f === 1 ? -CW : 0)) + (f === 4 ? 1 : (f === 5 ? -1 : 0))];
                  const d = nh - (ly + YMN + (f === 2 ? 1 : (f === 3 ? -1 : 0)));
                  sky = d < 0 ? 1 : SKY[d > 255 ? 255 : d];
                }
                const shade = FS[f] * sky;
                if (aoOn) {
                  const o = i + FD[f], b = f * 12;
                  const a0 = aoVal(o, b), a1 = aoVal(o, b + 3), a2 = aoVal(o, b + 6), a3 = aoVal(o, b + 9);
                  c0 = shade * AOT[a0]; c1 = shade * AOT[a1]; c2 = shade * AOT[a2]; c3 = shade * AOT[a3];
                  flip = a1 + a3 > a0 + a2;
                } else { c0 = c1 = c2 = c3 = shade; }
              }
              emitFace(GS, f, lx, y, lz, tile, c0, c1, c2, c3, flip, 1);
            }
          } else if (shape === 2) {
            let c = 1;
            if (!EMIT[id] && useSky) {
              const d = ph[hcol] - (ly + YMN);
              c = d < 0 ? 1 : SKY[d > 255 ? 255 : d];
            }
            const tile = TILES_S[id];
            for (let q = 0; q < 4; q++) emitCrossQuad(GS, q, lx, y, lz, tile, c);
          } else if (shape === 3) {
            const above = W[i + 1];
            const h = LQ[above] ? 1 : 0.875;
            const tile = TILES_S[id];
            for (let f = 0; f < 6; f++) {
              if (f === 3) continue;
              const nb = W[i + FD[f]];
              if (WSKIP[nb]) continue;
              let sky = 1;
              if (useSky) {
                const nh = ph[hcol + (f === 0 ? CW : (f === 1 ? -CW : 0)) + (f === 4 ? 1 : (f === 5 ? -1 : 0))];
                const d = nh - (ly + YMN + (f === 2 ? 1 : 0));
                sky = d < 0 ? 1 : SKY[d > 255 ? 255 : d];
              }
              const c = FS[f] * sky;
              emitFace(GW, f, lx, y, lz, tile, c, c, c, c, false, h);
            }
          }
        }
      }
    }
    return { solid: finish(GS), water: finish(GW) };
  }

  MC.mesher = {
    PAD: CW,
    FACES: ['+X', '-X', '+Y', '-Y', '+Z', '-Z'],
    paddedIndex: function (px, py, pz) { return ((px * CW) + pz) * HT + py; },
    makePadded: makePadded,
    fillPadded: fillPadded,
    meshChunk: meshChunk
  };
})();
