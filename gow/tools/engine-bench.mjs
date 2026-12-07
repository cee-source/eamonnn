// Engine benchmark: node gow/tools/engine-bench.mjs [--seed N] [--radius R]
// Times worldgen, meshing, raycasts, setBlock + incremental remesh with the real fragments (vm loader, same as the tests).
import { performance } from 'node:perf_hooks';
import { makeEngine, generateArea, meshOne, meshBytes, AREAS } from '../test/fixtures/engine-setup.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? Number(process.argv[i + 1]) : d; };
const seed = arg('seed', 20240607), R = arg('radius', 5);
const pct = (a, q) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const fmt = (a) => `p50 ${pct(a, 0.5).toFixed(3)} ms  p95 ${pct(a, 0.95).toFixed(3)} ms  max ${Math.max(...a).toFixed(3)} ms  (n=${a.length})`;

const { MC, world } = makeEngine(seed);
const padded = MC.mesher.makePadded();
console.log(`seed ${seed}, area radius ${R} (${2 * R + 1}x${2 * R + 1} chunks)`);
for (const a of AREAS) {
  const gen = [];
  for (let dz = -R - 1; dz <= R + 1; dz++) for (let dx = -R - 1; dx <= R + 1; dx++) {
    const t0 = performance.now(); world.getChunk(a.ccx + dx, a.ccz + dz); gen.push(performance.now() - t0);
  }
  const inner = generateArea(world, a.ccx, a.ccz, R);
  const mt = [], fill = []; let tris = 0, verts = 0, bytes = 0, worst = 0;
  for (const [cx, cz] of inner) {
    const t0 = performance.now();
    MC.mesher.fillPadded(padded, (x, z) => world.peek(x, z), cx, cz);
    const t1 = performance.now();
    const m = MC.mesher.meshChunk(padded);
    const t2 = performance.now();
    fill.push(t1 - t0); mt.push(t2 - t1);
    const t = (m.solid.indexCount + m.water.indexCount) / 3; tris += t; worst = Math.max(worst, t);
    verts += m.solid.vertexCount + m.water.vertexCount; bytes += meshBytes(m);
  }
  console.log(`\n[${a.name}] chunk (${a.ccx},${a.ccz})`);
  console.log('  generate  ', fmt(gen));
  console.log('  fillPadded', fmt(fill));
  console.log('  meshChunk ', fmt(mt));
  console.log(`  geometry   ${tris} tris, ${verts} verts, ${(bytes / 1048576).toFixed(2)} MiB total, ${(bytes / inner.length / 1024).toFixed(1)} KiB/chunk, worst chunk ${worst} tris`);

  const rng = MC.rng(5), rt = [];
  const x0 = a.ccx * 16, z0 = a.ccz * 16;
  for (let i = 0; i < 2000; i++) {
    const ox = x0 + rng() * 64 - 32, oz = z0 + rng() * 64 - 32, oy = MC.wy(world.columnTop(Math.floor(ox), Math.floor(oz))) + 2;
    const t0 = performance.now(); world.raycast(ox, oy, oz, rng() - 0.5, rng() - 0.7, rng() - 0.5, 5); rt.push(performance.now() - t0);
  }
  console.log('  raycast(5)', fmt(rt));

  const et = [], rm = [];
  for (let i = 0; i < 300; i++) {
    const bx = x0 + Math.floor(rng() * 64 - 32), bz = z0 + Math.floor(rng() * 64 - 32), by = world.surfaceY(bx, bz);
    const t0 = performance.now(); world.setBlock(bx, by, bz, i & 1 ? MC.B.STONE : 0); et.push(performance.now() - t0);
    const t1 = performance.now();
    for (const c of world.takeDirty()) meshOne(MC, world, padded, c.cx, c.cz);
    rm.push(performance.now() - t1);
  }
  console.log('  setBlock  ', fmt(et));
  console.log('  edit+remesh dirty set', fmt(rm));
}
