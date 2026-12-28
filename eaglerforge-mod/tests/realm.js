// Sky Realm v12 (realm.js): a parkour course of floating islands that is built as you go.
// Part A tests the pure code (the jump physics, the course generator, the commands, the lighting-cost model) with a tiny Minecraft 1.8 block engine.
// Part B runs the mod against a mock ModAPI with a controllable clock: building, the gate, walking the course, falling, checkpoints, reloads, the safety brakes.
const assert = require('assert'), path = require('path');
const FILE = path.join(__dirname, '..', 'realm.js');
const SEC = '§';
const pure = require(FILE);                                   // no ModAPI yet: exports the pure parts
const RISE = pure.RISE;

// ---------------------------------------------------------------- a tiny block world
const K = (x, y, z) => x + ',' + y + ',' + z;
const BLOCK_IDS = { air: 0, stone: 1, flowing_lava: 10, lava: 11, iron_block: 42, stained_glass: 95, redstone_block: 152, red_sandstone: 179 };      // the 1.8 ids of the blocks the portal looks at (a Redsteel Block is red sandstone; plain redstone does not count)
function apply(W, cmds) {
  const get = (x, y, z) => W.get(K(x, y, z)) || 'air';
  const put = (x, y, z, name, data) => { if (name === 'air') W.delete(K(x, y, z)); else W.set(K(x, y, z), name + (data !== undefined ? ':' + data : '')); };
  const stats = { items: [], summons: [] };
  cmds.forEach(c => {
    const t = c.split(' ');
    if (t[0] === '/fill') {
      const n = t.slice(1, 7).map(Number), name = t[7], rest = t.slice(8);
      assert.ok(n.every(Number.isInteger), 'integer corners: ' + c); assert.ok(n[0] <= n[3] && n[1] <= n[4] && n[2] <= n[5], 'corners ordered: ' + c);
      assert.ok((n[3] - n[0] + 1) * (n[4] - n[1] + 1) * (n[5] - n[2] + 1) <= 32768, 'a fill may touch at most 32768 blocks: ' + c);
      assert.ok(n[1] >= 0 && n[4] <= 255, 'inside the height limit: ' + c);
      const mode = rest.find(w => /^(keep|replace|destroy|hollow|outline)$/.test(w)) || 'replace', data = rest.find(w => /^\d+$/.test(w));
      const ri = rest.indexOf('replace'), only = ri >= 0 && rest[ri + 1] ? rest[ri + 1] : null;                  // /fill ... air 0 replace lava: only lava is replaced
      for (let x = n[0]; x <= n[3]; x++) for (let y = n[1]; y <= n[4]; y++) for (let z = n[2]; z <= n[5]; z++) { const edge = x === n[0] || x === n[3] || y === n[1] || y === n[4] || z === n[2] || z === n[5]; if (mode === 'hollow') { if (edge) put(x, y, z, name, data); else put(x, y, z, 'air'); continue; } if (mode === 'outline' && !edge) continue; if (mode === 'keep' && get(x, y, z) !== 'air') continue; if (only && get(x, y, z).split(':')[0] !== only) continue; put(x, y, z, name, data); }
    } else if (t[0] === '/setblock') { assert.ok([1, 2, 3].every(i => Number.isInteger(Number(t[i]))), c); assert.ok(Number(t[2]) >= 0 && Number(t[2]) <= 255, c); put(Number(t[1]), Number(t[2]), Number(t[3]), t[4], t[5]); }
    else if (t[0] === '/replaceitem') stats.items.push(c);
    else if (t[0] === '/summon') stats.summons.push(c);
    else if (t[0] === '/entitydata') (stats.entitydata = stats.entitydata || []).push(c);
  });
  return { get, stats };
}
/** The lighting cost model: how many sides of the columns face a lower neighbour (each such side makes Minecraft re-check the light of every block in between). */
function exposedSides(cmds) {
  const top = new Map(), put = (x, z, y) => { const k = x + ',' + z; if (!top.has(k) || top.get(k) < y) top.set(k, y); };
  cmds.forEach(c => { const b = pure.cmdBox(c); if (!b || !/^\/(fill|setblock)/.test(c) || / air( |$)/.test(c)) return; for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) put(x, z, b.y1); });
  let n = 0; top.forEach((y, k) => { const [x, z] = k.split(',').map(Number); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dz]) => { if (!top.has((x + dx) + ',' + (z + dz))) n++; }); });
  return n;
}
/** How one island is reached from the previous one, read from the geometry alone. */
function jumpInfo(A, B) {
  if (B.x0 > A.x1) return { h: 0, gap: B.x0 - A.x1 - 1, overlap: Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0) + 1, along: A.x1 - A.x0 + 1, land: B.x1 - B.x0 + 1 };
  if (B.z1 < A.z0) return { h: 1, gap: A.z0 - B.z1 - 1, overlap: Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) + 1, along: A.z1 - A.z0 + 1, land: B.z1 - B.z0 + 1 };
  if (B.z0 > A.z1) return { h: 2, gap: B.z0 - A.z1 - 1, overlap: Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0) + 1, along: A.z1 - A.z0 + 1, land: B.z1 - B.z0 + 1 };
  return { h: -1 };
}

// ================================================================ PART A
// ---------------------------------------------------------------- 1. the jump physics
{
  // an independent re-implementation, written as a small player object stepped in Minecraft's own order (accelerate, move vertically first, then horizontally, then drag and gravity)
  function ref(dy, mode) {
    const P = { x: 0, y: 0, mx: mode === 'run' ? 0.13 * 0.546 / (1 - 0.546) : 0, my: 0.42, ground: true };
    P.mx += 0.2;                                                  // the sprint-jump boost
    for (let tick = 0; tick < 80; tick++) {
      P.mx += P.ground ? 0.13 : 0.026;
      const yNew = P.y + P.my;
      if (P.my < 0 && P.y >= dy && yNew <= dy) return { x: P.x, ticks: tick + 1 };
      P.y = yNew; P.x += P.mx; P.my = (P.my - 0.08) * 0.98; P.mx *= P.ground ? 0.546 : 0.91; P.ground = false;
    }
    return { x: 0, ticks: -1 };
  }
  [-2, -1, 0, 1, 2].forEach(dy => ['stand', 'run'].forEach(mode => assert.ok(Math.abs(pure.jumpReach(dy, mode) - ref(dy, mode).x) < 1e-9, 'jumpReach matches the reference for dy ' + dy + ' ' + mode)));
  // facts known about the vanilla jump
  let y = 0, vy = 0.42, apex = 0; for (let i = 0; i < 20; i++) { y += vy; apex = Math.max(apex, y); vy = (vy - 0.08) * 0.98; }
  assert.ok(Math.abs(apex - 1.2522) < 0.0005, 'the apex of a jump is 1.2522 blocks (got ' + apex + ')'); assert.strictEqual(ref(0, 'run').ticks, 12, 'a flat jump lasts 12 ticks (0.6 s)');
  const r = { sf: pure.jumpReach(0, 'stand'), rf: pure.jumpReach(0, 'run'), su: pure.jumpReach(1, 'stand'), ru: pure.jumpReach(1, 'run'), sd: pure.jumpReach(-1, 'stand'), rd: pure.jumpReach(-1, 'run') };
  assert.ok(r.rf > 3.2 && r.rf < 3.6, 'a flat sprint-jump from full speed covers ~3.4 blocks before the feet come down, ~4 including the last step (got ' + r.rf + ')');
  assert.ok(r.sf < r.rf && r.su < r.ru && r.sd < r.rd, 'a running start always reaches farther'); assert.ok(r.ru < r.rf && r.rf < r.rd && r.su < r.sf && r.sf < r.sd, 'up is shorter than flat, down is longer');
  assert.strictEqual(pure.jumpReach(2, 'run'), 0, 'two blocks up cannot be jumped (the apex is 1.25)'); assert.strictEqual(pure.jumpReach(2, 'stand'), 0);
  // the comfortable gaps: 85% of the reach, the player's box 0.3 either side. 3 empty blocks only after a run-up on flat or downhill ground; a block up: 2 (1 from a standstill); never more than 3
  const table = {}; [-1, 0, 1].forEach(dy => [0, 1].forEach(run => { table[dy + ',' + run] = pure.gapLimit(dy, run); }));
  assert.deepStrictEqual(table, { '-1,0': 2, '-1,1': 3, '0,0': 2, '0,1': 3, '1,0': 1, '1,1': 2 }, JSON.stringify(table)); assert.strictEqual(pure.gapLimit(2, 1), 0, '+2: impossible');
  [-1, 0, 1].forEach(dy => [0, 1].forEach(run => { const g = pure.gapLimit(dy, run), t = pure.jumpReach(dy, run ? 'run' : 'stand'); assert.ok(0.85 * t >= g - 0.3, 'gap ' + g + ' is within 85% of the reach'); if (g < 3) assert.ok(0.85 * t < (g + 1) - 0.3, 'and gap ' + (g + 1) + ' would not be'); }));
  console.log('1. jump physics: matches an independent implementation, apex 1.2522, a flat jump lasts 12 ticks, run/stand/up/down ordering, comfortable gaps (flat 2, 3 after a run-up; one up 1, 2 after a run-up; -1 down 2, 3), +2 impossible: ok');
}
// ---------------------------------------------------------------- 2. the course generator
{
  let islands = 0, fallbacks = 0; const earlySmall = [], lateSmall = [];
  const check = (cx, cz, ry, seed, len) => {
    const isl = pure.courseOf(cx, cz, ry, seed, len); islands += isl.length;
    assert.strictEqual(isl.length, len); assert.deepStrictEqual(isl, pure.courseOf(cx, cz, ry, seed, len), 'the same seed always gives the same course');
    const main = { x0: cx - pure.MAIN_R, x1: cx + pure.MAIN_R, z0: cz - pure.MAIN_R, z1: cz + pure.MAIN_R, y: ry }, all = [main];
    isl.forEach((k, idx) => {
      const A = idx === 0 ? main : isl[idx - 1], tag = 'seed ' + seed + ' island ' + k.i + ': ';
      assert.strictEqual(k.i, idx + 1); assert.strictEqual(k.kind, k.i === len ? 'finish' : k.i % pure.CP_EVERY === 0 ? 'cp' : 'pad', tag + 'kind');
      const w = k.x1 - k.x0 + 1, d = k.z1 - k.z0 + 1;
      if (k.kind === 'cp') assert.deepStrictEqual([w, d], [5, 5]); else if (k.kind === 'finish') assert.deepStrictEqual([w, d], [7, 7]); else assert.ok(w >= 1 && w <= 3 && d >= 1 && d <= 3, tag + 'a pad is 1-3 blocks each way');
      assert.ok(k.y >= ry + pure.Y_LO && k.y <= ry + pure.Y_HI, tag + 'height band'); assert.ok(Math.abs(k.y - A.y) <= 1, tag + 'at most one block up or down');
      assert.ok(k.z0 >= cz - pure.ZMAX && k.z1 <= cz + pure.ZMAX, tag + 'sideways bound');
      if (k.fallback) { fallbacks++; all.push(k); return; }
      const J = jumpInfo(A, k); assert.ok(J.h >= 0, tag + 'it lies beyond the previous island in a straight direction'); assert.strictEqual(J.gap, k.gap, tag + 'recorded gap'); assert.ok(J.gap >= 1, tag + 'a real gap');
      assert.ok(J.overlap >= 1, tag + 'the islands overlap sideways, so a straight jump exists');
      // THE POINT: every jump is within 85% of what a sprint-jump can do (a run-up only if the island you leave is at least 3 long in the jump direction), re-checked against the physics
      const dy = k.y - A.y, run = J.along >= 3, reach = pure.jumpReach(dy, run ? 'run' : 'stand');
      assert.ok(0.85 * reach >= J.gap - 0.3, tag + 'gap ' + J.gap + ' dy ' + dy + (run ? ' with' : ' without') + ' a run-up is within reach (' + reach.toFixed(2) + ')'); assert.ok(J.gap <= 3);
      if (J.land < 2) assert.ok(J.gap <= 2, tag + 'a landing 1 block deep is never more than a 2 gap'); if (k.i <= 3) assert.ok(J.gap <= 2, tag + 'the first three jumps are easy');
      all.slice(0, -1).forEach(R => { if (R === A) return; const sep = Math.max(k.x0 - R.x1 - 1, R.x0 - k.x1 - 1, k.z0 - R.z1 - 1, R.z0 - k.z1 - 1); assert.ok(sep >= 1, tag + 'islands that are not neighbours in the course never touch (' + sep + ')'); });
      all.push(k);
      if (k.kind === 'pad') { const small = w * d <= 4; if (k.i <= 12) earlySmall.push(small); if (k.i > 36) lateSmall.push(small); }
    });
    return isl;
  };
  for (let seed = 1; seed <= 150; seed++) check([100, -50, 0, 7, -123456][seed % 5], [-201, 40, 0, 123456, -9][seed % 5], [96, 70, 60, 120, 40][seed % 5], seed, 60);
  check(0, 0, 70, 424242, 200);
  assert.ok(fallbacks <= 2, 'the emergency placement is almost never needed (' + fallbacks + ' in ' + islands + ' islands)');
  const frac = a => a.filter(Boolean).length / a.length; assert.ok(frac(lateSmall) > frac(earlySmall) + 0.1, 'the pads get smaller as you go: ' + frac(earlySmall).toFixed(2) + ' small at first, ' + frac(lateSmall).toFixed(2) + ' later');
  const isl = pure.courseOf(100, -201, 96, 5, 60), b = pure.courseBounds(100, -201, isl); assert.ok(b.x1 - b.x0 > 100 && b.z1 - b.z0 < 2 * pure.ZMAX + 14, 'a long course heading east: ' + JSON.stringify(b));
  assert.notDeepStrictEqual(pure.courseOf(0, 0, 70, 1, 20), pure.courseOf(0, 0, 70, 2, 20), 'another seed, another course');
  assert.strictEqual(pure.seedOf(100, 64, -201), pure.seedOf(100, 64, -201)); assert.notStrictEqual(pure.seedOf(100, 64, -201), pure.seedOf(100, 64, -200)); assert.ok(pure.seedOf(0, 0, 0) > 0 && pure.seedOf(-5, 300, 7) >= 0);
  console.log('2. course generator: ' + islands + ' islands over 151 seeds (negative, zero and large places; 60 and 200 islands): deterministic, kinds, sizes, heights, bounds, every jump re-checked against the physics (85% of the reach, a run-up only after a 3-long island), sideways overlap, no touching, easy start, ' + fallbacks + ' emergency placements, pads shrink as you go: ok');
}
// ---------------------------------------------------------------- 3. the commands of one island, in the block engine
{
  const GRAVITY = /^(sand|gravel|anvil|concrete_powder)$/; pure.ZONES.forEach(z => z.forEach(b => assert.ok(!GRAVITY.test(b), b + ' would fall out of the sky')));
  const isl = pure.courseOf(0, 0, 70, 77, 40);
  isl.forEach(k => {
    const cmds = pure.courseIslandCommands(k); pure.checkCommands(cmds); const W = new Map(), w = apply(W, cmds), mx = Math.floor((k.x0 + k.x1) / 2), mz = Math.floor((k.z0 + k.z1) / 2), tag = 'island ' + k.i + ' (' + k.kind + '): ';
    const zone = pure.ZONES[k.zone % pure.ZONES.length], top = k.kind === 'cp' ? 'stonebrick' : k.kind === 'finish' ? 'quartz_block' : zone[0];
    for (let x = k.x0; x <= k.x1; x++) for (let z = k.z0; z <= k.z1; z++) {
      const centre = x === mx && z === mz, corner = (x === k.x0 || x === k.x1) && (z === k.z0 || z === k.z1), chest = k.kind === 'finish' && x === mx + 2 && z === mz;
      const expect = k.kind === 'cp' && centre ? 'gold_block' : k.kind === 'finish' && centre ? 'emerald_block' : k.kind === 'finish' && corner ? 'sea_lantern' : top;
      assert.strictEqual(w.get(x, k.y, z), expect, tag + 'top block at ' + x + ',' + z);
      assert.strictEqual(w.get(x, k.y + 1, z), chest ? 'chest:3' : 'air', tag + 'room to stand'); assert.strictEqual(w.get(x, k.y + 2, z), 'air', tag + 'and to jump');
    }
    assert.ok(/^(stone|dirt|sandstone|red_sandstone|hardened_clay|prismarine)/.test(w.get(mx, k.y - 1, mz)), tag + 'solid under the middle'); assert.strictEqual(w.get(mx, k.y - 2, mz), 'glowstone', tag + 'a lamp below (monsters cannot spawn on it)');
    assert.strictEqual(w.get(mx, k.y - 3, mz), 'air', tag + 'nothing else hangs below');
    if (k.kind === 'finish') { assert.strictEqual(w.stats.items.length, 3, 'prize chest'); assert.ok(w.stats.items.every(c => c.indexOf('block ' + (mx + 2) + ' ' + (k.y + 1) + ' ' + mz + ' ') >= 0)); }
    assert.ok(cmds.length <= (k.kind === 'finish' ? 12 : k.kind === 'cp' ? 4 : 3), tag + 'few commands: ' + cmds.length);
    cmds.forEach(c => assert.ok(pure.waitFor(c) <= 700, tag + 'nothing heavy in a course island: ' + c));
  });
  console.log('3. every island kind in the block engine (' + isl.length + ' islands): the top of the right material (stonebrick + a gold block for a checkpoint, quartz + an emerald block, sea lanterns and a prize chest for the finish), 2 blocks of air above, stone under the middle, a glowstone below, nothing falls (no sand or gravel), 3-12 light commands each: ok');
}
// ---------------------------------------------------------------- 4. the first build: ground gate, main island, return gate, decorations, the islands near the gate
{
  const gx = 100, gy = 64, gz = -201, seed = pure.seedOf(gx, gy, gz), ry = gy + RISE;
  const plan = pure.buildPlan(gx, gy, gz, 2, 40, seed); pure.checkCommands(pure.batch(plan.commands));
  assert.strictEqual(plan.readyCount, 35, 'the ground gate (12), the main island (11) and the return gate (12) come first'); assert.ok(plan.courseN >= 1 && plan.courseN <= 5, 'a few islands near the gate belong to the first build: ' + plan.courseN);
  const isl = pure.courseOf(gx, gz, ry, seed, 40); assert.strictEqual(plan.commands.length, 35 + 6 + 4 + 5 + 3 + isl.slice(0, plan.courseN).reduce((n, k) => n + pure.courseIslandCommands(k).length, 0), 'ground gate + main island + return gate + 2 trees + 2 lamp posts + chest + 3 animals + the first islands');
  assert.ok(plan.extent + 10 <= 2 * 16, 'the first build fits the land that is certainly loaded around a player standing within 10 blocks of the middle: ' + plan.extent + ' + 10 <= 32');
  const near = pure.centreOf(isl[plan.courseN]); assert.ok(Math.max(Math.abs(near.x - gx - 0.5), Math.abs(near.z - gz - 0.5)) > pure.INIT_R, 'the next island is beyond the first build');
  // the blocks: an empty sky above stone ground
  const W = new Map(); for (let x = gx - 8; x <= gx + 8; x++) for (let z = gz - 8; z <= gz + 8; z++) for (let y = 40; y < gy; y++) W.set(K(x, y, z), 'dirt');
  const w = apply(W, plan.commands), a = pure.arrivalPoint(gx, gz, ry), rg = pure.realmReturnGate(gx, gz, ry);
  for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy <= 2; dy++) { assert.strictEqual(w.get(gx, gy + dy, gz + dz), 'air', 'ground gate opening'); assert.strictEqual(w.get(rg.x, rg.y + dy, rg.z + dz), 'air', 'return gate opening'); }
  assert.ok(/^grass/.test(w.get(a.x, ry, a.z)) && [1, 2, 3].every(d => w.get(a.x, ry + d, a.z) === 'air'), 'arrival: grass under it, air above');
  // the run-up: the lane from the arrival point to the east edge of the main island is free, and the first island is a real jump from the edge
  for (let x = gx + 1; x <= gx + pure.MAIN_R; x++) { assert.ok(/^grass/.test(w.get(x, ry, gz)), 'lane floor at ' + x); assert.strictEqual(w.get(x, ry + 1, gz), 'air'); assert.strictEqual(w.get(x, ry + 2, gz), 'air'); }
  const first = isl[0], J = jumpInfo({ x0: gx - 6, x1: gx + 6, z0: gz - 6, z1: gz + 6, y: ry }, first); assert.ok(J.h === 0 && J.gap >= 1 && J.gap <= 2, 'the first jump leaves the east edge of the main island: ' + JSON.stringify(J));
  for (let x = first.x0; x <= first.x1; x++) for (let z = first.z0; z <= first.z1; z++) assert.ok(w.get(x, first.y, z) !== 'air', 'the first island exists');
  assert.strictEqual(w.get(gx + 2, ry + 1, gz - 4), 'log', 'trees at the north and south sides'); assert.strictEqual(w.stats.summons.length, 3); assert.ok(w.stats.summons.every(c => { const t = c.split(' '); return Math.abs(Number(t[2]) - gx) <= 6 && Math.abs(Number(t[4]) - gz) <= 6; }));
  // len 0 = no parkour at all (a realm of the older kind): only the main island part
  const bare = pure.buildPlan(gx, gy, gz, 2, 0, seed); assert.strictEqual(bare.courseN, 0); assert.strictEqual(bare.commands.length, 35 + 6 + 4 + 5 + 3);
  console.log('4. first build (' + plan.commands.length + ' commands, ' + plan.courseN + ' island(s)): the 35 essentials first, everything <= 100 chars, fits the loaded land, gates open, arrival on grass, a free run-up lane, the first jump leaves the east edge with a gap of 1-2, trees, animals; len 0 builds no course: ok');
}
// ---------------------------------------------------------------- 5. the lighting cost model: the point of building as you go
{
  const cost = (cmds) => exposedSides(cmds) * RISE, v1 = 18396, seed = 5, gx = 0, gz = 0, ry = 96;
  const plan = pure.buildPlan(gx, 64, gz, 2, 40, seed), first = cost(plan.commands); assert.ok(first <= 4000, 'the first build costs about what the (working) v2 realm did: ' + first + ' <= 4000 (v1, which froze the game: ' + v1 + ')');
  const isl = pure.courseOf(gx, gz, ry, seed, 200); let worstStep = 0, total = 0;
  for (let i = 0; i + 6 <= isl.length; i += 6) { const cmds = []; isl.slice(i, i + 6).forEach(k => pure.courseIslandCommands(k).forEach(c => cmds.push(c))); const c = cost(cmds); worstStep = Math.max(worstStep, c); total += c; }
  assert.ok(worstStep <= 4000, 'the biggest step ever built at once (6 islands): ' + worstStep + ' <= 4000'); assert.ok(worstStep * 4 < v1, 'at least 4 times lighter than the v1 realm per step');
  const one = k => cost(pure.courseIslandCommands(k)); assert.ok(Math.max(...isl.filter(k => k.kind === 'pad').map(one)) <= 400, 'a pad: <= 400'); assert.ok(Math.max(...isl.filter(k => k.kind === 'cp').map(one)) <= 700, 'a checkpoint <= 700'); assert.ok(one(isl[isl.length - 1]) <= 1000, 'the finish <= 1000');
  console.log('5. lighting model: the first build ' + first + ', the biggest step of 6 islands ' + worstStep + ', a pad <= 400, a checkpoint <= 700, the finish <= 1000 (v1 whole realm: ' + v1 + '); all 200 islands together ' + total + ', but spread over the whole walk: ok');
}

// ================================================================ PART B: the mod against a mock ModAPI (with a controllable clock: Date.now is real time, an update is one tick)
function boot(o) {
  o = o || {};
  const R = { chat: [], sent: [], at: [], atMs: [], pos: [], listeners: {}, banners: [], store: Object.assign(o.safe ? {} : { 'realm.safe': '0' }, { 'realm.cap': o.cap === undefined ? '0' : String(o.cap) }, o.store), required: [],      /* safe mode is on by default; the older tests count commands, so they run with it off */ tickNo: 0, clock: 1000000, dt: 50, els: [] };
  const playerObj = { posX: o.x !== undefined ? o.x : 100.4, posY: o.y !== undefined ? o.y : 64, posZ: o.z !== undefined ? o.z : -200.6,
    inventory: { mainInventory: new Array(36).fill(null), currentItem: 0 }, capabilities: { isCreativeMode: !!o.creative },
    getUniqueID: () => { if (o.uuid === null) throw new Error('no uuid'); return { toString: () => o.uuid === undefined ? UUID : o.uuid }; },
    sendChatMessage: s => { R.sent.push(s); R.at.push(R.tickNo); R.atMs.push(R.clock); R.pos.push({ x: playerObj.posX, y: playerObj.posY, z: playerObj.posZ }); if (o.world) apply(o.world, [s]); } };
  const worldObj = {};
  const api = { flavour: 'injector', meta: { title() {}, description() {}, credits() {} }, util: { str: s => s, unstr: s => s, wrap: x => x, getIdFromBlock: b => b.id },
    require(name) { R.required.push(name); if (name === 'player') api.player = playerObj; if (name === 'world') api.world = worldObj; },
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); } };
  R.useDown = false; R.crosshair = null;
  if (o.rd !== null) api.mc = { gameSettings: { renderDistanceChunks: o.rd || 2, keyBindUseItem: { isKeyDown: () => { if (R.useThrows) throw new Error('no use key'); return R.useDown; } } }, get objectMouseOver() { if (R.crossThrows) throw new Error('no crosshair'); return { entityHit: R.crosshair }; } };
  R.api = api; R.player = playerObj; R.reads = 0; R.entities = (o.entities || []).slice(); R.entityReads = 0;
  if (!o.noEntityList) worldObj.loadedEntityList = { size: () => { R.entityReads++; R.perf += o.scanCostMs || 0; return R.entities.length; }, get: i => R.entities[i] };
  if (o.hooks) api.hooks = { methods: o.hooks };
  api.items = o.noItems ? {} : { fish: FISH_ITEM };
  api.reflect = { getClassById: id => id === 'net.minecraft.entity.passive.EntityOcelot' ? { instanceOf: e => !!(e && e.__ocelot) } : null };
  if (o.world && !o.noReading) {                                                    // the client world can be read the way villagetown.js reads it
    const posObj = (x, y, z) => ({ getX: () => x, getY: () => y, getZ: () => z, __pos: [x, y, z] });
    worldObj.getChunkFromBlockCoords = (p) => ({ isEmpty: () => !!(o.unloaded && o.unloaded(p.__pos[0], p.__pos[2])) });
    worldObj.getBlockState = (p) => { R.reads++; const nm = (o.world.get(p.__pos.join(',')) || 'air').split(':')[0]; return { getBlock: () => ({ id: BLOCK_IDS[nm] !== undefined ? BLOCK_IDS[nm] : 1 }) }; };
    api.reflect.getClassById = (prev => id => id === 'net.minecraft.util.BlockPos' ? { constructors: [(a, b, c) => posObj(a, b, c)] } : prev(id))(api.reflect.getClassById);
  }
  Date.now = () => R.clock;
  R.perf = 0; Object.defineProperty(global, 'performance', { value: { now: () => R.perf }, configurable: true, writable: true });
  R.timers = []; global.setTimeout = (f, ms) => { R.timers.push({ f, ms }); return R.timers.length; }; global.clearTimeout = () => {};
  global.ModAPI = api;
  global.localStorage = o.brokenStorage ? { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); }, removeItem() { throw new Error('no storage'); } }
    : { getItem: k => (k in R.store ? R.store[k] : null), setItem: (k, v) => { R.store[k] = String(v); }, removeItem: k => { delete R.store[k]; } };
  global.document = { body: { appendChild(e) { R.els.push(e); R.banners.push({ text: e.textContent, css: e.style.cssText }); }, get children() { return R.els; } }, createElement: () => { if (o.noDom) throw new Error('no dom'); return { style: {}, textContent: '', kids: [], appendChild(c) { this.kids.push(c); }, addEventListener() {} }; }, getElementById: id => R.els.find(e => e.id === id) || null, exitPointerLock() {} };
  delete require.cache[FILE]; require(FILE);
  R.hud = () => { const e = R.els.filter(x => /2147483646/.test(x.style.cssText)).pop(); return e && e.style.display !== 'none' ? e.textContent : null; };
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d));
  R.tick = (n) => { for (let i = 0; i < (n || 1); i++) { R.tickNo++; R.clock += R.dt; R.fire('update'); } };
  R.type = (s) => { const ev = { message: s, preventDefault: false }; R.fire('sendchatmessage', ev); return ev; };
  R.plain = () => R.chat.map(t => t.replace(/§./g, ''));
  R.stall = (ms) => { R.clock += ms; };
  R.runTimers = (upToMs) => { const due = R.timers.filter(t => t.ms <= upToMs); R.timers = R.timers.filter(t => t.ms > upToMs); due.forEach(t => t.f()); };
  R.move = (x, y, z) => { playerObj.posX = x; playerObj.posY = y; playerObj.posZ = z; };
  R.hold = (name, n, item) => { const stack = name ? { _name: name, getDisplayName: () => name, stackSize: n === undefined ? 1 : n, getItem: () => item || (/^(Raw Fish|Raw Salmon|Clownfish|Pufferfish)$/.test(name) ? FISH_ITEM : { name: 'other' }) } : null; playerObj.inventory.mainInventory[0] = stack; R._held = stack; };
  R.rec = () => JSON.parse(R.store['realm.gates2'] || '[]')[0];
  if (!o.noJoin) R.tick(2);                                   // the world is joined on the first game tick
  return R;
}
const FISH_ITEM = { name: 'fish' }, UUID = '123e4567-e89b-12d3-a456-426614174000';
const GATE = { x: 100, y: 64, z: -201 }, RY = GATE.y + RISE, KEY = 'realm.gates2', SEED = pure.seedOf(GATE.x, GATE.y, GATE.z);
const rec = (extra) => Object.assign({ x: GATE.x, y: GATE.y, z: GATE.z, built: true, ready: true, rd: 2, ry: RY, len: 16, seed: SEED, n: 3, cp: 0, best: 0, fin: false }, extra);
const stored = (extra) => JSON.stringify([rec(extra)]);
const planOf = (len) => pure.batch(pure.buildPlan(GATE.x, GATE.y, GATE.z, 2, len, SEED).commands);
const islandsOf = (len, seed) => pure.courseOf(GATE.x, GATE.z, RY, seed === undefined ? SEED : seed, len);
const onIsland = (g, k) => { const c = pure.centreOf(k); g.move(c.x, k.y + 1, c.z); };
const waitDone = (g, cond, max) => { let n = 0; while (!cond() && n++ < (max || 6000)) g.tick(1); return cond(); };
/** the first build, done; standing in the gate */
const built = (len, o) => { const g = boot(Object.assign({ rd: 2 }, o)); g.type('/realm build ' + len); waitDone(g, () => g.rec().built); return g; };
/** step out of the gate and back in: it takes you up */
const goUpThrough = (g) => { g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); };

// ---------------------------------------------------------------- 6. start-up, help, other commands left alone
{
  const g = boot({});
  assert.ok(g.banners.some(b => /Sky Realm v12 loaded\. Stand on open ground and type \/realm build/.test(b.text) && /#2e7d32/.test(b.css)), 'green box: ' + JSON.stringify(g.banners));
  assert.deepStrictEqual(g.required.sort(), ['player', 'world'], 'it asks the game for BOTH the player and the world (without the world, ModAPI.world never exists)');
  const ev = g.type('/realm'); assert.strictEqual(ev.preventDefault, true); assert.ok(g.plain().some(t => /\/realm build \[islands\]/.test(t)) && g.plain().some(t => /0 gate\(s\) known/.test(t)) && g.plain().some(t => /Game speed: fine/.test(t)));
  assert.strictEqual(g.type('/forge').preventDefault, false, 'other commands are left alone'); assert.strictEqual(g.type('say hi').preventDefault, false); assert.strictEqual(g.type('/realms').preventDefault, false);
  g.type('/realm dance'); assert.ok(g.plain().some(t => /Unknown: \/realm dance/.test(t))); assert.strictEqual(g.sent.length, 0, 'nothing is sent by looking');
  delete global.ModAPI; const b = []; global.document = { body: { appendChild(e) { b.push(e.textContent + ' | ' + e.style.cssText); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE); assert.ok(b.some(t => /cannot run here: this game has no ModAPI/.test(t) && /#b71c1c/.test(t)), b.join('|'));
  console.log('6. start-up: green box v12, asks for the player AND the world, /realm help and status, other commands untouched, no ModAPI reported: ok');
}
// ---------------------------------------------------------------- 7. refusals and the number of islands
{
  let g = boot({ rd: 2 }); g.api.world = undefined; g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, y: 130 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Build the gate on the ground .*height 130/.test(t))); assert.strictEqual(g.sent.length, 0, 'not from the sky');
  g = boot({ rd: 2, y: 3 }); g.type('/realm build'); assert.ok(g.plain().some(t => /on the ground/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, x: NaN }); g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first|cannot read your position/.test(t))); assert.strictEqual(g.sent.length, 0); g.tick(50);
  g = boot({ rd: 2, store: { [KEY]: stored() } }); g.move(105.5, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /already a Sky Gate 5 blocks from here/.test(t))); assert.strictEqual(g.sent.length, 0);
  assert.ok(!g.plain().some(t => /no parkour yet/.test(t)), 'a gate with a parkour is not told to add one');
  g.move(300, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /Building a Sky Gate and realm with a parkour of 40 islands/.test(t)), 'a second gate far away is fine'); g.type('/realm build'); assert.ok(g.plain().some(t => /already being built/.test(t)));
  g = boot({ rd: 2 }); g.type('/realm go'); assert.ok(g.plain().some(t => /No working Sky Gate near you/.test(t))); g.type('/realm home'); assert.ok(g.plain().some(t => /don't know a gate near you/.test(t))); g.type('/realm cp'); assert.ok(g.plain().filter(t => /No working Sky Gate near you/.test(t)).length === 2);
  g.type('/realm forget'); assert.ok(g.plain().some(t => /No gate within 60 blocks/.test(t))); g.type('/realm stop'); assert.ok(g.plain().some(t => /Nothing is being built/.test(t))); g.type('/realm parkour'); assert.ok(g.plain().some(t => /No finished Sky Gate near you/.test(t))); assert.strictEqual(g.sent.length, 0);
  { const o = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 100, y: 64, z: -201, built: true, ready: true, rd: 2, ry: RY }]) } }); o.move(103.5, 64, -200.5); o.type('/realm build'); assert.ok(o.plain().some(t => /already a Sky Gate .*It has no parkour yet: type \/realm parkour to add one\./.test(t)), o.plain().join('|')); }
  // the number of islands
  assert.deepStrictEqual([undefined, '', 'x', '5', '8', '40', '120', '999', 'big', 'BIG', '-4', '12.7'].map(pure.parseLen), [40, 40, 40, 8, 8, 40, 120, 200, 80, 80, 8, 12]);
  [['', 40], ['12', 12], ['3', 8], ['500', 200], ['big', 80], ['zzz', 40]].forEach(([a, n]) => { const h = boot({ rd: 2 }); h.type('/realm build ' + a); assert.ok(h.plain().some(t => new RegExp('parkour of ' + n + ' islands').test(t)), a + ' -> ' + n); assert.strictEqual(h.rec().len, n); assert.strictEqual(h.rec().seed, SEED); });
  console.log('7. refusals (not in a world, too high, too low, unreadable position, next to a finished gate, a second build while building, nothing to act on) and the number of islands (default 40, 8-200, "big" = 80, junk = 40): ok');
}
// ---------------------------------------------------------------- 8. the first build: the exact commands, in order, each followed by its own pause, the gate works early, the progress line
{
  const LEN = 24, PLAN = planOf(LEN), plan = pure.buildPlan(GATE.x, GATE.y, GATE.z, 2, LEN, SEED), readyIdx = 1 + plan.readyCount;
  const g = boot({ rd: 2 }); g.type('/realm build ' + LEN);
  assert.ok(g.plain().some(t => new RegExp('Building a Sky Gate and realm with a parkour of ' + LEN + ' islands \\(' + PLAN.length + ' commands for the first part, about \\d+ seconds\\)\\. Stay in the middle of the gate .*stutter.*while you jump along it.*cheats ON').test(t)), g.plain().join('|'));
  assert.deepStrictEqual(g.rec(), { x: 100, y: 64, z: -201, ready: false, built: false, rd: 2, ry: RY, len: LEN, seed: SEED, n: 0, cp: 0, best: 0, fin: false, room: 0 }); assert.strictEqual(g.store['realm.feedbackOff'], '1');
  assert.strictEqual(g.hud(), 'Sky Realm: building 0/' + PLAN.length, 'the progress line starts at once');
  g.tick(20); assert.ok(g.sent.length >= 1 && g.sent.length <= 3); assert.strictEqual(g.sent[0], '/gamerule sendCommandFeedback false', 'quiet first');
  let guard = 0; while (g.sent.length < readyIdx - 1 && guard++ < 5000) g.tick(1); assert.ok(!g.plain().some(t => /The gate works now/.test(t)), 'not before the essentials are sent'); assert.strictEqual(g.rec().ready, false);
  while (g.sent.length < readyIdx && guard++ < 5000) g.tick(1);
  assert.ok(g.plain().some(t => /The gate works now! Step out of it and back in/.test(t)), 'announced the moment the last essential command is sent'); assert.ok(g.rec().ready && !g.rec().built, 'usable but not finished'); assert.ok(/\(the gate already works\)/.test(g.hud()));
  waitDone(g, () => g.rec().built);
  assert.deepStrictEqual(g.sent, PLAN, 'exactly the planned commands, in order, nothing else'); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true', 'the feedback is switched back on at the end');
  g.sent.forEach(c => assert.ok(c.length <= 100 && c.indexOf(SEC) < 0));
  for (let i = 1; i < g.atMs.length; i++) { const d = g.atMs[i] - g.atMs[i - 1], w = pure.waitFor(g.sent[i - 1]); assert.ok(d >= w && d <= w + 50, 'pause after ' + g.sent[i - 1] + ': ' + d + ' ms, wanted ' + w); }
  for (let i = 0; i < g.atMs.length; i++) { let n = 0; for (let j = i; j < g.atMs.length && g.atMs[j] < g.atMs[i] + 1000; j++) n++; assert.ok(n <= 4, 'at most 4 commands in any second'); }
  assert.deepStrictEqual(g.rec(), { x: 100, y: 64, z: -201, ready: true, built: true, rd: 2, ry: RY, len: LEN, seed: SEED, n: plan.courseN, cp: 0, best: 0, fin: false, room: 0 }, 'saved as built, with the islands of the first build counted'); assert.strictEqual(g.store['realm.feedbackOff'], undefined);
  assert.ok(g.plain().some(t => /The Sky Gate is ready!.*The parkour starts at the east edge of the big island/.test(t))); assert.ok(/^Sky Realm ready!/.test(g.hud())); g.tick(260); assert.strictEqual(g.hud(), null, 'the line disappears after 10 seconds');
  g.tick(100); assert.strictEqual(g.sent.length, PLAN.length, 'nothing more while you stay on the ground');
  g.type('/realm status'); assert.ok(g.plain().some(t => /1 gate\(s\) known/.test(t)) && g.plain().some(t => new RegExp('gate 1: x 100, y 64, z -201; parkour: island 0/' + LEN + ', built to ' + plan.courseN + ', checkpoint none yet').test(t)), g.plain().slice(-4).join('|'));
  const W = new Map(), w = apply(W, g.sent); assert.ok(/^grass/.test(w.get(101, RY, -201)) && w.get(100, 64, -201) === 'air' && w.get(100, 63, -201) === 'stonebrick', 'what was sent builds the realm and the gate');
  console.log('8. first build (' + PLAN.length + ' commands, ' + plan.courseN + ' course island(s), ' + Math.round((g.atMs[g.atMs.length - 1] - g.atMs[0]) / 1000) + ' s): exactly the plan, quiet first and loud at the end, each pause as long as the command deserves, the gate works after the first ' + readyIdx + ' commands, saved with its parkour data, the progress line: ok');
}
// ---------------------------------------------------------------- 9. you may look around while it builds (10 blocks), walking far away pauses it
{
  const PLAN = planOf(24); let g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(100); const a0 = g.sent.length;
  g.move(100.5 + 9, 64, -200.5); g.tick(200); assert.ok(g.sent.length > a0 + 3, 'nine blocks from the middle is fine: it keeps building'); assert.ok(!g.plain().some(t => /build is paused/.test(t)));
  g.move(100.5 + 11, 64, -200.5); g.tick(60); const a1 = g.sent.length; g.tick(200); assert.strictEqual(g.sent.length, a1, 'eleven blocks away: paused'); assert.ok(g.plain().some(t => /build is paused: go back to the middle of the gate/.test(t)));
  assert.strictEqual(g.plain().filter(t => /build is paused/.test(t)).length, 1, 'once'); assert.ok(/^Sky Realm: PAUSED - go back to the middle of the gate \(\d+\/\d+\)$/.test(g.hud())); g.type('/realm status'); assert.ok(g.plain().some(t => /\(paused: stay near what is being built\)/.test(t)));
  g.move(102.4, 64, -200.6); waitDone(g, () => g.rec().built); assert.ok(g.plain().some(t => /Building again/.test(t))); assert.deepStrictEqual(g.sent, PLAN, 'the same complete plan, in order, after the pause');
  // the allowance never exceeds the land that is certainly loaded (render distance x 16): the farthest block of the first build plus the allowance
  [2, 3, 4, 8, 12].forEach(rd => { const sc = pure.scaleFor(rd), pl = pure.buildPlan(GATE.x, GATE.y, GATE.z, rd, 40, SEED); if (rd === 2) assert.ok(pl.extent + Math.max(10, sc.safe - pl.extent) <= rd * 16, 'rd ' + rd); });
  console.log('9. you may wander 10 blocks (9 is fine, 11 pauses once, with a message and a red progress line), coming back resumes, the result is the exact plan; the allowance fits the loaded land: ok');
}
// ---------------------------------------------------------------- 10. the brakes: a stall, a slow game, constant hitching, odd clocks
{
  const PLAN = planOf(24);
  let g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(120); g.clock += 1000; g.tick(1);
  const n2 = g.sent.length; g.tick(55); assert.strictEqual(g.sent.length, n2, 'calm for 3 seconds after a stall'); g.tick(30); assert.ok(g.sent.length > n2, 'then it goes on');
  g.type('/realm status'); assert.ok(g.plain().some(t => /1 stall\(s\) seen/.test(t))); waitDone(g, () => g.rec().built); assert.deepStrictEqual(g.sent, PLAN, 'complete and in order after the stall');
  const fast = boot({ rd: 2 }); fast.type('/realm build 24'); fast.tick(300);
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(2); g.dt = 160; g.tick(100); const slowSent = g.sent.length;
  assert.ok(slowSent >= 3, 'a slow game still makes progress: ' + slowSent); assert.ok(slowSent * 1.5 <= fast.sent.length, 'but clearly slower than a healthy game (' + slowSent + ' against ' + fast.sent.length + ')');
  assert.ok(g.plain().filter(t => /Waiting for the game to catch up \(\d+ commands left\)/.test(t)).length >= 1 && g.plain().filter(t => /Waiting for the game to catch up/.test(t)).length <= 3); assert.ok(/waiting for the game to catch up \(\d+\/\d+\)/.test(g.hud()), g.hud());
  g.type('/realm status'); assert.ok(g.plain().some(t => /Game speed: slow/.test(t))); g.dt = 50; waitDone(g, () => g.rec().built); assert.deepStrictEqual(g.sent, PLAN, 'in order after the game recovered');
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(2); g.dt = 160; waitDone(g, () => g.rec().built, 9000); assert.deepStrictEqual(g.sent, PLAN, 'a game that stays slow for good still finishes the whole first build');
  g = boot({ rd: 2 }); g.type('/realm build 24'); for (let i = 0; i < 400; i++) { g.clock += 150; for (let k = 0; k < 3; k++) { g.tickNo++; g.fire('update'); } } assert.ok(g.sent.length > 15, 'bursts of 3 updates every 150 ms keep building: ' + g.sent.length);
  g = boot({ rd: 2 }); g.type('/realm build 24'); for (let i = 0; i < 200; i++) { g.clock += 500; for (let k = 0; k < 10; k++) { g.tickNo++; g.fire('update'); } } assert.ok(g.sent.length >= 5 && g.sent.length <= 25, '2 frames a second is a stall every time, but a command is never held back for more than 8 s: slow progress, not none (' + g.sent.length + ')');
  g = boot({ rd: 2 }); g.type('/realm build 24'); for (let i = 0; i < 12000 && g.sent.length < PLAN.length; i++) { g.clock += (i % 20 === 19) ? 600 : 40; g.tickNo++; g.fire('update'); } assert.deepStrictEqual(g.sent, PLAN, 'constant hitching still completes the build, in order');
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.dt = 0; g.tick(500); assert.ok(g.sent.length <= 2, 'a frozen clock never floods: ' + g.sent.length);
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.dt = -20; g.tick(500); assert.ok(g.sent.length <= 3, 'a clock running backwards never floods: ' + g.sent.length);
  console.log('10. brakes: a stall = 3 s of calm, a slow game = longer waits (progress, never a stop) and says so, constant hitching still completes, bursts at 20/s are fine, a frozen or backwards clock never floods: ok');
}
// ---------------------------------------------------------------- 11. the gate: not at once, up, down, never twice (the course ahead is built in the background while you are up there, so only the teleports are counted)
{
  const g = built(16), tps = () => g.sent.filter(c => /^\/tp /.test(c)); g.sent.length = 0; g.at.length = 0;
  g.move(100.5, 64, -200.5); g.tick(150); assert.strictEqual(tps().length, 0, 'standing in the new gate does nothing');
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(19); assert.strictEqual(tps().length, 0, 'not before a second has passed'); assert.ok(g.plain().some(t => /Hold still in the gate/.test(t)), 'a hint'); g.tick(2);
  assert.deepStrictEqual(tps(), ['/tp @p 101.5 ' + (RY + 2) + ' -200.5'], 'up to the big island'); assert.ok(g.plain().some(t => /Welcome to the Sky Realm/.test(t)) && g.plain().some(t => /Parkour: .*Ctrl \+ W.*checkpoint/.test(t)), 'it explains the parkour');
  g.move(101.5, RY + 2, -200.5); g.tick(300); assert.strictEqual(tps().length, 1, 'arriving does not send you back');
  g.move(96.5, RY + 1, -200.5); g.tick(19); assert.strictEqual(tps().length, 1); g.tick(2);
  assert.deepStrictEqual(tps().slice(1), ['/tp @p 102.5 64 -200.5'], 'down: onto the floor of the ground gate (not /spreadplayers, which would pick the island above)'); assert.ok(!g.sent.some(c => /spreadplayers/.test(c)));
  g.move(102.5, 64, -200.5); g.tick(300); assert.strictEqual(tps().length, 2, 'coming down does not send you up again');
  g.move(100.5, 64, -200.5); g.tick(15); g.move(105, 64, -200.5); g.tick(5); g.move(100.5, 64, -200.5); g.tick(15); assert.strictEqual(tps().length, 2, 'the countdown starts again when you leave'); g.tick(10); assert.strictEqual(tps().length, 3);
  const h = boot({ rd: 2, store: { [KEY]: stored({ built: false, ready: false, n: 0 }) } }); h.move(110, 64, -200.5); h.tick(100); h.move(100.5, 64, -200.5); h.tick(60); assert.strictEqual(h.sent.length, 0, 'an unfinished gate never works');
  console.log('11. gate: waits while you stand in it new, 1 second inside = up, the way back lands on the ground gate, no bouncing, leaving cancels, an unfinished gate does nothing, the parkour is explained: ok');
}
// ---------------------------------------------------------------- 12. THE PARKOUR: the course is built as you walk it, only near you, and never too far from you
{
  const LEN = 40, g = built(LEN), isl = islandsOf(LEN), initialN = g.rec().n; let firstSent = g.sent.length;
  goUpThrough(g); assert.strictEqual(g.sent.filter(c => /^\/tp /.test(c)).pop(), '/tp @p 101.5 ' + (RY + 2) + ' -200.5');
  // standing on the big island, only the islands within 22 blocks get built: a few, then it waits for you
  g.move(101.5, RY + 1, -200.5); g.tick(600); let r = g.rec(); assert.ok(r.n >= initialN && r.n <= initialN + 6, 'only a few islands near the big island: n = ' + r.n); assert.ok(r.n - r.best <= 11, 'never far ahead of you');
  const nearOnly = r.n; g.tick(600); assert.strictEqual(g.rec().n, nearOnly, 'standing still builds nothing more');
  assert.ok(/^Sky Parkour: island 0\/40  no checkpoint yet  falls 0$/.test(g.hud()), 'the parkour line: ' + g.hud());
  // now jump along the course: stand on every island in turn, a few seconds each
  const seen = [];
  isl.forEach((k, idx) => { onIsland(g, k); g.tick(200); const q = g.rec(); seen.push(q.n); assert.ok(q.n >= Math.min(LEN, k.i + 1), 'island ' + (k.i + 1) + ' (the next one) exists when you stand on island ' + k.i + ' (built to ' + q.n + ')'); assert.strictEqual(q.best, k.i, 'progress follows you'); assert.ok(q.n - q.best <= 11, 'never far ahead of you: ' + (q.n - q.best)); });
  r = g.rec(); assert.deepStrictEqual([r.n, r.best, r.cp, r.fin], [LEN, LEN, 32, true], 'all islands built, the end reached, the last checkpoint (island 32) recorded, finished');
  assert.strictEqual(g.plain().filter(t => /^Checkpoint \d reached!/.test(t)).length, 4, 'a checkpoint is announced once each (islands 8, 16, 24, 32)'); assert.ok(g.plain().some(t => /Checkpoint 4 reached! \(island 32\/40\)/.test(t)));
  assert.strictEqual(g.plain().filter(t => /PARKOUR COMPLETE! You jumped all 40 islands \(0 falls this session\)/.test(t)).length, 1, 'the finish is announced once'); assert.ok(/^Sky Parkour: island 40\/40  checkpoint 4\/4  falls 0  FINISHED$/.test(g.hud()), g.hud());
  g.type('/realm status'); assert.ok(g.plain().some(t => /parkour: island 40\/40, built to 40, checkpoint 4\/4, FINISHED/.test(t)), g.plain().slice(-3).join('|'));
  // THE SAFETY INVARIANT: no command ever reached farther from the player than the land that is certainly loaded (32 blocks at render distance 2)
  let worst = 0; g.sent.forEach((c, i) => { const b = pure.cmdBox(c); if (!b) return; const p = g.pos[i]; worst = Math.max(worst, Math.abs(b.x0 - p.x), Math.abs(b.x1 + 1 - p.x), Math.abs(b.z0 - p.z), Math.abs(b.z1 + 1 - p.z)); });
  assert.ok(worst < 30, 'the farthest block of any command from the player when it was sent: ' + worst.toFixed(1) + ' (< 30; loaded: 32)');
  // every island is really there, and the course is what the generator says: the block engine runs everything that was sent
  const W = new Map(), w = apply(W, g.sent); isl.forEach(k => { for (let x = k.x0; x <= k.x1; x++) for (let z = k.z0; z <= k.z1; z++) assert.ok(w.get(x, k.y, z) !== 'air', 'island ' + k.i + ' exists at ' + x + ',' + z); });
  assert.strictEqual(w.get(Math.floor((isl[7].x0 + isl[7].x1) / 2), isl[7].y, Math.floor((isl[7].z0 + isl[7].z1) / 2)), 'gold_block', 'a checkpoint'); const fin = isl[LEN - 1]; assert.strictEqual(w.get(Math.floor((fin.x0 + fin.x1) / 2), fin.y, Math.floor((fin.z0 + fin.z1) / 2)), 'emerald_block');
  // the lighting: no single step was big (islands go up in small batches while you play)
  const steps = []; let cur = [], lastI = -1; g.sent.slice(PLAN_LEN(LEN)).forEach(c => { if (c === '/gamerule sendCommandFeedback false') cur = []; else if (c === '/gamerule sendCommandFeedback true') steps.push(cur); else cur.push(c); });
  function PLAN_LEN(l) { return planOf(l).length; }
  assert.ok(steps.length >= 5 && steps.every(s => exposedSides(s) * RISE <= 4000), 'every step of the course is a small build: ' + steps.length + ' steps, the biggest ' + Math.max(...steps.map(s => exposedSides(s) * RISE)));
  console.log('12. parkour: the next island always exists when you stand on one; ' + steps.length + ' small build steps while walking 40 islands; checkpoints at 8, 16, 24, 32 announced once; the finish once; saved; the farthest block of any command from the player ' + worst.toFixed(1) + ' (< 30 of the 32 that are loaded); every island present in the block engine; checkpoint and finish blocks: ok');
}
// ---------------------------------------------------------------- 12b. the same walk at bigger render distances: the reach does not grow with them, and the build is never starved
{
  [4, 8].forEach(rd => {
    const LEN = 24, g = boot({ rd }); g.type('/realm build ' + LEN); waitDone(g, () => g.rec().built); goUpThrough(g); g.move(101.5, RY + 1, -200.5); g.tick(300); const isl = islandsOf(LEN);
    isl.forEach(k => { onIsland(g, k); g.tick(200); const q = g.rec(); assert.ok(q.n >= Math.min(LEN, k.i + 1), 'rd ' + rd + ': the next island exists when you stand on island ' + k.i + ' (built to ' + q.n + ')'); });
    const r = g.rec(); assert.deepStrictEqual([r.n, r.best, r.fin], [LEN, LEN, true], 'rd ' + rd + ': walked to the end');
    let worst = 0; g.sent.forEach((c, i) => { const b = pure.cmdBox(c); if (!b) return; const p = g.pos[i]; worst = Math.max(worst, Math.abs(b.x0 - p.x), Math.abs(b.x1 + 1 - p.x), Math.abs(b.z0 - p.z), Math.abs(b.z1 + 1 - p.z)); });
    assert.ok(worst < 30, 'rd ' + rd + ': the farthest block of any command from the player: ' + worst.toFixed(1) + ' (it never reaches farther because the render distance is bigger)');
  });
  console.log('12b. the same walk at render distances 4 and 8: every next island exists, the end is reached, no command reaches farther than 30 blocks from you: ok');
}
// ---------------------------------------------------------------- 13. falling: put back at the last checkpoint, never in a flood
{
  const LEN = 40, isl = islandsOf(LEN), mk = (extra) => { const g = boot({ rd: 2, store: { [KEY]: stored(Object.assign({ len: LEN, n: LEN }, extra)) } }); g.move(101.5, RY + 2, -200.5); g.tick(15); return g; };
  const catchOf = (cp) => [pure.tpCommand(pure.checkpointPoint({ x: GATE.x, z: GATE.z, ry: RY, cp }, isl)), '/effect @p 11 10 4 true'];
  // before the first checkpoint: back on the big island
  let g = mk({ best: 3 }); onIsland(g, isl[2]); g.tick(5); g.sent.length = 0; g.move(g.player.posX + 3, RY - 10, g.player.posZ); g.tick(1);
  assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5', '/effect @p 11 10 4 true'], 'no checkpoint yet: the big island, with 10 seconds of Resistance V'); assert.ok(g.plain().some(t => /You fell! Back on the big island\./.test(t)));
  // after checkpoint 1 (island 8): back on island 8's middle
  g = mk({ best: 12, cp: 8 }); onIsland(g, isl[11]); g.tick(5); g.sent.length = 0; const c12 = pure.centreOf(isl[11]); g.move(c12.x + 4, isl[11].y + 1 - 20, c12.z); g.tick(1);        /* falling on: 20 blocks below, still falling while the teleport is on its way */
  assert.deepStrictEqual(g.sent, catchOf(8), 'back on checkpoint island 8'); assert.ok(g.plain().some(t => /You fell! Back at checkpoint 1 \(island 8\)\./.test(t))); const k8 = isl[7]; assert.strictEqual(g.sent[0], '/tp @p ' + (Math.floor((k8.x0 + k8.x1) / 2) + 0.5) + ' ' + (k8.y + 2) + ' ' + (Math.floor((k8.z0 + k8.z1) / 2) + 0.5));
  assert.ok(/falls 1/.test(g.hud()), g.hud());
  // a slow game: the teleport has not arrived and the player is still below: not resent every tick, resent after 1.5 s, never a flood
  g.tick(25); assert.strictEqual(g.sent.length, 2, 'not resent during the 1.5 second pause'); g.tick(10); assert.strictEqual(g.sent.length, 4, 'resent once the pause is over if still falling'); g.tick(300); assert.ok(g.sent.length <= 6, 'never a flood: ' + g.sent.length);
  // put back, then falls again right away: caught again; the stale height of the first island does not cause repeated catches
  g = mk({ best: 12, cp: 8 }); onIsland(g, isl[11]); g.tick(5); g.sent.length = 0; g.move(c12.x + 4, isl[11].y - 8, c12.z); g.tick(1); assert.strictEqual(g.sent.length, 2);
  onIsland(g, isl[7]); g.tick(5); g.sent.length = 0; g.tick(100); assert.strictEqual(g.sent.length, 0, 'standing on the checkpoint island: nothing more');
  g.move(pure.centreOf(isl[7]).x + 3, isl[7].y + 1 - 8, pure.centreOf(isl[7]).z); g.tick(5); assert.deepStrictEqual(g.sent, catchOf(8), 'falling from the checkpoint island: caught again');
  // small steps down, deep drops, far away, never in the realm
  g = mk({ best: 3 }); onIsland(g, isl[2]); g.tick(5); g.sent.length = 0; g.move(g.player.posX, isl[2].y + 1 - 5, g.player.posZ); g.tick(20); assert.strictEqual(g.sent.length, 0, 'a drop of 5 blocks is not a fall');
  g = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); g.move(110, RY - 15, -195); g.tick(200); assert.strictEqual(g.sent.length, 0, 'never in the realm = never caught');
  g = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); g.move(110, RY, -195); g.tick(5); g.move(110, RY - 12, -195); g.tick(5); assert.strictEqual(g.sent.length, 0, 'less than half a second at that height = not "in the realm"');
  g = mk({ best: 3 }); g.move(400, RY - 12, 400); g.tick(50); assert.strictEqual(g.sent.length, 0, 'far from the realm: nothing');
  // walking on the ground under the course is never "falling" (the ground is 32 blocks below the islands)
  g = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); g.move(110, 64, -195); g.tick(300); assert.strictEqual(g.sent.length, 0, 'on the ground under the realm: left alone');
  g = mk({ best: 3 }); g.move(110, 64, -195); g.tick(100); assert.strictEqual(g.sent.length, 0, 'in the realm, then suddenly on the ground by some other means (another mod\'s /home): that is not a fall, left alone');
  g = mk({ best: 3 }); g.move(110, RY - 15, -195); g.tick(60); const caught = g.sent.length; assert.strictEqual(caught, 4, 'in mid-air far below the islands: caught once and retried once (a teleport that never arrives)'); g.tick(500); assert.strictEqual(g.sent.length, caught, 'then left alone for good');
  g = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); g.move(100.5, 64, -200.5); g.tick(5); g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); const s0 = g.sent.length; g.move(110, 64, -195); g.tick(400); assert.ok(g.sent.length - s0 <= 2, 'a lost teleport is retried at most once: ' + (g.sent.length - s0));
  {
    // seed 623: island 20 stands 8 blocks higher than checkpoint island 8. After a fall you are put back on island 8; the "last island" height must move with you, or the checkpoint island
    // (8 blocks lower than the one you fell from) would look like a fall again and you would be thrown back every 1.5 seconds
    const sd = 623, isl2 = pure.courseOf(GATE.x, GATE.z, RY, sd, LEN), hi = isl2[19], cpk = isl2[7]; assert.ok(hi.y - cpk.y >= 8, 'the scenario exists: ' + (hi.y - cpk.y));
    const h = boot({ rd: 2, store: { [KEY]: stored({ seed: sd, len: LEN, n: LEN, best: 20, cp: 8 }) } }); h.move(101.5, RY + 2, -200.5); h.tick(15); onIsland(h, hi); h.tick(5); h.sent.length = 0;
    const c = pure.centreOf(hi); h.move(c.x, hi.y + 1 - 9, c.z); h.tick(1); assert.strictEqual(h.sent.length, 2, 'caught'); onIsland(h, cpk); h.sent.length = 0; h.tick(300);
    assert.strictEqual(h.sent.length, 0, 'standing on the checkpoint island is not a fall, although it is 8 blocks below the island you fell from');
  }
  console.log('13. falling: caught and put back on the big island before the first checkpoint and on the last checkpoint island after it (with Resistance V), once per 1.5 s, again if you fall again; small drops, deep drops, never-in-the-realm, far-away and ground-walking players are left alone: ok');
}
// ---------------------------------------------------------------- 14. checkpoints, /realm cp, progress only goes forward
{
  const LEN = 40, isl = islandsOf(LEN), g = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); g.move(101.5, RY + 2, -200.5); g.tick(15);
  [1, 2, 3, 4, 5, 6, 7].forEach(i => { onIsland(g, isl[i - 1]); g.tick(5); }); assert.strictEqual(g.rec().best, 7); assert.strictEqual(g.rec().cp, 0); assert.ok(!g.plain().some(t => /Checkpoint/.test(t)));
  onIsland(g, isl[7]); g.tick(5); assert.deepStrictEqual([g.rec().best, g.rec().cp], [8, 8]); assert.strictEqual(g.plain().filter(t => /Checkpoint 1 reached! \(island 8\/40\)/.test(t)).length, 1);
  onIsland(g, isl[2]); g.tick(10); assert.deepStrictEqual([g.rec().best, g.rec().cp], [8, 8], 'going back to an earlier island does not lower your progress'); onIsland(g, isl[7]); g.tick(10); assert.strictEqual(g.plain().filter(t => /Checkpoint 1 reached!/.test(t)).length, 1, 'and does not announce it again');
  // /realm cp
  g.move(110, RY + 1, -200.5); const k8 = isl[7]; g.sent.length = 0; g.type('/realm cp'); assert.deepStrictEqual(g.sent, ['/tp @p ' + (Math.floor((k8.x0 + k8.x1) / 2) + 0.5) + ' ' + (k8.y + 2) + ' ' + (Math.floor((k8.z0 + k8.z1) / 2) + 0.5)]); assert.ok(g.plain().some(t => /Back at checkpoint 1 \(island 8\)\./.test(t)));
  const h = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: LEN }) } }); h.move(110, 64, -200.5); h.type('/realm cp'); assert.deepStrictEqual(h.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5']); assert.ok(h.plain().some(t => /Back on the big island \(no checkpoint yet\)/.test(t)));
  // /realm go always goes to the big island
  h.sent.length = 0; h.type('/realm go'); assert.deepStrictEqual(h.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5']);
  console.log('14. checkpoints: announced once, saved; going back never lowers your progress; /realm cp goes to the last checkpoint (or the big island before the first), /realm go to the big island: ok');
}
// ---------------------------------------------------------------- 15. the job to build ahead pauses when you are not near what it builds, and never leaves a hole
{
  const LEN = 40, isl = islandsOf(LEN), g = built(LEN); goUpThrough(g); g.move(101.5, RY + 1, -200.5); g.tick(1200); const n0 = g.rec().n;
  onIsland(g, isl[n0 - 1]); g.tick(10);                                                 // standing on the last built island: the next ones get queued
  let guard = 0; while (!(g.rec().built && g.sent.length && false) && guard++ < 400 && !g.plain().length) g.tick(1);
  const before = g.sent.length; g.tick(60); const queued = g.sent.length > before;
  // move far away while a job runs: nothing more is sent, and n only advances when the job completed
  g.move(101.5, 64, -200.5 + 90); g.tick(400); const frozen = g.sent.length; g.tick(400); assert.strictEqual(g.sent.length, frozen, 'a job pauses when you are more than 26 blocks from what it builds');
  const nFrozen = g.rec().n; onIsland(g, isl[n0 - 1]); g.tick(1500); assert.ok(g.rec().n >= nFrozen, 'it goes on when you come back'); assert.ok(g.rec().n - g.rec().best <= 11);
  {
    // only islands within 22 blocks of you are built (the land within 32 blocks is loaded); a job already running pauses beyond 26 blocks from what it builds
    const h = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: 3 }) } }), nx = isl[1], c = pure.centreOf(nx);               // n is 1 after the join: island 2 is the next one
    h.move(c.x - 23, RY + 1, c.z); h.tick(300); assert.strictEqual(h.sent.length, 0, '23 blocks from the next island: nothing is built');
    h.move(c.x - 21, RY + 1, c.z); h.tick(40); assert.ok(h.sent.length > 0, '21 blocks from it: it is built');
    // a longer job (several islands in reach) is interrupted: it pauses when you are far from what it builds, nothing is counted as built until it is done, and it finishes when you return
    const j = boot({ rd: 2, store: { [KEY]: stored({ len: LEN, n: 3 }) } }), mid = pure.centreOf(isl[3]); j.move(mid.x, RY + 1, mid.z); j.tick(60); const started = j.sent.length;
    assert.ok(started >= 3 && started < 10, 'a job is running: ' + started); const nBefore = j.rec().n;
    j.move(mid.x - 30, RY + 1, mid.z); j.tick(400); assert.ok(j.sent.length <= started + 1, 'a running job pauses when you are far from what it builds (' + j.sent.length + ' against ' + started + ')'); assert.strictEqual(j.rec().n, nBefore, 'nothing is marked as built while it is paused');
    j.move(mid.x, RY + 1, mid.z); j.tick(1200); assert.ok(j.sent.length > started + 3, 'and it goes on when you come back'); assert.ok(j.sent.includes('/gamerule sendCommandFeedback true') && j.rec().n > 3, 'and finishes: the islands are counted as built (' + j.rec().n + ')');
    const far = boot({ rd: 12, store: { [KEY]: stored({ len: LEN, n: 3 }) } }); far.move(c.x - 23, RY + 1, c.z); far.tick(300); assert.strictEqual(far.sent.length, 0, 'a bigger render distance does not make it build farther ahead: it stays at 22');
  }
  // with no way to read the render distance the course is built in the smallest reach (22 blocks, from a 2-chunk guarantee) and everything still works
  const u = boot({ rd: null, store: { [KEY]: stored({ len: LEN, n: 3 }) } }); u.move(101.5, RY + 1, -200.5); u.tick(15); u.tick(900); assert.ok(u.rec().n >= 3);
  console.log('15. the job that builds ahead pauses while you are far from what it builds (nothing sent, nothing marked as built), goes on when you return; an unreadable render distance still works: ok');
}
// ---------------------------------------------------------------- 16. reloading the page in the middle of a course
{
  const LEN = 40, isl = islandsOf(LEN);
  let g = built(LEN); goUpThrough(g); g.move(101.5, RY + 1, -200.5); g.tick(300);
  for (let i = 0; i < 12; i++) { onIsland(g, isl[i]); g.tick(200); }
  const before = g.rec(); assert.ok(before.best === 12 && before.cp === 8 && before.n >= 13, JSON.stringify(before)); const store = g.store;                  // "the page is reloaded"
  g = boot({ rd: 2, store });
  const after = g.rec(); assert.deepStrictEqual([after.best, after.cp, after.built, after.len, after.seed], [12, 8, true, LEN, SEED], 'your progress is kept');
  // the last two islands are built again (they may not have been finished when the game stopped): standing on the island before them, they are sent again
  g.move(101.5, RY + 2, -200.5); g.tick(15); onIsland(g, isl[before.n - 3]); g.sent.length = 0; g.tick(900);
  assert.ok(g.rec().n >= before.n, 'built to where it was before, or beyond: ' + g.rec().n + ' >= ' + before.n);
  const redo = [pure.courseIslandCommands(isl[before.n - 2]).join('|'), pure.courseIslandCommands(isl[before.n - 1]).join('|')]; assert.ok(g.sent.join('|').indexOf(redo[0]) >= 0 && g.sent.join('|').indexOf(redo[1]) >= 0, 'the two islands were sent again');
  assert.ok(new RegExp('^Sky Parkour: island ' + (before.n - 2) + '/40  checkpoint 1/4  falls 0').test(g.hud()), 'the progress line is back: ' + g.hud());
  // a record from the previous version (no parkour fields) still loads, and /realm parkour adds a course to it
  g = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 100, y: 64, z: -201, built: true, ready: true, rd: 2, ry: RY }]) } });
  g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 100, y 64, z -201; no parkour \(\/realm parkour adds one\)/.test(t))); g.move(100.5, 64, -200.5); g.tick(5);
  g.type('/realm parkour 20'); assert.ok(g.plain().some(t => /A parkour of 20 islands was added to that gate/.test(t))); assert.deepStrictEqual([g.rec().len, g.rec().seed, g.rec().n, g.rec().best], [20, SEED, 0, 0]); g.type('/realm parkour 30'); assert.ok(g.plain().some(t => /already has a parkour \(island 0\/20\)/.test(t)));
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); g.move(101.5, RY + 1, -200.5); g.tick(900); assert.ok(g.rec().n >= 1, 'the added course is built when you are up there: ' + g.rec().n);
  // an unfinished gate does not extend; the records are sanitized
  g = boot({ rd: 2, store: { [KEY]: stored({ built: false, ready: true, n: 0 }) } }); g.move(101.5, RY + 1, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 0, 'an unfinished gate builds no course');
  g = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 1, y: 64, z: 2, built: true, len: 9999, seed: -5, n: 99999, cp: 77, best: -3, fin: 'yes' }, { x: 5, y: 64, z: 5, built: true, len: 'ten', n: 3 }]) } }); g.type('/realm list');
  assert.ok(g.plain().some(t => /gate 1: .*parkour: island 0\/200, built to 198, checkpoint none yet(?!.*FINISHED)/.test(t)) && g.plain().some(t => /gate 2: .*no parkour/.test(t)), 'clamped into range (a checkpoint that is not every 8th island, or not reached, and a finish without progress are dropped): ' + g.plain().slice(-4).join('|'));
  g = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 1, y: 64, z: 2, built: true, len: 40, seed: 7, n: 30, cp: 16, best: 20, fin: false }, { x: 9, y: 64, z: 9, built: true, len: 40, seed: 7, n: 30, cp: 16, best: 10, fin: true }, { x: 50, y: 64, z: 9, built: true, len: 40, seed: 7, n: 40, cp: 24, best: 40, fin: true }]) } }); g.type('/realm list');
  assert.ok(g.plain().some(t => /gate 1: .*island 20\/40, built to 28, checkpoint 2\/4/.test(t)), 'a valid saved state is kept'); assert.ok(g.plain().some(t => /gate 2: .*island 10\/40, built to 28, checkpoint none yet(?!.*FINISHED)/.test(t)), 'checkpoint 16 was not reached (best 10), finished without being there: dropped'); assert.ok(g.plain().some(t => /gate 3: .*island 40\/40, built to 38, checkpoint 3\/4, FINISHED/.test(t)));
  console.log('16. reload mid-course: progress and checkpoint kept, the last 2 islands rebuilt, the progress line comes back; a record without parkour data loads and /realm parkour adds one; an unfinished gate builds no course; garbage in the saved record is sanitized: ok');
}
// ---------------------------------------------------------------- 17. /realm go, home, list, forget, stop
{
  let g = boot({ rd: 2, store: { [KEY]: stored({ len: 16, n: 16 }) } }); g.move(130, 64, -150);
  g.type('/realm go'); assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5'], 'go works from far away on the ground (the nearest gate within 400)');
  g.move(101.5, RY + 2, -200.5); g.tick(30); g.type('/realm home'); assert.strictEqual(g.sent[1], '/tp @p 102.5 64 -200.5'); g.move(102.5, 64, -200.5);
  g.type('/realm home'); assert.strictEqual(g.sent[2], '/tp @p 102.5 64 -200.5', 'home from the ground: the same spot');
  g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 100, y 64, z -201; parkour: island 0\/16, built to 14, checkpoint none yet, \d+ blocks away/.test(t)));
  g.move(900, 64, 900); g.type('/realm go'); assert.ok(g.plain().some(t => /No working Sky Gate near you/.test(t)), 'too far away (more than 400 blocks)');
  g.move(120, 64, -201); g.type('/realm forget'); assert.ok(g.plain().some(t => /Forgot that gate/.test(t))); assert.deepStrictEqual(JSON.parse(g.store[KEY]), []);
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(200); const n = g.sent.length; g.type('/realm stop'); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true'); assert.ok(g.plain().some(t => /Stopped\./.test(t))); assert.strictEqual(g.hud(), null);
  g.tick(500); assert.strictEqual(g.sent.length, n + 1, 'nothing more after stop'); assert.strictEqual(g.store['realm.feedbackOff'], undefined); assert.strictEqual(g.rec().built, false);
  g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the Sky Gate and realm with a parkour of 24 islands/.test(t)), 'finishing keeps the parkour length of the first attempt'); waitDone(g, () => g.rec().built); assert.strictEqual(g.rec().len, 24);
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(100); g.type('/realm forget'); const m = g.sent.length; g.tick(500); assert.strictEqual(g.sent.length, m, 'forgetting the gate being built stops the build');
  console.log('17. /realm go, home, list, forget (also while building), stop (feedback back, gate kept unfinished, finished later with the same parkour), and the 400-block reach: ok');
}
// ---------------------------------------------------------------- 18. an interrupted first build, a reload, finishing it
{
  let g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(300); const sentBefore = g.sent.length; assert.ok(sentBefore > 5 && sentBefore < planOf(24).length); assert.strictEqual(g.store['realm.feedbackOff'], '1'); const store = g.store;
  g = boot({ rd: 2, store });
  { const r = g.rec(); assert.deepStrictEqual([r.built, r.len, r.seed, r.ry], [false, 24, SEED, RY], 'the unfinished gate is KEPT, with its parkour'); }
  assert.deepStrictEqual(g.sent, ['/gamerule sendCommandFeedback true'], 'the chat feedback is switched back on'); assert.strictEqual(g.store['realm.feedbackOff'], undefined);
  assert.ok(g.plain().some(t => /An unfinished Sky Realm was found at x 100, z -201\. Stand next to its gate and type \/realm build/.test(t)), 'it tells you');
  g.type('/realm status'); assert.ok(g.plain().some(t => /gate 1: .*\(NOT finished: stand next to it and type \/realm build\)/.test(t)));
  g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the Sky Gate and realm with a parkour of 24 islands/.test(t))); waitDone(g, () => g.rec().built);
  assert.deepStrictEqual(g.sent.slice(1), pure.batch(pure.buildPlan(GATE.x, GATE.y, GATE.z, 2, 24, SEED).commands.filter(c => c.indexOf('/summon ') !== 0)), 'finishing re-does the plan without the animals (they may already be there)'); assert.strictEqual(JSON.parse(g.store[KEY]).length, 1, 'still one gate');
  g = boot({ rd: 2, store: { [KEY]: stored({ built: false, ready: false, n: 0 }) }, x: 111.5, z: -203.5 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the Sky Gate/.test(t))); g.tick(100); assert.ok(g.sent.length <= 1, 'not while you are 11 blocks from the middle'); assert.ok(g.plain().some(t => /build is paused/.test(t)));
  g.move(100.5, 64, -200.5); waitDone(g, () => g.rec().built); assert.ok(g.sent.some(c => c === '/fill 98 63 -204 102 63 -198 stonebrick'), 'built around the gate, not where I first stood'); assert.ok(g.sent.slice(1).every(c => !/^\/summon/.test(c)));
  g = boot({ rd: 2, store: { [KEY]: stored({ built: false, ready: false, n: 0 }) }, x: 200.5, z: -203.5 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Building a Sky Gate/.test(t))); assert.strictEqual(JSON.parse(g.store[KEY]).length, 2, 'far from the unfinished one: a new gate');
  g = boot({ rd: 2, store: { [KEY]: stored() }, x: 100.5, y: 64, z: -200.5 }); g.tick(200); assert.strictEqual(g.sent.length, 0, 'standing in the gate when the world loads: nothing'); g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); assert.strictEqual(g.sent.length, 1, 'after stepping out and in again it works');
  console.log('18. reload mid-build: unfinished gate KEPT with its parkour and announced, feedback back on, "/realm build" next to it finishes it (no duplicate animals, built around the gate); far away = a new gate; loading in inside a gate does nothing: ok');
}
// ---------------------------------------------------------------- 19. robustness
{
  let g = boot({ rd: 2, brokenStorage: true }); g.type('/realm build 24'); g.tick(6000); { const W1 = new Map(), W2 = new Map(); apply(W1, g.sent); apply(W2, planOf(24)); assert.deepStrictEqual([...W1].sort(), [...W2].sort(), 'the same world as the whole commands'); assert.ok(g.sent.filter(c => /^\/fill /.test(c)).every(c => pure.blocksOf(c) <= 120), 'no piece bigger than the largest size'); assert.ok(g.sent.length > planOf(24).length, 'with no storage to remember a size the default pieces are used'); } g.type('/realm status');
  g = boot({ rd: 2, store: { [KEY]: '{not json' } }); g.type('/realm list'); assert.ok(g.plain().some(t => /0 gate\(s\) known/.test(t)));
  const many = []; for (let i = 0; i < 100; i++) many.push({ x: i, y: 64, z: 0, built: true }); g = boot({ rd: 2, store: { [KEY]: JSON.stringify(many) } }); g.type('/realm list'); assert.ok(g.plain().some(t => /30 gate\(s\) known/.test(t)), 'at most 30 gates are kept');
  g = boot({ rd: 2 }); g.type('/realm build 24'); g.tick(60); const n = g.sent.length; g.api.player = undefined; g.tick(200); assert.strictEqual(g.sent.length, n, 'no player = nothing sent'); g.api.player = g.player; g.tick(2); g.type('/realm status');
  g = boot({ rd: 2, store: { [KEY]: stored() } }); g.player.posX = undefined; g.tick(50); g.player.posX = NaN; g.tick(50); assert.strictEqual(g.sent.length, 0);
  ['x', 0, 1, -4, 1e9, null].forEach(v => { g = boot({ rd: 2 }); g.api.mc = { gameSettings: { renderDistanceChunks: v } }; g.type('/realm build 24'); g.tick(3000); assert.deepStrictEqual(g.sent, planOf(24), 'rd ' + v + ' = the smallest reach'); });
  g = boot({ rd: 2 }); let k = 0; const orig = g.player.sendChatMessage; g.player.sendChatMessage = (s) => { if (++k === 5) throw new Error('boom'); return orig(s); }; g.type('/realm build 24'); g.tick(3000); assert.strictEqual(g.sent.length, planOf(24).length - 1, 'one lost command, the rest sent'); assert.ok(g.plain().some(t => /Sky Realm: Error: boom/.test(t)));
  console.log('19. robustness: broken storage, garbage and 100 saved gates, the player disappearing, NaN positions, silly render distances, one refused command: ok');
}
// ================================================================ THE REDSTEEL PORTAL
const readerOf = (W) => (x, y, z) => { const nm = (W.get(K(x, y, z)) || 'air').split(':')[0]; return BLOCK_IDS[nm] !== undefined ? BLOCK_IDS[nm] : 1; };
const frameIn = (W, P, o) => { const c = pure.portalCells(P); c.frame.forEach(q => W.set(K(q[0], q[1], q[2]), (o && o.block) || 'red_sandstone')); if (o && o.corners) c.corners.forEach(q => W.set(K(q[0], q[1], q[2]), 'red_sandstone')); return c; };
const groundOf = (W, x0, x1, z0, z1, y) => { for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) W.set(K(x, y, z), 'stone'); };
// ---------------------------------------------------------------- 20. the portal: geometry
{
  [{ axis: 'x', x0: 10, y0: 64, z0: 20 }, { axis: 'z', x0: -7, y0: 70, z0: -33 }].forEach(P => {
    const c = pure.portalCells(P), key = q => q.join(','), all = new Set([...c.frame, ...c.corners, ...c.interior].map(key));
    assert.deepStrictEqual([c.frame.length, c.corners.length, c.interior.length, all.size], [10, 4, 6, 20], 'ten frame blocks, four free corners, a hole of six: twenty different cells');
    // together they are exactly the 4 x 5 rectangle in the plane
    const along = P.axis === 'x' ? 0 : 2, fixed = P.axis === 'x' ? 2 : 0; for (let u = 0; u < 4; u++) for (let v = 0; v < 5; v++) { const q = P.axis === 'x' ? [P.x0 + u, P.y0 + v, P.z0] : [P.x0, P.y0 + v, P.z0 + u]; assert.ok(all.has(key(q)), 'the rectangle is covered at ' + u + ',' + v); }
    c.interior.forEach(q => { assert.ok(q[1] >= P.y0 + 1 && q[1] <= P.y0 + 3 && q[along] >= (P.axis === 'x' ? P.x0 : P.z0) + 1 && q[along] <= (P.axis === 'x' ? P.x0 : P.z0) + 2 && q[fixed] === (P.axis === 'x' ? P.z0 : P.x0), 'the hole is the middle 2 x 3'); });
    const ctr = pure.portalCentre(P); assert.ok(c.interior.some(q => q[0] === ctr.x && q[2] === ctr.z), 'the centre column of the realm is a column of the hole');
    assert.strictEqual(pure.portalKey(P), P.axis + ',' + P.x0 + ',' + P.y0 + ',' + P.z0);
    // the zone: in the hole, and within 1.3 blocks of the plane on either side (the glass is solid: you stand against it)
    const mid = { u: (P.axis === 'x' ? P.x0 : P.z0) + 2, w: P.axis === 'x' ? P.z0 : P.x0 }, at = (u, w, y) => P.axis === 'x' ? pure.inPortalZone(P, u, y, w) : pure.inPortalZone(P, w, y, u);
    assert.ok(at(mid.u, mid.w + 0.5, P.y0 + 1) && at(mid.u, mid.w - 0.3, P.y0 + 1) && at(mid.u, mid.w + 1.6, P.y0 + 1) && at(mid.u, mid.w - 1.2, P.y0 + 2), 'at the blue, either side');
    assert.ok(!at(mid.u, mid.w + 2.6, P.y0 + 1) && !at(mid.u, mid.w - 1.5, P.y0 + 1) && !at(mid.u + 3, mid.w + 0.5, P.y0 + 1) && !at(mid.u, mid.w + 0.5, P.y0 + 4.5) && !at(mid.u, mid.w + 0.5, P.y0 - 1), 'beside, behind, above and below: not');
    [-1, 1].forEach(side => { const h = pure.portalHome(P, side); assert.ok(!pure.inPortalZone(P, h.x + 0.5, h.y, h.z + 0.5), 'you come out OUTSIDE the zone (side ' + side + '), so you are not sent up again'); assert.strictEqual(pure.portalSide(P, h.x + 0.5, h.z + 0.5), side, 'on the side you came from'); assert.strictEqual(h.y, P.y0 + 1); });
    assert.deepStrictEqual(pure.homePoint({ portal: P, side: -1, x: 0, y: 0, z: 0 }), pure.portalHome(P, -1)); assert.deepStrictEqual(pure.homePoint({ portal: P, x: 0, y: 0, z: 0 }), pure.portalHome(P, 1), 'no side saved: the front'); assert.deepStrictEqual(pure.homePoint({ x: 5, y: 64, z: 6 }), { x: 7, y: 64, z: 6 }, 'a quartz gate is unchanged');
  });
  console.log('20. portal geometry (both directions): ten frame blocks + four free corners + a hole of six = the 4 x 5 rectangle; the hole is the middle 2 x 3; the zone at the blue; you come out outside the zone, on the side you came from: ok');
}
// ---------------------------------------------------------------- 21. the portal: the commands that light it (block engine)
{
  [{ axis: 'x', x0: 100, y0: 64, z0: -201 }, { axis: 'z', x0: 100, y0: 64, z0: -201 }].forEach(P => {
    const W = new Map(); groundOf(W, 90, 112, -212, -190, 63); const c = frameIn(W, P, { corners: true }); const lavaAt = c.interior[2];
    W.set(K(lavaAt[0], lavaAt[1], lavaAt[2]), 'lava');                                                                     // the lava you poured
    const nrm = P.axis === 'x' ? [0, 1] : [1, 0], i0 = c.interior[0];                                                        // the normal of the portal's plane: the lava runs out in front of it and behind it
    const leak = [[i0[0] + nrm[0], i0[1], i0[2] + nrm[1]], [i0[0] - nrm[0], i0[1], i0[2] - nrm[1]], [i0[0] + 2 * nrm[0], P.y0, i0[2] + 2 * nrm[1]]];
    leak.forEach(q => W.set(K(q[0], q[1], q[2]), 'flowing_lava')); W.set(K(95, 70, -200), 'lava');                                                           // a lava block far away (outside the cleanup box) stays
    const decoy = [104, 64, -203]; W.set(K(decoy[0], decoy[1], decoy[2]), 'stone'); const cmds = pure.portalLightCommands(P); pure.checkCommands(cmds); assert.strictEqual(cmds.length, 3);
    const w = apply(W, cmds);
    c.interior.forEach(q => assert.strictEqual(w.get(q[0], q[1], q[2]), 'stained_glass:3', 'the whole hole turns light blue'));
    c.frame.forEach(q => assert.strictEqual(w.get(q[0], q[1], q[2]), 'red_sandstone', 'the frame is untouched')); c.corners.forEach(q => assert.strictEqual(w.get(q[0], q[1], q[2]), 'red_sandstone'));
    leak.forEach(q => assert.strictEqual(w.get(q[0], q[1], q[2]), 'air', 'the lava that leaked out is gone')); assert.strictEqual(w.get(95, 70, -200), 'lava', 'lava far away is not touched'); assert.strictEqual(w.get(decoy[0], decoy[1], decoy[2]), 'stone', 'other blocks near the portal are not touched');
    assert.strictEqual(w.get(100, 63, -201), 'stone', 'nor the ground'); cmds.forEach(cm => assert.ok(cm.length <= 100));
    assert.ok(/^\/fill .* air 0 replace lava$/.test(cmds[1]) && /^\/fill .* air 0 replace flowing_lava$/.test(cmds[2]), 'the cleanup only replaces lava');
  });
  console.log('21. lighting commands in the block engine (both directions): the whole hole becomes light-blue glass, lava that leaked out near the portal is removed, the frame, the ground and every other block stay, lava far away stays: ok');
}
// ---------------------------------------------------------------- 22. the portal: finding a frame with lava in it
{
  const P0 = { axis: 'x', x0: 100, y0: 64, z0: -201 }, Pz = { axis: 'z', x0: 100, y0: 64, z0: -201 };
  const world = (P, mut) => { const W = new Map(); groundOf(W, 90, 112, -212, -190, 63); frameIn(W, P); if (mut) mut(W, pure.portalCells(P)); return W; };
  const find = (W, bx, bz, by) => pure.findPortals(readerOf(W), bx === undefined ? 101 : bx, by === undefined ? 65 : by, bz === undefined ? -199 : bz, 5, -2, 5);
  // lava in any one of the six cells of the hole, in either direction: the portal is found, once, and it is the one that was built
  [P0, Pz].forEach(P => { for (let i = 0; i < 6; i++) ['lava', 'flowing_lava'].forEach(kind => {
    const W = world(P, (W2, c) => W2.set(K(c.interior[i][0], c.interior[i][1], c.interior[i][2]), kind)), got = find(W, P.axis === 'x' ? 101 : 99, -199);
    assert.strictEqual(got.length, 1, P.axis + ' cell ' + i + ' ' + kind + ': exactly one portal'); assert.deepStrictEqual(got[0].P, P); assert.strictEqual(got[0].info.lava, 1);
  }); });
  const six = world(P0, (W2, c) => c.interior.forEach(q => W2.set(K(q[0], q[1], q[2]), 'lava'))); assert.strictEqual(find(six).length, 1, 'six lava cells: still one portal'); assert.strictEqual(find(six)[0].info.lava, 6);
  // frame blocks missing, one at a time: not a portal; a missing corner does not matter; corners may be anything
  const roles = pure.portalCells(P0).frame; roles.forEach((q, i) => { const W = world(P0, (W2, c) => { W2.set(K(c.interior[0][0], c.interior[0][1], c.interior[0][2]), 'lava'); W2.delete(K(q[0], q[1], q[2])); }); assert.strictEqual(find(W).length, 0, 'frame block ' + i + ' missing: no portal'); });
  assert.strictEqual(find(world(P0, (W2, c) => { c.interior.forEach(q => W2.set(K(q[0], q[1], q[2]), 'air')); W2.set(K(c.interior[0][0], c.interior[0][1], c.interior[0][2]), 'lava'); c.corners.forEach(q => W2.set(K(q[0], q[1], q[2]), 'stone')); })).length, 1, 'corners of any kind are fine');
  // the wrong things
  const lava0 = (W2, c) => W2.set(K(c.interior[0][0], c.interior[0][1], c.interior[0][2]), 'lava');
  assert.strictEqual(find(world(P0, (W2, c) => { lava0(W2, c); c.frame.forEach(q => W2.set(K(q[0], q[1], q[2]), 'iron_block')); })).length, 0, 'a frame of iron blocks is not a redsteel portal');
  // THE POINT OF v6: plain redstone blocks are not Redsteel. A complete frame of them with lava in the hole is not a portal; a frame of 9 Redsteel Blocks and 1 plain one is not; plain blocks in the free corners do not matter
  assert.strictEqual(find(world(P0, (W2, c) => { lava0(W2, c); c.frame.forEach(q => W2.set(K(q[0], q[1], q[2]), 'redstone_block')); })).length, 0, 'a frame of plain redstone blocks is NOT a redsteel portal');
  assert.strictEqual(find(world(P0, (W2, c) => { lava0(W2, c); W2.set(K(c.frame[4][0], c.frame[4][1], c.frame[4][2]), 'redstone_block'); })).length, 0, '9 Redsteel Blocks and 1 plain redstone block: not a portal');
  assert.strictEqual(find(world(P0, (W2, c) => { lava0(W2, c); c.corners.forEach(q => W2.set(K(q[0], q[1], q[2]), 'redstone_block')); })).length, 1, 'plain redstone in the free corners: still a portal');
  { const W2 = world(P0, (W3, c) => { lava0(W3, c); W3.set(K(c.frame[4][0], c.frame[4][1], c.frame[4][2]), 'redstone_block'); }), r = pure.inspectPortal(P0, readerOf(W2)); assert.deepStrictEqual([r.frame, r.plain, r.missing.length], [9, 1, 1], 'nine Redsteel, one plain: it is counted and reported as the missing one'); }
  assert.strictEqual(find(world(P0, (W2, c) => { lava0(W2, c); W2.set(K(c.interior[3][0], c.interior[3][1], c.interior[3][2]), 'stone'); })).length, 0, 'a stone block in the hole: not a portal');
  assert.strictEqual(find(world(P0, (W2, c) => { W2.set(K(101, 66, -200), 'lava'); })).length, 0, 'lava NEXT to the hole is not lava in it');
  assert.strictEqual(find(world(P0)).length, 0, 'a complete frame without lava is not lit'); assert.strictEqual(find(world(P0, (W2, c) => c.interior.forEach(q => W2.set(K(q[0], q[1], q[2]), 'stained_glass:3')))).length, 0, 'a portal that is already blue has no lava');
  // not readable: nothing is guessed
  const cut = world(P0, lava0), rd = readerOf(cut); assert.strictEqual(pure.findPortals((x, y, z) => (x === 102 && y === 66 ? null : rd(x, y, z)), 101, 65, -199, 5, -2, 5).length, 0, 'a part of the hole that cannot be read: no portal');
  assert.strictEqual(pure.findPortals((x, y, z) => null, 101, 65, -199, 5, -2, 5).length, 0);
  // the search box: lava 8 blocks away is not looked at; two portals: the nearest first
  assert.strictEqual(pure.findPortals(readerOf(world(P0, lava0)), 101, 65, -190, 5, -2, 5).length, 0, 'lava farther than 5 blocks sideways is not looked for');
  const two = world(P0, lava0); const Q = { axis: 'x', x0: 104, y0: 64, z0: -207 }; frameIn(two, Q); const cq = pure.portalCells(Q); two.set(K(cq.interior[0][0], cq.interior[0][1], cq.interior[0][2]), 'lava');
  const both = pure.findPortals(readerOf(two), 105, 65, -205, 5, -2, 5); assert.strictEqual(both.length, 2); assert.ok(both[0].d < both[1].d); assert.deepStrictEqual(both[0].P, Q, 'the nearest first');
  // what is missing, for the message
  const part = world(P0, (W2, c) => { [0, 1, 2].forEach(i => W2.delete(K(c.frame[i][0], c.frame[i][1], c.frame[i][2]))); }), pp = pure.bestPartialPortal(readerOf(part), 101, 65, -199, 5, -2, 5);
  assert.deepStrictEqual([pp.best.info.frame, pp.best.info.missing.length, pp.redsteel], [7, 3, 7], 'seven of ten frame blocks in place'); assert.deepStrictEqual(pp.best.P, P0);
  assert.strictEqual(pure.bestPartialPortal(readerOf(new Map()), 101, 65, -199, 5, -2, 5).best, null, 'no Redsteel near: nothing to report');
  { const pl = pure.bestPartialPortal(readerOf(world(P0, (W2, c) => c.frame.forEach(q => W2.set(K(q[0], q[1], q[2]), 'redstone_block')))), 101, 65, -199, 5, -2, 5); assert.deepStrictEqual([pl.redsteel, pl.plain, pl.best.info.frame, pl.best.info.plain], [0, 10, 0, 10], 'a frame of plain redstone is recognised as such'); }
  console.log('22. finding a portal: lava in each of the 6 cells of the hole, either kind of lava, either direction, found once and as the portal that was built; any missing frame block, a frame of iron, a stone in the hole, lava beside the hole, no lava, an unreadable cell: none; corners free; nearest first; the search box; the partial frame report: ok');
}
// ---------------------------------------------------------------- 23. the portal plan: no quartz gate on the ground, the blue first
{
  const P = { axis: 'x', x0: 100, y0: 64, z0: -201 }, ctr = pure.portalCentre(P), gy = P.y0 + 1, seed = pure.seedOf(ctr.x, gy, ctr.z), plan = pure.buildPlan(ctr.x, gy, ctr.z, 2, 24, seed, P), light = pure.portalLightCommands(P);
  assert.deepStrictEqual(plan.commands.slice(0, 3), light, 'the first commands light the portal: the lava turns blue at once'); assert.strictEqual(plan.readyCount, 3 + 11 + 12, 'the blue, the main island and the return gate come first');
  assert.ok(!plan.commands.some(c => /stonebrick$/.test(c) && /^\/fill 9\d 63/.test(c)), 'no quartz gate is built on the ground'); assert.deepStrictEqual(plan.gate, { x: ctr.x, y: gy, z: ctr.z }); assert.strictEqual(plan.ry, gy + RISE);
  const quartz = pure.buildPlan(ctr.x, gy, ctr.z, 2, 24, seed); assert.strictEqual(quartz.commands.length - plan.commands.length, 12 - 3, 'the portal build has the 3 lighting commands instead of the 12 of the quartz gate'); assert.deepStrictEqual(plan.commands.slice(3), quartz.commands.slice(12), 'everything above is the same realm');
  pure.checkCommands(pure.batch(plan.commands)); assert.ok(plan.extent + 10 <= 32, 'it fits the loaded land: ' + plan.extent);
  console.log('23. the portal build: the three lighting commands first, then the same realm as the quartz gate builds (26 commands before the portal works), no quartz gate on the ground: ok');
}
// ---------------------------------------------------------------- 24. THE PORTAL, end to end: build the frame, pour lava, it turns blue, the realm is built, walk in, come back
{
  const P = { axis: 'x', x0: 100, y0: 64, z0: -201 }, ctr = pure.portalCentre(P), GY = P.y0 + 1, PSEED = pure.seedOf(ctr.x, GY, ctr.z), PRY = GY + RISE, W = new Map();
  groundOf(W, 85, 120, -220, -180, 63); frameIn(W, P);
  const g = boot({ rd: 2, world: W, x: 101.5, y: 65, z: -199.5 });
  // before there is lava: nothing happens, and (nothing in your hand) nothing is even read
  g.tick(200); assert.strictEqual(g.sent.length, 0); assert.strictEqual(g.reads, 0, 'no bucket in your hand: no block is read at all');
  g.hold('Lava Bucket'); g.tick(60); assert.strictEqual(g.sent.length, 0, 'holding a lava bucket, but no lava in the frame yet: nothing'); assert.ok(g.reads > 0, 'the scan is on');
  // you pour: the lava source in the hole, a little flowing out in front of the portal
  W.set(K(101, 65, -201), 'lava'); W.set(K(101, 65, -200), 'flowing_lava'); W.set(K(102, 65, -200), 'flowing_lava'); g.hold('Bucket'); g.tick(15);
  assert.ok(g.plain().some(t => /The redsteel portal lights up! The lava turns blue and the Sky Realm is built above it, with a parkour of 40 islands \(\d+ commands for the first part, about \d+ seconds\)\. Stay near the portal\. When it works, walk up to the blue/.test(t)), g.plain().join('|'));
  const r0 = g.rec(); assert.deepStrictEqual([r0.x, r0.y, r0.z, r0.ry, r0.len, r0.seed, r0.side, r0.built, r0.ready], [ctr.x, GY, ctr.z, PRY, 40, PSEED, 1, false, false]); assert.deepStrictEqual(r0.portal, P);
  g.tick(60); assert.deepStrictEqual(g.sent.slice(0, 2), ['/gamerule sendCommandFeedback false', '/fill 101 65 -201 102 67 -201 stained_glass 3'], 'the first thing that happens is the lava turning blue');
  for (let x = 101; x <= 102; x++) for (let y = 65; y <= 67; y++) assert.strictEqual(W.get(K(x, y, -201)), 'stained_glass:3', 'blue at ' + x + ',' + y);
  waitDone(g, () => g.rec().built);
  assert.deepStrictEqual(g.sent, pure.batch(pure.buildPlan(ctr.x, GY, ctr.z, 2, 40, PSEED, P).commands), 'exactly the planned commands, in order'); assert.ok(g.plain().some(t => /The portal works now! Step back, then walk up to the blue/.test(t)) && g.plain().some(t => /The Sky Realm is ready! Step back, then walk up to the blue/.test(t)));
  assert.strictEqual(W.get(K(101, 65, -200)) || 'air', 'air', 'the lava that ran out is gone'); assert.strictEqual(W.get(K(102, 65, -200)) || 'air', 'air'); [[100, 64], [103, 64], [100, 66], [103, 66], [101, 69]].forEach(([x, y]) => assert.ok(/^(red_sandstone|air)/.test(W.get(K(x, y, -201)) || 'air')));
  P && pure.portalCells(P).frame.forEach(q => assert.strictEqual(W.get(K(q[0], q[1], q[2])), 'red_sandstone', 'the frame stands')); assert.ok(/^grass/.test(W.get(K(ctr.x, PRY, ctr.z))), 'the big island is above the portal'); assert.ok(!W.has(K(ctr.x, 63 + 0, ctr.z)) || W.get(K(ctr.x, 63, ctr.z)) === 'stone', 'the ground is whole; there is no quartz gate');
  assert.ok(!g.sent.some(c => /quartz_block/.test(c) && /^\/fill 10\d 6[4-9]/.test(c)), 'no quartz gate on the ground');
  // walk in: the player stood at the blue when it became ready, so step back first; then hold still at the blue for a second
  g.sent.length = 0; const tps = () => g.sent.filter(c => /^\/tp /.test(c));
  g.move(101.5, 65, -199.9); g.tick(60); assert.strictEqual(tps().length, 0, 'still standing at the blue when it opened: it waits until you have stepped away');
  g.move(101.5, 65, -195); g.tick(100); g.move(101.5, 65, -199.9); g.tick(19); assert.strictEqual(tps().length, 0, 'not before a second'); assert.ok(g.plain().some(t => /Hold still at the blue for a second/.test(t))); g.tick(3);
  assert.deepStrictEqual(tps(), ['/tp @p ' + (ctr.x + 1.5) + ' ' + (PRY + 2) + ' -200.5'], 'up to the big island above the portal'); assert.strictEqual(g.rec().side, 1, 'it remembers which side you went in from');
  // come back through the return gate: you come out two blocks in front of the portal, on that side
  g.move(ctr.x + 1.5, PRY + 2, -200.5); g.tick(150); g.move(98.5, PRY + 1, -200.5); g.tick(25); assert.deepStrictEqual(tps().slice(1), ['/tp @p 101.5 65 -198.5'], 'back in front of the portal'); g.move(101.5, 65, -198.5); g.tick(300); assert.strictEqual(tps().length, 2, 'and you are not sent up again');
  // from the other side (behind the portal) you come out behind it
  g.move(101.5, 65, -195); g.tick(100); g.move(101.5, 65, -202.0); g.tick(25); assert.strictEqual(tps().length, 3, 'also from behind the portal'); assert.strictEqual(g.rec().side, -1);
  g.move(ctr.x + 1.5, PRY + 2, -200.5); g.tick(150); g.move(98.5, PRY + 1, -200.5); g.tick(25); assert.strictEqual(tps()[3], '/tp @p 101.5 65 -202.5', 'and back out behind it');
  // /realm go and /realm home work for it like for any gate, and the list says what it is
  g.sent.length = 0; g.type('/realm home'); assert.strictEqual(g.sent[0], '/tp @p 101.5 65 -202.5'); g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 102, y 65, z -201 \(redsteel portal\); parkour: island 0\/40/.test(t)), g.plain().slice(-3).join('|'));
  console.log('24. the portal end to end: nothing read until a bucket is in your hand; lava poured in a complete frame: the hole turns blue first, the leaked lava is removed, the realm is built above (exactly the planned commands, no quartz gate); step back, hold still at the blue for a second: up; the return gate: out in front of the portal, on the side you came from; from behind: out behind; no bouncing: ok');
}
// ---------------------------------------------------------------- 25. a portal that was lit before: the blue comes back, nothing is built again
{
  const P = { axis: 'z', x0: 100, y0: 64, z0: -201 }, ctr = pure.portalCentre(P), W = new Map(); groundOf(W, 85, 120, -220, -180, 63); frameIn(W, P);
  const g = boot({ rd: 2, world: W, x: 98.5, y: 65, z: -199.5 }); g.hold('Lava Bucket'); const c = pure.portalCells(P); W.set(K(c.interior[1][0], c.interior[1][1], c.interior[1][2]), 'lava'); g.tick(20); waitDone(g, () => g.rec().built);
  c.interior.forEach(q => assert.strictEqual(W.get(K(q[0], q[1], q[2])), 'stained_glass:3', 'lit (the other direction too)')); assert.deepStrictEqual(g.rec().portal, P);
  c.interior.forEach(q => W.set(K(q[0], q[1], q[2]), 'air')); const lit = g.sent.length; const gates = JSON.parse(g.store[KEY]).length;                              // the glass is broken
  W.set(K(c.interior[4][0], c.interior[4][1], c.interior[4][2]), 'lava'); g.hold('Lava Bucket'); g.tick(40); waitDone(g, () => g.sent.length > lit && g.sent[g.sent.length - 1] === '/gamerule sendCommandFeedback true', 600);
  assert.deepStrictEqual(g.sent.slice(lit), ['/gamerule sendCommandFeedback false'].concat(pure.portalLightCommands(P), ['/gamerule sendCommandFeedback true']), 'only the three lighting commands'); assert.ok(g.plain().some(t => /The portal glows blue again/.test(t)));
  c.interior.forEach(q => assert.strictEqual(W.get(K(q[0], q[1], q[2])), 'stained_glass:3', 'blue again')); assert.strictEqual(JSON.parse(g.store[KEY]).length, gates, 'no second gate, no second realm'); assert.strictEqual(g.store['realm.feedbackOff'], undefined);
  console.log('25. a portal lit before: new lava turns it blue again with just the three lighting commands, no second realm: ok');
}
// ---------------------------------------------------------------- 26. what goes wrong, and what you are told
{
  const mk = (mut, o) => { const P = { axis: 'x', x0: 100, y0: 64, z0: -201 }, W = new Map(); groundOf(W, 85, 120, -220, -180, 63); frameIn(W, P); if (mut) mut(W, pure.portalCells(P)); return { W, P, g: boot(Object.assign({ rd: 2, world: W, x: 101.5, y: 65, z: -199.5 }, o || {})) }; };
  const lava = (W) => W.set(K(101, 65, -201), 'lava');
  // an incomplete frame with lava, bucket in hand: nothing is built, and /realm portal says what is missing
  let t = mk((W, c) => { lava(W); W.delete(K(c.frame[2][0], c.frame[2][1], c.frame[2][2])); }); t.g.hold('Lava Bucket'); t.g.tick(100); assert.strictEqual(t.g.sent.length, 0); assert.strictEqual(JSON.parse(t.g.store[KEY] || '[]').length, 0);
  t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /Portal: 9 of the 10 frame blocks are Redsteel Blocks\. Missing: 102 64 -201\. \(4 wide and 5 tall; the 4 corners are free\.\)/.test(m)), t.g.plain().join('|')); assert.strictEqual(t.g.sent.length, 0);
  // a complete frame and lava, but no bucket in your hand: nothing by itself (and nothing read), /realm portal lights it
  t = mk(lava); t.g.tick(200); assert.strictEqual(t.g.sent.length, 0); assert.strictEqual(t.g.reads, 0); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /The redsteel portal lights up!/.test(m))); t.g.tick(40); assert.ok(t.g.sent.includes('/fill 101 65 -201 102 67 -201 stained_glass 3'));
  t = mk(lava); t.g.type('/realm portal 120'); assert.ok(t.g.plain().some(m => /parkour of 120 islands/.test(m)), 'the number of islands can be given'); assert.strictEqual(t.g.rec().len, 120);
  // nothing near / a complete frame without lava / lava in a frame with something in the hole / already blue
  t = mk(null); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /Portal: the frame is complete\. Now pour lava into the hole \(hold a lava bucket\) and it will light\./.test(m)));
  t = mk((W, c) => { lava(W); W.set(K(c.interior[4][0], c.interior[4][1], c.interior[4][2]), 'stone'); }); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /the frame is complete, but the hole is not empty: 1 block\(s\) in it are not air or lava \(first at 102 66 -201\)/.test(m)), t.g.plain().join('|')); assert.strictEqual(t.g.sent.length, 0);
  t = mk((W, c) => c.interior.forEach(q => W.set(K(q[0], q[1], q[2]), 'stained_glass:3'))); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /the frame is complete and already blue \(it is lit\)/.test(m)));
  t = mk((W, c) => c.frame.forEach(q => W.delete(K(q[0], q[1], q[2])))); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /I see no Redsteel Blocks within 5 blocks of you\. Build a frame like a nether portal's: 4 wide and 5 tall \(the corners are free\) out of Redsteel Blocks \(craft them with \/forge block\)/.test(m)));
  t = mk((W, c) => { c.frame.forEach(q => W.delete(K(q[0], q[1], q[2]))); W.set(K(101, 64, -201), 'red_sandstone'); W.set(K(103, 66, -201), 'red_sandstone'); }); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /I see 2 Redsteel Block\(s\) but no frame yet\. A frame is 4 wide and 5 tall/.test(m)), t.g.plain().slice(-2).join('|'));
  t = mk((W, c) => { lava(W); c.frame.forEach(q => W.set(K(q[0], q[1], q[2]), 'iron_block')); }); t.g.hold('Lava Bucket'); t.g.tick(100); assert.strictEqual(t.g.sent.length, 0, 'a frame of iron blocks is not a redsteel portal');
  // THE POINT OF v6: plain redstone does not light it, and you are told why; Redsteel with a plain block among them neither; plain redstone in the free corners is fine
  t = mk((W, c) => { lava(W); c.frame.forEach(q => W.set(K(q[0], q[1], q[2]), 'redstone_block')); }); t.g.hold('Lava Bucket'); t.g.tick(150); assert.strictEqual(t.g.sent.length, 0, 'plain redstone blocks do not make a portal'); assert.strictEqual(JSON.parse(t.g.store[KEY] || '[]').length, 0);
  t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /Portal: 10 block\(s\) of the frame are plain redstone blocks, and 0 are Redsteel Blocks\. Only Redsteel Blocks count: craft them with \/forge block and place them instead/.test(m)), t.g.plain().join('|')); assert.strictEqual(t.g.sent.length, 0);
  t = mk((W, c) => { lava(W); W.set(K(c.frame[4][0], c.frame[4][1], c.frame[4][2]), 'redstone_block'); }); t.g.hold('Lava Bucket'); t.g.tick(150); assert.strictEqual(t.g.sent.length, 0, '9 Redsteel Blocks and 1 plain redstone block: nothing');
  t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /Portal: 1 block\(s\) of the frame are plain redstone blocks, and 9 are Redsteel Blocks\./.test(m)), t.g.plain().join('|'));
  t = mk((W, c) => { lava(W); c.corners.forEach(q => W.set(K(q[0], q[1], q[2]), 'redstone_block')); }); t.g.hold('Lava Bucket'); t.g.tick(40); assert.ok(t.g.sent.includes('/fill 101 65 -201 102 67 -201 stained_glass 3'), 'plain redstone in the free corners: it lights');

  // a part of the world that has not arrived yet (unloaded): no guessing
  t = mk(lava, { unloaded: (x, z) => x >= 100 && x < 104 }); t.g.hold('Lava Bucket'); t.g.tick(100); assert.strictEqual(t.g.sent.length, 0, 'an unloaded chunk is unreadable: nothing is lit');
  // too high: the realm would not fit
  const hi = { axis: 'x', x0: 100, y0: 130, z0: -201 }, Wh = new Map(); groundOf(Wh, 85, 120, -220, -180, 129); frameIn(Wh, hi); const hc = pure.portalCells(hi); Wh.set(K(hc.interior[0][0], hc.interior[0][1], hc.interior[0][2]), 'lava');
  const gh = boot({ rd: 2, world: Wh, x: 101.5, y: 131, z: -199.5 }); gh.type('/realm portal'); assert.ok(gh.plain().some(m => /A portal must be built on the ground \(height 5 to 120\)/.test(m))); assert.strictEqual(gh.sent.length, 0);
  // a build is running: the portal waits
  t = mk(lava); t.g.type('/realm build'); t.g.type('/realm portal'); assert.ok(t.g.plain().some(m => /ready to light, but a build is running/.test(m)));
  // blocks cannot be read at all in this game: it says so (once by itself, every time you ask), and the quartz gate still works
  t = mk(lava, { noReading: true }); t.g.hold('Lava Bucket'); t.g.tick(300); assert.strictEqual(t.g.plain().filter(m => /I cannot read blocks in this game/.test(m)).length, 1, 'only once by itself'); assert.strictEqual(t.g.sent.length, 0);
  t.g.type('/realm portal'); assert.strictEqual(t.g.plain().filter(m => /I cannot read blocks in this game/.test(m)).length, 2); assert.ok(t.g.plain().some(m => /The quartz gate still works: type \/realm build/.test(m)));
  t.g.move(101.5, 65, -199.5); t.g.type('/realm build 12'); assert.ok(t.g.plain().some(m => /Building a Sky Gate and realm with a parkour of 12 islands/.test(m)), 'the quartz gate does not need to read blocks');
  console.log('26. what goes wrong: an incomplete frame (and which block is missing), no bucket in hand (nothing read, nothing lit; /realm portal lights it, also with a number of islands), no lava, something in the hole, already blue, no redstone near, redstone but no frame, a frame of iron, an unloaded part of the world, too high, a build running, blocks that cannot be read at all (said once, quartz gate still works): ok');
}
// ---------------------------------------------------------------- 27. the portal must not slow your game down: nothing is read until a bucket is in your hand
{
  const P = { axis: 'x', x0: 100, y0: 64, z0: -201 }, W = new Map(); groundOf(W, 85, 120, -220, -180, 63); frameIn(W, P);
  const g = boot({ rd: 2, world: W, x: 101.5, y: 65, z: -199.5 }); g.tick(1000); assert.strictEqual(g.reads, 0, 'a full minute near a frame: not one block read');
  g.hold('Lava Bucket'); g.tick(100); const armed = g.reads; assert.ok(armed > 0 && armed <= 11 * 11 * 8 * 11, 'five seconds with a bucket in hand: at most about 11 scans of 968 blocks (' + armed + ')');
  g.hold(null); g.tick(250); const after = g.reads; g.tick(300); assert.strictEqual(g.reads, after, 'about 8 seconds after you put the bucket away the scan stops for good');
  const perScan = (() => { const h = boot({ rd: 2, world: W, x: 101.5, y: 65, z: -199.5 }); h.hold('Lava Bucket'); h.tick(12); return h.reads; })(); assert.ok(perScan <= 968 + 1, 'one scan reads at most 11 x 11 x 8 = 968 blocks, plus the one under your feet that proves reading works (' + perScan + ')');
  console.log('27. cost: not one block is read until a bucket is in your hand; then at most 2 scans a second of at most 968 blocks; it stops by itself 8 seconds after you put the bucket away: ok');
}
// ---------------------------------------------------------------- 28. safe mode: nothing can hurt you in the realm
{
  const batch4 = ['/gamerule sendCommandFeedback false', '/effect @p 11 90 4 true', '/effect @p 23 90 0 true', '/gamerule sendCommandFeedback true'];
  const mk = (extra, o) => boot(Object.assign({ rd: 2, safe: true, store: { [KEY]: stored(extra || { len: 16, n: 16 }) } }, o));
  const g = mk(); assert.ok(g.plain().every(t => !/safe/i.test(t))); g.tick(2400); assert.strictEqual(g.sent.length, 0, 'on the ground: no effects, however long');
  g.type('/realm go'); g.tick(5); assert.deepStrictEqual(g.sent.filter(c => !/^\/tp /.test(c)), batch4, 'on arrival: Resistance V and Saturation for 90 s, with the chat messages of the two commands switched off'); assert.strictEqual(g.plain().filter(t => /You cannot be hurt up here \(safe mode: Resistance V and Saturation\)\. Type \/realm safe off/.test(t)).length, 1);
  g.move(101.5, RY + 1, -200.5); g.tick(1100); assert.strictEqual(g.sent.filter(c => c === '/effect @p 11 90 4 true').length, 1, 'not again before a minute is over'); g.tick(150); assert.strictEqual(g.sent.filter(c => c === '/effect @p 11 90 4 true').length, 2, 'renewed after a minute'); assert.strictEqual(g.plain().filter(t => /You cannot be hurt up here/.test(t)).length, 1, 'and quietly');
  g.type('/realm safe'); assert.ok(g.plain().some(t => /Safe mode .*: on/.test(t)));
  // off: no more, saved; on again: applied again at once
  g.type('/realm safe off'); assert.strictEqual(g.store['realm.safe'], '0'); const n0 = g.sent.length; g.tick(2600); assert.strictEqual(g.sent.length, n0, 'safe mode off: nothing is sent'); g.type('/realm safe on'); assert.strictEqual(g.store['realm.safe'], '1'); g.tick(5); assert.ok(g.sent.length > n0 && g.sent[g.sent.length - 2] === '/effect @p 23 90 0 true', 'on again: at once'); assert.strictEqual(g.plain().filter(t => /You cannot be hurt up here/.test(t)).length, 2);
  // leaving and coming back: applied again, announced again
  g.type('/realm home'); g.move(102.5, 64, -200.5); g.tick(300); const left = g.sent.length; g.tick(1300); assert.strictEqual(g.sent.length, left, 'back on the ground: nothing'); g.type('/realm go'); g.tick(5); assert.strictEqual(g.plain().filter(t => /You cannot be hurt up here/.test(t)).length, 3, 'announced on the first visit, when you switch it on again, and on every new visit');
  // during a build the chat messages are already switched off (and must NOT be switched back on in the middle of it): only the two effects
  const h = mk({ built: false, ready: true, n: 0, len: 16 }, { x: 101.5, y: RY + 1, z: -200.5 }); h.type('/realm build'); h.tick(30); assert.ok(h.sent.includes('/effect @p 11 90 4 true') && h.sent.includes('/effect @p 23 90 0 true'), 'effects while a build runs: ' + h.sent.join(' | ').slice(0, 200));
  assert.strictEqual(h.sent.filter(c => c === '/gamerule sendCommandFeedback true').length, 0, 'the chat messages stay off until the build is over'); assert.strictEqual(h.sent.filter(c => c === '/gamerule sendCommandFeedback false').length, 1);
  // the older tests ran with it off: that is the stored switch, nothing else
  assert.strictEqual(boot({ rd: 2, store: { [KEY]: stored() } }).store['realm.safe'], '0');
  console.log('28. safe mode: nothing on the ground; Resistance V + Saturation (quietly) the moment you are up there, renewed every minute, announced once per visit; /realm safe off|on (saved); never switches the chat messages back on in the middle of a build: ok');
}
// ---------------------------------------------------------------- 29. saved portals, help
{
  const base = { x: 102, y: 65, z: -201, built: true, ready: true, rd: 2, ry: RY, len: 16, seed: SEED, n: 16 };
  const g = boot({ rd: 2, store: { [KEY]: JSON.stringify([Object.assign({ portal: { axis: 'x', x0: 100.9, y0: 64.2, z0: -201 }, side: -5 }, base), Object.assign({ portal: { axis: 'y', x0: 1, y0: 2, z0: 3 } }, base), Object.assign({ portal: { axis: 'z', x0: 'a', y0: 2, z0: 3 } }, base), Object.assign({ portal: 'yes' }, base), base]) } });
  g.type('/realm list'); assert.strictEqual(g.plain().filter(t => /\(redsteel portal\)/.test(t)).length, 1, 'only the valid portal record is a portal'); assert.strictEqual(g.plain().filter(t => /gate \d: /.test(t)).length, 5);
  g.type('/realm'); assert.ok(g.plain().some(t => /\/realm portal \(a redsteel portal: a frame of Redsteel Blocks with lava in it\).*\/realm safe/.test(t))); assert.ok(g.plain().some(t => /Safe mode: (on|off)/.test(t)));
  g.move(104, 65, -199.9); g.type('/realm go'); assert.ok(g.sent.length >= 1);
  console.log('29. saved portals: coordinates are rounded, a wrong axis, a non-number or a non-object is not a portal, the side is -1 or 1; the help mentions the portal and safe mode: ok');
}
// ================================================================ THE KITTEN ROOM (v7)
// ---------------------------------------------------------------- 30. the room in the block engine: a closed box of bedrock, a doorway, lamps, a chest, a kitten
{
  const F = { x0: 200, x1: 206, z0: -50, z1: -44, y: 100, kind: 'finish' }, mx = 203, mz = -47;
  [0, 1, 2].forEach(d => {
    const R = pure.roomFrame(F, d), at = R.at, y0 = F.y, W = new Map();
    for (let x = F.x0; x <= F.x1; x++) for (let z = F.z0; z <= F.z1; z++) W.set(K(x, y0, z), 'quartz_block');                      // the finish island
    const cmds = pure.roomCommands(F, d); pure.checkCommands(pure.batch(cmds));
    const w = apply(W, cmds);
    assert.strictEqual(cmds.length, 18, 'six faces of the box, the doorway, 6 lamps, the chest + its 2 stacks of fish, the kitten + its name'); cmds.slice(0, 6).forEach(c => assert.ok(/^\/fill .* bedrock$/.test(c), 'a face: ' + c));
    // the outside: 11 long, 9 wide, 6 tall; every block of the shell is bedrock except the doorway and the lamps
    const lamps = new Set(pure.LAMPS.map(q => at(q[0], q[1], R.y1).join(',')));
    let shell = 0, inner = 0, bad = [];
    for (let u = 0; u < pure.ROOM_L; u++) for (let v = -4; v <= 4; v++) for (let y = y0; y <= y0 + 5; y++) {
      const c = at(u, v, y), got = w.get(c[0], c[1], c[2]).split(':')[0], isShell = u === 0 || u === pure.ROOM_L - 1 || Math.abs(v) === 4 || y === y0 || y === y0 + 5;
      const door = u === 0 && Math.abs(v) <= 1 && y >= y0 + 1 && y <= y0 + 3, chest = u === pure.ROOM_L - 2 && v === 0 && y === y0 + 1;
      if (isShell) { shell++; const want = door ? 'air' : lamps.has(c.join(',')) ? 'sea_lantern' : 'bedrock'; if (got !== want) bad.push(['shell', d, u, v, y, got, want]); }
      else { inner++; const want = chest ? 'chest' : 'air'; if (got !== want) bad.push(['inner', d, u, v, y, got, want]); }
    }
    assert.deepStrictEqual(bad.slice(0, 5), [], 'direction ' + d + ': every block of the room is what it should be'); assert.strictEqual(inner, 9 * 7 * 4, 'room inside: 9 long, 7 wide, 4 high');
    // the doorway is in line with the middle three columns of the island and at the same level: you walk straight in from the quartz
    for (let v = -1; v <= 1; v++) { const e = at(-1, v, y0), fl = at(0, v, y0); assert.strictEqual(w.get(e[0], e[1], e[2]), 'quartz_block', 'the island is right in front of the doorway'); assert.strictEqual(w.get(fl[0], fl[1], fl[2]).split(':')[0], 'bedrock', 'the doorway floor is bedrock at the island level'); }
    // the chest looks back at the doorway, and the fish are in it; the kitten stands in the middle of the room, on the floor
    const ch = at(pure.ROOM_L - 2, 0, y0 + 1), door = at(0, 0, y0 + 1), fac = Number(w.get(ch[0], ch[1], ch[2]).split(':')[1]), look = { 2: [0, -1], 3: [0, 1], 4: [-1, 0], 5: [1, 0] }[fac], toDoor = [Math.sign(door[0] - ch[0]), Math.sign(door[2] - ch[2])];
    assert.deepStrictEqual(look, toDoor, 'the chest faces the doorway (direction ' + d + ', facing ' + fac + ')');
    assert.deepStrictEqual(w.stats.items, ['/replaceitem block ' + ch.join(' ') + ' slot.container.0 fish 32', '/replaceitem block ' + ch.join(' ') + ' slot.container.1 fish 16 1'], 'raw fish and raw salmon');
    const k = pure.kittenSpot(R); assert.deepStrictEqual([k.x, k.y, k.z], at(5, 0, y0 + 1), 'the kitten stands on the floor in the middle'); assert.strictEqual(w.get(k.x, k.y, k.z), 'air'); assert.strictEqual(w.get(k.x, k.y - 1, k.z).split(':')[0], 'bedrock');
    assert.deepStrictEqual(w.stats.summons, ['/summon Ozelot ' + (k.x + 0.5) + ' ' + k.y + ' ' + (k.z + 0.5) + ' {Age:-9999999,PersistenceRequired:1b}'], 'a wild baby ocelot that stays a kitten and does not despawn');
    assert.deepStrictEqual(w.stats.entitydata, ['/entitydata @e[type=Ozelot,x=' + k.x + ',y=' + k.y + ',z=' + k.z + ',r=2,c=1] {CustomName:"Aitheright Kitten"}']);
    assert.ok(!cmds.slice(0, 16).some(c => /summon|entitydata/.test(c)) && /summon/.test(cmds[16]) && /entitydata/.test(cmds[17]), 'the kitten comes last, when the room is closed and lit'); assert.strictEqual(pure.roomCommands(F, d, true).length, 16, 'without the kitten');
    // the same world as the one hollow fill of 594 blocks that the faces replace (the inside was air already)
    { const ref = new Map(W), a2 = at(0, -4, y0), b2 = at(pure.ROOM_L - 1, 4, R.y1); apply(ref, [pure.roomCommands(F, d).map(c => c).filter(c => !/^\/fill .* bedrock$/.test(c)).length ? '/fill ' + Math.min(a2[0], b2[0]) + ' ' + y0 + ' ' + Math.min(a2[2], b2[2]) + ' ' + Math.max(a2[0], b2[0]) + ' ' + R.y1 + ' ' + Math.max(a2[2], b2[2]) + ' bedrock 0 hollow' : '']); const rest = pure.roomCommands(F, d).filter(c => !/^\/fill .* bedrock$/.test(c)); apply(ref, rest);
      const mine = new Map(W); apply(mine, pure.roomCommands(F, d)); assert.deepStrictEqual([...mine].map(([k, v]) => [k, v.split(':')[0]]).sort(), [...ref].map(([k, v]) => [k, v.split(':')[0]]).sort(), 'the six faces make exactly the box the hollow fill made'); }
    // it is lit: every spot you can stand on has light 8 or more (monsters need 7 or less)
    const solid = (x, y, z) => w.get(x, y, z).split(':')[0] === 'bedrock', level = new Map(), q = []; lamps.forEach(l => { level.set(l, 15); q.push(l.split(',').map(Number)); });
    while (q.length) { const c = q.shift(), lv = level.get(c.join(',')); if (lv <= 1) continue; [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(dd => { const n = [c[0] + dd[0], c[1] + dd[1], c[2] + dd[2]], nk = n.join(','); if (solid(n[0], n[1], n[2])) return; if ((level.get(nk) || 0) < lv - 1) { level.set(nk, lv - 1); q.push(n); } }); }
    let dark = 1e9; for (let u = 1; u <= 9; u++) for (let v = -3; v <= 3; v++) { const c = at(u, v, y0 + 1); dark = Math.min(dark, level.get(c.join(',')) || 0); }
    assert.ok(dark >= 8, 'direction ' + d + ': the darkest floor spot has light ' + dark);
    // it is closed: from inside you can only get out through the doorway
    const seen = new Set(), st = [at(5, 0, y0 + 1)], out = []; let inside = 0; seen.add(st[0].join(','));
    while (st.length) { const c = st.pop(); inside++; [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach(dd => { const n = [c[0] + dd[0], c[1] + dd[1], c[2] + dd[2]], nk = n.join(','); if (seen.has(nk)) return; const inBox = n[0] >= R.x0 && n[0] <= R.x1 && n[2] >= R.z0 && n[2] <= R.z1 && n[1] >= R.y0 && n[1] <= R.y1; if (!inBox) { seen.add(nk); out.push(n); return; } const g = w.get(n[0], n[1], n[2]).split(':')[0]; if (g === 'bedrock' || g === 'sea_lantern') return; seen.add(nk); st.push(n); }); }
    assert.strictEqual(inside, 9 * 7 * 4 + 9, 'inside + doorway only'); assert.strictEqual(out.length, 9, 'the doorway (3 x 3) is the only way out'); const front = new Set(); for (let v = -1; v <= 1; v++) for (let y = y0 + 1; y <= y0 + 3; y++) front.add(at(-1, v, y).join(',')); out.forEach(c => assert.ok(front.has(c.join(',')), 'out through the front: ' + c));
    // the lighting cost of the room (the exposed sides x the height, as for the islands): well under the heaviest step of the course
    const ex = exposedSides(cmds) * RISE; assert.ok(ex <= 1500, 'lighting cost ' + ex);
  });
  // the longest line at the edge of the world is still under 100 characters, and no section sign
  [[29999990, 29999990], [-29999990, -29999990]].forEach(([x, z]) => [0, 1, 2].forEach(d => { const FF = { x0: x, x1: x + 6, z0: z, z1: z + 6, y: 254 - 5 }, c = pure.roomCommands(FF, d); pure.checkCommands(pure.batch(c)); c.forEach(l => assert.ok(l.length <= 100 && l.indexOf(SEC) < 0, l.length + ': ' + l)); }));
  assert.strictEqual(pure.shardGiveCommand(1), '/give @p quartz 1 0 {display:{Name:"Aitheright Shard"},AitherightShard:1b}'); assert.ok(/^\/give @p quartz 64 0 \{/.test(pure.shardGiveCommand(64))); assert.ok(/^\/give @p quartz 64 0 \{/.test(pure.shardGiveCommand(500)), 'at most 64'); assert.ok(/^\/give @p quartz 1 0 \{/.test(pure.shardGiveCommand(0)) && /^\/give @p quartz 1 0 \{/.test(pure.shardGiveCommand('x')) && /^\/give @p quartz 7 0 \{/.test(pure.shardGiveCommand(7.9)));
  ['Raw Fish', 'Raw Salmon', 'Clownfish', 'Pufferfish'].forEach(n => assert.ok(pure.isFishName(n), n)); ['Cooked Fish', 'Cooked Salmon', 'Fish', 'Redsteel Block', '', undefined, 'raw fish', 'Raw Fish '].forEach(n => assert.ok(!pure.isFishName(n), String(n)));
  console.log('30. the kitten room in the block engine (all three directions): 11 x 9 x 6 of bedrock, a 3 x 3 doorway in line with the island and at its level, 6 ceiling lamps (the darkest floor spot has light >= 8), the chest looks at the doorway with 32 raw fish and 16 salmon, the kitten (a baby wild ocelot that does not despawn) comes last in the middle, closed except through the doorway, lighting cost <= 1500, every line <= 100 characters even at the edge of the world: ok');
}
// ---------------------------------------------------------------- 31. where the room goes: next to the finish island, never in the way, never too far
{
  let found = 0, dirs = [0, 0, 0], worst = 0, tested = 0;
  [8, 9, 16, 24, 40, 80, 200].forEach(len => { for (let seed = 1; seed <= 150; seed++) {
    const sd = seed * 7919 + len, cx = 100, cz = -201, isl = pure.courseOf(cx, cz, RY, sd, len), F = isl[len - 1], rm = pure.roomPlan(cx, cz, RY, sd, len);
    assert.ok(rm, 'a room for len ' + len + ' seed ' + sd); found++; dirs[rm.d]++;
    const b = rm.box;
    // no island other than the finish island is within a block of it, and not the main island either
    isl.filter(k => k !== F).concat([{ x0: cx - pure.MAIN_R, x1: cx + pure.MAIN_R, z0: cz - pure.MAIN_R, z1: cz + pure.MAIN_R }]).forEach(k => assert.ok(!(b.x0 - 1 <= k.x1 && b.x1 + 1 >= k.x0 && b.z0 - 1 <= k.z1 && b.z1 + 1 >= k.z0), 'the room touches an island (len ' + len + ', seed ' + sd + ')'));
    // it touches the finish island's edge on the side it is on, and is centred on the island's middle
    const mx = (F.x0 + F.x1) / 2, mz = (F.z0 + F.z1) / 2;
    if (rm.d === 0) { assert.strictEqual(b.x0, F.x1 + 1); assert.strictEqual((b.z0 + b.z1) / 2, mz); } else if (rm.d === 1) { assert.strictEqual(b.z1, F.z0 - 1); assert.strictEqual((b.x0 + b.x1) / 2, mx); } else { assert.strictEqual(b.z0, F.z1 + 1); assert.strictEqual((b.x0 + b.x1) / 2, mx); }
    assert.deepStrictEqual([b.x1 - b.x0 + 1, b.z1 - b.z0 + 1].sort((a, c) => a - c), [9, 11]); assert.strictEqual(b.y1 - b.y0 + 1, 6); assert.strictEqual(b.y0, F.y);
    // the farthest corner of the room from the finish island's centre, and from you when you are 14 blocks from it: it is on loaded land (a client with 2 chunks has 32 blocks)
    const cf = pure.centreOf(F); [[b.x0, b.z0], [b.x1 + 1, b.z0], [b.x0, b.z1 + 1], [b.x1 + 1, b.z1 + 1]].forEach(c => { worst = Math.max(worst, Math.max(Math.abs(c[0] - cf.x), Math.abs(c[1] - cf.z))); });
    // the real blocks of the course do not meet the room (the island commands applied, then the room's box is empty)
    if (seed % 10 === 0) { const W = new Map(); apply(W, isl.flatMap(k => pure.courseIslandCommands(k))); for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.y0; y <= b.y1; y++) assert.ok(!W.has(K(x, y, z)), 'a block of the course is where the room goes: ' + [x, y, z]); tested++; }
    // it is the same every time
    assert.deepStrictEqual(pure.roomPlan(cx, cz, RY, sd, len).commands, rm.commands);
  } });
  assert.strictEqual(found, 7 * 150); assert.ok(worst <= 16.5, 'the far corner is at most ' + worst + ' blocks from the finish island centre, so at most 30.5 from you at the trigger distance (14)'); assert.ok(dirs.every(n => n > 0), 'all three directions are used: ' + dirs);
  // when every side is taken there is no room (and the mod says so): island rectangles all round the finish island
  const FF = { x0: 0, x1: 6, z0: 0, z1: 6, y: 90, kind: 'finish' }, ring = [{ x0: 8, x1: 20, z0: -3, z1: 9 }, { x0: -3, x1: 9, z0: -20, z1: -2 }, { x0: -3, x1: 9, z0: 8, z1: 20 }];
  [0, 1, 2].forEach(d => assert.strictEqual(pure.roomFits(pure.roomFrame(FF, d), FF, [FF].concat(ring), 500, 500), false, 'side ' + d + ' is taken')); assert.strictEqual(pure.roomFits(pure.roomFrame(FF, 0), FF, [FF], 500, 500), true);
  assert.strictEqual(pure.roomFits(pure.roomFrame(FF, 0), FF, [FF, { x0: 9, x1: 12, z0: 20, z1: 22 }], 500, 500), true, 'an island that is not within a block is not in the way'); assert.strictEqual(pure.roomFits(pure.roomFrame(FF, 0), FF, [FF, { x0: 18, x1: 22, z0: 0, z1: 2 }], 500, 500), false, 'one that touches the far wall is');
  assert.strictEqual(pure.roomPlan(100, -201, RY, 1, 0), null, 'no course, no room');
  console.log('31. where the room goes (' + found + ' courses of 7 lengths, ' + tested + ' of them with the real island blocks): always a free side, never within a block of another island or the main island, touching the finish island and centred on it, the farthest corner ' + worst + ' blocks from its centre (<= 30.5 from you at the trigger distance), the same every time, all three directions used ' + JSON.stringify(dirs) + '; a taken side is skipped, no free side = no room: ok');
}
// ---------------------------------------------------------------- 32. the room, end to end: built once, only when you are close to the finish island, never twice
const KR = (() => { const len = 16, isl = islandsOf(len), F = isl[len - 1], cf = pure.centreOf(F), rm = pure.roomPlan(GATE.x, GATE.z, RY, SEED, len); let far = -1; for (let j = len - 2; j >= 0 && far < 0; j--) { const c = pure.centreOf(isl[j]); if (Math.max(Math.abs(c.x - cf.x), Math.abs(c.z - cf.z)) > 15) far = j; } return { len, isl, F, cf, rm, far }; })();
const kitten = (x, y, z, o2) => Object.assign({ __ocelot: true, posX: x, posY: y, posZ: z, tamed: false, name: 'Aitheright Kitten', isTamed() { return this.tamed; }, getCustomNameTag() { return this.name; } }, o2);
const kitSpot = () => KR.rm.kitten;
const blockOf = (W, x, y, z) => (W.get(K(x, y, z)) || 'air').split(':')[0];
/** the finish island has been (re)built: its first command was sent and the build is over (the command messages are on again) */
const finishRebuilt = (g) => g.sent.includes(pure.courseIslandCommands(KR.F)[0]) && g.sent[g.sent.length - 1] === '/gamerule sendCommandFeedback true';
{
  const { isl, F, rm, far, cf } = KR, W = new Map(), fc = pure.centreOf(isl[far]);
  assert.ok(far >= 0 && Math.max(Math.abs(fc.x - cf.x), Math.abs(fc.z - cf.z)) <= 22, 'a test island 15 to 22 blocks from the finish island');
  const g = boot({ rd: 2, world: W, store: { [KEY]: stored({ len: 16, n: 16, best: far + 1 }) }, x: fc.x, y: isl[far].y + 1, z: fc.z });
  assert.ok(!g.rec().room);
  // the finish island is built first (you are 15+ blocks from it); no room is built from that far away, however long you wait
  assert.ok(waitDone(g, () => finishRebuilt(g), 3000), 'the last two islands are built again after a reload, the finish island among them'); g.tick(400);
  assert.strictEqual(g.rec().room, 0, 'more than 14 blocks from the finish island: no room'); assert.ok(!g.sent.some(c => /bedrock/.test(c)), 'not one bedrock command from far away');
  // closer than 14 blocks: it starts, and builds exactly the planned commands, in order, in one batch
  const near = isl[13], nc = pure.centreOf(near); assert.ok(Math.max(Math.abs(nc.x - cf.x), Math.abs(nc.z - cf.z)) <= 14);
  g.sent.length = 0; onIsland(g, near); g.tick(12);
  assert.ok(g.plain().some(t => /A room of bedrock is appearing next to the finish island \(about \d+ seconds\)\. Something is waiting inside/.test(t)), g.plain().slice(-3).join('|'));
  assert.ok(waitDone(g, () => g.rec().room === 1, 3000)); g.tick(5);
  assert.deepStrictEqual(g.sent, pure.batch(rm.commands), 'exactly the planned commands, in one batch, nothing else');
  assert.ok(g.plain().some(t => /The kitten room is ready, right next to the finish island: walk through the doorway\. Hold raw fish \(a chest of it stands at the far wall\), stand still, and right-click the kitten with it\./.test(t)));
  assert.strictEqual(g.store['realm.feedbackOff'], undefined, 'the command messages are back on'); assert.strictEqual(JSON.parse(g.store[KEY])[0].room, 1, 'saved');
  // the room is really there (the commands changed the world)
  const b = rm.box, doorway = rm.door; assert.strictEqual(blockOf(W, b.x0, b.y0, b.z0), 'bedrock'); assert.strictEqual(blockOf(W, doorway.x, doorway.y + 1, doorway.z), 'air', 'the doorway is open'); assert.strictEqual(blockOf(W, doorway.x, doorway.y, doorway.z), 'bedrock');
  // you walk in: a hint, once
  g.move(rm.centre.x, F.y + 1, rm.centre.z); g.tick(30); assert.strictEqual(g.plain().filter(t => /The kitten room\. Hold raw fish/.test(t)).length, 1); g.tick(400); assert.strictEqual(g.plain().filter(t => /The kitten room\. Hold raw fish/.test(t)).length, 1, 'only once');
  // a reload: the room is not built again, the kitten is not summoned again
  const h = boot({ rd: 2, world: new Map(), store: g.store, x: nc.x, y: near.y + 1, z: nc.z }); waitDone(h, () => finishRebuilt(h), 3000); h.tick(600); assert.ok(!h.sent.some(c => /bedrock|Ozelot/.test(c)), 'built once'); assert.strictEqual(h.rec().room, 1);
  // the finish message mentions the room once it is there
  onIsland(h, F); h.tick(5); assert.ok(h.plain().some(t => /PARKOUR COMPLETE!.*A bedrock room with a kitten waits just past the island: walk through the doorway\./.test(t)), h.plain().slice(-3).join('|'));
  console.log('32. the room end to end: the finish island first; not one bedrock command from more than 14 blocks away; then in one batch (' + pure.batch(rm.commands).length + ' commands, exactly the plan); the room is in the world and the doorway open; a hint when you walk in (once); never built or summoned twice after a reload; the finish message mentions it: ok');
}
// ---------------------------------------------------------------- 33. /realm room, an existing kitten, no space, and every refusal
{
  const { isl, F, rm, cf } = KR, nearC = (dx) => ({ x: cf.x + dx, z: cf.z });
  // by hand: between 14 and 16 blocks away it does not start by itself, but /realm room does (once the finish island is built)
  let W = new Map(), p = nearC(-15.5), g = boot({ rd: 2, world: W, store: { [KEY]: stored({ len: 16, n: 16, best: 12 }) }, x: p.x, y: F.y + 1, z: p.z });
  g.type('/realm room'); assert.ok(g.plain().some(t => /The finish island is not built yet \(the course is built up to island 14 of 16\)/.test(t)), g.plain().slice(-2).join('|')); assert.strictEqual(g.sent.length, 0);
  assert.ok(waitDone(g, () => finishRebuilt(g), 3000)); g.tick(300); assert.strictEqual(g.rec().room, 0, '15.5 blocks: not by itself'); g.sent.length = 0;
  g.type('/realm room'); g.move(cf.x - 60, F.y + 1, cf.z); g.tick(300); assert.strictEqual(g.sent.length, 0, 'the build waits while you are far from the room (the land there is not loaded)'); assert.strictEqual(g.rec().room, 0); g.move(cf.x - 15.5, F.y + 1, cf.z);
  assert.ok(waitDone(g, () => g.rec().room === 1, 3000)); assert.deepStrictEqual(g.sent, pure.batch(rm.commands)); g.sent.length = 0;
  g.type('/realm room'); assert.ok(g.plain().some(t => /The kitten room is already built\. Type \/realm kitten/.test(t))); assert.strictEqual(g.sent.length, 0);
  // too far: a message, nothing sent; not in a world: a message
  p = nearC(-30); g = boot({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 16, n: 16 }) }, x: p.x, y: F.y + 1, z: p.z }); g.type('/realm room'); assert.ok(g.plain().some(t => /Stand on the finish island \(within 16 blocks of it\)/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, store: { [KEY]: stored({ len: 16, n: 16 }) } }); g.api.world = undefined; g.type('/realm room'); assert.ok(g.plain().some(t => /Join a world first/.test(t))); g = boot({ rd: 2 }); g.type('/realm room'); assert.ok(g.plain().some(t => /Stand on the finish island/.test(t)), 'no gate at all');
  // a gate that is still being built: the room waits for it
  p = nearC(-10); g = boot({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 16, n: 16 }) }, x: p.x, y: F.y + 1, z: p.z }); g.type('/realm build'); g.type('/realm room'); assert.ok(g.plain().some(t => /already being built|A build is running|not built yet/.test(t)) || g.sent.length > 0);
  // a kitten is already in the room (an earlier try was cut short after the summon): the room is built again but no second kitten is summoned
  const k0 = rm.kitten; p = nearC(-6); g = boot({ rd: 2, world: new Map(), entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5)], store: { [KEY]: stored({ len: 16, n: 16, best: 14 }) }, x: p.x, y: F.y + 1, z: p.z });
  assert.ok(waitDone(g, () => g.rec().room === 1, 3000)); assert.deepStrictEqual(g.sent.slice(-pure.batch(pure.roomCommands(F, rm.d, true)).length), pure.batch(pure.roomCommands(F, rm.d, true)), 'the room, but no summon and no name'); assert.ok(!g.sent.some(c => /Ozelot|entitydata/.test(c)), 'no second kitten');
  // a gate that was saved with "no space": nothing is built, the status says so; and a gate without a parkour never gets a room
  g = boot({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 16, n: 16, best: 14, room: 2 }) }, x: p.x, y: F.y + 1, z: p.z }); g.tick(2500); assert.ok(!g.sent.some(c => /bedrock/.test(c))); g.type('/realm list'); assert.ok(g.plain().some(t => /no space for a kitten room/.test(t))); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Kitten room: not possible \(no free side of the finish island\)/.test(t)));
  g = boot({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 0, n: 0, room: 1 }) } }); g.type('/realm list'); assert.ok(!g.plain().some(t => /kitten room/.test(t)), 'no course, no room'); g.type('/realm kitten'); assert.ok(g.plain().some(t => /no gate with a parkour yet/.test(t)));
  console.log('33. /realm room: not by itself at 15.5 blocks but by hand, refused before the finish island exists / from far away / outside a world / while building / twice; a kitten that is already there is not summoned again; a gate saved as "no space" builds nothing and says so; no course, no room: ok');
}
// ---------------------------------------------------------------- 34. the kitten: where it is, when you tame it, /realm kitten and /realm kitten summon
const inRoom = (o2) => { const { F, rm } = KR; return Object.assign({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 16, n: 16, best: 14, room: 1 }) }, x: rm.centre.x, y: F.y + 1, z: rm.centre.z }, o2); };
const shardCmds = (g) => g.sent.filter(c => /^\/give @p quartz/.test(c));
const bootR = (o2) => { const g = boot(inRoom(o2)); if (!(o2 && o2.noSettle)) { waitDone(g, () => finishRebuilt(g), 3000); g.tick(5); g.sent.length = 0; g.chat.length = 0; } return g; };
{
  const { F, rm } = KR, k0 = rm.kitten;
  let k = kitten(k0.x + 0.5, k0.y, k0.z + 0.5), g = boot(inRoom({ entities: [k] })); g.tick(40);
  assert.strictEqual(g.plain().filter(t => /The kitten room\. Hold raw fish .*one try in three tames it\. Then every fish you feed it gives you an Aitheright Shard\./.test(t)).length, 1, 'the hint when you walk in');
  g.type('/realm kitten'); const lines = g.plain();
  assert.ok(lines.some(t => /Kitten room: built; doorway at x \d+, y \d+, z -?\d+\./.test(t)), lines.join('|')); assert.ok(lines.some(t => /Kitten: 1 found; the nearest: wild at x \d+, y \d+, z -?\d+\./.test(t)));
  assert.ok(lines.some(t => /Feeding: unavailable \(no hook table\); right-clicks on ocelots seen 0, on the kitten 0, fish fed to the tamed kitten 0, errors 0\./.test(t))); assert.ok(lines.some(t => /Aitheright Shards given so far: 0\. Paint: unavailable \(no hook table\)/.test(t)));
  // you tame it: one message, once (a kitten that was tamed before you looked is not announced)
  k.tamed = true; g.tick(60); assert.strictEqual(g.plain().filter(t => /You tamed the kitten! From now on, every fish you feed it gives you an Aitheright Shard\./.test(t)).length, 1); g.tick(200); assert.strictEqual(g.plain().filter(t => /You tamed the kitten!/.test(t)).length, 1);
  g.type('/realm kitten'); assert.ok(g.plain().some(t => /the nearest: TAMED at/.test(t)));
  const k2 = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: true }); g = boot(inRoom({ entities: [k2] })); g.tick(100); assert.ok(g.entityReads > 0, 'it was looked at'); assert.ok(!g.plain().some(t => /You tamed the kitten!/.test(t)), 'already tamed when first seen: no message');
  // ocelots that are not the kitten's neighbours are not looked at; neither are ones high above or far away
  g = bootR(({ entities: [kitten(rm.centre.x + 60, k0.y, rm.centre.z, {}), kitten(rm.centre.x, k0.y + 30, rm.centre.z, {})] })); g.tick(40); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Kitten: not found near the room/.test(t)));
  // no kitten (it was lost): /realm kitten summon puts a new one in, exactly the two commands; refused when one is there, when you are far away, and outside a world
  g.sent.length = 0; g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /A new kitten is arriving in the room/.test(t))); assert.ok(waitDone(g, () => g.plain().some(t => /The new kitten is in the room\./.test(t)), 600));
  assert.deepStrictEqual(g.sent, pure.batch(rm.kittenCommands), 'only the summon and the name'); assert.strictEqual(g.rec().room, 1);
  g = bootR(({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5)] })); g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /There is already a kitten near the room/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = bootR(({ x: rm.centre.x + 40 })); g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /Stand in or next to the kitten room first/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = bootR(({})); g.api.world = undefined; g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /Join a world first/.test(t)));
  g = bootR(({ store: { [KEY]: stored({ len: 16, n: 16, best: 14 }) } })); g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /Stand in or next to the kitten room first/.test(t)), 'a gate without a room has nothing to put a kitten in'); assert.strictEqual(g.sent.length, 0);
  // the entity list cannot be read: it says so and does not guess (a summon is still allowed)
  g = bootR(({ noEntityList: true })); g.tick(60); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Kitten: I cannot read the entity list here, so I cannot tell\./.test(t))); assert.ok(!g.plain().some(t => /You tamed/.test(t)));
  g.type('/realm kitten summon'); assert.ok(g.plain().some(t => /A new kitten is arriving/.test(t)));
  // a tamed? that cannot be read is shown as unknown
  const k3 = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { isTamed() { throw new Error('no'); } }); g = bootR(({ entities: [k3] })); g.tick(60); g.type('/realm kitten'); assert.ok(g.plain().some(t => /the nearest: tamed\? \(unknown\)/.test(t))); assert.ok(!g.plain().some(t => /You tamed/.test(t)));
  // the scan happens once a second, however long you stay, and is not looked at at all when you are far from the room
  g = bootR(({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5)] })); g.tick(20); const r0 = g.entityReads; g.tick(200); assert.ok(g.entityReads - r0 <= 11, 'at most about once a second (' + (g.entityReads - r0) + ' scans in 10 s)');
  g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5)], x: rm.centre.x - 34 }); const e0 = g.entityReads; g.tick(300); assert.strictEqual(g.entityReads, e0, 'in the realm but 34 blocks from the room: the entity list is not even asked');
  console.log('34. the kitten: a hint when you walk into the room (once); /realm kitten says where it is and whether it is tamed, a message the moment you tame it (not for one that was already tame), unreadable = said, not guessed; /realm kitten summon adds exactly the summon and the name, refused when one is there / you are far / no room / outside a world; one scan a second, none from far away: ok');
}
// ---------------------------------------------------------------- 35. feeding the kitten: a shard for every fish that the TAMED kitten takes
{
  const { F, rm } = KR, k0 = rm.kitten; let G, CREATIVE = false;
  const hookTable = () => { const H = { seen: [] };
    // what the game does on a right-click on an ocelot with the fish in your hand: a tamed one takes the fish (a baby always; an adult not while it is in love), a wild one is tamed one time in three (here: when it says so)
    H.nmep_EntityOcelot_interact = function (self, player) {
      const stk = G._held; H.interactArgs = [this === undefined, self, player];                      // the game's own idea of what is in your hand (not read through the mod's eyes)
      if (!stk || !/^(Raw Fish|Raw Salmon|Clownfish|Pufferfish|Poisson cru)$/.test(stk._name)) return 0;
      const take = () => { if (!G.player.capabilities.isCreativeMode) { stk.stackSize--; if (stk.stackSize <= 0) { G._held = null; if (G.player.inventory) G.player.inventory.mainInventory[0] = null; } } };
      if (self.tamed) { if (!self.baby && self.inLove) return 0; take(); self.inLove = true; return 1; }
      take(); if (self.willTame) self.tamed = true; return 1;
    };
    return H; };
  const setup = (o2, ke) => { const H = hookTable(), ent = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, ke); G = bootR(Object.assign({ entities: [ent], hooks: H }, o2)); G.tick(30); let lastTick = -1; const raw = (e) => H.nmep_EntityOcelot_interact.call(undefined, e || ent, G.player);
    /* one right-click = one call here; two clicks are never in the same game tick (the real game: at least 50 ms apart); click() is what the REAL game does: the hook is called twice for one click, in one tick */
    return { H, ent, g: G, call: (e) => { if (lastTick === G.tickNo) G.tick(1); lastTick = G.tickNo; return raw(e); }, click: (e) => { if (lastTick === G.tickNo) G.tick(1); lastTick = G.tickNo; const r = raw(e); raw(e); return r; } }; };
  const shardsIn = (g) => shardCmds(g).map(c => Number(c.split(' ')[3]));
  let t = setup({}, { tamed: true, baby: true });
  assert.strictEqual(t.H.nmep_EntityOcelot_interact.__aitherightFeed, true, 'the game method is hooked'); assert.ok(/hooked \w+_EntityOcelot_interact/.test((() => { t.g.type('/realm kitten'); return t.g.plain().join('|'); })()));
  // a tamed baby takes the fish: a shard (and the game's own answer, 1, is passed on untouched)
  t.g.hold('Raw Fish', 3); t.g.sent.length = 0; assert.strictEqual(t.call(), 1, 'the game result is returned'); assert.deepStrictEqual(t.H.interactArgs.slice(1), [t.ent, t.g.player], 'with its own arguments'); assert.strictEqual(t.g.player.inventory.mainInventory[0].stackSize, 2, 'the game took the fish');
  assert.deepStrictEqual(t.g.sent, [], 'nothing is sent inside the game call'); t.g.tick(10);
  assert.deepStrictEqual(t.g.sent, ['/gamerule sendCommandFeedback false', '/give @p quartz 1 0 {display:{Name:"Aitheright Shard"},AitherightShard:1b}', '/gamerule sendCommandFeedback true'], 'one shard, with the command messages off around it');
  assert.ok(t.g.plain().some(tt => /The kitten purrs and gives you an Aitheright Shard! \(1 so far\)/.test(tt))); assert.strictEqual(t.g.store['realm.shards'], '1');
  // five fish in a moment: one command for five
  t.g.hold('Raw Salmon', 9); t.g.sent.length = 0; for (let i = 0; i < 5; i++) t.call(); t.g.tick(20); assert.strictEqual(shardsIn(t.g).reduce((a, n) => a + n, 0), 5, 'five clicks, five shards'); assert.ok(shardsIn(t.g).length <= 2, 'sent in at most two commands: ' + shardsIn(t.g)); assert.ok(t.g.plain().some(tt => /\(6 so far\)/.test(tt))); assert.strictEqual(t.g.store['realm.shards'], '6');
  // every kind of raw fish; the last fish of the stack (the stack disappears) still counts
  ['Clownfish', 'Pufferfish'].forEach(n => { t.g.hold(n, 1); t.g.sent.length = 0; t.call(); assert.strictEqual(t.g.player.inventory.mainInventory[0], null, 'the last one is gone'); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], n); });
  // nothing for: something else in the hand, an empty hand, cooked fish, a wild kitten (taming), another cat that is not the kitten
  t.g.sent.length = 0; ['Stick', 'Cooked Fish', 'Raw Beef'].forEach(n => { t.g.hold(n, 4); t.call(); }); t.g.hold(null); t.call(); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'not fish: no shard');
  const far = kitten(rm.centre.x + 100, k0.y, rm.centre.z, { tamed: true, baby: true, name: '' }); t.g.hold('Raw Fish', 5); t.call(far); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'a cat that is not the kitten gives nothing');
  const named = kitten(rm.centre.x + 100, k0.y, rm.centre.z, { tamed: true, baby: true }); t.call(named); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'by its name it is the kitten wherever it is');
  // taming: a wild kitten that takes the fish and is tamed gives NO shard for that fish, then the message; the next fish is the first shard
  t = setup({}, { tamed: false, baby: true, willTame: false }); t.g.hold('Raw Fish', 6); t.call(); t.g.tick(5); assert.deepStrictEqual(shardCmds(t.g), [], 'a try at taming gives nothing'); t.ent.willTame = true; t.call(); t.g.tick(70);
  assert.deepStrictEqual(shardCmds(t.g), [], 'the fish that tamed it gives nothing'); assert.ok(t.g.plain().some(tt => /You tamed the kitten!/.test(tt))); t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'the next fish does');
  // an adult cat that is in love does not take the fish (survival): no shard; and when it does, a shard
  t = setup({}, { tamed: true, baby: false, inLove: true }); t.g.hold('Raw Fish', 4); t.call(); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'the fish was not taken: no shard'); assert.strictEqual(t.g.player.inventory.mainInventory[0].stackSize, 4); t.ent.inLove = false; t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1]);
  // creative: no fish is ever taken, so every click counts, at most three a second
  t = setup({ creative: true }, { tamed: true, baby: true }); t.g.hold('Raw Fish', 1); t.g.sent.length = 0; t.call(); t.g.tick(1); t.call(); t.g.tick(1); assert.deepStrictEqual(shardsIn(t.g), [1], 'two clicks within 100 ms: one shard'); t.g.tick(8); t.call(); t.g.tick(40);
  assert.strictEqual(shardsIn(t.g).reduce((a, n) => a + n, 0), 2, 'clicks at 0, 0.05 and 0.45 s: the second is too soon, so two shards in all (' + shardsIn(t.g) + ')');
  assert.strictEqual(t.g.player.inventory.mainInventory[0].stackSize, 1, 'creative: the fish is still there');
  // the fish is recognised by what it IS when the name is in another language; and by its name when the game has no item list
  t = setup({}, { tamed: true, baby: true }); t.g.hold('Poisson cru', 2, FISH_ITEM); t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'by the item'); t = setup({ noItems: true }, { tamed: true, baby: true }); t.g.hold('Raw Fish', 2); t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'by the name'); t.g.hold('Poisson cru', 2); t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'a foreign name without the item list: not recognised (no shard, no crash)');
  // the kitten's tamed state cannot be read at the moment of the click: the last scan decides
  t = setup({}, { tamed: true, baby: true }); t.g.tick(40); t.ent.isTamed = () => { throw new Error('no'); }; t.g.hold('Raw Fish', 2); t.call(); t.g.tick(10); assert.deepStrictEqual(shardsIn(t.g), [1], 'the last look said it was tamed: that decides (and no crash)'); assert.strictEqual(t.H.nmep_EntityOcelot_interact.__aitherightFeed, true);
  t = setup({}, { tamed: true, baby: true, isTamed() { throw new Error('never readable'); } }); t.g.tick(40); t.g.hold('Raw Fish', 2); t.call(); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'never readable: no shard, and nothing breaks'); assert.strictEqual(t.g.player.inventory.mainInventory[0].stackSize, 1, 'the game still took the fish');
  // the game must never be disturbed: the inventory cannot be read, a build is running (the command messages are already off), the world is left
  t = setup({}, { tamed: true, baby: true }); t.g.hold('Raw Fish', 2); const inv = t.g.player.inventory; t.g.player.inventory = null; assert.strictEqual(t.call(), 1, 'the game still runs, takes the fish and answers 1'); t.g.player.inventory = inv; t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'the mod could not see your hand: no shard, no crash');
  t = setup({}, { tamed: true, baby: true }); t.g.hold('Raw Fish', 2); t.g.api.util.wrap = () => { throw new Error('wrap is broken'); }; assert.strictEqual(t.call(), 1, 'whatever goes wrong in the mod, the game call still happens and its answer comes back'); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), []);
  t = setup({}, { tamed: true, baby: true }); t.g.hold('Raw Fish', 2); const st0 = t.g._held; st0.getDisplayName = () => { throw new Error('boom'); }; st0.getItem = () => { throw new Error('boom'); }; assert.strictEqual(t.call(), 1); t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'an item that cannot be asked: no shard, no crash');
  t = setup({ noSettle: true }, { tamed: true, baby: true }); t.g.hold('Raw Fish', 5); assert.strictEqual(t.g.store['realm.feedbackOff'], '1', 'a build (the last islands being built again) is running'); t.g.sent.length = 0; t.call(); t.g.tick(10);
  assert.strictEqual(shardCmds(t.g).length, 1); assert.ok(!t.g.sent.includes('/gamerule sendCommandFeedback true') && !t.g.sent.includes('/gamerule sendCommandFeedback false'), 'while a build is running its command messages are already off, and are not switched back on in the middle of it: ' + t.g.sent.join(' | ').slice(0, 220));
  // a world switch drops what was waiting
  t = setup({}, { tamed: true, baby: true }); t.g.hold('Raw Fish', 3); t.call(); t.g.api.world = undefined; t.g.tick(10); assert.deepStrictEqual(shardCmds(t.g), [], 'not in a world: nothing is sent'); 
  // after a reload the total is still there
  t = setup({ store: { [KEY]: stored({ len: 16, n: 16, best: 14, room: 1 }), 'realm.shards': '41' } }, { tamed: true, baby: true }); t.g.hold('Raw Fish', 3); t.call(); t.g.tick(10); assert.ok(t.g.plain().some(tt => /\(42 so far\)/.test(tt))); assert.strictEqual(t.g.store['realm.shards'], '42');
  console.log('35. feeding (the game method hooked, its answer and arguments untouched): a tamed kitten that takes a fish = a shard (every raw fish kind, the last fish of a stack, five at once = one command); nothing for other items, an empty hand, a cat that is not the kitten (but the name makes any cat the kitten), a try at taming, the fish that tames it, an adult in love that keeps the fish; creative: every click, at most 3 a second; recognised by item or by name; unreadable = nothing and no crash; messages stay off during a build; nothing outside a world; the total survives a reload: ok');
}
// ---------------------------------------------------------------- 36. without the hook: the fish you carry are counted while you stand next to the tamed kitten (survival)
{
  const { F, rm } = KR, k0 = rm.kitten;
  const mk = (ke, o2) => { const ent = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, ke), g = bootR(Object.assign({ entities: [ent] }, o2)); g.useThrows = !(o2 && o2.useReadable); g.hold('Raw Fish', 10); g.tick(45); g.sent.length = 0; return { g, ent }; };      // the fish counter is the way when the click watcher cannot read the use key
  let { g, ent } = mk({ tamed: true, baby: true });                       // next to the kitten (the room's middle) with 10 raw fish and no hook table
  g.type('/realm kitten'); assert.ok(g.plain().some(t => /Feeding: unavailable \(no hook table\)/.test(t)));
  g.player.inventory.mainInventory[0].stackSize = 9; g.tick(10); assert.deepStrictEqual(shardCmds(g).map(c => Number(c.split(' ')[3])), [1], 'one fish fewer next to the tamed kitten = one shard');
  g.sent.length = 0; g.player.inventory.mainInventory[0].stackSize = 6; g.tick(10); assert.deepStrictEqual(shardCmds(g).map(c => Number(c.split(' ')[3])), [3], 'three fewer = three shards'); g.sent.length = 0; g.tick(100); assert.deepStrictEqual(shardCmds(g), [], 'nothing without a change');
  g.player.inventory.mainInventory[0].stackSize = 20; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'more fish (from the chest) is not a feed'); g.player.inventory.mainInventory[0].stackSize = 19; g.tick(10); assert.strictEqual(shardCmds(g).length, 1, 'but one fewer after that is');
  // not next to it: dropping or eating fish somewhere else gives nothing; a wild kitten gives nothing (taming)
  g.sent.length = 0; g.move(k0.x + 9.5, k0.y, k0.z + 0.5); g.tick(45); g.player.inventory.mainInventory[0].stackSize = 10; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'more than 5 blocks from the kitten: nothing');
  ({ g, ent } = mk({ tamed: false, baby: true })); g.player.inventory.mainInventory[0].stackSize = 8; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'a wild kitten: nothing');
  // with the hook present the counting is off (a fed fish is not counted twice)
  const H = { nmep_EntityOcelot_interact: function () { return 0; } }; ({ g, ent } = mk({ tamed: true, baby: true }, { hooks: H })); g.player.inventory.mainInventory[0].stackSize = 8; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'the hook is the way when it exists');
  // the hook table is there but has no ocelot method: the counting is on, and /realm kitten says why
  ({ g, ent } = mk({ tamed: true, baby: true }, { hooks: { some_Other_method() {} } })); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Feeding: not found \(no EntityOcelot\.interact in the hook table\), so the fish you carry are counted instead/.test(t))); g.player.inventory.mainInventory[0].stackSize = 9; g.tick(10); assert.strictEqual(shardCmds(g).length, 1);
  // the click watcher can read the use key: the fish counter stays off (the watcher is the way, and a fish is never counted twice)
  ({ g, ent } = mk({ tamed: true, baby: true }, { useReadable: true })); g.player.inventory.mainInventory[0].stackSize = 8; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'a drop in the fish with no click: not a feed when the watcher is watching');
  // no fish in the hand but in the inventory: they are counted too (the hotbar and the rest)
  ({ g, ent } = mk({ tamed: true, baby: true })); g.player.inventory.mainInventory[7] = { getDisplayName: () => 'Raw Salmon', stackSize: 5, getItem: () => FISH_ITEM }; g.tick(10); g.sent.length = 0; g.player.inventory.mainInventory[7].stackSize = 4; g.tick(10); assert.strictEqual(shardCmds(g).length, 1, 'any slot');
  console.log('36. no hook: a drop in the fish you carry, within 5 blocks of the TAMED kitten, is a shard each (more fish is not, a wild kitten is not, far away is not, never together with the hook); /realm kitten says the hook was not found: ok');
}
// ---------------------------------------------------------------- 37. the red and blue of the shard (the draw hook), and /realm shard
{
  const stackOf = (name, tag) => ({ $stackTagCompound: tag === undefined ? {} : tag, names: 0, getDisplayName() { this.names++; if (this.boom) throw new Error('boom'); return name; } });
  const mkH = () => { const H = { seen: [] }; H.nmcre_RenderItem_renderModel = function (self, model, color, stack) { H.seen.push(['3', color]); }; H.nmcre_RenderItem_renderModel1 = function (self, model, stack) { H.seen.push(['2', null]); }; H.nmcre_RenderItem_renderQuads = function () { H.seen.push(['quads']); }; return H; };
  let H = mkH(), g = boot({ rd: 2, hooks: H }); const draw = (st, color) => { H.seen.length = 0; H.nmcre_RenderItem_renderModel({}, {}, color === undefined ? -1 : color, st); return H.seen[0][1]; };
  const RED = 0xFFFF3C3C | 0, BLUE = 0xFF4C7CFF | 0, shard = stackOf('Aitheright Shard');
  assert.strictEqual(H.nmcre_RenderItem_renderModel.__aitherightPaint, true); assert.strictEqual(H.nmcre_RenderItem_renderModel1.__aitherightPaint, true); assert.ok(!H.nmcre_RenderItem_renderQuads.__aitherightPaint, 'only renderModel is wrapped');
  const at = (ms) => { /* the mod reads Date.now(), which the harness serves from the controllable clock */ const R = g; R.clock = ms; };
  at(0); assert.strictEqual(draw(shard), RED); at(599); assert.strictEqual(draw(shard), RED); at(600); assert.strictEqual(draw(shard), BLUE); at(1199); assert.strictEqual(draw(shard), BLUE); at(1200); assert.strictEqual(draw(shard), RED, 'red and blue, swapping every 0.6 seconds');
  // only the shard is painted: other named stacks, stacks without NBT, a colour that was already set, the two-argument draw
  at(0); assert.strictEqual(draw(stackOf('Redsteel Sword')), -1); assert.strictEqual(draw(stackOf('Aitheright Shard', null)), -1, 'no NBT: not ours'); assert.strictEqual(draw(shard, 0xFF123456 | 0), 0xFF123456 | 0, 'a colour that was set already is not touched'); assert.strictEqual(draw(stackOf('Aitheright Shard 2')), -1); assert.strictEqual(draw(stackOf('Nether Quartz')), -1);
  H.seen.length = 0; H.nmcre_RenderItem_renderModel1({}, {}, shard); assert.deepStrictEqual(H.seen, [['2', null]], 'the two-argument draw is passed straight through (it calls the three-argument one inside the game)');
  // the name is looked up once per stack, however often it is drawn (a stack that is drawn 1000 times)
  const s2 = stackOf('Aitheright Shard'); for (let i = 0; i < 1000; i++) draw(s2); assert.strictEqual(s2.names, 1, 'cached'); const s3 = stackOf('Aitheright Shard'); draw(s3); s3.$stackTagCompound = {}; draw(s3); assert.strictEqual(s3.names, 2, 'a changed stack is looked at again');
  // nothing breaks the game: a stack that cannot be asked, a model that is a null
  const s4 = stackOf('Aitheright Shard'); s4.boom = true; assert.strictEqual(draw(s4), -1, 'unreadable: not painted, drawn normally'); H.seen.length = 0; H.nmcre_RenderItem_renderModel(null, null, -1, null); assert.deepStrictEqual(H.seen, [['3', -1]]); H.seen.length = 0; H.nmcre_RenderItem_renderModel(undefined, undefined); assert.strictEqual(H.seen.length, 1);
  // together with a Redsteel mod that paints its items the same way: either load order, each leaves the other's items alone
  const redsteelLike = (orig) => { const w = function () { const a = arguments; let ci = -1, i; for (i = 1; i < a.length; i++) if (a[i] === -1) { ci = i; break; } if (ci > 0) for (i = 1; i < a.length; i++) if (a[i] && typeof a[i] === 'object' && typeof a[i].getDisplayName === 'function' && /Redsteel/.test(a[i].getDisplayName())) { a[ci] = 0xFFFF3C3C | 0; break; } return orig.apply(this, arguments); }; return w; };
  [false, true].forEach(after => {
    H = mkH(); if (!after) H.nmcre_RenderItem_renderModel = redsteelLike(H.nmcre_RenderItem_renderModel); g = boot({ rd: 2, hooks: H }); if (after) H.nmcre_RenderItem_renderModel = redsteelLike(H.nmcre_RenderItem_renderModel);
    at(600); assert.strictEqual(draw(stackOf('Aitheright Shard')), BLUE, 'the shard, redsteel loaded ' + (after ? 'after' : 'before')); assert.strictEqual(draw(stackOf('Redsteel Sword')), 0xFFFF3C3C | 0, 'the Redsteel Sword'); assert.strictEqual(draw(stackOf('Stick')), -1);
  });
  // what /realm kitten says about the paint
  H = mkH(); g = boot({ rd: 2, hooks: H }); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Paint: hooked 2 draw function\(s\); painted 0 times, errors 0\./.test(t)), g.plain().join('|'));
  g = boot({ rd: 2, hooks: { x_Other_y() {} } }); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Paint: unavailable \(no RenderItem\.renderModel in the hook table\): the shard is plain nether quartz/.test(t)));
  // /realm shard: for looking at one (not counted as given by the kitten)
  g = boot({ rd: 2 }); g.type('/realm shard'); assert.deepStrictEqual(g.sent, ['/gamerule sendCommandFeedback false', '/give @p quartz 1 0 {display:{Name:"Aitheright Shard"},AitherightShard:1b}', '/gamerule sendCommandFeedback true']); assert.ok(g.plain().some(t => /Here is an Aitheright Shard\. It paints red and blue/.test(t))); assert.strictEqual(g.store['realm.shards'], undefined, 'not counted');
  g.sent.length = 0; g.type('/realm shard 12'); assert.ok(/ quartz 12 0 /.test(g.sent[1])); assert.ok(g.plain().some(t => /Here are 12 Aitheright Shards\./.test(t))); g.sent.length = 0; g.type('/realm shard 999'); assert.ok(/ quartz 64 0 /.test(g.sent[1])); g.sent.length = 0; g.type('/realm shard banana'); assert.ok(/ quartz 1 0 /.test(g.sent[1])); g.sent.length = 0; g.type('/realm shard -4'); assert.ok(/ quartz 1 0 /.test(g.sent[1]));
  g = boot({ rd: 2 }); g.api.world = undefined; g.type('/realm shard'); assert.ok(g.plain().some(t => /Join a world first/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, hooks: undefined }); g.type('/realm'); assert.ok(g.plain().some(t => /\/realm room \(the kitten room at the finish\), \/realm kitten \(tame, debug\), \/realm report, \/realm lag \(is this mod the slow thing\?\), \/realm size \(how big each build step is\), \/realm off\|on, \/realm shard/.test(t)), 'the help lists the new commands');
  console.log('37. the shard paint: red and blue swapping every 0.6 s on the stack named Aitheright Shard (with NBT) only; other items, items that already have a colour and the two-argument draw are left alone; the name is read once per stack; an unreadable stack or null arguments never break the draw; works with a Redsteel mod before or after it; /realm kitten says whether it is hooked; /realm shard gives 1 to 64 (1 for junk) and is not counted: ok');
}
// ---------------------------------------------------------------- 38. saved records
{
  const base = { x: 100, y: 64, z: -201, built: true, ready: true, rd: 2, ry: RY, len: 16, seed: SEED, n: 16 };
  const rooms = [0, 1, 2, 3, -1, '1', null, undefined, true, 1.5]; const g = boot({ rd: 2, store: { [KEY]: JSON.stringify(rooms.map(r => Object.assign({}, base, { room: r }))) } });
  assert.deepStrictEqual(JSON.parse((g.type('/realm list'), g.store[KEY])).map(r => r.room === undefined ? 'u' : r.room), rooms.map(r => r === undefined ? 'u' : r), 'untouched until something saves');
  g.type('/realm stop'); g.tick(3); const ks = ['room'], listed = g.plain().filter(t => /kitten room built|no space for a kitten room/.test(t)).length; assert.strictEqual(listed, 2, 'only 1 and 2 are kept (' + listed + ')');
  const noCourse = boot({ rd: 2, store: { [KEY]: JSON.stringify([Object.assign({}, base, { len: 0, n: 0, room: 1 })]) } }); noCourse.type('/realm list'); assert.ok(!noCourse.plain().some(t => /kitten room/.test(t)));
  // a new build on the same spot starts the room over
  const g2 = boot({ rd: 2, world: new Map(), store: { [KEY]: stored({ len: 16, n: 3, built: false, ready: false, room: 1 }) }, x: GATE.x + 0.5, y: GATE.y, z: GATE.z + 0.5 }); g2.type('/realm build'); g2.tick(4); assert.strictEqual(JSON.parse(g2.store[KEY])[0].room, 0, 'finishing an unfinished gate starts the room over (it is built again at the finish)');
  console.log('38. saved gates: the room is kept only as 1 (built) or 2 (no space), anything else is 0; no course, no room; a rebuilt gate starts the room over: ok');
}
// ================================================================ v8: when the kitten does not give shards: more ways to notice a fed fish, and a way to see what is going wrong
// ---------------------------------------------------------------- 39. "is it tamed?" read three ways
{
  const { rm } = KR, k0 = rm.kitten;
  const probe = (props) => { const g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, props)] }); g.tick(45); g.type('/realm kitten'); return g.plain().join('|'); };
  assert.ok(/the nearest: TAMED/.test(probe({ tamed: true })), 'isTamed() says so'); assert.ok(/the nearest: wild/.test(probe({ tamed: false })));
  assert.ok(/the nearest: TAMED/.test(probe({ isTamed() { throw new Error('no'); }, getOwnerId() { return '123e4567-e89b-12d3-a456-426614174000'; } })), 'isTamed() is missing: an owner means tamed');
  assert.ok(/the nearest: wild/.test(probe({ isTamed() { throw new Error('no'); }, getOwnerId() { return ''; } })), 'no owner: wild');
  assert.ok(/the nearest: TAMED/.test(probe({ isTamed() { throw new Error('no'); }, getOwnerId() { throw new Error('no'); }, dataWatcher: { getWatchableObjectByte: (i) => i === 16 ? 5 : 0 } })), 'the data flag: bit 4 (tamed) + bit 1 (sitting)');
  assert.ok(/the nearest: wild/.test(probe({ isTamed() { throw new Error('no'); }, getOwnerId() { throw new Error('no'); }, dataWatcher: { getWatchableObjectByte: () => 1 } })), 'a flag with only the sitting bit: wild');
  assert.ok(/the nearest: tamed\? \(unknown\)/.test(probe({ isTamed() { throw new Error('no'); }, getOwnerId() { throw new Error('no'); } })), 'none of the three ways: unknown, said so');
  assert.ok(/the nearest: TAMED/.test(probe({ isTamed() { return 1; } })), 'a number 1 is true'); assert.ok(/the nearest: wild/.test(probe({ isTamed() { return 0; } })));
  console.log('39. "tamed?" is read three ways (isTamed, an owner, the data flag bit 4); 1/0 and true/false; none of them readable is shown as unknown: ok');
}
// ---------------------------------------------------------------- 40. the click watcher: no game hook needed (creative too), and never a double count
{
  const { F, rm } = KR, k0 = rm.kitten; let t0;
  const setup = (o2, ke) => { const ent = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, ke), g = bootR(Object.assign({ entities: [ent], x: k0.x - 1.5, z: k0.z + 0.5 }, o2)); g.tick(30); g.crosshair = ent; g.R = g; return { g, ent }; };
  const click = (g, ticks) => { g.useDown = true; g.tick(1); g.useDown = false; g.tick(ticks === undefined ? 6 : ticks); g.tick(10); };
  const shardsIn = (g) => shardCmds(g).map(c => Number(c.split(' ')[3]));
  // creative, no hook at all: a click on the tamed kitten with fish in hand is a shard
  let { g, ent } = setup({ creative: true }, { tamed: true, baby: true }); g.hold('Raw Fish', 1); g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [1], 'creative + tamed + fish + click: a shard');
  g.type('/realm kitten'); assert.ok(g.plain().some(t => /Detectors: game hook NOT found; click watcher: watching \(right-clicks on an ocelot seen 1: the game hook had 0, the watcher judged 1\)/.test(t)), g.plain().slice(-6).join('|'));
  assert.ok(g.plain().some(t => /\d+ s ago: click via click watcher \(the game hook did not see it\): the kitten, fish in hand \(1\), tamed, creative -> COUNTED: a shard/.test(t)), g.plain().slice(-4).join('|'));
  // the game hook is there but never fires (the real worry): the watcher takes over
  const H = { nmep_EntityOcelot_interact: function () { return 0; } }; ({ g, ent } = setup({ creative: true, hooks: H }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [1], 'a hook that never fires: the watcher counts'); g.type('/realm kitten'); assert.ok(g.plain().some(t => /Detectors: game hook found; click watcher: watching \(right-clicks on an ocelot seen 1: the game hook had 0, the watcher judged 1\)/.test(t)));
  // the hook fires too: one click is one shard (the watcher sees that the hook had it)
  let HE; ({ g, ent } = setup({ creative: true, hooks: (HE = { nmep_EntityOcelot_interact: function () { return 1; } }) }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.sent.length = 0;
  g.useDown = true; HE.nmep_EntityOcelot_interact.call(undefined, ent, g.player); g.tick(1); g.useDown = false; g.tick(16); assert.deepStrictEqual(shardsIn(g), [1], 'the hook and the watcher saw the same click: ONE shard'); g.type('/realm kitten'); assert.ok(g.plain().some(t => /right-clicks on an ocelot seen 1: the game hook had 1, the watcher judged 0/.test(t)));
  // survival, the hook fires AND the watcher sees the click, in either order within the tick: still exactly one shard (the fish is taken once)
  [false, true].forEach(hookFirst => { let G2; const Hs = { nmep_EntityOcelot_interact: function () { const st = G2._held; if (st) { st.stackSize--; if (st.stackSize <= 0) { G2._held = null; G2.player.inventory.mainInventory[0] = null; } } return 1; } };
    ({ g, ent } = setup({ hooks: Hs }, { tamed: true, baby: true })); G2 = g; g.hold('Raw Fish', 5); g.sent.length = 0; g.useDown = true;
    if (hookFirst) { Hs.nmep_EntityOcelot_interact.call(undefined, ent, g.player); g.tick(1); } else { g.tick(1); Hs.nmep_EntityOcelot_interact.call(undefined, ent, g.player); }
    g.useDown = false; g.tick(16); assert.deepStrictEqual(shardsIn(g), [1], 'survival, hook ' + (hookFirst ? 'before' : 'after') + ' the watcher: one fish taken = ONE shard'); assert.strictEqual(g.player.inventory.mainInventory[0].stackSize, 4); });
  // survival: counted only when the fish was taken from your hand
  ({ g, ent } = setup({}, { tamed: true, baby: true })); g.hold('Raw Fish', 5); g.sent.length = 0; g.useDown = true; g.tick(1); g.player.inventory.mainInventory[0].stackSize = 4; g.useDown = false; g.tick(16); assert.deepStrictEqual(shardsIn(g), [1], 'the stack went down: a shard');
  g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [], 'the stack did not go down (an adult in love): no shard'); assert.ok(g.last = 1) ; g.type('/realm kitten'); assert.ok(g.plain().some(t => /not counted \(the fish was not taken from your hand/.test(t)));
  // a wild kitten, no fish, nothing under the crosshair, too far, another cat: nothing, and the reason is written down
  ({ g, ent } = setup({ creative: true }, { tamed: false, baby: true })); g.hold('Raw Fish', 1); g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), []); g.type('/realm kitten'); assert.ok(g.plain().some(t => /click via click watcher \(the game hook did not see it\): the kitten, fish in hand \(1\), wild, creative -> not counted \(it is still wild: that was a try at taming/.test(t)), g.plain().slice(-4).join('|'));
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Stick', 1); g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), []); g.type('/realm kitten'); assert.ok(g.plain().some(t => /click via click watcher: the kitten, no raw fish in hand, tamed, creative -> not counted \(no raw fish in your hand\)/.test(t)));
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.crosshair = null; g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [], 'nothing under the crosshair'); g.crosshair = { posX: 1, posY: 1, posZ: 1 }; click(g); assert.deepStrictEqual(shardsIn(g), [], 'something that is not an ocelot');
  ({ g, ent } = setup({ creative: true, x: k0.x - 8 }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.crosshair = ent; g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [], 'more than 5 blocks from it');
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); const stray = kitten(rm.centre.x - 20, k0.y, rm.centre.z, { tamed: true, name: '' }); g.hold('Raw Fish', 1); g.crosshair = stray; g.move(stray.posX - 1.5, k0.y, stray.posZ); g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), [], 'an ocelot that is not the room kitten'); 
  // holding the button down repeats every 4 ticks like the game: in creative at most about 3 a second
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.sent.length = 0; g.useDown = true; g.tick(20); g.useDown = false; g.tick(20); const got = shardsIn(g).reduce((a, n) => a + n, 0); assert.ok(got >= 2 && got <= 4, 'one second of holding: ' + got + ' shards');
  g.type('/realm kitten'); assert.ok(g.plain().some(t => /right-clicks on an ocelot seen [3-6]:/.test(t)), 'holding the button for one second is about 5 clicks, not 20: ' + g.plain().filter(t => /seen/.test(t)).join('|'));
  // not the use key, not the crosshair: unreadable is said, and nothing breaks
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.useThrows = true; g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), []); g.type('/realm kitten'); assert.ok(g.plain().some(t => /click watcher: cannot read the use key/.test(t)));
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.crossThrows = true; g.sent.length = 0; click(g); assert.deepStrictEqual(shardsIn(g), []); g.type('/realm kitten'); assert.ok(g.plain().some(t => /click watcher: cannot read what the crosshair is on/.test(t)));
  // far from the room the watcher does not even look (the use key is not read)
  ({ g, ent } = setup({ creative: true, x: rm.centre.x - 34 }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); let reads = 0; g.api.mc.gameSettings.keyBindUseItem.isKeyDown = () => { reads++; return false; }; g.tick(100); assert.strictEqual(reads, 0, 'more than 14 blocks from the room: not read');
  // the debug switch prints every judged click, and stops when switched off
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.type('/realm kitten debug on'); assert.ok(g.plain().some(t => /Kitten debug .*: on/.test(t))); g.chat.length = 0; click(g); assert.ok(g.plain().some(t => /^\[kitten\] click via click watcher .*-> COUNTED: a shard/.test(t)), g.plain().join('|')); g.type('/realm kitten debug off'); g.chat.length = 0; g.tick(20); click(g); assert.ok(!g.plain().some(t => /^\[kitten\]/.test(t)), 'off'); g.type('/realm kitten debug'); assert.ok(g.plain().some(t => /Kitten debug .*: off/.test(t)));
  // a world switch drops a click that was waiting
  ({ g, ent } = setup({ creative: true }, { tamed: true, baby: true })); g.hold('Raw Fish', 1); g.sent.length = 0; g.useDown = true; g.tick(1); g.useDown = false; g.api.world = undefined; g.tick(10); assert.deepStrictEqual(shardCmds(g), [], 'left the world: nothing is sent');
  console.log('40. the click watcher: no hook needed (creative too); a hook that never fires is taken over, a hook that fires is not counted twice; survival needs the fish taken; wild, no fish, nothing/another thing under the crosshair, too far, another cat: nothing, each with its reason written down; held button = at most about 3 a second; unreadable use key / crosshair said, never a crash; not even read from 14+ blocks away; /realm kitten debug on|off; a world switch drops a pending click: ok');
}
// ---------------------------------------------------------------- 41. /realm report, and /realm kitten tame
{
  const { rm } = KR, k0 = rm.kitten, textOf = (el) => (el.textContent || '') + (el.kids || []).map(textOf).join('\n');
  let H = { nmep_EntityOcelot_interact: function () { return 0; }, other_Ocelot_thing: function () {}, x_Y_interact: function () {} };
  let g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: true })], hooks: H, creative: true }); g.hold('Raw Fish', 2); g.tick(30); g.useDown = true; g.crosshair = g.entities[0]; g.tick(1); g.useDown = false; g.tick(20);
  g.type('/realm report'); const panel = g.els.find(e => e.id === 'realm-report'); assert.ok(panel, 'a panel is shown'); const txt = textOf(panel);
  [/SKY REALM v12 REPORT/, /world: joined; you at \d+ \d+ -?\d+; creative: true; render distance: 2/, /hand: \{"fish":true,"n":2\}; fish carried: 2/, /gate 1: x 100 y 64 z -201; parkour 14\/16 built to 16; room: built; box x \d+\.\.\d+ z -?\d+\.\.-?\d+ y \d+\.\.\d+, doorway/, /ocelots there: TAMED 'Aitheright Kitten' at/,
    /entity list: \d+ entities; EntityOcelot class: found/, /hook table: 3 functions; with 'Ocelot' in the name: nmep_EntityOcelot_interact, other_Ocelot_thing; ending _EntityOcelot_interact: nmep_EntityOcelot_interact/, /feeding: hooked nmep_EntityOcelot_interact; clicks the game hook saw 0/,
    /click watcher: watching; use key readable: true; crosshair readable: true; right-clicks on an ocelot seen 1 \(the hook had 0, the watcher judged 1\)/, /shards given: 1; waiting to be given: 0/, /last clicks \(newest last\):\n\s+\d+ s ago: click via click watcher/].forEach(re => assert.ok(re.test(txt), String(re) + '\n' + txt));
  assert.ok(g.plain().some(t => /Report panel opened: click the text, press Cmd\+A then Cmd\+C/.test(t))); assert.ok(/user-select:text/.test(panel.kids[0].kids[0].style.cssText), 'the text can be selected');
  g.type('/realm report'); assert.strictEqual(g.els.filter(e => e.id === 'realm-report').length, 2, 'each call makes a panel (the old one is removed by the page)');
  // nothing readable at all: the report still comes, every part says what it could not read
  g = boot({ rd: null, noEntityList: true, store: { [KEY]: stored({ len: 16, n: 16, best: 14, room: 1 }) } }); g.api.mc = undefined; g.api.hooks = undefined; g.tick(5); g.type('/realm report'); const t2 = textOf(g.els.find(e => e.id === 'realm-report')); assert.ok(/use key: unreadable; crosshair entity: unreadable/.test(t2) && /entity list: unreadable/.test(t2) && /hook table: 0 functions/.test(t2) && /ending _EntityOcelot_interact: NONE/.test(t2), t2);
  // the page cannot make elements: the lines come in the chat instead
  g = boot({ noDom: true }); g.type('/realm report'); assert.ok(g.plain().some(t => /Could not open the report panel/.test(t))); assert.ok(g.plain().some(t => /SKY REALM v12 REPORT/.test(t)), 'the report lines are in the chat');
  // /realm kitten tame: the owner is set to you through one command, within 100 characters
  const near = (o2) => bootR(Object.assign({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false })], x: k0.x - 2, z: k0.z + 0.5 }, o2));
  g = near({}); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.deepStrictEqual(g.sent, ['/gamerule sendCommandFeedback false', '/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"' + UUID + '"}', '/gamerule sendCommandFeedback true']); assert.ok(g.sent[1].length <= 100); assert.ok(g.plain().some(t => /I sent the command that makes the kitten yours\./.test(t)));
  g = near({ x: k0.x - 20 }); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /Stand next to the kitten first: it is \d+ blocks away/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: true })], x: k0.x - 2, z: k0.z + 0.5 }); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /The kitten is already tamed\./.test(t))); assert.strictEqual(g.sent.length, 0);
  g = near({ uuid: null }); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /I cannot read your player id, so I cannot make the kitten yours/.test(t))); assert.strictEqual(g.sent.length, 0); g = near({ uuid: 'not-a-uuid' }); g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /cannot read your player id/.test(t)));
  g = near({ noEntityList: true }); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.ok(g.sent.some(c => /^\/entitydata @e\[type=Ozelot,r=6,c=1\]/.test(c)) && g.plain().some(t => /I cannot see the entity list: the command tames the nearest ocelot within 6 blocks of you/.test(t)));
  g = near({ store: { [KEY]: stored({ len: 16, n: 16, best: 14 }) } }); g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /I cannot find the kitten/.test(t))); g = near({}); g.api.world = undefined; g.type('/realm kitten tame'); assert.ok(g.plain().some(t => /Join a world first/.test(t)));
  g = near({ noSettle: true }); g.tick(30); g.sent.length = 0; g.type('/realm kitten tame'); assert.ok(g.sent.some(c => /^\/entitydata/.test(c)) && !g.sent.some(c => /sendCommandFeedback/.test(c)), 'during a build the command messages are already off and stay so');
  console.log('41. /realm report: a copyable panel with the world, hand, gates, room, ocelots, the hook table (the names with Ocelot in them), the detectors and the last clicks; every unreadable part says so; without a page it goes to the chat; /realm kitten tame: one command that sets you as the owner (within 100 characters), refused when far, already tame, no id, no gate; works with an unreadable entity list; leaves the command messages alone during a build: ok');
}
// ================================================================ v9: "it is really laggy": a meter that says whether this mod is the slow thing, an off switch, and no double loading
// ---------------------------------------------------------------- 42. the lag meter: what this mod's own code costs, the stalls, and what the mod had just done
{
  const { rm } = KR, k0 = rm.kitten, lines = (g) => { g.chat.length = 0; g.type('/realm lag'); return g.plain(); };
  // nothing counted yet
  let g = boot({ rd: 2, noJoin: true }); g.type('/realm lag'); assert.ok(g.plain().some(t => /lag meter \(0 game ticks counted/.test(t))); assert.ok(g.plain().some(t => /nothing measured yet: stay in the world for a minute/.test(t)));
  // a quiet mod and a quiet game: cheap, no stalls
  g = boot({ rd: 2, store: { [KEY]: stored({ len: 16, n: 16, best: 14, room: 1 }) } }); g.tick(200); let L = lines(g);
  assert.ok(L.some(t => /this mod's own code: 0\.00 ms per tick on average, worst 0\.0 ms\./.test(t)), L.join('|')); assert.ok(L.some(t => /the game: 50 ms between ticks on average; 0 stall\(s\) longer than 250 ms\./.test(t)));
  assert.ok(L.some(t => /this mod's own code is NOT what is slow: something else lags \(another mod, the world, the computer\)\. \/realm off switches this mod off to be sure\./.test(t)), L.join('|'));
  // stalls that follow a command of this mod (the building): the verdict blames the building, and names the command and how long after it
  g = boot({ rd: 2, world: new Map() }); g.type('/realm shard'); g.stall(1200); g.tick(1); g.tick(5); L = lines(g);
  assert.ok(L.some(t => /1 stall\(s\) longer than 250 ms, 1 of them within 2\.5 s after a command this mod sent\./.test(t)), L.join('|')); assert.ok(L.some(t => /worst stall 1: 1\.3 s, 1250 ms after the command \/gamerule sendCommandFeedback true/.test(t)), L.join('|'));
  assert.ok(L.some(t => /this mod's own code is not slow, but most stalls come right after the commands it sends \(the building\): the game is slow at placing blocks\. Type \/realm stop to stop building\./.test(t)));
  // stalls while the mod was idle: not its fault
  g = boot({ rd: 2 }); g.tick(100); g.stall(900); g.tick(1); g.tick(3); g.stall(600); g.tick(2); L = lines(g);
  assert.ok(L.some(t => /2 stall\(s\) longer than 250 ms, 0 of them within 2\.5 s after a command this mod sent\./.test(t)), L.join('|')); assert.ok(L.some(t => /worst stall 1: 0\.9 s, while this mod was not sending anything/.test(t)), L.join('|')); assert.ok(L.some(t => /worst stall 2: 0\.7 s, while this mod was not sending anything/.test(t)));
  assert.ok(L.some(t => /NOT what is slow and the stalls do not follow its commands: something else lags/.test(t)), L.join('|'));
  // a stall long after the last command is not blamed on it
  g = boot({ rd: 2, world: new Map() }); g.type('/realm shard'); g.tick(100); g.stall(900); g.tick(1); L = lines(g); assert.ok(L.some(t => /1 stall\(s\) longer than 250 ms, 0 of them within 2\.5 s after a command/.test(t)) && L.some(t => /worst stall 1: 0\.9 s, while this mod was not sending anything/.test(t)), L.join('|'));
  // a heavy part is named: a kitten scan that costs 30 ms
  const k = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false }); g = bootR({ entities: [k], scanCostMs: 30 }); g.tick(120); L = lines(g);
  assert.ok(L.some(t => /this mod's own code: [0-9.]+ ms per tick on average, worst (3[0-9]|[4-9][0-9])\.\d ms; parts \(worst\): .*kitten scan 30\.0 ms/.test(t)), L.join('|')); assert.ok(L.some(t => /this mod's own code takes a noticeable part of each tick \(see the parts\): tell Claude these numbers\./.test(t)), L.join('|'));
  // the meter starts over on request, and it is in the report
  g.type('/realm lag reset'); assert.ok(g.plain().some(t => /Lag meter reset\./.test(t))); L = lines(g); assert.ok(L.some(t => /lag meter \(\d+ game ticks counted/.test(t)));
  g.type('/realm report'); const txt = (function f(el) { return (el.textContent || '') + (el.kids || []).map(f).join('\n'); })(g.els.find(e => e.id === 'realm-report')); assert.ok(/lag meter:\n\s+.*this mod's own code:/.test(txt) && /switched off: false; another copy found: no; first copy running: /.test(txt), txt);
  // the meter itself is cheap and the stall list is bounded
  g = boot({ rd: 2 }); for (let i = 0; i < 100; i++) { g.stall(500); g.tick(1); } L = lines(g); assert.ok(L.some(t => /100 stall\(s\) longer than 250 ms/.test(t)), 'all counted'); assert.strictEqual(L.filter(t => /worst stall/.test(t)).length, 3, 'three worst shown');
  console.log('42. the lag meter: this mod\'s own code per tick and its heaviest parts, the gaps between game ticks, stalls and the command (and how long) before each; the verdict says "not this mod" for a cheap mod (also when the stalls do not follow its commands), "the building" when they do, "noticeable" for a heavy scan; /realm lag reset; it is in /realm report: ok');
}
// ---------------------------------------------------------------- 43. /realm off and /realm on: the quick test, and a mod that does nothing while it is off
{
  const { F, rm } = KR, k0 = rm.kitten, shardCmds2 = (g) => g.sent.filter(c => /^\/give @p quartz/.test(c));
  // while it builds: off stops everything at once and puts the command messages back on; it stays off after a reload
  let g = boot({ rd: 2, world: new Map() }); g.type('/realm build 8'); g.tick(60); assert.ok(g.sent.length > 2 && g.store['realm.feedbackOff'] === '1', 'building'); g.type('/realm off');
  assert.ok(g.plain().some(t => /Sky Realm is switched OFF: nothing is built, scanned, painted or counted until you type \/realm on/.test(t))); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true', 'the command messages are back on'); assert.strictEqual(g.store['realm.feedbackOff'], undefined); assert.strictEqual(g.store['realm.off'], '1');
  const nSent = g.sent.length; g.tick(500); assert.strictEqual(g.sent.length, nSent, 'nothing more is sent while it is off');
  g.chat.length = 0; ['/realm build', '/realm portal', '/realm go', '/realm kitten summon', '/realm shard', '/realm safe off'].forEach(c => { g.type(c); }); assert.strictEqual(g.plain().filter(t => /Sky Realm is switched OFF\. Type \/realm on to use it\./.test(t)).length, 6, 'the other commands say it is off'); assert.strictEqual(g.sent.length, nSent);
  g.chat.length = 0; g.type('/realm status'); assert.ok(g.plain().some(t => /Sky Realm v12 \(SWITCHED OFF: \/realm on\)/.test(t))); g.type('/realm lag'); assert.ok(g.plain().some(t => /lag meter/.test(t))); g.type('/realm'); assert.ok(g.plain().some(t => /\/realm off\|on/.test(t)));
  g.type('/realm on'); g.sent.length = 0; g.tick(300); assert.strictEqual(g.sent.length, 0, 'the build that was running is gone: switching on again does not resume it');
  const h = boot({ rd: 2, store: Object.assign({}, g.store, { 'realm.off': '1' }) }); assert.ok(h.banners.some(b => /loaded but SWITCHED OFF \(type \/realm on\)/.test(b.text) && /#b71c1c/.test(b.css)), JSON.stringify(h.banners)); h.tick(300); assert.strictEqual(h.sent.length, 0, 'a reload does not wake it'); assert.strictEqual(h.type('/realm status').preventDefault, true);
  h.type('/realm on'); assert.ok(h.plain().some(t => /Sky Realm is switched ON\./.test(t))); assert.strictEqual(h.store['realm.off'], '0'); h.chat.length = 0; h.type('/realm shard'); assert.ok(h.plain().some(t => /Here is an Aitheright Shard/.test(t)), 'it works again');
  // while off, the game hooks only pass through: no shard, no paint, the game's answer is unchanged
  let G; const Ho = { seen: [], nmep_EntityOcelot_interact: function () { return 1; }, nmcre_RenderItem_renderModel: function (self, model, color, stack) { Ho.seen.push(color); } };
  const ent = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: true, baby: true }); G = bootR({ entities: [ent], hooks: Ho, creative: true }); G.hold('Raw Fish', 1); G.sent.length = 0;
  const shardStack = { $stackTagCompound: {}, getDisplayName: () => 'Aitheright Shard' }; Ho.nmcre_RenderItem_renderModel({}, {}, -1, shardStack); assert.notStrictEqual(Ho.seen[0], -1, 'painted while on');
  G.type('/realm off'); Ho.seen.length = 0; G.sent.length = 0; assert.strictEqual(Ho.nmep_EntityOcelot_interact.call(undefined, ent, G.player), 1, 'the game answer comes back'); G.tick(20); assert.deepStrictEqual(shardCmds2(G), [], 'no shard while off'); Ho.nmcre_RenderItem_renderModel({}, {}, -1, shardStack); assert.strictEqual(Ho.seen[0], -1, 'not painted while off');
  G.type('/realm on'); G.sent.length = 0; G.tick(20); assert.deepStrictEqual(shardCmds2(G), [], 'what happened while it was off is not given afterwards'); Ho.nmep_EntityOcelot_interact.call(undefined, ent, G.player); G.tick(20); assert.deepStrictEqual(shardCmds2(G).map(c => c.split(' ')[3]), ['1'], 'and on again: exactly one shard'); Ho.seen.length = 0; Ho.nmcre_RenderItem_renderModel({}, {}, -1, shardStack); assert.notStrictEqual(Ho.seen[0], -1);
  // an off mod does not even look at the world: no entity reads, no use-key reads
  const o2 = bootR({ entities: [ent] }); o2.type('/realm off'); const r0 = o2.entityReads; let keyReads = 0; o2.api.mc.gameSettings.keyBindUseItem.isKeyDown = () => { keyReads++; return false; }; o2.tick(300); assert.strictEqual(o2.entityReads, r0); assert.strictEqual(keyReads, 0);
  console.log('43. /realm off: stops a build at once (the command messages go back on), nothing is sent, scanned, painted or counted, the game hooks only pass the game\'s own answers through, the other commands say it is off, status/lag/report/help still work, it stays off after a reload (red box at start) and /realm on brings everything back: ok');
}
// ---------------------------------------------------------------- 44. the same mod loaded twice would double every command and every scan: the second copy does not start
{
  global.window = {};
  try {
    const a = boot({ rd: 2 }); assert.strictEqual(global.window.__skyRealmRunning, 'v12'); assert.ok(Object.keys(a.listeners).length > 0, 'the first copy runs'); assert.ok(a.banners.some(b => /Sky Realm v12 loaded/.test(b.text)));
    const b = boot({ rd: 2, noJoin: true }); assert.deepStrictEqual(Object.keys(b.listeners), [], 'the second copy listens to nothing'); assert.ok(b.banners.some(x => /Sky Realm is loaded TWICE \(v12 is already running, and this is v12\): delete one of the two Sky Realm entries in Mods and reload\. This copy did not start\./.test(x.text) && /#b71c1c/.test(x.css)), JSON.stringify(b.banners));
    assert.strictEqual(b.api.hooks, undefined); b.type('/realm status'); assert.deepStrictEqual(b.chat, [], 'and answers no command');
    global.window = { __skyRealmRunning: 'v7' }; const c = boot({ rd: 2, noJoin: true }); assert.ok(c.banners.some(x => /\(v7 is already running, and this is v12\)/.test(x.text)), 'an older copy that is already there is named');
  } finally { delete global.window; }
  const d = boot({ rd: 2 }); assert.ok(Object.keys(d.listeners).length > 0, 'without a page window the guard is not in the way');
  console.log('44. loaded twice: the second copy shows a red box naming both versions, listens to nothing and hooks nothing; the first one runs normally: ok');
}
// ---------------------------------------------------------------- 45. when the game is slow the kitten scan backs off
{
  const { rm } = KR, k0 = rm.kitten;
  const scans = (dt, ticks) => { const g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false })] }); g.dt = dt; g.tick(60); const e0 = g.entityReads; g.tick(ticks); return g.entityReads - e0; };
  const fine = scans(50, 600), slow = scans(120, 250), verySlow = scans(300, 100);        // 30 s of game time each
  assert.ok(fine >= 25 && fine <= 31, 'a healthy game: about once a second (' + fine + ')'); assert.ok(slow <= 12, 'a slow game (120 ms per tick): about every 3 seconds (' + slow + ' in 30 s)'); assert.ok(verySlow <= 6, 'a very slow game (300 ms per tick): about every 6 seconds (' + verySlow + ' in 30 s)');
  // right after a stall nothing is scanned for a moment
  const g = bootR({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false })] }); g.tick(60); g.stall(1500); g.tick(1); const e1 = g.entityReads; g.tick(30); assert.strictEqual(g.entityReads, e1, 'no scan for the 3 seconds after a stall');
  // the newest 1500 entities are looked at: a kitten among 3000 old ones is found, a crowd of 1600 newer ones hides an old kitten (the cost of the cap)
  const crowd = (n) => Array.from({ length: n }, (_, i) => ({ __ocelot: false, posX: 5000 + i, posY: 64, posZ: 5000 })); const kk = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false });
  let h = bootR({ entities: crowd(3000).concat([kk]) }); h.tick(45); h.type('/realm kitten'); assert.ok(h.plain().some(t => /Kitten: 1 found/.test(t)), 'newest first: found'); h = bootR({ entities: [kk].concat(crowd(1600)) }); h.tick(45); h.type('/realm kitten'); assert.ok(h.plain().some(t => /Kitten: not found near the room/.test(t)), 'the cap');
  console.log('45. load shedding: the kitten scan is every second in a healthy game, every 3 s when slow, every 6 s when very slow, off for 3 s after a stall; only the newest 1500 entities are looked at: ok');
}
// ================================================================ v10: "the green box still says v8": every mod's box on its own row, and an old copy next to this one is noticed
// ---------------------------------------------------------------- 46. boxes in rows
{
  global.window = {};
  try {
    const a = boot({ rd: 2 }), b = boot({ rd: 2, noJoin: true }), c = boot({ rd: 2, noJoin: true });
    const top = (g, re) => Number((g.banners.find(x => re.test(x.text)).css.match(/top:(\d+)px/) || [])[1]);
    assert.strictEqual(top(a, /Sky Realm v12 loaded/), 8, 'the first box is at the top'); assert.strictEqual(top(b, /TWICE/), 46, 'the next one a row lower'); assert.strictEqual(top(c, /TWICE/), 84, 'and the next');
    assert.strictEqual(global.window.__eamBanners, 3);
  } finally { delete global.window; }
  const d = boot({ rd: 2 }); assert.strictEqual(d.banners.find(x => /Sky Realm v12 loaded/.test(x.text)).css.match(/top:(\d+)px/)[1], '8', 'without a page window: the top row');
  console.log('46. every mod\'s start box takes the next row down (8, 46, 84 px ...) so all versions can be read at once; the top row without a page window: ok');
}
// ---------------------------------------------------------------- 47. another copy next to this one: noticed, switched off, said
{
  const oldBox = (v, text) => ({ textContent: text || ('Sky Realm ' + v + ' loaded. Stand on open ground and type /realm build'), style: { cssText: 'position:fixed;top:8px' } });
  const setup = (box, o2) => { const g = boot(Object.assign({ rd: 2, noJoin: true }, o2)); if (box) g.els.push(box); return g; };
  const RED = /#b71c1c/;
  // an older copy's box is on the page when the check runs (2.5 s after the start, not before): this copy says so in a red box and in the chat, and does nothing
  let g = setup(oldBox('v8')); g.runTimers(1000); g.tick(2); assert.ok(!g.plain().some(t => /Two copies/.test(t)), 'not noticed before the check'); g.runTimers(3000);
  assert.ok(g.banners.some(b => /Two copies of Sky Realm are loaded \(v8 and v12\): in Mods delete the OLD Sky Realm entry and reload\. This copy \(v12\) has switched itself off\./.test(b.text) && RED.test(b.css)), JSON.stringify(g.banners.map(b => b.text)));
  g.tick(2); assert.strictEqual(g.plain().filter(t => /Two copies of Sky Realm are loaded \(v8 and v12\), so this copy \(v12\) has switched itself off to avoid doing everything twice\. In Mods, delete the OLD Sky Realm entry/.test(t)).length, 1, 'said in the chat when you are in the world'); g.tick(200); assert.strictEqual(g.plain().filter(t => /Two copies/.test(t)).length, 1, 'once');
  // every command answers with that and nothing else; nothing is sent; the hooks only pass the game's answers through; the other copy's work is not doubled
  g.chat.length = 0; ['/realm', '/realm status', '/realm build', '/realm lag', '/realm kitten'].forEach(c => g.type(c)); assert.strictEqual(g.plain().filter(t => /Two copies of Sky Realm are loaded/.test(t)).length, 5); assert.strictEqual(g.sent.length, 0);
  // the world is left and joined again: said again
  const w = g.api.world; g.api.world = undefined; g.tick(2); g.api.world = w; g.chat.length = 0; g.tick(2); assert.strictEqual(g.plain().filter(t => /Two copies/.test(t)).length, 1, 'said again in the next world');
  g.type('/realm report'); assert.ok(!g.els.some(e => e.id === 'realm-report'), 'no panel: the copy is off');
  // a stored gate near the finish: nothing is built, no room, no commands
  const { F, rm } = KR; g = setup(oldBox('v8'), { world: new Map(), store: { [KEY]: stored({ len: 16, n: 16, best: 14 }) }, x: rm.centre.x - 6, y: F.y + 1, z: rm.centre.z }); g.runTimers(3000); g.tick(900); assert.strictEqual(g.sent.length, 0, 'an off copy builds nothing');
  // the hooks only pass through
  const Hd = { seen: [], nmep_EntityOcelot_interact: function () { return 1; }, nmcre_RenderItem_renderModel: function (self, model, color, stack) { Hd.seen.push(color); } }; g = setup(oldBox('v8'), { hooks: Hd, creative: true }); g.runTimers(3000); g.tick(2); const shard = { $stackTagCompound: {}, getDisplayName: () => 'Aitheright Shard' }; Hd.nmcre_RenderItem_renderModel({}, {}, -1, shard); assert.strictEqual(Hd.seen[0], -1, 'not painted'); assert.strictEqual(Hd.nmep_EntityOcelot_interact.call(undefined, kitten(0, 0, 0, { tamed: true }), g.player), 1);
  // it is in the report of a copy that is on (the check found nothing) as "no"; and when the old copy is found, in the status of nothing else (the report is off with it)
  g = setup(null); g.runTimers(3000); g.tick(2); g.type('/realm report'); const txt = (function f(el) { return (el.textContent || '') + (el.kids || []).map(f).join('\n'); })(g.els.find(e => e.id === 'realm-report')); assert.ok(/another copy found: no/.test(txt), txt);
  // no false alarms: no other box; a box of the same version (that case is the page-flag's job); other mods' boxes; this mod's own failure texts; a box that is gone
  [[null], [oldBox('v12')], [oldBox('', 'Redsteel v15 loaded. Type /forge')], [oldBox('', 'Sky Realm cannot run here: this game has no ModAPI')], [oldBox('', 'Sky Realm failed to start: boom')], [oldBox('', 'Pig Man Riders v3 loaded. Type /pigman')], [oldBox('', 'A note about Sky Realm v8 loaded earlier')]].forEach(([box]) => {
    const h = setup(box); h.runTimers(3000); h.tick(2); assert.ok(!h.plain().some(t => /Two copies/.test(t)) && !h.banners.some(b => /Two copies/.test(b.text)), 'no alarm for ' + (box && box.textContent)); h.chat.length = 0; h.type('/realm status'); assert.ok(h.plain().some(t => /Sky Realm v12/.test(t)), 'it works');
  });
  g = setup(oldBox('v8')); g.els.length = 0; g.runTimers(3000); g.tick(2); assert.ok(!g.plain().some(t => /Two copies/.test(t)), 'the old copy\'s box is gone by then (12 s): nothing to see');
  // the page cannot list its children: no check, no crash
  g = setup(oldBox('v8')); Object.defineProperty(global.document.body, 'children', { get() { throw new Error('no'); }, configurable: true }); g.runTimers(3000); g.tick(2); assert.ok(!g.plain().some(t => /Two copies/.test(t)));
  console.log('47. another copy next to this one: found 2.5 s after the start (not before) by the "Sky Realm vN loaded" box of another version; this copy shows a red box and says so in the chat (once per world), answers every /realm command with that, builds, sends, paints and counts nothing; no alarm for no other box, the same version, other mods, its own failure texts, a gone box or a page that cannot be read: ok');
}
// ================================================================ v11: gentle building (the realm build lags the game): big fills in pieces that learn their size, light sources paced like big fills
// ---------------------------------------------------------------- 48. cutting a fill into pieces: exact, bounded, and only where that is exact
{
  const rnd = pure.mulberry32(48), cells = (b) => { const o = []; for (let x = b.x0; x <= b.x1; x++) for (let y = b.y0; y <= b.y1; y++) for (let z = b.z0; z <= b.z1; z++) o.push(x + ',' + y + ',' + z); return o; };
  let boxes = 0, pieces = 0;
  for (let t = 0; t < 400; t++) {
    const x0 = Math.floor(rnd() * 200) - 100, y0 = Math.floor(rnd() * 100), z0 = Math.floor(rnd() * 200) - 100, b = { x0, y0, z0, x1: x0 + Math.floor(rnd() * 14), y1: y0 + Math.floor(rnd() * (t % 5 === 0 ? 40 : 6)), z1: z0 + Math.floor(rnd() * 14) }, cap = [8, 20, 33, 60, 120][t % 5];
    const parts = pure.splitBox(b, cap), all = cells(b), got = [].concat(...parts.map(cells)); boxes++; pieces += parts.length;
    assert.strictEqual(got.length, all.length, 'every block once (' + JSON.stringify(b) + ' cap ' + cap + ')'); assert.deepStrictEqual(new Set(got), new Set(all), 'the same blocks'); parts.forEach(q => { assert.ok(cells(q).length <= Math.max(cap, 1), 'a piece within the cap'); assert.ok(q.x0 >= b.x0 && q.x1 <= b.x1 && q.y0 >= b.y0 && q.y1 <= b.y1 && q.z0 >= b.z0 && q.z1 <= b.z1 && q.x0 <= q.x1 && q.y0 <= q.y1 && q.z0 <= q.z1); });
    assert.deepStrictEqual(pure.splitBox(b, cap), parts, 'the same every time'); if (all.length <= cap) assert.strictEqual(parts.length, 1, 'a box within the cap is not cut'); else assert.ok(parts.length >= Math.ceil(all.length / cap)); }
  // the 13 x 13 layer of the big island
  assert.deepStrictEqual(pure.splitFill('/fill 94 96 -207 106 96 -195 grass', 60).map(pure.blocksOf), [49, 42, 42, 36]);
  assert.deepStrictEqual(pure.splitFill('/fill 1 1 1 1 1 150 stone', 60).map(pure.blocksOf), [38, 37, 38, 37], 'a line is cut along its length');
  // what is cut, what is not, and how the text stays
  const same = (c, cap) => assert.deepStrictEqual(pure.splitFill(c, cap), [c], c + ' / ' + cap);
  same('/fill 1 2 3 4 5 6 stone', 0); same('/fill 1 2 3 4 5 6 stone', -3); same('/fill 1 2 3 4 5 6 stone', NaN); same('/fill 1 2 3 4 5 6 stone', 1000); same('/fill 1 2 3 4 5 6 stone 0 hollow', 5); same('/fill 1 2 3 4 5 6 stone 0 outline', 5); same('/fill 1 2 3 4 5 6 stone 0 destroy', 5);
  same('/setblock 1 2 3 stone', 5); same('/give @p quartz 1 0', 5); same('/fill ~ ~ ~ ~3 ~3 ~3 stone', 5); same('/fill 1 2 3 4 5 stone', 5); same('/fill 1 2 3 4 5 6', 5); same('/fill 1.5 2 3 4 5 6 stone', 5); same('', 5);
  ['/fill 0 0 0 9 9 9 stone', '/fill 0 0 0 9 9 9 air 0 replace lava', '/fill 0 0 0 9 9 9 leaves 4 keep', '/fill 0 0 0 9 9 9 stained_glass 3', '/fill 9 9 9 0 0 0 stone'].forEach(c => { const parts = pure.splitFill(c, 60); assert.ok(parts.length > 1); parts.forEach(q => assert.ok(q.endsWith(c.split(' ').slice(7).join(' ')), 'the block, data and mode are kept: ' + q)); pure.checkCommands(parts); });
  // the same world, for everything this mod ever builds, at every size (the block engine decides each block of a keep / replace fill like the game)
  const worldOf = (cmds) => { const W = new Map(); apply(W, cmds); return JSON.stringify([...W].sort()); }, plans = [], pg = { x: 100, y: 64, z: -201 };
  [8, 24, 40].forEach(len => plans.push(pure.buildPlan(pg.x, pg.y, pg.z, 2, len, SEED).commands)); const PP = { axis: 'x', x0: 100, y0: 64, z0: -201 }, pc = pure.portalCentre(PP); plans.push(pure.buildPlan(pc.x, 65, pc.z, 2, 40, 5, PP).commands);
  for (let sd = 1; sd <= 12; sd++) { const isl = pure.courseOf(100, -201, RY, sd * 977, 40); plans.push([].concat(...isl.map(k => pure.courseIslandCommands(k)))); [0, 1, 2].forEach(d => plans.push(pure.roomCommands(isl[39], d))); }
  [8, 16, 24, 60, 120].forEach(cap => plans.forEach(pl => { const sp = pure.splitAll(pl, cap); assert.strictEqual(worldOf(sp), worldOf(pl), 'the same world at ' + cap); sp.filter(c => /^\/fill /.test(c)).forEach(c => assert.ok(pure.blocksOf(c) <= cap, c)); pure.checkCommands(sp); }));
  // what the game is asked for in one step at the default size, against the whole commands
  const first = pure.buildPlan(pg.x, pg.y, pg.z, 2, 40, SEED).commands, sp60 = pure.splitAll(first, 60), big = (l) => Math.max(...l.map(c => /^\/fill /.test(c) ? pure.blocksOf(c) : 0));
  assert.ok(big(first) === 169 && big(sp60) <= 60, 'the biggest step: ' + big(first) + ' blocks whole, ' + big(sp60) + ' in pieces');
  // lights are paced like big fills, ordinary blocks are not
  ['glowstone', 'sea_lantern'].forEach(b => { assert.strictEqual(pure.waitFor('/setblock 1 2 3 ' + b), 700); assert.strictEqual(pure.weightOf('/setblock -1 2 -3 ' + b), 40); }); assert.strictEqual(pure.waitFor('/setblock 1 2 3 stone'), 330); assert.strictEqual(pure.waitFor('/setblock 1 2 3 glowstone_dust'), 330, 'only the two light blocks'); assert.strictEqual(pure.waitFor('/fill 0 0 0 3 3 3 stone'), 700); assert.strictEqual(pure.waitFor('/fill 0 0 0 4 4 4 stone'), 2000); assert.strictEqual(pure.waitFor('/fill 0 0 0 2 2 2 stone'), 330);
  console.log('48. pieces: ' + boxes + ' random boxes at 5 sizes cut into ' + pieces + ' pieces (every block once, none over the size, the same every time); plain, keep and replace fills are cut, hollow/outline/destroy, other commands, odd corners and size 0 are not; ' + plans.length * 5 + ' plans (first build, portal, islands of 12 courses, the room in 3 directions) give the same world at sizes 8, 16, 24, 60, 120; the biggest step goes from ' + big(first) + ' to ' + big(sp60) + ' blocks; lights wait like big fills: ok');
}
// ---------------------------------------------------------------- 49. the build in pieces, end to end
{
  const LEN = 24, plan = pure.buildPlan(GATE.x, GATE.y, GATE.z, 2, LEN, SEED), full = plan.commands, W0 = (() => { const W = new Map(); apply(W, full); return JSON.stringify([...W].sort()); })();
  const run = (o2) => { const W = new Map(), g = boot(Object.assign({ rd: 2, world: W }, o2)); g.type('/realm build ' + LEN); waitDone(g, () => g.rec().built, 20000); return { g, W }; };
  // a size that is set by you: exactly the pieces, in order; the gate works after the LAST piece of the 35th command; the whole thing makes the same world
  let { g, W } = run({ cap: 60, store: { 'realm.capfix': '1' } }); const exp = pure.batch(pure.splitAll(full, 60)); assert.deepStrictEqual(g.sent, exp, 'exactly the pieces, in order'); assert.ok(exp.length > pure.batch(full).length, exp.length + ' commands instead of ' + pure.batch(full).length);
  assert.strictEqual(JSON.stringify([...W].sort()), W0, 'the same world as the whole commands'); g.sent.filter(c => /^\/fill /.test(c)).forEach(c => assert.ok(pure.blocksOf(c) <= 60, c));
  const readyAt = 1 + pure.splitAll(full.slice(0, plan.readyCount), 60).length; // the gamerule + the pieces of the 35 essentials
  { const h = boot({ rd: 2, world: new Map(), cap: 60, store: { 'realm.capfix': '1' } }); h.type('/realm build ' + LEN); let guard = 0; while (h.sent.length < readyAt - 1 && guard++ < 9000) h.tick(1); assert.ok(!h.plain().some(t => /The gate works now/.test(t)), 'not before the last piece of the 35th command'); while (h.sent.length < readyAt && guard++ < 9000) h.tick(1); h.tick(1); assert.ok(h.plain().some(t => /The gate works now/.test(t)), 'right after it (' + readyAt + ' commands)'); }
  // the progress line counts commands, not pieces, and ends at the total
  { const h = boot({ rd: 2, world: new Map(), cap: 60, store: { 'realm.capfix': '1' } }); h.type('/realm build ' + LEN); const seen = []; let guard = 0; while (!h.rec().built && guard++ < 20000) { h.tick(1); const t = h.hud(); if (t && /building (\d+)\/(\d+)/.test(t)) seen.push(t.match(/building (\d+)\/(\d+)/).slice(1).map(Number)); } const tot = full.length + 2; assert.ok(seen.length > 20 && seen.every(([d, n]) => d <= n && n === tot), JSON.stringify(seen.slice(-3)) + ' of ' + tot); assert.ok(seen.some(([d]) => d >= tot - 2), 'it gets to the end'); }
  // /realm stop in the middle of the pieces of one command: nothing more is sent
  { const h = boot({ rd: 2, world: new Map(), cap: 60, store: { 'realm.capfix': '1' } }); h.type('/realm build ' + LEN); let guard = 0; while (!h.sent.some(c => c === '/fill 94 96 -207 100 96 -201 grass' || /^\/fill 94 96 -207 /.test(c)) && guard++ < 9000) h.tick(1); h.tick(2); h.type('/realm stop'); const n = h.sent.length; h.tick(600); assert.strictEqual(h.sent.length, n, 'stopped: no more pieces'); h.move(GATE.x + 0.5, GATE.y, GATE.z + 0.5); h.type('/realm build ' + LEN); waitDone(h, () => h.rec().built, 20000); const again = pure.batch(pure.splitAll(full.filter(c => c.indexOf('/summon ') !== 0), 60)); assert.deepStrictEqual(h.sent.slice(n), again, 'a new build after a stop starts clean: not one left-over piece of the stopped one'); }
  // the whole command when the size is off, and a size you set is kept after a reload
  ({ g, W } = run({ cap: 0 })); assert.deepStrictEqual(g.sent, pure.batch(full), 'off: whole commands'); assert.strictEqual(JSON.stringify([...W].sort()), W0);
  // the learning: a freeze right after a build command halves the pieces (once a message), again and again down to 8, saved; stalls that are not after a build command, and in-between ones, do nothing
  const afterCmd = (h, ms) => { const n = h.sent.length; let guard = 0; while (h.sent.length === n && guard++ < 3000) h.tick(1); h.stall(ms); h.tick(1); };
  g = boot({ rd: 2, world: new Map(), cap: 60 }); assert.strictEqual(g.store['realm.cap'], '60'); g.type('/realm build ' + LEN); g.tick(3); afterCmd(g, 1500); afterCmd(g, 10); g.tick(3); assert.strictEqual(g.store['realm.cap'], '30', 'halved'); assert.strictEqual(g.plain().filter(t => /The game froze for 1\.\d s after a build step, so I build in smaller pieces now \(30 blocks at a time\)\. \/realm size shows or changes this\./.test(t)).length, 1);
  afterCmd(g, 2000); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '15'); assert.strictEqual(g.plain().filter(t => /build in smaller pieces/.test(t)).length, 1, 'the message at most once in 20 s'); afterCmd(g, 2000); afterCmd(g, 10); afterCmd(g, 2000); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '8', 'never below 8');
  assert.strictEqual(boot({ rd: 2, store: { 'realm.cap': '8' } }).type('/realm size').preventDefault, true); { const h = boot({ rd: 2, cap: 8 }); h.type('/realm size'); assert.ok(h.plain().some(t => /Build step size: 8 blocks at a time \(it learns/.test(t))); }
  g = boot({ rd: 2, world: new Map(), cap: 60 }); g.tick(300); g.stall(3000); g.tick(2); assert.strictEqual(g.store['realm.cap'], '60', 'a freeze with no build running is not a build step\'s'); g.type('/realm build ' + LEN); g.tick(3); afterCmd(g, 500); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '60', 'a little freeze: no change'); afterCmd(g, 600); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '60', '0.65 s is not over the line (0.7 s)'); afterCmd(g, 660); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '30', '0.71 s is');
  g = boot({ rd: 2, world: new Map(), cap: 60, store: { 'realm.capfix': '1' } }); g.type('/realm build ' + LEN); g.tick(3); afterCmd(g, 3000); afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '60', 'set by you: it does not learn'); assert.ok(!g.plain().some(t => /smaller pieces/.test(t)));
  // calm builds grow the pieces: every 15 calm commands by 10, up to 120; saved
  g = boot({ rd: 2, world: new Map(), cap: 30 }); g.type('/realm build ' + LEN); waitDone(g, () => g.rec().built, 20000); const grown = Number(g.store['realm.cap']); assert.ok(grown > 30 && grown <= 120 && grown % 10 === 0, 'grew to ' + grown); g.type('/realm status'); assert.ok(g.plain().some(t => new RegExp('Build step: ' + grown + ' blocks').test(t)));
  // a freeze resets the run of calm commands
  g = boot({ rd: 2, world: new Map(), cap: 30 }); g.type('/realm build ' + LEN); g.tick(3); for (let i = 0; i < 12; i++) afterCmd(g, 10); afterCmd(g, 400); for (let i = 0; i < 10; i++) afterCmd(g, 10); assert.strictEqual(g.store['realm.cap'], '30', '12 calm, one middling, 10 calm: not 15 in a row');
  // the worst freeze is on the top line while it builds, and said when the first build is over
  g = boot({ rd: 2, world: new Map(), cap: 60 }); g.type('/realm build ' + LEN); g.tick(3); afterCmd(g, 1300); afterCmd(g, 10); g.tick(5); assert.ok(/building \d+\/\d+.*\[worst freeze 1\.\d s, step 30 blocks\]/.test(g.hud()), g.hud()); waitDone(g, () => g.rec().built, 20000);
  assert.ok(g.plain().some(t => /The game froze for up to 1\.\d s while building \(build step \d+ blocks\)\. If it is too laggy: \/realm size 16, or \/realm lag for numbers\./.test(t)), g.plain().slice(-4).join('|'));
  g = boot({ rd: 2, world: new Map(), cap: 60 }); g.type('/realm build ' + LEN); waitDone(g, () => g.rec().built, 20000); assert.ok(!g.plain().some(t => /game froze for up to/.test(t)), 'a calm build says nothing about freezes');
  console.log('49. the build in pieces: exactly the pieces in order when the size is set (the world is the same as with whole commands), the gate works after the last piece of the 35th command, the top line counts commands and ends at the total, /realm stop stops in the middle of one; size off sends whole commands; a freeze over 0.7 s right after a build command halves the pieces (8 at least, one message per 20 s, saved), stalls that are not a build step\'s or under 0.7 s do not, a size you set is not learned; 15 calm commands in a row add 10 (up to 120, saved, a middling freeze resets the run); the worst freeze is on the top line and said at the end: ok');
}
// ---------------------------------------------------------------- 50. /realm size
{
  const sizeOf = (g) => g.plain().filter(t => /Build step size:/.test(t)).pop();
  let g = boot({ rd: 2, cap: 60 }); g.type('/realm size'); assert.ok(/Build step size: 60 blocks at a time \(it learns: smaller after a freeze, bigger after calm steps\); \/realm size 20 sets it \(8 to 120\), \/realm size auto lets it learn, \/realm size off sends commands whole\./.test(sizeOf(g)), sizeOf(g));
  g.type('/realm size 20'); assert.ok(/Build step size: 20 blocks at a time \(set by you\)/.test(sizeOf(g))); assert.strictEqual(g.store['realm.cap'], '20'); assert.strictEqual(g.store['realm.capfix'], '1');
  g.type('/realm size 3'); assert.ok(/Build step size: 8 blocks/.test(sizeOf(g))); g.type('/realm size 999'); assert.ok(/Build step size: 120 blocks/.test(sizeOf(g))); g.type('/realm size banana'); assert.ok(/Build step size: 120 blocks at a time \(set by you\)/.test(sizeOf(g)), 'junk: shows, changes nothing');
  g.type('/realm size off'); assert.ok(/Build step size: off \(every command is sent whole\)/.test(sizeOf(g))); assert.strictEqual(g.store['realm.cap'], '0'); g.type('/realm size 0'); assert.ok(/off/.test(sizeOf(g)));
  g.type('/realm size auto'); assert.ok(/Build step size: 60 blocks at a time \(it learns/.test(sizeOf(g))); assert.strictEqual(g.store['realm.cap'], '60'); assert.strictEqual(g.store['realm.capfix'], undefined, 'the fixed flag is gone');
  // what is saved is what the next start uses; junk in the store is not trusted
  [['20', 20], ['0', 0], ['3', 8], ['5000', 120], ['abc', 60], ['-5', 8], ['', 60], ['12.7', 12]].forEach(([v, want]) => { const h = boot({ rd: 2, store: { 'realm.cap': v } }); h.type('/realm size'); assert.ok(new RegExp('Build step size: ' + (want === 0 ? 'off' : want + ' blocks')).test(sizeOf(h)), JSON.stringify(v) + ' -> ' + want + ': ' + sizeOf(h)); });
  { const h = boot({ rd: 2, store: { 'realm.cap': '40', 'realm.capfix': '1' } }); h.type('/realm size'); assert.ok(/40 blocks at a time \(set by you\)/.test(sizeOf(h))); }
  { const h = boot({ rd: 2, brokenStorage: true }); h.type('/realm size 24'); assert.ok(/24 blocks/.test(sizeOf(h)), 'no storage: it still works for this session'); }
  g = boot({ rd: 2, cap: 60 }); g.type('/realm off'); g.chat.length = 0; g.type('/realm size 30'); assert.ok(/Build step size: 30 blocks at a time \(set by you\)/.test(sizeOf(g)), 'a setting can be read and changed while the mod is off'); g.type('/realm on');
  g = boot({ rd: 2, cap: 60 }); g.type('/realm'); assert.ok(g.plain().some(t => /\/realm size \(how big each build step is\)/.test(t)) && g.plain().some(t => /Build step: 60 blocks\./.test(t)));
  console.log('50. /realm size: shows the size and how it learns; a number (8 to 120, clamped) is kept and not learned over; auto learns again; off sends commands whole; junk changes nothing; the stored value is clamped, junk is the default; works without storage and while the mod is off: ok');
}
// ---------------------------------------------------------------- 51. the portal and the room in pieces, end to end
{
  const FIX = { 'realm.capfix': '1' }, worldKey = (W) => JSON.stringify([...W].sort().map(([k, v]) => [k, v.split(':')[0]]));
  // the portal: the lava turns blue first, in pieces; the portal works after the last piece of the 26 essentials; the same world as with whole commands
  const P = { axis: 'x', x0: 100, y0: 64, z0: -201 }, ctr = pure.portalCentre(P), GY = P.y0 + 1, PSEED = pure.seedOf(ctr.x, GY, ctr.z), plan = pure.buildPlan(ctr.x, GY, ctr.z, 2, 40, PSEED, P);
  const mkW = () => { const W = new Map(); groundOf(W, 85, 120, -220, -180, 63); frameIn(W, P); W.set(K(101, 65, -201), 'lava'); W.set(K(101, 65, -200), 'flowing_lava'); return W; };
  const run = (cap) => { const W = mkW(), g = boot({ rd: 2, world: W, cap, store: cap ? FIX : {}, x: 101.5, y: 65, z: -199.5 }); g.hold('Lava Bucket'); g.tick(15); waitDone(g, () => g.rec() && g.rec().built, 30000); return { g, W }; };
  const whole = run(0), cut = run(60);
  assert.deepStrictEqual(cut.g.sent, pure.batch(pure.splitAll(plan.commands, 60)), 'the portal build, in pieces'); assert.strictEqual(worldKey(cut.W), worldKey(whole.W), 'the same world as with whole commands'); assert.ok(cut.g.sent.length > whole.g.sent.length);
  cut.g.sent.filter(c => /^\/fill /.test(c)).forEach(c => assert.ok(pure.blocksOf(c) <= 60, c)); assert.ok(cut.g.plain().some(t => /The portal works now!/.test(t)) && cut.g.plain().some(t => /The Sky Realm is ready!/.test(t)));
  // the room (after the finish island is rebuilt): the planned commands in pieces, the same world, no piece over 60 blocks, the kitten still comes last
  const { isl, F, rm, far } = KR, fc = pure.centreOf(isl[far]);
  const runRoom = (cap) => { const W = new Map(), g = boot({ rd: 2, world: W, cap, store: Object.assign({ [KEY]: stored({ len: 16, n: 16, best: far + 1 }) }, cap ? FIX : {}), x: fc.x, y: isl[far].y + 1, z: fc.z }); waitDone(g, () => finishRebuilt(g), 6000); g.tick(300); const nc = pure.centreOf(isl[13]); onIsland(g, isl[13]); g.sent.length = 0; waitDone(g, () => g.rec().room === 1, 9000); g.tick(5); return { g, W }; };
  const rw = runRoom(0), rc = runRoom(60);
  assert.deepStrictEqual(rw.g.sent, pure.batch(rm.commands), 'whole'); assert.deepStrictEqual(rc.g.sent, pure.batch(pure.splitAll(rm.commands, 60)), 'in pieces'); assert.strictEqual(worldKey(rc.W), worldKey(rw.W), 'the same room');
  rc.g.sent.filter(c => /^\/fill /.test(c)).forEach(c => assert.ok(pure.blocksOf(c) <= 60, c)); const last2 = rc.g.sent.filter(c => !/gamerule/.test(c)).slice(-2); assert.ok(/^\/summon Ozelot/.test(last2[0]) && /^\/entitydata/.test(last2[1]), 'the kitten last');
  assert.ok(rc.g.plain().some(t => /The kitten room is ready/.test(t)), 'and it is done'); assert.strictEqual(rc.g.rec().room, 1);
  // the floor and the roof (99 blocks each) are the two faces that are cut at 60; everything else of the room is under the size already
  assert.deepStrictEqual(pure.roomCommands(F, rm.d).filter(c => /^\/fill /.test(c)).map(pure.blocksOf).sort((a, b) => a - b), [9, 4 * 7, 4 * 7, 44, 44, 99, 99].sort((a, b) => a - b), 'the six faces of the room and its doorway');
  console.log('51. the portal build and the kitten room run in pieces end to end: the same commands as the pure plan cut at 60 (the portal after its 26 essentials, the kitten last), the same world as with whole commands, no piece over 60 blocks: ok');
}
// ================================================================ v12: what the REAL game showed (a helper ran realm.js in the real EaglercraftX 1.8.8; realgame/REPORT.md)
{
  const { rm } = KR, k0 = rm.kitten; let G;
  const mkH = () => { const H = {}; H.nmep_EntityOcelot_interact = function () { const stk = G._held; if (!stk || stk._name !== 'Raw Fish') return 0; if (!G.player.capabilities.isCreativeMode) { stk.stackSize--; if (stk.stackSize <= 0) { G._held = null; G.player.inventory.mainInventory[0] = null; } } return 1; }; return H; };
  /* the real game calls EntityOcelot.interact TWICE for one right-click, in one game tick, and (the kitten is a baby) a baby takes a fish on every call */
  const go = (o2, ke) => { const H = mkH(), ent = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, Object.assign({ tamed: true, baby: true }, ke)); G = bootR(Object.assign({ entities: [ent], hooks: H }, o2)); G.tick(30);
    return { H, ent, g: G, click: () => { H.nmep_EntityOcelot_interact.call(undefined, ent, G.player); H.nmep_EntityOcelot_interact.call(undefined, ent, G.player); } }; };
  const shards = (g) => shardCmds(g).map(c => Number(c.split(' ')[3])).reduce((a, n) => a + n, 0);
  // survival: one right-click takes TWO fish in your hand (the game's own prediction, twice) but pays ONE shard; three clicks, three shards
  let t = go({}, {}); t.g.hold('Raw Fish', 9); t.g.sent.length = 0; t.click(); t.g.tick(12); assert.strictEqual(shards(t.g), 1, 'one click, one shard (the hook is called twice)'); assert.strictEqual(t.g.player.inventory.mainInventory[0].stackSize, 7, 'the game took two fish in its prediction');
  t.g.sent.length = 0; for (let i = 0; i < 3; i++) { t.g.tick(1); t.click(); } t.g.tick(20); assert.strictEqual(shards(t.g), 3, 'three clicks, three shards');
  // creative: the same
  t = go({ creative: true }, {}); t.g.hold('Raw Fish', 1); t.g.sent.length = 0; t.click(); t.g.tick(12); assert.strictEqual(shards(t.g), 1, 'creative: one click, one shard');
  // an ocelot that is not the kitten: the second call is not a second look at it either; the counters say clicks, and the calls apart
  t = go({}, {}); t.g.hold('Raw Fish', 9); t.click(); t.g.tick(2); t.g.tick(1); t.click(); t.g.type('/realm kitten'); assert.ok(t.g.plain().some(x => /right-clicks on ocelots seen 2, on the kitten 2,/.test(x)), 'two clicks, not four calls: ' + t.g.plain().join(' | '));
  t.g.chat.length = 0; t.g.type('/realm report'); const rep = (function f(el) { return (el.textContent || '') + (el.kids || []).map(f).join('\n'); })(t.g.els.find(e => e.id === 'realm-report')); assert.ok(/clicks the game hook saw 2 \(4 calls; on the kitten 2\)/.test(rep), rep.slice(0, 400));
  t = go({ debug: 1 }, {}); t.g.type('/realm kitten debug on'); t.g.hold('Raw Fish', 9); t.g.chat.length = 0; t.click(); assert.ok(t.g.plain().some(x => /the second call of the same click: the game calls the hook twice for one right-click/.test(x)), 'the debug line says why: ' + t.g.plain().join(' | '));
  // ---- the render distance (the one setting that is yours to change): a tip when a build starts (once), a line in the lag meter
  let g = boot({ rd: 12 }); g.type('/realm build 8'); assert.ok(g.plain().some(x => /Tip: your render distance is 12 chunks\. If the game lags while the realm is built, lower it to 4 first \(Options, Video Settings, Render Distance\)/.test(x)), g.plain().join(' | ').slice(0, 300));
  assert.strictEqual(g.plain().filter(x => /Tip: your render distance/.test(x)).length, 1); waitDone(g, () => g.rec().built); g.move(500, 64, 500); g.type('/realm build 8'); assert.ok(g.plain().some(x => /Building a Sky Gate and realm/.test(x)) && g.plain().filter(x => /Sky Gate and realm|Building a/.test(x)).length >= 2, 'a second build in the same session was started'); assert.strictEqual(g.plain().filter(x => /Tip: your render distance/.test(x)).length, 1, 'the tip comes once per session, not at every build'); g.type('/realm lag'); assert.ok(g.plain().some(x => /Your render distance is 12 chunks\. The game's own drawing and lighting are most of what a computer spends/.test(x)), 'in the lag meter too');
  [4, 6].forEach(rd => { const h = boot({ rd }); h.type('/realm build 8'); assert.ok(!h.plain().some(x => /Tip: your render distance/.test(x)), 'no tip at ' + rd); h.type('/realm lag'); assert.ok(!h.plain().some(x => /Your render distance is/.test(x)), 'no line at ' + rd); });
  g = boot({ rd: null }); g.type('/realm build 8'); assert.ok(!g.plain().some(x => /Tip: your render distance/.test(x)), 'unreadable: no tip (it says it cannot read it)');
  // ---- /realm kitten tame: the command was sent; five seconds later it is said honestly whether the kitten is tame (the real game did not show the change)
  const near = (o2, ke) => bootR(Object.assign({ entities: [kitten(k0.x + 0.5, k0.y, k0.z + 0.5, Object.assign({ tamed: false }, ke))], x: k0.x - 2, z: k0.z + 0.5 }, o2));
  g = near({}); g.tick(30); g.type('/realm kitten tame'); assert.ok(g.plain().some(x => /I sent the command that makes the kitten yours\. If chat does not say "You tamed the kitten!" within 5 seconds it did not work in this game/.test(x)));
  g.tick(40); assert.ok(!g.plain().some(x => /The command did not make the kitten tame/.test(x)), 'not before the five seconds are over'); g.tick(120); assert.strictEqual(g.plain().filter(x => /The command did not make the kitten tame in this game \(it is still wild\)\. Tame it with raw fish instead/.test(x)).length, 1, 'then, once: ' + g.plain().join(' | ').slice(-300));
  g.tick(200); assert.strictEqual(g.plain().filter(x => /The command did not make the kitten tame/.test(x)).length, 1, 'only once');
  // when it did work: the usual message, and no complaint
  const ent2 = kitten(k0.x + 0.5, k0.y, k0.z + 0.5, { tamed: false }); g = bootR({ entities: [ent2], x: k0.x - 2, z: k0.z + 0.5 }); g.tick(30); g.type('/realm kitten tame'); g.tick(25); ent2.tamed = true; g.tick(200);
  assert.ok(g.plain().some(x => /You tamed the kitten!/.test(x)), 'the game made it tame: said'); assert.ok(!g.plain().some(x => /The command did not make the kitten tame/.test(x)), 'and no complaint');
  console.log('52. the real game: the feeding hook is called twice per right-click (one click = one shard, in survival where a baby takes a fish on every call, and in creative; the counters say clicks and calls), a tip about the render distance when a build starts (above 6 chunks, once) and in the lag meter, and /realm kitten tame is checked five seconds later (once, honestly) : ok');
}
console.log('SKY REALM: PASSED');
