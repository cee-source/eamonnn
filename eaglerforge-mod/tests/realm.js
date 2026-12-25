// Sky Realm v3 (realm.js): the layout is simulated block by block (a tiny Minecraft 1.8 /fill /setblock engine), then the mod is run against a mock ModAPI.
const assert = require('assert'), path = require('path');
const FILE = path.join(__dirname, '..', 'realm.js');
const SEC = '§';
const pure = require(FILE);                                   // no ModAPI yet: exports the pure parts
const RISE = pure.RISE;

// ---------------------------------------------------------------- a tiny block world
const K = (x, y, z) => x + ',' + y + ',' + z;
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
      for (let x = n[0]; x <= n[3]; x++) for (let y = n[1]; y <= n[4]; y++) for (let z = n[2]; z <= n[5]; z++) { if (mode === 'keep' && get(x, y, z) !== 'air') continue; put(x, y, z, name, data); }
    } else if (t[0] === '/setblock') { assert.ok([1, 2, 3].every(i => Number.isInteger(Number(t[i]))), c); assert.ok(Number(t[2]) >= 0 && Number(t[2]) <= 255, c); put(Number(t[1]), Number(t[2]), Number(t[3]), t[4], t[5]); }
    else if (t[0] === '/replaceitem') stats.items.push(c);
    else if (t[0] === '/summon') stats.summons.push(c);
  });
  return { get, stats };
}
/** The lighting cost model: how many sides of the realm's columns face a lower neighbour (each such side makes Minecraft re-check the light of every block in between). */
function exposedSides(cmds) {
  const top = new Map(), put = (x, z, y) => { const k = x + ',' + z; if (!top.has(k) || top.get(k) < y) top.set(k, y); };
  cmds.forEach(c => { const b = pure.cmdBox(c); if (!b || !/^\/(fill|setblock)/.test(c) || / air( |$)/.test(c)) return; for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) put(x, z, b.y1); });
  let n = 0; top.forEach((y, k) => { const [x, z] = k.split(',').map(Number); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dz]) => { if (!top.has((x + dx) + ',' + (z + dz))) n++; }); });
  return n;
}

// ---------------------------------------------------------------- 1. the pure layout, per size, render distance and place
{
  [['small', 2, 100, -201, 64], ['small', 4, 0, 0, 64], ['small', 12, -29000, 29000, 70], ['big', 2, 100, -201, 64], ['big', 3, 0, 0, 90], ['big', 4, -50, -50, 20], ['big', 6, 7, 123456, 118], ['big', 12, -1, 1, 5]].forEach(([size, rd, gx, gz, gy]) => {
    const sc = pure.scaleFor(rd, size), ry = gy + RISE, cmds = pure.realmCommands(gx, gz, sc, ry), ext = pure.extentOf(sc), tag = size + ' rd ' + rd + ' @' + gx + ',' + gz + ': ';
    pure.checkCommands(pure.batch(cmds));                                                    // <= 100 characters, no section sign
    assert.ok(ext <= sc.safe && ext + 3 <= rd * 16, tag + 'the realm (' + ext + ') fits the loaded land around a player standing within 3 blocks of the middle');
    cmds.forEach(c => { const b = pure.cmdBox(c); assert.ok(b, 'a box: ' + c); [b.x0, b.x1].forEach(x => assert.ok(Math.abs(x - gx) <= ext, 'x inside the extent: ' + c)); [b.z0, b.z1].forEach(z => assert.ok(Math.abs(z - gz) <= ext, 'z inside the extent: ' + c));
      assert.ok(b.y0 >= ry - 8 && b.y1 <= ry + 8, tag + 'y band: ' + c); });
    const W = new Map(), w = apply(W, cmds);                                                  // an empty sky
    const a = pure.arrivalPoint(gx, gz, ry);
    assert.ok(/^grass/.test(w.get(a.x, ry, a.z)), tag + 'grass under the arrival point'); for (let dy = 1; dy <= 3; dy++) assert.strictEqual(w.get(a.x, ry + dy, a.z), 'air', tag + 'air above the arrival point (' + dy + ')');
    assert.strictEqual(a.y, ry + 2, 'the player drops one block onto the grass');
    const rg = pure.realmReturnGate(gx, gz, ry);
    for (let dz = -1; dz <= 1; dz++) { for (let dy = 0; dy <= 2; dy++) assert.strictEqual(w.get(rg.x, rg.y + dy, rg.z + dz), 'air', tag + 'return gate opening free'); assert.strictEqual(w.get(rg.x, rg.y - 1, rg.z + dz), 'stonebrick', 'floor under the opening'); }
    for (let dy = 0; dy <= 2; dy++) assert.ok(/^quartz_block:2/.test(w.get(rg.x, rg.y + dy, rg.z - 2)) && /^quartz_block:2/.test(w.get(rg.x, rg.y + dy, rg.z + 2)), 'pillars');
    for (let dz = -2; dz <= 2; dz++) assert.strictEqual(w.get(rg.x, rg.y + 3, rg.z + dz), 'quartz_block:1', 'lintel');
    [-2, 0, 2].forEach(dz => assert.strictEqual(w.get(rg.x, rg.y + 4, rg.z + dz), 'glowstone', 'lamps on top'));
    // walkable region from the arrival point: every small island is reachable (over a 1-block-wide bridge), and so is the return gate
    const walk = (x, z) => w.get(x, ry, z) !== 'air' && w.get(x, ry + 1, z) === 'air' && w.get(x, ry + 2, z) === 'air';
    const seen = new Set([K(a.x, 0, a.z)]), q = [[a.x, a.z]];
    while (q.length) { const [x, z] = q.shift(); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dz]) => { const nx = x + dx, nz = z + dz, k = K(nx, 0, nz); if (!seen.has(k) && walk(nx, nz)) { seen.add(k); q.push([nx, nz]); } }); }
    assert.ok(walk(a.x, a.z), 'the arrival cell is walkable');
    assert.ok(seen.has(K(rg.x + 1, 0, rg.z)) && seen.has(K(rg.x, 0, rg.z)), tag + 'the return gate can be walked to from the arrival point');
    const sats = pure.satellitesOf(gx, gz, sc); assert.strictEqual(sats.length, sc.satCount);
    sats.forEach((m, i) => { let n = 0; for (let dx = -m.r; dx <= m.r; dx++) for (let dz = -m.r; dz <= m.r; dz++) if (seen.has(K(m.x + dx, 0, m.z + dz))) n++; assert.ok(n >= 5, tag + 'small island ' + i + ' can be walked to (' + n + ' cells)'); });
    sats.forEach((m, i) => { assert.ok(Math.hypot(m.x - gx, m.z - gz) >= sc.main + m.r + 1, 'island ' + i + ' clear of the main island'); sats.forEach((o, j) => { if (j > i) assert.ok(Math.hypot(m.x - o.x, m.z - o.z) >= m.r + o.r + 2, 'islands ' + i + '/' + j + ' apart'); }); });
    // a bridge is one block wide and straight: planks exactly across the gap between the two islands, nothing beside them
    sats.forEach(m => { assert.ok(m.a.x === m.b.x || m.a.z === m.b.z, 'straight'); let gap = 0;
      const inMain = (x, z) => Math.abs(x - gx) <= sc.main && Math.abs(z - gz) <= sc.main, inSat = (x, z) => Math.abs(x - m.x) <= m.r && Math.abs(z - m.z) <= m.r;
      for (let x = Math.min(m.a.x, m.b.x); x <= Math.max(m.a.x, m.b.x); x++) for (let z = Math.min(m.a.z, m.b.z); z <= Math.max(m.a.z, m.b.z); z++) if (!inMain(x, z) && !inSat(x, z)) { assert.ok(/^planks/.test(w.get(x, ry, z)), tag + 'plank in the gap at ' + x + ',' + z); gap++; }
      const expected = (m.a.x === m.b.x ? Math.abs(m.z - gz) : Math.abs(m.x - gx)) - m.r - sc.main - 1; assert.strictEqual(gap, expected, tag + 'the gap is ' + expected + ' blocks wide');
      assert.ok(gap >= 2, tag + 'a real gap to cross');
      const side = m.a.x === m.b.x ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]]; const mid = { x: Math.floor((m.a.x + m.b.x) / 2), z: Math.floor((m.a.z + m.b.z) / 2) };
      side.forEach(([dx, dz]) => assert.strictEqual(w.get(mid.x + dx, ry, mid.z + dz), 'air', tag + 'one block wide')); });
    // the trunks survived the leaves (leaves use "keep"), the chest has its four stacks, the animals are on the island, the corners are cut, the underside is solid
    const tx = sc.size === 'big' ? gx + 1 : gx + 2, tz = gz - (sc.main - 2);
    assert.strictEqual(w.get(tx, ry + 1, tz), 'log'); assert.strictEqual(w.get(tx, ry + 4, tz), 'log'); assert.ok(/^leaves/.test(w.get(tx, ry + 5, tz)));
    assert.ok(/^chest/.test(w.get(gx - 1, ry + 1, gz - 3)) && w.stats.items.length === 4 && w.stats.items.every(c => c.indexOf('block ' + (gx - 1) + ' ' + (ry + 1) + ' ' + (gz - 3) + ' ') >= 0), 'chest with 4 stacks');
    assert.strictEqual(w.stats.summons.length, sc.animals); w.stats.summons.forEach(c => { const t = c.split(' '); assert.ok(Math.abs(Number(t[2]) - (gx + 0.5)) <= sc.main && Math.abs(Number(t[4]) - (gz + 0.5)) <= sc.main && t[3] === String(ry + 1), 'animal on the island: ' + c); assert.ok(/^\/summon (Sheep|Chicken|Cow) /.test(c)); });
    assert.ok(/^grass/.test(w.get(gx, ry, gz + 3)) && w.get(gx, ry - 1, gz + 3) === 'dirt' && /^(stone|cobblestone)/.test(w.get(gx, ry - 2, gz + 3)), 'grass, dirt, then stone under it');
    assert.strictEqual(w.get(gx + sc.main, ry, gz + sc.main), 'air', 'the corner is cut'); assert.ok(/^grass/.test(w.get(gx + sc.main - 1, ry, gz + sc.main)), 'the cell beside the cut corner is grass');
    assert.strictEqual(w.get(gx, ry - 7, gz), 'air', 'nothing hangs below the pyramid');
  });
  pure.checkCommands(pure.batch(pure.buildPlan(-29999999, 255 - RISE - 8, 29999999, 12, 'big').commands)); pure.checkCommands(pure.batch(pure.buildPlan(29999999, 5, -29999999, 2, 'small').commands));
  assert.throws(() => pure.checkCommands(['/say ' + 'x'.repeat(100)]), /too long/); assert.throws(() => pure.checkCommands(['/say ' + SEC + 'a']), /section sign/);
  console.log('1. layout (small and big; render distance 2-12; negative, large and zero places; heights 5-118): <= 100 chars, fits the loaded land, arrival on grass with air above, return gate open and walkable, every island reachable over 1-wide bridges, trunks, chest, animals, cut corners, solid underside: ok');
}
// ---------------------------------------------------------------- 2. the lighting cost model: the point of v2
{
  const cost = (size, rd) => { const p = pure.buildPlan(0, 64, 0, rd, size); return exposedSides(pure.realmCommands(0, 0, p.scale, p.ry)) * RISE; };
  const v1 = 18396;                                                     // v1 at the smallest render distance: 146 exposed sides x 126 blocks high (measured the same way, from the v1 file)
  assert.ok(RISE <= 40, 'the realm floats low (' + RISE + ' blocks above the gate)');
  const small = cost('small', 2); assert.ok(small * 5 <= v1, 'small realm: at least 5 times less light work than v1 (' + small + ' against ' + v1 + ')'); assert.strictEqual(cost('small', 12), small, 'small does not grow with the render distance');
  assert.ok(cost('big', 2) * 3 <= v1 && cost('big', 3) < cost('big', 4) && cost('big', 4) <= v1, 'big grows with the render distance but stays under v1: ' + [cost('big', 2), cost('big', 3), cost('big', 4)]);
  const blocks = (size, rd) => pure.buildPlan(0, 64, 0, rd, size).commands.reduce((n, c) => n + pure.blocksOf(c), 0); assert.ok(blocks('small', 2) < 1500 && blocks('big', 2) < 2500, 'blocks written: ' + [blocks('small', 2), blocks('big', 2)]);
  // every island layer is ONE fill (top first), so the heavy part is a handful of commands, each followed by the longest pause
  const sm = pure.batch(pure.buildPlan(0, 64, 0, 2, 'small').commands); const heavy = sm.filter(c => pure.waitFor(c) === 2000);
  assert.ok(heavy.length >= 2 && heavy.length <= 12, 'a few heavy commands: ' + heavy.length); heavy.forEach(c => assert.ok(pure.blocksOf(c) >= 100));
  assert.strictEqual(pure.waitFor('/gamerule sendCommandFeedback false'), 330); assert.strictEqual(pure.waitFor('/setblock 1 2 3 stone'), 330); assert.strictEqual(pure.waitFor('/fill 0 0 0 4 0 4 stone'), 330, '25 blocks: cheap'); assert.strictEqual(pure.waitFor('/fill 0 0 0 5 0 4 stone'), 700, '30 blocks: medium'); assert.strictEqual(pure.waitFor('/fill 0 0 0 8 0 9 stone'), 700, '90 blocks is still medium'); assert.strictEqual(pure.waitFor('/fill 0 0 0 9 0 9 stone'), 2000);
  assert.strictEqual(pure.blocksOf('/fill 0 0 0 9 0 9 stone'), 100); assert.strictEqual(pure.blocksOf('/say hi'), 1);
  // the first island layer is placed before anything below it (the columns get their final height once)
  const top = sm.findIndex(c => /^\/fill .* grass$/.test(c)), under = sm.findIndex(c => /cobblestone$|stone$/.test(c) && /^\/fill/.test(c)); assert.ok(top >= 0 && top < under, 'grass first, the pyramid after it');
  console.log('2. light-work model: small ' + small + ' (v1 ' + v1 + '), big ' + [cost('big', 2), cost('big', 3), cost('big', 4)] + '; ' + blocks('small', 2) + ' / ' + blocks('big', 2) + ' blocks written; ' + heavy.length + ' heavy commands, each followed by a 2 s pause: ok');
}
// ---------------------------------------------------------------- 3. the gate on the ground cuts through whatever is in the way
{
  const gx = 100, gy = 64, gz = -201, W = new Map();
  for (let x = gx - 8; x <= gx + 8; x++) for (let z = gz - 8; z <= gz + 8; z++) for (let y = 40; y < gy; y++) W.set(K(x, y, z), 'dirt');
  [[gx, gy, gz, 'log'], [gx, gy + 1, gz, 'log'], [gx, gy + 2, gz + 1, 'leaves'], [gx - 1, gy + 4, gz - 2, 'leaves'], [gx + 1, gy + 1, gz + 2, 'stone'], [gx, gy, gz - 1, 'stone'], [gx + 1, gy + 3, gz, 'dirt']].forEach(([x, y, z, n]) => W.set(K(x, y, z), n));
  const w = apply(W, pure.gateCommands(gx, gy, gz));
  for (let dz = -1; dz <= 1; dz++) { for (let dy = 0; dy <= 2; dy++) { assert.strictEqual(w.get(gx, gy + dy, gz + dz), 'air', 'opening free'); assert.strictEqual(w.get(gx - 1, gy + dy, gz + dz), 'air', 'west approach'); assert.strictEqual(w.get(gx + 1, gy + dy, gz + dz), 'air', 'east approach'); }
    for (let dx = -1; dx <= 1; dx++) assert.strictEqual(w.get(gx + dx, gy - 1, gz + dz), 'stonebrick', 'solid floor'); }
  for (let dy = 0; dy <= 2; dy++) assert.ok(/^quartz_block:2/.test(w.get(gx, gy + dy, gz - 2)) && /^quartz_block:2/.test(w.get(gx, gy + dy, gz + 2)), 'pillars');
  assert.strictEqual(w.get(gx + 5, gy - 1, gz), 'dirt', 'the rest of the ground is left alone'); assert.strictEqual(pure.gateCommands(gx, gy, gz).length, 12);
  console.log('3. ground gate: logs, leaves and stone in the way are cut away, floor solid, pillars, lintel and lamps in place: ok');
}
// ---------------------------------------------------------------- 4. where is the opening
{
  const g = { x: 100, y: 64, z: -201 };
  assert.ok(pure.inOpening(g, 100.5, 64, -200.5) && pure.inOpening(g, 100.2, 64, -201.9) && pure.inOpening(g, 101.1, 65, -199.1));
  assert.ok(!pure.inOpening(g, 102.5, 64, -200.5) && !pure.inOpening(g, 100.5, 64, -198.5) && !pure.inOpening(g, 100.5, 64, -202.5) && !pure.inOpening(g, 100.5, 67, -200.5) && !pure.inOpening(g, 100.5, 62, -200.5), 'beside, behind, above, below');
  assert.deepStrictEqual(pure.arrivalPoint(100, -201, 96), { x: 101, y: 98, z: -201 }); assert.deepStrictEqual(pure.homePoint(g), { x: 102, y: 64, z: -201 }); assert.deepStrictEqual(pure.realmReturnGate(100, -201, 96), { x: 96, y: 97, z: -201 });
  assert.strictEqual(pure.tpCommand({ x: 101, y: 98, z: -201 }), '/tp @p 101.5 98 -200.5', 'the middle of block -201 is -200.5 (not -201.5)'); assert.strictEqual(pure.tpCommand({ x: -1, y: 5, z: 0 }), '/tp @p -0.5 5 0.5'); assert.strictEqual(pure.tpCommand({ x: 7, y: 64, z: 7 }), '/tp @p 7.5 64 7.5');
  const home = pure.homePoint(g); assert.ok(!pure.inOpening(g, home.x + 0.5, home.y, home.z + 0.5), 'you arrive outside the gate');
  const arr = pure.arrivalPoint(100, -201, 96), rg = pure.realmReturnGate(100, -201, 96); assert.ok(!pure.inOpening(rg, arr.x + 0.5, arr.y, arr.z + 0.5), 'and arrive outside the return gate');
  console.log('4. the opening, the two arrival points (neither inside a gate) and the block-centre arithmetic for negative coordinates: ok');
}

// ---------------------------------------------------------------- the mod against a mock ModAPI (with a controllable clock: Date.now is real time, an update is one tick)
function boot(o) {
  o = o || {};
  const R = { chat: [], sent: [], at: [], atMs: [], listeners: {}, banners: [], store: Object.assign({}, o.store), required: [], tickNo: 0, clock: 1000000, dt: 50 };
  const playerObj = { posX: o.x !== undefined ? o.x : 100.4, posY: o.y !== undefined ? o.y : 64, posZ: o.z !== undefined ? o.z : -200.6, sendChatMessage: s => { R.sent.push(s); R.at.push(R.tickNo); R.atMs.push(R.clock); } };
  const worldObj = {};
  const api = { flavour: 'injector', meta: { title() {}, description() {}, credits() {} }, util: { str: s => s, unstr: s => s },
    require(name) { R.required.push(name); if (name === 'player') api.player = playerObj; if (name === 'world') api.world = worldObj; },
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); } };
  if (o.rd) api.mc = { gameSettings: { renderDistanceChunks: o.rd } };
  R.api = api; R.player = playerObj;
  Date.now = () => R.clock;
  global.ModAPI = api;
  global.localStorage = o.brokenStorage ? { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); }, removeItem() { throw new Error('no storage'); } }
    : { getItem: k => (k in R.store ? R.store[k] : null), setItem: (k, v) => { R.store[k] = String(v); }, removeItem: k => { delete R.store[k]; } };
  R.els = []; global.document = { body: { appendChild(e) { R.els.push(e); R.banners.push({ text: e.textContent, css: e.style.cssText }); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE);
  R.hud = () => { const e = R.els.filter(x => /2147483646/.test(x.style.cssText)).pop(); return e && e.style.display !== 'none' ? e.textContent : null; };
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d));
  R.tick = (n) => { for (let i = 0; i < (n || 1); i++) { R.tickNo++; R.clock += R.dt; R.fire('update'); } };
  R.type = (s) => { const ev = { message: s, preventDefault: false }; R.fire('sendchatmessage', ev); return ev; };
  R.plain = () => R.chat.map(t => t.replace(/§./g, ''));
  R.move = (x, y, z) => { playerObj.posX = x; playerObj.posY = y; playerObj.posZ = z; };
  if (!o.noJoin) R.tick(2);                                   // the world is joined on the first game tick
  return R;
}
const GATE = { x: 100, y: 64, z: -201 }, RY = GATE.y + RISE, KEY = 'realm.gates2';
const built = (extra) => JSON.stringify([Object.assign({ x: GATE.x, y: GATE.y, z: GATE.z, built: true, ready: true, rd: 2, size: 'small', ry: RY }, extra)]);
const PLAN2 = pure.batch(pure.buildPlan(GATE.x, GATE.y, GATE.z, 2, 'small').commands);

// ---------------------------------------------------------------- 5. start-up
{
  const g = boot({});
  assert.ok(g.banners.some(b => /Sky Realm v3 loaded\. Stand on open ground and type \/realm build/.test(b.text) && /#2e7d32/.test(b.css)), 'green box: ' + JSON.stringify(g.banners));
  assert.deepStrictEqual(g.required.sort(), ['player', 'world'], 'it asks the game for BOTH the player and the world (without the world, ModAPI.world never exists)');
  const ev = g.type('/realm'); assert.strictEqual(ev.preventDefault, true); assert.ok(g.plain().some(t => /\/realm build big/.test(t)) && g.plain().some(t => /0 gate\(s\) known/.test(t)) && g.plain().some(t => /Game speed: fine/.test(t)));
  assert.strictEqual(g.type('/forge').preventDefault, false, 'other commands are left alone'); assert.strictEqual(g.type('say hi').preventDefault, false); assert.strictEqual(g.type('/realms').preventDefault, false);
  g.type('/realm dance'); assert.ok(g.plain().some(t => /Unknown: \/realm dance/.test(t))); assert.strictEqual(g.sent.length, 0, 'nothing is sent by looking');
  delete global.ModAPI; const b = []; global.document = { body: { appendChild(e) { b.push(e.textContent + ' | ' + e.style.cssText); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE); assert.ok(b.some(t => /cannot run here: this game has no ModAPI/.test(t) && /#b71c1c/.test(t)), b.join('|'));
  console.log('5. start-up: green box v3, asks for the player AND the world, /realm help and status, other commands untouched, no ModAPI reported: ok');
}
// ---------------------------------------------------------------- 6. refusals
{
  let g = boot({ rd: 2 }); g.api.world = undefined; g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, y: 130 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Build the gate on the ground .*height 130/.test(t))); assert.strictEqual(g.sent.length, 0, 'not from the sky');
  g = boot({ rd: 2, y: 3 }); g.type('/realm build'); assert.ok(g.plain().some(t => /on the ground/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, x: NaN }); g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first|cannot read your position/.test(t))); assert.strictEqual(g.sent.length, 0); g.tick(50);
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(105.5, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /already a Sky Gate 5 blocks from here/.test(t))); assert.strictEqual(g.sent.length, 0);
  g.move(300, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /Building a small Sky Gate/.test(t)), 'a second gate far away is fine'); g.type('/realm build'); assert.ok(g.plain().some(t => /already being built/.test(t)));
  g = boot({ rd: 2 }); g.type('/realm go'); assert.ok(g.plain().some(t => /No working Sky Gate near you/.test(t))); g.type('/realm home'); assert.ok(g.plain().some(t => /don't know a gate near you/.test(t))); g.type('/realm forget'); assert.ok(g.plain().some(t => /No gate within 60 blocks/.test(t))); g.type('/realm stop'); assert.ok(g.plain().some(t => /Nothing is being built/.test(t))); assert.strictEqual(g.sent.length, 0);
  console.log('6. refusals: not in a world, too high, too low, unreadable position, next to a finished gate, a second build while building, go/home/forget/stop with nothing to act on: ok');
}
// ---------------------------------------------------------------- 7. a whole build: the exact commands, in order, each followed by its own pause
{
  const g = boot({ rd: 2 });
  g.type('/realm build');
  assert.ok(g.plain().some(t => new RegExp('Building a small Sky Gate and realm \\(' + PLAN2.length + ' commands, about \\d+ seconds\\)\\. Stay in the middle of the gate .*stutter.*cheats ON').test(t)), g.plain().join('|'));
  assert.deepStrictEqual(JSON.parse(g.store[KEY]), [{ x: 100, y: 64, z: -201, built: false, ready: false, rd: 2, size: 'small', ry: RY }]); assert.strictEqual(g.store['realm.feedbackOff'], '1');
  g.tick(30); assert.ok(g.sent.length >= 2 && g.sent.length <= 5, 'a few cheap commands in the first second and a half: ' + g.sent.length); assert.strictEqual(g.sent[0], '/gamerule sendCommandFeedback false', 'quiet first');
  g.tick(2400);
  assert.deepStrictEqual(g.sent, PLAN2, 'exactly the planned commands, in order, nothing else'); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true', 'the feedback is switched back on at the end');
  g.sent.forEach(c => assert.ok(c.length <= 100 && c.indexOf(SEC) < 0));
  // each command is followed by at least its own pause (2 s after a big fill), and the build does not sit idle longer than one tick beyond it
  for (let i = 1; i < g.atMs.length; i++) { const d = g.atMs[i] - g.atMs[i - 1], w = pure.waitFor(g.sent[i - 1]); assert.ok(d >= w && d <= w + 50, 'pause after ' + g.sent[i - 1] + ': ' + d + ' ms, wanted ' + w); }
  for (let i = 0; i < g.atMs.length; i++) { let n = 0; for (let j = i; j < g.atMs.length && g.atMs[j] < g.atMs[i] + 1000; j++) n++; assert.ok(n <= 4, 'at most 4 commands in any second'); }
  assert.ok(g.plain().some(t => /The Sky Gate is ready!/.test(t))); assert.deepStrictEqual(JSON.parse(g.store[KEY]), [{ x: 100, y: 64, z: -201, built: true, ready: true, rd: 2, size: 'small', ry: RY }]); assert.strictEqual(g.store['realm.feedbackOff'], undefined, 'the "feedback is off" flag is cleared');
  g.tick(100); assert.strictEqual(g.sent.length, PLAN2.length, 'nothing more after it is done');
  g.type('/realm status'); assert.ok(g.plain().some(t => /1 gate\(s\) known/.test(t)) && g.plain().some(t => /gate 1: x 100, y 64, z -201/.test(t)) && g.plain().some(t => /render distance: 2 chunks/.test(t)));
  const W = new Map(), w = apply(W, g.sent); assert.ok(/^grass/.test(w.get(101, RY, -201)) && w.get(100, 64, -201) === 'air' && w.get(100, 63, -201) === 'stonebrick', 'what was sent builds the realm and the gate');
  console.log('7. full small build (' + PLAN2.length + ' commands, ' + Math.round((g.atMs[g.atMs.length - 1] - g.atMs[0]) / 1000) + ' s): exactly the plan, quiet first and loud again at the end, every pause as long as the command deserves, gate saved as built, flag cleared: ok');
}
// ---------------------------------------------------------------- 8. small by default, big on request, the render distance only matters for big
{
  const n = (size, rd) => pure.batch(pure.buildPlan(0, 64, 0, rd, size).commands).length;
  assert.ok(n('small', 2) === n('small', 4) && n('small', 2) < n('big', 2) && n('big', 2) < n('big', 3) && n('big', 3) < n('big', 4) && n('big', 4) === n('big', 8), 'sizes: ' + [n('small', 2), n('big', 2), n('big', 3), n('big', 4)]);
  let g = boot({ rd: 4 }); g.type('/realm build'); g.tick(3000); assert.deepStrictEqual(g.sent, pure.batch(pure.buildPlan(100, 64, -201, 4, 'small').commands), 'a bigger render distance does not make the default realm bigger');
  g = boot({ rd: 3 }); g.type('/realm build big'); assert.ok(g.plain().some(t => /Building a big Sky Gate/.test(t))); g.tick(6000); assert.deepStrictEqual(g.sent, pure.batch(pure.buildPlan(100, 64, -201, 3, 'big').commands)); assert.strictEqual(JSON.parse(g.store[KEY])[0].size, 'big');
  const u = boot({}); u.type('/realm build'); assert.ok(u.plain().some(t => /cannot read your render distance, so I count it as the smallest/.test(u.plain().join('|')) ? true : /cannot read your render distance/.test(t))); u.tick(3000); assert.deepStrictEqual(u.sent, PLAN2, 'unreadable = the smallest');
  u.type('/realm status'); assert.ok(u.plain().some(t => /unknown \(counted as 2 chunks\)/.test(t)));
  console.log('8. small is the default and does not grow with the render distance; "build big" follows it (' + [n('big', 2), n('big', 3), n('big', 4)] + ' commands for 2, 3, 4 chunks); an unreadable distance counts as the smallest and says so: ok');
}
// ---------------------------------------------------------------- 9. walking away pauses the build (but you may look around), coming back resumes it
{
  // v2 paused at 3 blocks from the middle: a tester stepped out of the gate to watch and the build stopped. You may now wander 10 blocks.
  let g = boot({ rd: 2 }); g.type('/realm build'); g.tick(100); const a0 = g.sent.length; g.move(100.5 + 9, 64, -200.5); g.tick(200); assert.ok(g.sent.length > a0 + 3, 'nine blocks away from the middle is fine: it keeps building'); assert.ok(!g.plain().some(t => /build is paused/.test(t)));
  g.move(100.5 + 11, 64, -200.5); g.tick(60); const a1 = g.sent.length; g.tick(200); assert.strictEqual(g.sent.length, a1, 'eleven blocks away: paused'); assert.ok(g.plain().some(t => /build is paused: go back to the middle of the gate/.test(t)));
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(300); const n1 = g.sent.length; assert.ok(n1 > 5 && n1 < PLAN2.length);
  g.move(100.4 + 30, 64, -200.6); g.tick(300); assert.ok(g.sent.length <= n1 + 1, 'nothing is sent while you are away (the land there may not be loaded)'); assert.ok(g.plain().some(t => /build is paused: go back to the middle of the gate/.test(t)), 'it says so');
  assert.strictEqual(g.plain().filter(t => /build is paused/.test(t)).length, 1, 'only once'); g.type('/realm status'); assert.ok(g.plain().some(t => /\(paused: stay near the gate\)/.test(t)));
  g.move(102.4, 64, -200.6); g.tick(3000); assert.ok(g.plain().some(t => /Building again/.test(t))); assert.deepStrictEqual(g.sent, PLAN2, 'the same complete plan, in order, after the pause');
  // the wander allowance never exceeds the land that is certainly loaded around you (render distance x 16 blocks): the farthest corner of the realm must still be inside it
  [['small', 2], ['small', 12], ['big', 2], ['big', 3], ['big', 4], ['big', 12]].forEach(([size, rd]) => { const sc = pure.scaleFor(rd, size), near = Math.max(10, sc.safe - pure.extentOf(sc)); assert.ok(pure.extentOf(sc) + near <= rd * 16, size + ' rd ' + rd + ': ' + pure.extentOf(sc) + ' + ' + near + ' <= ' + rd * 16); });
  console.log('9. you may wander 10 blocks (9 is fine, 11 pauses), walking away pauses once with a message, coming back resumes; the result is still the exact plan; the allowance never exceeds the loaded land: ok');
}
// ---------------------------------------------------------------- 10. the safety brakes: a stall, a slow game
{
  // (a) the game stalls for a second right after a big command: nothing is sent for 3 more seconds, then it goes on
  let g = boot({ rd: 2 }); g.type('/realm build'); g.tick(120); const n1 = g.sent.length; g.clock += 1000; g.tick(1);
  const n2 = g.sent.length; g.tick(55); assert.strictEqual(g.sent.length, n2, 'calm for 3 seconds after a stall: nothing sent (' + g.sent.length + ' vs ' + n2 + ')'); g.tick(30); assert.ok(g.sent.length > n2, 'then it goes on');
  g.type('/realm status'); assert.ok(g.plain().some(t => /1 stall\(s\) seen/.test(t))); g.tick(3000); assert.deepStrictEqual(g.sent, PLAN2, 'the plan is complete and in order after the stall');
  // (b) a slow game (6 updates a second): it builds, but with 3 times longer waits; it explains itself, shows it on the progress line, and finishes in order when the game recovers
  const fast = boot({ rd: 2 }); fast.type('/realm build'); fast.tick(300);                       // 15 seconds at normal speed
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(2); g.dt = 160; g.tick(100);                // 16 seconds of a slow game
  const slowSent = g.sent.length; assert.ok(slowSent >= 3, 'a slow game still makes progress: ' + slowSent); assert.ok(slowSent * 1.5 <= fast.sent.length, 'but clearly slower than a healthy game (' + slowSent + ' against ' + fast.sent.length + ')');
  assert.ok(g.plain().filter(t => /Waiting for the game to catch up \(\d+ commands left\)/.test(t)).length >= 1 && g.plain().filter(t => /Waiting for the game to catch up/.test(t)).length <= 3, 'it explains the wait, without spamming');
  assert.ok(/waiting for the game to catch up \(\d+\/\d+\)/.test(g.hud()), 'the progress line says so: ' + g.hud());
  g.type('/realm status'); assert.ok(g.plain().some(t => /Game speed: slow/.test(t)));
  g.dt = 50; g.tick(3500); assert.deepStrictEqual(g.sent, PLAN2, 'the plan is complete and in order after the game recovered'); g.type('/realm status'); assert.ok(g.plain().some(t => /Game speed: fine/.test(t)));
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(2); g.dt = 160; g.tick(6000); assert.deepStrictEqual(g.sent, PLAN2, 'a game that stays slow for good still finishes the whole build, just slowly');
  // (c) catch-up bursts: 150 ms frames with 3 updates each (20 updates a second on average) are fine; 500 ms frames (2 a second) are a stall every time and hold the build
  g = boot({ rd: 2 }); g.type('/realm build'); for (let i = 0; i < 400; i++) { g.clock += 150; for (let k = 0; k < 3; k++) { g.tickNo++; g.fire('update'); } }
  assert.ok(g.sent.length > 15, 'bursts of 3 updates every 150 ms keep building: ' + g.sent.length);
  g = boot({ rd: 2 }); g.type('/realm build'); for (let i = 0; i < 200; i++) { g.clock += 500; for (let k = 0; k < 10; k++) { g.tickNo++; g.fire('update'); } }
  assert.ok(g.sent.length >= 5 && g.sent.length <= 25, 'a game drawing 2 frames a second is a stall every time, but a command is never held back for more than 8 s: slow progress, not none (' + g.sent.length + ' sent in 100 seconds)');
  // a hitch of half a second every second (the build could starve if every hitch restarted a 3 s calm): it still gets through, in order
  g = boot({ rd: 2 }); g.type('/realm build'); for (let i = 0; i < 12000 && g.sent.length < PLAN2.length; i++) { g.clock += (i % 20 === 19) ? 600 : 40; g.tickNo++; g.fire('update'); }
  assert.deepStrictEqual(g.sent, PLAN2, 'constant hitching still completes the build, in order');
  // (d) never a flood, whatever the clock does (stuck, going backwards)
  g = boot({ rd: 2 }); g.type('/realm build'); g.dt = 0; g.tick(500); assert.ok(g.sent.length <= 2, 'a frozen clock sends one command and waits: ' + g.sent.length);
  g = boot({ rd: 2 }); g.type('/realm build'); g.dt = -20; g.tick(500); assert.ok(g.sent.length <= 3, 'a clock running backwards does not flood: ' + g.sent.length);
  console.log('10. brakes: a stall (a 1 s gap) = 3 s of calm, a slow game = hold and explain, the plan still completes in order; bursts at 20/s are fine; a frozen or backwards clock never floods: ok');
}
// ---------------------------------------------------------------- 10b. the gate works as soon as the ground gate, the main island and the return gate exist; the progress line
{
  const plan = pure.buildPlan(100, 64, -201, 2, 'small'), readyIdx = 1 + plan.readyCount;
  assert.ok(plan.readyCount > 20 && plan.readyCount < plan.commands.length - 20, 'the essentials are a part of the plan: ' + plan.readyCount + ' of ' + plan.commands.length);
  // the essentials are the FIRST commands: the ground gate, the main island, the return gate (everything after them is decoration or a small island)
  const first = plan.commands.slice(0, plan.readyCount); assert.ok(first.some(c => /stonebrick$/.test(c)) && first.some(c => / grass$/.test(c)) && first.filter(c => /quartz_block/.test(c)).length >= 6 && !first.some(c => /planks|\/summon|chest|log$/.test(c)), 'what is in the first part');
  const g = boot({ rd: 2 }); g.type('/realm build');
  assert.strictEqual(g.hud(), 'Sky Realm: building 0/' + PLAN2.length, 'the progress line starts at once');
  g.tick(20); assert.ok(/^Sky Realm: building [1-9]\d?\/75$/.test(g.hud()), 'and counts: ' + g.hud());
  let guard = 0; while (g.sent.length < readyIdx - 1 && guard++ < 5000) g.tick(1); assert.ok(!g.plain().some(t => /The gate works now/.test(t)), 'not before the essentials are sent'); assert.strictEqual(JSON.parse(g.store[KEY])[0].ready, false);
  while (g.sent.length < readyIdx && guard++ < 5000) g.tick(1);
  assert.ok(g.plain().some(t => /The gate works now! Step out of it and back in/.test(t)), 'it says so the moment the last essential command is sent'); { const r = JSON.parse(g.store[KEY])[0]; assert.deepStrictEqual([r.built, r.ready], [false, true], 'usable but not finished'); }
  assert.ok(/\(the gate already works\)/.test(g.hud()), 'the progress line says so too: ' + g.hud());
  g.type('/realm status'); assert.ok(g.plain().some(t => /gate 1: .*\(works, but is not finished: stand next to it and type \/realm build\)/.test(t)));
  // you were standing in the gate: step out and in; the build goes on in the background while the gate takes you up
  const before = g.sent.length; g.move(108, 64, -200.5); g.tick(30); g.move(100.5, 64, -200.5); g.tick(25);
  assert.ok(g.sent.slice(before).includes('/tp @p 101.5 ' + (RY + 2) + ' -200.5'), 'it takes you up while the rest is still being built'); assert.ok(g.sent.length > before + 1);
  // up there the build goes on (you are within 10 blocks of the middle), the way back works too, and nothing is lost: the whole plan arrives, in order, plus the two teleports
  g.move(101.5, RY + 2, -200.5); guard = 0; while (!g.plain().some(t => /The Sky Gate is ready!/.test(t)) && guard++ < 6000) g.tick(1); assert.ok(g.plain().some(t => /The Sky Gate is ready!/.test(t))); assert.ok(/^Sky Realm ready!/.test(g.hud()), 'the progress line announces it: ' + g.hud());
  g.tick(100); assert.ok(/^Sky Realm ready!/.test(g.hud()), 'it stays a few seconds'); g.tick(160); assert.strictEqual(g.hud(), null, 'and disappears after 10 seconds'); assert.deepStrictEqual(g.sent.filter(c => !/^\/tp /.test(c)), PLAN2, 'the complete plan, in order');
  // a paused build is red and says why; stop and forget remove the line
  const h = boot({ rd: 2 }); h.type('/realm build'); h.tick(40); h.move(140, 64, -200.5); h.tick(5); assert.ok(/^Sky Realm: PAUSED - go back to the middle of the gate \(\d+\/75\)$/.test(h.hud()), h.hud()); h.type('/realm stop'); assert.strictEqual(h.hud(), null);
  const f = boot({ rd: 2 }); f.type('/realm build'); f.tick(40); assert.ok(f.hud()); f.type('/realm forget'); assert.strictEqual(f.hud(), null);
  // after a reload (the game froze) the gate that already worked still works, and "build" finishes the rest
  const k = boot({ rd: 2 }); k.type('/realm build'); let kg = 0; while (!JSON.parse(k.store[KEY])[0].ready && kg++ < 6000) k.tick(1); k.tick(60); assert.ok(JSON.parse(k.store[KEY])[0].ready && !JSON.parse(k.store[KEY])[0].built, 'ready before the end'); const store = k.store;
  const r = boot({ rd: 2, store }); r.move(110, 64, -200.5); r.tick(60); r.move(100.5, 64, -200.5); r.tick(25); assert.deepStrictEqual(r.sent.filter(c => /^\/tp /.test(c)), ['/tp @p 101.5 ' + (RY + 2) + ' -200.5'], 'a gate that worked before the reload still works');
  r.type('/realm build'); assert.ok(r.plain().some(t => /Finishing the small/.test(t))); r.tick(3000); assert.ok(JSON.parse(r.store[KEY])[0].built);
  console.log('10b. the gate works once the ground gate, main island and return gate exist (' + plan.readyCount + ' of ' + plan.commands.length + ' commands): announced, usable while the rest builds, survives a reload; the progress line counts, turns red when paused or orange when waiting, announces the end and goes away: ok');
}
// ---------------------------------------------------------------- 11. the gate: not at once, then up, then down, never twice
{
  const g = boot({ rd: 2 }); g.type('/realm build'); g.tick(2600); g.sent.length = 0; g.at.length = 0;
  g.move(100.5, 64, -200.5); g.tick(150); assert.strictEqual(g.sent.length, 0, 'standing in the new gate does nothing');
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(19); assert.strictEqual(g.sent.length, 0, 'not before a second has passed'); assert.ok(g.plain().some(t => /Hold still in the gate/.test(t)), 'a hint'); g.tick(2);
  assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5'], 'up to the realm, onto the island east of the return gate'); assert.ok(g.plain().some(t => /Welcome to the Sky Realm/.test(t)));
  g.move(101.5, RY + 2, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 1, 'arriving does not send you back');
  g.move(96.5, RY + 1, -200.5); g.tick(19); assert.strictEqual(g.sent.length, 1); g.tick(2);
  assert.deepStrictEqual(g.sent.slice(1), ['/tp @p 102.5 64 -200.5'], 'down: onto the floor of the ground gate, two blocks east of the opening (not /spreadplayers, which would pick the island)'); assert.ok(!g.sent.some(c => /spreadplayers/.test(c)));
  g.move(102.5, 64, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 2, 'coming down does not send you up again');
  g.move(100.5, 64, -200.5); g.tick(15); g.move(105, 64, -200.5); g.tick(5); g.move(100.5, 64, -200.5); g.tick(15); assert.strictEqual(g.sent.length, 2, 'the countdown starts again when you leave');
  g.tick(10); assert.strictEqual(g.sent.length, 3);
  const h = boot({ rd: 2, store: { [KEY]: built({ built: false, ready: false }) } }); h.move(110, 64, -200.5); h.tick(100); h.move(100.5, 64, -200.5); h.tick(60); assert.strictEqual(h.sent.length, 0, 'an unfinished gate never works');
  console.log('11. gate: waits while you stand in it new, 1 second inside = up (to height ' + (RY + 2) + '), the way back lands on the ground gate (not the island), no bouncing, leaving cancels, an unfinished gate does nothing: ok');
}
// ---------------------------------------------------------------- 12. /realm go, home, forget, list, stop
{
  let g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(130, 64, -150);
  g.type('/realm go'); assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5'], 'go works from far away on the ground (the nearest gate within 400)');
  g.move(101.5, RY + 2, -200.5); g.tick(30); g.type('/realm home'); assert.strictEqual(g.sent[1], '/tp @p 102.5 64 -200.5'); g.move(102.5, 64, -200.5);
  g.type('/realm home'); assert.strictEqual(g.sent[2], '/tp @p 102.5 64 -200.5', 'home from the ground: the same spot');
  g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 100, y 64, z -201, \d+ blocks away/.test(t)));
  g.move(900, 64, 900); g.type('/realm go'); assert.ok(g.plain().some(t => /No working Sky Gate near you/.test(t)), 'too far away (more than 400 blocks)');
  g.move(120, 64, -201); g.type('/realm forget'); assert.ok(g.plain().some(t => /Forgot that gate/.test(t))); assert.deepStrictEqual(JSON.parse(g.store[KEY]), []); g.type('/realm go'); assert.ok(g.plain().filter(t => /No working Sky Gate/.test(t)).length === 2);
  // stop: the queue is dropped, the chat feedback comes back, the gate stays as unfinished
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(200); const n = g.sent.length; g.type('/realm stop'); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true'); assert.ok(g.plain().some(t => /Stopped\. The gate is saved as unfinished/.test(t)));
  g.tick(500); assert.strictEqual(g.sent.length, n + 1, 'nothing more after stop'); assert.strictEqual(g.store['realm.feedbackOff'], undefined); assert.strictEqual(JSON.parse(g.store[KEY])[0].built, false);
  g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the small Sky Gate/.test(t)), 'it can be finished later'); g.tick(3000); assert.strictEqual(JSON.parse(g.store[KEY])[0].built, true);
  // forget while building cancels the build
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(100); g.type('/realm forget'); const m = g.sent.length; g.tick(500); assert.strictEqual(g.sent.length, m, 'forgetting the gate being built stops the build');
  console.log('12. /realm go, home, list, forget (also while building), stop (feedback back, gate kept unfinished, finish later), and the 400-block reach: ok');
}
// ---------------------------------------------------------------- 13. falling off an island
{
  const mk = () => { const g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(101.5, RY + 2, -200.5); g.tick(15); return g; };       // 15 ticks in the realm
  const catchCmds = ['/tp @p 101.5 ' + (RY + 2) + ' -200.5', '/effect @p 11 10 4 true'];
  let g = mk(); g.move(110, RY - 12, -195); g.tick(1); assert.deepStrictEqual(g.sent, catchCmds, 'caught: back on the main island, with 10 seconds of Resistance V so the fall does not hurt'); assert.ok(g.plain().some(t => /fell off an island/.test(t)));
  g.tick(25); assert.strictEqual(g.sent.length, 2, 'not resent during the 1.5 second pause (a slow game takes a few ticks to teleport)'); g.tick(10); assert.strictEqual(g.sent.length, 4, 'resent once the pause is over if the player is still falling');
  g.tick(300); assert.ok(g.sent.length <= 6, 'never a flood: ' + g.sent.length);
  g = mk(); g.move(110, RY - 12, -195); g.tick(1); assert.strictEqual(g.sent.length, 2); g.move(101.5, RY + 2, -200.5); g.tick(5); g.move(110, RY - 12, -195); g.tick(40); assert.strictEqual(g.sent.length, 4, 'walking off again right away: caught again');
  g = mk(); g.move(110, RY - 5, -195); g.tick(20); assert.strictEqual(g.sent.length, 0, 'a small step down (5 blocks) is not a fall');
  g = mk(); g.move(110, RY - 60, -195); g.tick(20); assert.strictEqual(g.sent.length, 0, 'far below the realm is the ground: leave the player alone');
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(110, RY - 15, -195); g.tick(200); assert.strictEqual(g.sent.length, 0, 'never in the realm = never caught');
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(110, RY, -195); g.tick(5); g.move(110, RY - 12, -195); g.tick(5); assert.strictEqual(g.sent.length, 0, 'less than half a second at that height = not "in the realm"');
  g = mk(); g.move(400, RY - 12, 400); g.tick(50); assert.strictEqual(g.sent.length, 0, 'far from any gate: nothing');
  // THE GROUND IS 32 BLOCKS BELOW THE ISLAND: someone who was in the realm and is now walking on the ground under it must not be pulled back up
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(110, 64, -195); g.tick(300); assert.strictEqual(g.sent.length, 0, 'on the ground under the realm: left alone');
  g = mk(); g.move(110, 64, -195); g.tick(60); const caught = g.sent.length; assert.strictEqual(caught, 4, 'in the realm, then suddenly on the ground (by some other means): caught once and retried once (a teleport that never arrives)'); g.tick(500); assert.strictEqual(g.sent.length, caught, 'and then left alone for good');
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.move(100.5, 64, -200.5); g.tick(5); g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25);   // up through the gate, but the game never teleports (the command failed)
  const sent0 = g.sent.length; g.move(110, 64, -195); g.tick(400); assert.ok(g.sent.length - sent0 <= 2, 'a lost teleport is retried at most once: ' + (g.sent.length - sent0));
  g = mk(); g.type('/realm home'); g.move(102.5, 64, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 1, 'after coming down on purpose nothing more is sent');
  console.log('13. falling: caught and put back with Resistance V, once per pause, again if they walk off again; small drops, deep drops, never-in-the-realm and far-away players are left alone; walking on the ground under the realm is never "falling": ok');
}
// ---------------------------------------------------------------- 14. an interrupted build, a reload, finishing it
{
  let g = boot({ rd: 2 }); g.type('/realm build'); g.tick(300); const sentBefore = g.sent.length; assert.ok(sentBefore > 5 && sentBefore < PLAN2.length); assert.strictEqual(g.store['realm.feedbackOff'], '1');
  const store = g.store;                                                                                  // "the page is reloaded (the game froze)"
  g = boot({ rd: 2, store });
  { const r = JSON.parse(g.store[KEY]); assert.strictEqual(r.length, 1, 'the unfinished gate is KEPT'); assert.deepStrictEqual([r[0].x, r[0].y, r[0].z, r[0].built, r[0].size, r[0].ry], [100, 64, -201, false, 'small', RY]); } assert.deepStrictEqual(g.sent, ['/gamerule sendCommandFeedback true'], 'the chat feedback is switched back on'); assert.strictEqual(g.store['realm.feedbackOff'], undefined);
  assert.ok(g.plain().some(t => /An unfinished Sky Realm was found at x 100, z -201\. Stand next to its gate and type \/realm build/.test(t)), 'it tells you');
  g.type('/realm status'); assert.ok(g.plain().some(t => /gate 1: .*\(NOT finished: stand next to it and type \/realm build\)/.test(t)));
  g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the small Sky Gate and realm/.test(t))); g.tick(3000);
  assert.deepStrictEqual(g.sent.slice(1), pure.batch(pure.buildPlan(100, 64, -201, 2, 'small').commands.filter(c => c.indexOf('/summon ') !== 0)), 'finishing re-does the plan without the animals (they may already be there)');
  assert.deepStrictEqual(JSON.parse(g.store[KEY]), [{ x: 100, y: 64, z: -201, built: true, ready: true, rd: 2, size: 'small', ry: RY }], 'still one gate, now finished');
  // finishing from a few blocks away uses the gate's own place (it waits until you stand in its middle); far away starts a new gate
  g = boot({ rd: 2, store: { [KEY]: built({ built: false, ready: false }) }, x: 111.5, z: -203.5 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Finishing the small/.test(t))); g.tick(100); assert.ok(g.sent.length <= 1, 'not while you are 11 blocks from the middle of the gate'); assert.ok(g.plain().some(t => /build is paused/.test(t)));
  g.move(100.5, 64, -200.5); g.tick(3000); assert.strictEqual(JSON.parse(g.store[KEY]).length, 1); assert.ok(g.sent.slice(1).every(c => !/^\/summon/.test(c)), 'no new animals');
  assert.ok(g.sent.some(c => c === '/fill 98 63 -204 102 63 -198 stonebrick'), 'built around the gate, not around where I first stood: ' + g.sent.slice(0, 4).join(' | '));
  g = boot({ rd: 2, store: { [KEY]: built({ built: false, ready: false }) }, x: 200.5, z: -203.5 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Building a small/.test(t))); assert.strictEqual(JSON.parse(g.store[KEY]).length, 2, 'a new gate far from the unfinished one');
  // a record saved by v1 (no size, no height) still loads, with the new height
  g = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 100, y: 64, z: -201, built: true, rd: 2 }]) } }); g.move(100.5, 64, -200.5); g.tick(5); g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25);
  assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (RY + 2) + ' -200.5']);
  // a gate that is finished survives a reload, and a fresh session starts disarmed: loading in while standing in a gate teleports nobody
  g = boot({ rd: 2, store: { [KEY]: built() }, x: 100.5, y: 64, z: -200.5 }); g.tick(200); assert.strictEqual(g.sent.length, 0, 'standing in the gate when the world loads: nothing');
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); assert.strictEqual(g.sent.length, 1, 'after stepping out and in again it works');
  console.log('14. reload mid-build: unfinished gate KEPT and announced, feedback back on, "/realm build" next to it finishes it (no duplicate animals, built around the gate); far away = a new gate; v1 records load; loading in inside a gate does nothing: ok');
}
// ---------------------------------------------------------------- 15. robustness
{
  let g = boot({ rd: 2, brokenStorage: true }); g.type('/realm build'); g.tick(3000); assert.deepStrictEqual(g.sent, PLAN2); g.type('/realm status');
  g = boot({ rd: 2, store: { [KEY]: '{not json' } }); g.type('/realm list'); assert.ok(g.plain().some(t => /0 gate\(s\) known/.test(t)));
  g = boot({ rd: 2, store: { [KEY]: JSON.stringify([{ x: 'a', y: 1, z: 2, built: true }, null, 5, { x: 1.9, y: 64.7, z: -3.2, built: true }, { x: Infinity, y: 1, z: 1 }]) } }); g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 1, y 64, z -4/.test(t)), 'only the valid entry, rounded down'); assert.ok(g.plain().some(t => /1 gate\(s\) known/.test(t)));
  const many = []; for (let i = 0; i < 100; i++) many.push({ x: i, y: 64, z: 0, built: true }); g = boot({ rd: 2, store: { [KEY]: JSON.stringify(many) } }); g.type('/realm list'); assert.ok(g.plain().some(t => /30 gate\(s\) known/.test(t)), 'at most 30 gates are kept');
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(60); const n = g.sent.length; g.api.player = undefined; g.tick(200); assert.strictEqual(g.sent.length, n, 'no player = nothing sent'); g.api.player = g.player; g.tick(2); g.type('/realm status');
  g = boot({ rd: 2, store: { [KEY]: built() } }); g.player.posX = undefined; g.tick(50); g.player.posX = NaN; g.tick(50); assert.strictEqual(g.sent.length, 0);
  ['x', 0, 1, -4, 1e9, null].forEach(v => { g = boot({ rd: 2 }); g.api.mc = { gameSettings: { renderDistanceChunks: v } }; g.type('/realm build'); g.tick(3000); assert.deepStrictEqual(g.sent, PLAN2, 'rd ' + v + ' = the smallest realm'); });
  g = boot({ rd: 2 }); let k = 0; const orig = g.player.sendChatMessage; g.player.sendChatMessage = (s) => { if (++k === 5) throw new Error('boom'); return orig(s); }; g.type('/realm build'); g.tick(3000); assert.strictEqual(g.sent.length, PLAN2.length - 1, 'one lost command, the rest sent'); assert.ok(g.plain().some(t => /Sky Realm: Error: boom/.test(t)));
  console.log('15. robustness: broken storage, garbage and 100 saved gates, the player disappearing, NaN positions, silly render distances, one refused command: ok');
}
console.log('SKY REALM: PASSED');
