/* 30-mc-world.js  (owner: WORLD)  MC.World: chunk store, lazy generation, edits, heights, dirty tracking, raycast, explosions.
 * Depends on (call time only): MC.CFG, MC.gen, MC.B/SHAPE/SOLID/LIQUID/BLOCKS, MC.rng/hash3, MC.reportError, optionally MC.mesher.
 *
 * Decisions where the contract is silent:
 *  - Coordinates passed to getBlock/setBlock must be integers (bit ops are used on the hot path). Use Math.floor first.
 *  - heights[lx*16+lz] = highest SOLID block y that is not leaves (same as MC.gen); YMIN-1 for an empty column.
 *    It is kept up to date by setBlock (full downward rescan when the top block is removed).
 *  - surfaceY = heights value; columnTop = highest solid-or-liquid y (leaves and water count) or YMIN-1.
 *  - World options: {seed, gen, genConfig}. genConfig (arenas/home/blend) is passed to gen.configure together with the seed.
 *    Without genConfig the world only re-configures gen when its seed differs from gen.config().seed (keeping arenas/home).
 *  - New chunks are created dirty (need a first mesh) and bump the version/dirty flag of their loaded 8 neighbours, because
 *    the mesher treats missing neighbours as opaque. Unloading does not dirty anyone.
 *  - Chunk.version counts content changes of the chunk OR of its border neighbours (anything the mesher reads); meshVersion
 *    is written by the renderer (-1 = never meshed). takeDirty() clears chunk.dirty, it does not touch meshVersion.
 *  - setBlock returns true when the block changed. Setting the id that is already there is a no-op (no edit, no event).
 *    Ids outside 0..255 are rejected (false). Edits are recorded even when the new id equals the generated one.
 *  - Events: 'block' {bx,by,bz,old,new}; 'chunkload' {cx,cz,chunk}; 'chunkunload' {cx,cz}; 'explode' {x,y,z,radius,removed}.
 *    Listener errors are reported through MC.reportError and never propagate.
 *  - explode(x,y,z,radius,opts): x,y,z are WORLD coordinates (y includes Y_OFF). A cell is removed when the distance from its
 *    centre to the explosion centre is <= radius * (0.75 + 0.5*rng()). Bedrock, air and liquids are left alone. Default rng is
 *    seeded from the rounded centre so the result is deterministic even without opts.rng. opts.drop adds `drops` to entries.
 *    Cells are visited in x,y,z ascending order (so a given rng stream gives the same result every time).
 *  - raycast: direction is normalised internally, dist/hit point are in world units. Cells outside the Y range are air and
 *    the ray gives up as soon as it is leaving that range. A ray that starts inside a targetable block returns dist 0 and the
 *    normal pointing back against the dominant direction axis. Ties between axes step x, then y, then z.
 *    Targets: cube shapes always, 'cross' when opts.plants !== false, liquids only when opts.liquids.
 *  - importEdits(json, {replace}) merges into the world; a seed mismatch or version !== 1 throws; entries with unknown ids,
 *    non-integers or out-of-range y are skipped and counted. Returns {applied, skipped}.
 *  - World.ring(cx,cz,r) is a generator of {cx,cz} within circular radius r (dx*dx+dz*dz <= r*r), nearest first, ties by (dz,dx).
 */
(function () {
  'use strict';

  const CH = 16, H = 128;
  const keyOf = function (cx, cz) { return cx + ',' + cz; };

  const ringCache = Object.create(null);
  function ringOffsets(r) {
    let list = ringCache[r];
    if (list) return list;
    list = [];
    const R = Math.floor(r);
    for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const d = dx * dx + dz * dz;
      if (d <= r * r) list.push([dx, dz, d]);
    }
    list.sort(function (a, b) { return (a[2] - b[2]) || (a[1] - b[1]) || (a[0] - b[0]); });
    ringCache[r] = list;
    return list;
  }

  class World {
    constructor(opts) {
      opts = opts || {};
      this.gen = opts.gen || MC.gen;
      this.seed = opts.seed;
      this.chunks = new Map();
      this.editStore = new Map();   // key -> Map(index -> id) for unloaded chunks
      this.focus = null;            // {cx,cz} for nearest-first takeDirty
      this._dirty = new Map();
      this._ls = Object.create(null);
      this._lastKey = null; this._lastChunk = null; this._lcx = 0; this._lcz = 0;
      // heights table: solid and not leaves
      this._hc = new Uint8Array(256);
      for (let i = 0; i < MC.BLOCKS.length; i++) {
        const b = MC.BLOCKS[i];
        if (b && MC.SOLID[b.id] && !/leaves$/i.test(b.name)) this._hc[b.id] = 1;
      }
      const g = this.gen;
      if (g && g.configure) {
        if (opts.genConfig) g.configure(Object.assign({ seed: this.seed }, opts.genConfig));
        else if (this.seed != null) {
          const cur = g.config ? g.config() : null;
          if (!cur || cur.seed !== this.seed) g.configure(Object.assign({}, cur || {}, { seed: this.seed }));
        }
      }
    }

    // ---- events -------------------------------------------------------------------------------------------------
    on(ev, fn) {
      this._ls[ev] = (this._ls[ev] || []).concat([fn]);
      const self = this;
      return function () { self.off(ev, fn); };
    }
    off(ev, fn) {
      const l = this._ls[ev]; if (!l) return;
      const i = l.indexOf(fn);
      if (i >= 0) { const c = l.slice(); c.splice(i, 1); this._ls[ev] = c; }
    }
    emit(ev, payload) {
      const l = this._ls[ev]; if (!l) return;
      for (let i = 0; i < l.length; i++) {
        try { l[i](payload); } catch (e) { MC.reportError('world:' + ev, e); }
      }
    }

    // ---- chunk store --------------------------------------------------------------------------------------------
    peek(cx, cz) { return this.chunks.get(keyOf(cx, cz)) || null; }

    getChunk(cx, cz, generate) {
      const key = keyOf(cx, cz);
      let c = this.chunks.get(key);
      if (c) return c;
      if (generate === false) return null;
      const blocks = new Uint8Array(MC.VOLUME);
      const r = this.gen.generateChunk(cx, cz, blocks);
      c = { cx: cx, cz: cz, blocks: blocks, heights: r.heights, edits: null, version: 0, meshVersion: -1, dirty: false, generated: true };
      const st = this.editStore.get(key);
      if (st) {
        this.editStore.delete(key);
        c.edits = st;
        const touched = new Set();
        st.forEach(function (id, i) { blocks[i] = id; touched.add(i >> 7); });
        const self = this;
        touched.forEach(function (col) { self._recompute(c, col); });
      }
      this.chunks.set(key, c);
      this._markDirty(c);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const n = this.chunks.get(keyOf(cx + dx, cz + dz));
        if (n) this._markDirty(n);
      }
      this.emit('chunkload', { cx: cx, cz: cz, chunk: c });
      return c;
    }

    _markDirty(c) {
      c.version++;
      if (!c.dirty) { c.dirty = true; this._dirty.set(keyOf(c.cx, c.cz), c); }
    }

    _recompute(c, col) {
      const b = c.blocks, base = col * H, hc = this._hc;
      let ly = H - 1;
      while (ly >= 0 && !hc[b[base + ly]]) ly--;
      c.heights[col] = ly + MC.CFG.YMIN; // empty column => YMIN-1
    }

    unload(cx, cz) {
      const key = keyOf(cx, cz);
      const c = this.chunks.get(key);
      if (!c) return false;
      if (c.edits && c.edits.size) this.editStore.set(key, c.edits);
      this.chunks.delete(key);
      this._dirty.delete(key);
      c.dirty = false;
      this._lastKey = null; this._lastChunk = null;
      this.emit('chunkunload', { cx: cx, cz: cz });
      return true;
    }

    /** unload every chunk farther than r (circular) from (cx,cz); returns the number unloaded */
    unloadOutside(cx, cz, r) {
      const gone = [];
      const r2 = r * r;
      this.chunks.forEach(function (c) {
        const dx = c.cx - cx, dz = c.cz - cz;
        if (dx * dx + dz * dz > r2) gone.push(c);
      });
      for (let i = 0; i < gone.length; i++) this.unload(gone[i].cx, gone[i].cz);
      return gone.length;
    }

    // ---- blocks -------------------------------------------------------------------------------------------------
    _chunkAt(bx, bz) {
      const cx = bx >> 4, cz = bz >> 4;
      if (this._lastChunk && this._lcx === cx && this._lcz === cz) return this._lastChunk;
      const c = this.getChunk(cx, cz, true);
      this._lastChunk = c; this._lcx = cx; this._lcz = cz; this._lastKey = 1;
      return c;
    }

    getBlock(bx, by, bz) {
      if (by > 95) return 0;
      if (by < -32) return 7;
      return this._chunkAt(bx, bz).blocks[((((bx & 15) << 4) + (bz & 15)) << 7) + by + 32];
    }

    setBlock(bx, by, bz, id, opts) {
      if (by > 95 || by < -32 || id !== (id & 255) || bx !== (bx | 0) || bz !== (bz | 0) || by !== (by | 0)) return false;
      const c = this._chunkAt(bx, bz);
      const lx = bx & 15, lz = bz & 15, col = (lx << 4) + lz, i = (col << 7) + by + 32;
      const old = c.blocks[i];
      if (old === id) return false;
      c.blocks[i] = id;
      if (!c.edits) c.edits = new Map();
      c.edits.set(i, id);
      // height map
      const hc = this._hc, h = c.heights[col];
      if (hc[id]) { if (by > h) c.heights[col] = by; }
      else if (by === h) this._recompute(c, col);
      // dirty: self + bordering neighbours (incl. diagonals on corner columns)
      this._markDirty(c);
      const ex = lx === 0 ? -1 : (lx === 15 ? 1 : 0), ez = lz === 0 ? -1 : (lz === 15 ? 1 : 0);
      if (ex || ez) {
        const cx = c.cx, cz = c.cz;
        if (ex) { const n = this.chunks.get(keyOf(cx + ex, cz)); if (n) this._markDirty(n); }
        if (ez) { const n = this.chunks.get(keyOf(cx, cz + ez)); if (n) this._markDirty(n); }
        if (ex && ez) { const n = this.chunks.get(keyOf(cx + ex, cz + ez)); if (n) this._markDirty(n); }
      }
      if (!(opts && opts.noEvent)) this.emit('block', { bx: bx, by: by, bz: bz, old: old, new: id });
      return true;
    }

    /** highest solid-or-liquid y in the column (leaves count), YMIN-1 when empty */
    columnTop(bx, bz) {
      const c = this._chunkAt(bx, bz), b = c.blocks, base = (((bx & 15) << 4) + (bz & 15)) << 7;
      const S = MC.SOLID, L = MC.LIQUID;
      for (let ly = H - 1; ly >= 0; ly--) { const id = b[base + ly]; if (S[id] || L[id]) return ly - 32; }
      return -33;
    }
    /** highest solid y (leaves excluded, matches heights) */
    surfaceY(bx, bz) { return this._chunkAt(bx, bz).heights[((bx & 15) << 4) + (bz & 15)]; }
    /** world y of the walkable surface at world x,z */
    groundWorldY(x, z) { return MC.wy(this.surfaceY(Math.floor(x), Math.floor(z)) + 1); }

    takeDirty(max) {
      if (max == null) max = Infinity;
      if (!this._dirty.size || max <= 0) return [];
      const list = Array.from(this._dirty.values());
      const f = this.focus;
      if (f) {
        const d = new Map();
        for (let i = 0; i < list.length; i++) { const c = list[i]; d.set(c, (c.cx - f.cx) * (c.cx - f.cx) + (c.cz - f.cz) * (c.cz - f.cz)); }
        list.sort(function (a, b) { return d.get(a) - d.get(b) || a.cz - b.cz || a.cx - b.cx; });
      }
      const out = list.length > max ? list.slice(0, max) : list;
      for (let i = 0; i < out.length; i++) { out[i].dirty = false; this._dirty.delete(keyOf(out[i].cx, out[i].cz)); }
      return out;
    }
    get dirtyCount() { return this._dirty.size; }

    fillPaddedFor(cx, cz, padded) {
      const m = MC.mesher;
      if (!m || !m.fillPadded) return false;
      const self = this;
      return m.fillPadded(padded, function (x, z) { return self.peek(x, z); }, cx, cz);
    }

    // ---- persistence --------------------------------------------------------------------------------------------
    exportEdits() {
      const out = [];
      const add = function (key, map) {
        const p = MC.parseKey(key), ox = p[0] << 4, oz = p[1] << 4;
        map.forEach(function (id, i) {
          out.push([ox + ((i >> 11) & 15), (i & 127) - 32 + 0, oz + ((i >> 7) & 15), id]);
        });
      };
      this.chunks.forEach(function (c, k) { if (c.edits && c.edits.size) add(k, c.edits); });
      this.editStore.forEach(function (m, k) { if (m.size) add(k, m); });
      out.sort(function (a, b) { return a[0] - b[0] || a[2] - b[2] || a[1] - b[1]; });
      return { version: 1, seed: this.seed === undefined ? null : this.seed, edits: out };
    }

    importEdits(json, opts) {
      if (!json || typeof json !== 'object') throw new Error('importEdits: not an object');
      if (json.version !== 1) throw new Error('importEdits: unsupported version ' + json.version);
      if (!Array.isArray(json.edits)) throw new Error('importEdits: edits is not an array');
      if (json.seed != null && this.seed != null && json.seed !== this.seed) throw new Error('importEdits: seed mismatch');
      if (opts && opts.replace) {
        this.editStore.clear();
        this.chunks.forEach(function (c) { c.edits = null; });
      }
      let applied = 0, skipped = 0;
      const nb = MC.BLOCK_COUNT;
      for (let n = 0; n < json.edits.length; n++) {
        const e = json.edits[n];
        if (!Array.isArray(e) || e.length < 4) { skipped++; continue; }
        const bx = e[0], by = e[1], bz = e[2], id = e[3];
        if (!Number.isInteger(bx) || !Number.isInteger(by) || !Number.isInteger(bz) || !Number.isInteger(id) ||
            by < -32 || by > 95 || id < 0 || id >= nb || id > 255 || Math.abs(bx) > 1e8 || Math.abs(bz) > 1e8) { skipped++; continue; }
        const cx = bx >> 4, cz = bz >> 4, key = keyOf(cx, cz);
        if (this.chunks.has(key)) {
          const c = this.chunks.get(key), i = ((((bx & 15) << 4) + (bz & 15)) << 7) + by + 32;
          if (c.blocks[i] !== id) this.setBlock(bx, by, bz, id, { noEvent: true });
          else { if (!c.edits) c.edits = new Map(); c.edits.set(i, id); }
        } else {
          let m = this.editStore.get(key);
          if (!m) { m = new Map(); this.editStore.set(key, m); }
          m.set(((((bx & 15) << 4) + (bz & 15)) << 7) + by + 32, id);
        }
        applied++;
      }
      return { applied: applied, skipped: skipped };
    }

    // ---- explosions ---------------------------------------------------------------------------------------------
    explode(x, y, z, radius, opts) {
      opts = opts || {};
      const rng = opts.rng || MC.rng(MC.hash3(Math.round(x * 4), Math.round(y * 4), Math.round(z * 4), 0x7e57));
      const removed = [];
      if (!(radius > 0)) return removed;
      // absurd input (a legacy mover that ran far away, a corrupt save): at |x| > 2^53 the cell loops below never advance
      if (!(Math.abs(x) < 1e9 && Math.abs(y) < 1e9 && Math.abs(z) < 1e9)) return removed;
      if (radius > 20) radius = 20;   // TNT is 4.5; a sphere of radius r removes ~4r^3 cells
      const cy = y - MC.CFG.Y_OFF; // block space
      const R = Math.ceil(radius * 1.25) + 1;
      const x0 = Math.floor(x) - R, x1 = Math.floor(x) + R;
      const y0 = Math.max(-32, Math.floor(cy) - R), y1 = Math.min(95, Math.floor(cy) + R);
      const z0 = Math.floor(z) - R, z1 = Math.floor(z) + R;
      const L = MC.LIQUID, B = MC.B, defs = MC.BLOCKS;
      const todo = [];
      for (let bx = x0; bx <= x1; bx++) for (let by = y0; by <= y1; by++) for (let bz = z0; bz <= z1; bz++) {
        const dx = bx + 0.5 - x, dy = by + 0.5 - cy, dz = bz + 0.5 - z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const lim = radius * (0.75 + 0.5 * rng());
        if (d > lim) continue;
        const id = this.getBlock(bx, by, bz);
        if (id === 0 || id === B.BEDROCK || L[id]) continue;
        todo.push(bx, by, bz, id);
      }
      for (let i = 0; i < todo.length; i += 4) {
        const bx = todo[i], by = todo[i + 1], bz = todo[i + 2], id = todo[i + 3];
        this.setBlock(bx, by, bz, 0);
        const e = { bx: bx, by: by, bz: bz, id: id };
        if (opts.drop) e.drops = defs[id] && defs[id].drops ? defs[id].drops(rng) : [];
        removed.push(e);
      }
      this.emit('explode', { x: x, y: y, z: z, radius: radius, removed: removed });
      return removed;
    }

    // ---- raycast ------------------------------------------------------------------------------------------------
    raycast(ox, oy, oz, dx, dy, dz, maxDist, opts) {
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(len > 0) || !isFinite(len) || !isFinite(ox) || !isFinite(oy) || !isFinite(oz)) return null;
      if (maxDist == null) maxDist = MC.CFG.REACH;
      if (!(maxDist >= 0)) return null;
      dx /= len; dy /= len; dz /= len;
      const plants = !opts || opts.plants !== false, liquids = !!(opts && opts.liquids);
      const SH = MC.SHAPE, Y_OFF = MC.CFG.Y_OFF;
      const py = oy - Y_OFF; // block-space y
      let x = Math.floor(ox), y = Math.floor(py), z = Math.floor(oz);
      const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
      const tdx = dx !== 0 ? 1 / Math.abs(dx) : Infinity, tdy = dy !== 0 ? 1 / Math.abs(dy) : Infinity, tdz = dz !== 0 ? 1 / Math.abs(dz) : Infinity;
      let tx = dx > 0 ? (x + 1 - ox) / dx : (dx < 0 ? (ox - x) / -dx : Infinity);
      let ty = dy > 0 ? (y + 1 - py) / dy : (dy < 0 ? (py - y) / -dy : Infinity);
      let tz = dz > 0 ? (z + 1 - oz) / dz : (dz < 0 ? (oz - z) / -dz : Infinity);
      let nx = 0, ny = 0, nz = 0, t = 0;
      const adx = Math.abs(dx), ady = Math.abs(dy), adz = Math.abs(dz);
      // start cell
      if (y >= -32 && y <= 95) {
        const id = this.getBlock(x, y, z), s = SH[id];
        if (s === 1 || (s === 2 && plants) || (s === 3 && liquids)) {
          if (adx >= ady && adx >= adz) nx = -sx; else if (ady >= adz) ny = -sy; else nz = -sz;
          return { bx: x, by: y, bz: z, nx: nx, ny: ny, nz: nz, dist: 0, x: ox, y: oy, z: oz, id: id };
        }
      }
      const maxIter = Math.ceil(maxDist) * 3 + 6;
      for (let it = 0; it < maxIter; it++) {
        if (tx <= ty && tx <= tz) { t = tx; if (t > maxDist) return null; x += sx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
        else if (ty <= tz) { t = ty; if (t > maxDist) return null; y += sy; ty += tdy; nx = 0; ny = -sy; nz = 0; }
        else { t = tz; if (t > maxDist) return null; z += sz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
        if (y > 95) { if (dy >= 0) return null; continue; }
        if (y < -32) { if (dy <= 0) return null; continue; }
        const id = this.getBlock(x, y, z), s = SH[id];
        if (s === 1 || (s === 2 && plants) || (s === 3 && liquids)) {
          return { bx: x, by: y, bz: z, nx: nx, ny: ny, nz: nz, dist: t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, id: id };
        }
      }
      return null;
    }

    /** simple counters for debug HUDs */
    stats() {
      let edits = 0;
      this.chunks.forEach(function (c) { if (c.edits) edits += c.edits.size; });
      this.editStore.forEach(function (m) { edits += m.size; });
      return { chunks: this.chunks.size, dirty: this._dirty.size, edits: edits };
    }
  }

  /** generator of {cx,cz} within circular radius r around (cx,cz), nearest first */
  World.ring = function* (cx, cz, r) {
    const l = ringOffsets(r);
    for (let i = 0; i < l.length; i++) yield { cx: cx + l[i][0], cz: cz + l[i][1] };
  };

  MC.World = World;
})();
