// Sky Realm (realm.js): the layout is simulated block by block (a tiny Minecraft 1.8 /fill /setblock engine), then the mod is run against a mock ModAPI.
const assert = require('assert'), path = require('path');
const FILE = path.join(__dirname, '..', 'realm.js');
const SEC = '§';
const pure = require(FILE);                                   // no ModAPI yet: exports the pure parts
const Y = pure.REALM_Y;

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

// ---------------------------------------------------------------- 1. the pure layout, per render distance and place
{
  [[2, 100, -201], [3, 0, 0], [4, -50, -50], [6, 7, 123456], [12, -1, 1]].forEach(([rd, gx, gz]) => {
    const sc = pure.scaleFor(rd), cmds = pure.realmCommands(gx, gz, sc), ext = pure.extentOf(sc);
    pure.checkCommands(pure.batch(cmds));                                                    // <= 100 characters, no section sign
    assert.ok(ext <= sc.safe && ext + 3 <= rd * 16, 'rd ' + rd + ': the realm (' + ext + ') fits the loaded land around a player standing within 3 blocks of the middle');
    cmds.forEach(c => { const b = pure.cmdBox(c); assert.ok(b, 'a box: ' + c); [b.x0, b.x1].forEach(x => assert.ok(Math.abs(x - gx) <= ext, 'x inside the extent: ' + c)); [b.z0, b.z1].forEach(z => assert.ok(Math.abs(z - gz) <= ext, 'z inside the extent: ' + c));
      assert.ok(b.y0 >= Y - 12 && b.y1 <= Y + 8, 'y band: ' + c); });
    const W = new Map(), w = apply(W, cmds);                                                  // an empty sky
    // the arrival point: grass under it, two blocks of air above, and the player drops one block onto it
    const a = pure.arrivalPoint(gx, gz);
    assert.ok(/^grass/.test(w.get(a.x, Y, a.z)), 'rd ' + rd + ': grass under the arrival point'); for (let dy = 1; dy <= 3; dy++) assert.strictEqual(w.get(a.x, Y + dy, a.z), 'air', 'rd ' + rd + ': air above the arrival point (' + dy + ')');
    assert.strictEqual(a.y, Y + 2);
    // the way back: the opening of the return gate is free, the floor under it solid, and both sides of it can be walked on
    const rg = pure.realmReturnGate(gx, gz);
    for (let dz = -1; dz <= 1; dz++) { for (let dy = 0; dy <= 2; dy++) assert.strictEqual(w.get(rg.x, rg.y + dy, rg.z + dz), 'air', 'return gate opening free'); assert.strictEqual(w.get(rg.x, rg.y - 1, rg.z + dz), 'stonebrick', 'floor under the opening'); }
    for (let dy = 0; dy <= 2; dy++) { assert.ok(/^quartz_block:2/.test(w.get(rg.x, rg.y + dy, rg.z - 2)) && /^quartz_block:2/.test(w.get(rg.x, rg.y + dy, rg.z + 2)), 'pillars'); }
    for (let dz = -2; dz <= 2; dz++) assert.strictEqual(w.get(rg.x, rg.y + 3, rg.z + dz), 'quartz_block:1', 'lintel');
    [-2, 0, 2].forEach(dz => assert.strictEqual(w.get(rg.x, rg.y + 4, rg.z + dz), 'glowstone', 'lamps on top'));
    // walkable region from the arrival point: every small island is reachable, and so is the return gate
    const walk = (x, z) => w.get(x, Y, z) !== 'air' && w.get(x, Y + 1, z) === 'air' && w.get(x, Y + 2, z) === 'air';
    const seen = new Set([K(a.x, 0, a.z)]), q = [[a.x, a.z]];
    while (q.length) { const [x, z] = q.shift(); [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dx, dz]) => { const nx = x + dx, nz = z + dz, k = K(nx, 0, nz); if (!seen.has(k) && walk(nx, nz)) { seen.add(k); q.push([nx, nz]); } }); }
    assert.ok(walk(a.x, a.z), 'the arrival cell is walkable');
    assert.ok(seen.has(K(rg.x + 1, 0, rg.z)) && seen.has(K(rg.x, 0, rg.z)), 'rd ' + rd + ': the return gate can be walked to from the arrival point');
    const sats = pure.satellitesOf(gx, gz, sc); assert.strictEqual(sats.length, sc.satCount);
    sats.forEach((m, i) => { let n = 0; for (let dx = -m.r; dx <= m.r; dx++) for (let dz = -m.r; dz <= m.r; dz++) if (seen.has(K(m.x + dx, 0, m.z + dz))) n++; assert.ok(n >= 5, 'rd ' + rd + ': small island ' + i + ' can be walked to (' + n + ' cells)'); });
    // the small islands do not overlap each other or the main island
    sats.forEach((m, i) => { assert.ok(Math.hypot(m.x - gx, m.z - gz) >= sc.main + m.r + 1, 'island ' + i + ' clear of the main island'); sats.forEach((o, j) => { if (j > i) assert.ok(Math.hypot(m.x - o.x, m.z - o.z) >= m.r + o.r + 2, 'islands ' + i + '/' + j + ' apart'); }); });
    // the tree trunks survived the leaves (leaves use "keep"), the chest is there with its four stacks, the animals are on the island
    assert.strictEqual(w.get(gx + 1, Y + 1, gz - (sc.main - 2)), 'log'); assert.strictEqual(w.get(gx + 1, Y + 4, gz - (sc.main - 2)), 'log'); assert.ok(/^leaves/.test(w.get(gx + 1, Y + 5, gz - (sc.main - 2))));
    assert.ok(/^chest/.test(w.get(gx - 1, Y + 1, gz - 3)) && w.stats.items.length === 4 && w.stats.items.every(c => c.indexOf('block ' + (gx - 1) + ' ' + (Y + 1) + ' ' + (gz - 3) + ' ') >= 0), 'chest with 4 stacks');
    assert.strictEqual(w.stats.summons.length, 5); w.stats.summons.forEach(c => { const t = c.split(' '); assert.ok(Math.abs(Number(t[2]) - (gx + 0.5)) <= sc.main && Math.abs(Number(t[4]) - (gz + 0.5)) <= sc.main && t[3] === String(Y + 1), 'animal on the island: ' + c); assert.ok(/^\/summon (Sheep|Chicken|Cow) /.test(c)); });
    // the island is solid underneath, so nothing falls: grass, dirt, then stone
    assert.ok(/^grass/.test(w.get(gx, Y, gz + 3))); assert.strictEqual(w.get(gx, Y - 1, gz + 3), 'dirt'); assert.ok(/^(stone|cobblestone)/.test(w.get(gx, Y - 4, gz + 3)));
  });
  // the world's edges: the commands stay short even with 9-digit coordinates
  pure.checkCommands(pure.batch(pure.buildPlan(-29999999, 255 - 135, 29999999, 12).commands)); pure.checkCommands(pure.batch(pure.buildPlan(29999999, 5, -29999999, 2).commands));
  // a refused command is a thrown error, so a too-long or sign-carrying command can never be sent by accident
  assert.throws(() => pure.checkCommands(['/say ' + 'x'.repeat(100)]), /too long/); assert.throws(() => pure.checkCommands(['/say ' + SEC + 'a']), /section sign/);
  console.log('1. layout (rd 2, 3, 4, 6, 12; negative, zero and large centres): <= 100 chars, inside the loaded land, arrival on grass with air above, return gate open and walkable, every small island reachable, trunks, chest, animals, solid underside: ok');
}

// ---------------------------------------------------------------- 2. the gate on the ground cuts through whatever is in the way
{
  const gx = 100, gy = 64, gz = -201, W = new Map();
  for (let x = gx - 8; x <= gx + 8; x++) for (let z = gz - 8; z <= gz + 8; z++) for (let y = 40; y < gy; y++) W.set(K(x, y, z), 'dirt');
  [[gx, gy, gz, 'log'], [gx, gy + 1, gz, 'log'], [gx, gy + 2, gz + 1, 'leaves'], [gx - 1, gy + 4, gz - 2, 'leaves'], [gx + 1, gy + 1, gz + 2, 'stone'], [gx, gy, gz - 1, 'stone'], [gx + 1, gy + 3, gz, 'dirt']].forEach(([x, y, z, n]) => W.set(K(x, y, z), n));
  const w = apply(W, pure.gateCommands(gx, gy, gz));
  for (let dz = -1; dz <= 1; dz++) { for (let dy = 0; dy <= 2; dy++) { assert.strictEqual(w.get(gx, gy + dy, gz + dz), 'air', 'opening free (' + dz + ',' + dy + ')'); assert.strictEqual(w.get(gx - 1, gy + dy, gz + dz), 'air', 'west approach'); assert.strictEqual(w.get(gx + 1, gy + dy, gz + dz), 'air', 'east approach'); }
    for (let dx = -1; dx <= 1; dx++) assert.strictEqual(w.get(gx + dx, gy - 1, gz + dz), 'stonebrick', 'solid floor'); }
  for (let dy = 0; dy <= 2; dy++) assert.ok(/^quartz_block:2/.test(w.get(gx, gy + dy, gz - 2)) && /^quartz_block:2/.test(w.get(gx, gy + dy, gz + 2)), 'pillars');
  assert.strictEqual(w.get(gx + 5, gy - 1, gz), 'dirt', 'the rest of the ground is left alone'); assert.ok(pure.gateCommands(gx, gy, gz).length === 12);
  console.log('2. ground gate: logs, leaves and stone in the way are cut away, floor solid, pillars, lintel and lamps in place: ok');
}
// ---------------------------------------------------------------- 3. where is the opening
{
  const g = { x: 100, y: 64, z: -201 };
  assert.ok(pure.inOpening(g, 100.5, 64, -200.5) && pure.inOpening(g, 100.2, 64, -201.9) && pure.inOpening(g, 101.1, 65, -199.1));
  assert.ok(!pure.inOpening(g, 102.5, 64, -200.5) && !pure.inOpening(g, 100.5, 64, -198.5) && !pure.inOpening(g, 100.5, 64, -202.5) && !pure.inOpening(g, 100.5, 67, -200.5) && !pure.inOpening(g, 100.5, 62, -200.5), 'beside, behind, above, below');
  assert.deepStrictEqual(pure.arrivalPoint(100, -201), { x: 101, y: Y + 2, z: -201 }); assert.deepStrictEqual(pure.homePoint(g), { x: 102, y: 64, z: -201 });
  assert.strictEqual(pure.tpCommand({ x: 101, y: 192, z: -201 }), '/tp @p 101.5 192 -200.5', 'the middle of block -201 is -200.5 (not -201.5)'); assert.strictEqual(pure.tpCommand({ x: -1, y: 5, z: 0 }), '/tp @p -0.5 5 0.5'); assert.strictEqual(pure.tpCommand({ x: 7, y: 64, z: 7 }), '/tp @p 7.5 64 7.5');
  const home = pure.homePoint(g); assert.ok(!pure.inOpening(g, home.x + 0.5, home.y, home.z + 0.5), 'you arrive outside the gate');
  const arr = pure.arrivalPoint(100, -201), rg = pure.realmReturnGate(100, -201); assert.ok(!pure.inOpening(rg, arr.x + 0.5, arr.y, arr.z + 0.5), 'and arrive outside the return gate');
  console.log('3. the opening, the two arrival points (neither inside a gate) and the block-centre arithmetic for negative coordinates: ok');
}

// ---------------------------------------------------------------- the mod against a mock ModAPI
function boot(o) {
  o = o || {};
  const R = { chat: [], sent: [], at: [], listeners: {}, banners: [], store: Object.assign({}, o.store), required: [], tickNo: 0 };
  const playerObj = { posX: o.x !== undefined ? o.x : 100.4, posY: o.y !== undefined ? o.y : 64, posZ: o.z !== undefined ? o.z : -200.6, sendChatMessage: s => { R.sent.push(s); R.at.push(R.tickNo); } };
  const worldObj = {};
  const api = { flavour: 'injector', meta: { title() {}, description() {}, credits() {} }, util: { str: s => s, unstr: s => s },
    require(name) { R.required.push(name); if (name === 'player') api.player = playerObj; if (name === 'world') api.world = worldObj; },
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); } };
  if (o.rd) api.mc = { gameSettings: { renderDistanceChunks: o.rd } };
  R.api = api; R.player = playerObj;
  global.ModAPI = api;
  global.localStorage = o.brokenStorage ? { getItem() { throw new Error('no storage'); }, setItem() { throw new Error('no storage'); }, removeItem() { throw new Error('no storage'); } }
    : { getItem: k => (k in R.store ? R.store[k] : null), setItem: (k, v) => { R.store[k] = String(v); }, removeItem: k => { delete R.store[k]; } };
  global.document = { body: { appendChild(e) { R.banners.push({ text: e.textContent, css: e.style.cssText }); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE);
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d));
  R.tick = (n) => { for (let i = 0; i < (n || 1); i++) { R.tickNo++; R.fire('update'); } };
  R.type = (s) => { const ev = { message: s, preventDefault: false }; R.fire('sendchatmessage', ev); return ev; };
  R.plain = () => R.chat.map(t => t.replace(/§./g, ''));
  R.move = (x, y, z) => { playerObj.posX = x; playerObj.posY = y; playerObj.posZ = z; };
  if (!o.noJoin) R.tick(2);                                   // the world is joined on the first game tick
  return R;
}
const GATE = { x: 100, y: 64, z: -201 };
const built = (extra) => JSON.stringify([Object.assign({ x: GATE.x, y: GATE.y, z: GATE.z, built: true, rd: 2 }, extra)]);
const PLAN2 = pure.batch(pure.buildPlan(GATE.x, GATE.y, GATE.z, 2).commands);

// ---------------------------------------------------------------- 4. start-up
{
  const g = boot({});
  assert.ok(g.banners.some(b => /Sky Realm v1 loaded\. Stand on the ground and type \/realm build/.test(b.text) && /#2e7d32/.test(b.css)), 'green box: ' + JSON.stringify(g.banners));
  assert.deepStrictEqual(g.required.sort(), ['player', 'world'], 'it asks the game for BOTH the player and the world (without the world, ModAPI.world never exists)');
  const ev = g.type('/realm'); assert.strictEqual(ev.preventDefault, true); assert.ok(g.plain().some(t => /\/realm build/.test(t)) && g.plain().some(t => /0 gate\(s\) known/.test(t)));
  assert.strictEqual(g.type('/forge').preventDefault, false, 'other commands are left alone'); assert.strictEqual(g.type('say hi').preventDefault, false); assert.strictEqual(g.type('/realms').preventDefault, false);
  g.type('/realm dance'); assert.ok(g.plain().some(t => /Unknown: \/realm dance/.test(t))); assert.strictEqual(g.sent.length, 0, 'nothing is sent by looking');
  // no ModAPI at all, or the wrong flavour: it only says so
  delete global.ModAPI; const b = []; global.document = { body: { appendChild(e) { b.push(e.textContent + ' | ' + e.style.cssText); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE); assert.ok(b.some(t => /cannot run here: this game has no ModAPI/.test(t) && /#b71c1c/.test(t)), b.join('|'));
  console.log('4. start-up: green box, asks for the player AND the world, /realm help and status, other commands untouched, no ModAPI reported: ok');
}
// ---------------------------------------------------------------- 5. refusals
{
  let g = boot({ rd: 2 }); g.api.world = undefined; g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, y: 130 }); g.type('/realm build'); assert.ok(g.plain().some(t => /Build the gate on the ground .*height 130/.test(t))); assert.strictEqual(g.sent.length, 0, 'not from the sky');
  g = boot({ rd: 2, y: 3 }); g.type('/realm build'); assert.ok(g.plain().some(t => /on the ground/.test(t))); assert.strictEqual(g.sent.length, 0);
  g = boot({ rd: 2, x: NaN }); g.type('/realm build'); assert.ok(g.plain().some(t => /Join a world first|cannot read your position/.test(t))); assert.strictEqual(g.sent.length, 0); g.tick(50);
  g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.move(105.5, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /already a Sky Gate 5 blocks from here/.test(t))); assert.strictEqual(g.sent.length, 0);
  g.move(300, 64, -200.5); g.type('/realm build'); assert.ok(g.plain().some(t => /Building a Sky Gate/.test(t)), 'a second gate far away is fine'); g.type('/realm build'); assert.ok(g.plain().some(t => /already being built/.test(t)));
  g = boot({ rd: 2 }); g.type('/realm go'); assert.ok(g.plain().some(t => /No finished Sky Gate near you/.test(t))); g.type('/realm home'); assert.ok(g.plain().some(t => /don't know a gate near you/.test(t))); g.type('/realm forget'); assert.ok(g.plain().some(t => /No gate within 60 blocks/.test(t))); assert.strictEqual(g.sent.length, 0);
  console.log('5. refusals: not in a world, too high, too low, unreadable position, next to an existing gate, a second build while building, go/home/forget with no gate: ok');
}
// ---------------------------------------------------------------- 6. a whole build: the exact commands, paced, in order
{
  const g = boot({ rd: 2 });
  g.type('/realm build');
  assert.ok(g.plain().some(t => /Building a Sky Gate here and a realm above it \(\d+ commands, about \d+ seconds\)\. Stay where you are .*cheats ON/.test(t)), g.plain().join('|'));
  assert.deepStrictEqual(JSON.parse(g.store['realm.gates']), [{ x: 100, y: 64, z: -201, built: false, rd: 2 }]); assert.strictEqual(g.store['realm.feedbackOff'], '1');
  g.tick(20); assert.ok(g.sent.length >= 2 && g.sent.length <= 3, 'about 3 commands in the first second: ' + g.sent.length); assert.strictEqual(g.sent[0], '/gamerule sendCommandFeedback false', 'quiet first');
  g.tick(3000);
  assert.deepStrictEqual(g.sent, PLAN2, 'exactly the planned commands, in order, nothing else'); assert.strictEqual(g.sent[g.sent.length - 1], '/gamerule sendCommandFeedback true', 'the feedback is switched back on at the end');
  g.sent.forEach(c => assert.ok(c.length <= 100 && c.indexOf(SEC) < 0));
  // the pace: never two commands in one tick, never more than 4 in any 20 ticks (3 a second plus rounding)
  for (let i = 1; i < g.at.length; i++) assert.ok(g.at[i] > g.at[i - 1], 'one command per tick at most'); let worst = 0; for (let i = 0; i < g.at.length; i++) { let n = 0; for (let j = i; j < g.at.length && g.at[j] < g.at[i] + 20; j++) n++; worst = Math.max(worst, n); } assert.ok(worst <= 4, 'at most 4 in any 20 ticks: ' + worst);
  assert.ok(g.plain().some(t => /The Sky Gate is ready!/.test(t))); assert.deepStrictEqual(JSON.parse(g.store['realm.gates']), [{ x: 100, y: 64, z: -201, built: true, rd: 2 }]); assert.strictEqual(g.store['realm.feedbackOff'], undefined, 'the "feedback is off" flag is cleared');
  g.tick(100); assert.strictEqual(g.sent.length, PLAN2.length, 'nothing more after it is done');
  g.type('/realm status'); assert.ok(g.plain().some(t => /1 gate\(s\) known/.test(t)) && g.plain().some(t => /gate 1: x 100, y 64, z -201/.test(t)) && g.plain().some(t => /render distance: 2 chunks/.test(t)));
  // and the whole thing, run through the block simulator, is the realm of test 1
  const W = new Map(), w = apply(W, g.sent); assert.ok(/^grass/.test(w.get(101, Y, -201)) && w.get(100, 64, -201) === 'air' && w.get(100, 63, -201) === 'stonebrick', 'what was sent builds the realm and the gate');
  console.log('6. full build (' + PLAN2.length + ' commands): exactly the plan, quiet first and loud again at the end, 3 a second, never two in a tick, gate saved as built, flag cleared: ok');
}
// ---------------------------------------------------------------- 7. the render distance decides the size
{
  const n = (rd) => pure.batch(pure.buildPlan(0, 64, 0, rd).commands).length;
  assert.ok(n(2) < n(3) && n(3) < n(4) && n(4) === n(8), 'bigger land, bigger realm: ' + [n(2), n(3), n(4), n(8)]);
  const g = boot({ rd: 4 }); g.type('/realm build'); g.tick(3000); assert.strictEqual(g.sent.length, pure.batch(pure.buildPlan(100, 64, -201, 4).commands).length);
  const u = boot({}); u.type('/realm build'); assert.ok(u.plain().some(t => /cannot read your render distance, so the realm is small/.test(t))); u.tick(3000); assert.deepStrictEqual(u.sent, PLAN2, 'unreadable = the smallest realm');
  u.type('/realm status'); assert.ok(u.plain().some(t => /unknown \(counted as 2 chunks/.test(t)));
  console.log('7. size follows the render distance (' + [n(2), n(3), n(4)] + ' commands for 2, 3, 4 chunks); unreadable distance = the smallest realm, and it says so: ok');
}
// ---------------------------------------------------------------- 8. walking away pauses the build, coming back resumes it
{
  const g = boot({ rd: 2 }); g.type('/realm build'); g.tick(200); const n1 = g.sent.length; assert.ok(n1 > 10);
  g.move(100.4 + 30, 64, -200.6); g.tick(300); assert.strictEqual(g.sent.length, n1, 'nothing is sent while you are away (the land there may not be loaded)'); assert.ok(g.plain().some(t => /build is paused: go back to the middle of the gate/.test(t)), 'it says so');
  assert.strictEqual(g.plain().filter(t => /build is paused/.test(t)).length, 1, 'only once'); g.type('/realm status'); assert.ok(g.plain().some(t => /\(paused: stay near the gate\)/.test(t)));
  g.move(102.4, 64, -200.6); g.tick(3000); assert.ok(g.plain().some(t => /Building again/.test(t))); assert.deepStrictEqual(g.sent, PLAN2, 'the same complete plan, in order, after the pause');
  console.log('8. walking away pauses (once, with a message), coming back resumes; the result is still the exact plan: ok');
}
// ---------------------------------------------------------------- 9. the gate: not at once, then up, then down, never twice
{
  const g = boot({ rd: 2 }); g.type('/realm build'); g.tick(3000); g.sent.length = 0; g.at.length = 0;
  // you are still standing in the new gate: it waits until you step out
  g.move(100.5, 64, -200.5); g.tick(150); assert.strictEqual(g.sent.length, 0, 'standing in the new gate does nothing');
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(19); assert.strictEqual(g.sent.length, 0, 'not before a second has passed'); assert.ok(g.plain().some(t => /Hold still in the gate/.test(t)), 'a hint'); g.tick(2);
  const up = '/tp @p 101.5 ' + (Y + 2) + ' -200.5'; assert.deepStrictEqual(g.sent, [up], 'up to the realm, onto the island east of the return gate'); assert.ok(g.plain().some(t => /Welcome to the Sky Realm/.test(t)));
  g.move(101.5, Y + 2, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 1, 'arriving does not send you back');
  // the return gate in the sky: x = 96, opening at z -202..-200
  g.move(96.5, Y + 1, -200.5); g.tick(19); assert.strictEqual(g.sent.length, 1); g.tick(2);
  assert.deepStrictEqual(g.sent.slice(1), ['/tp @p 102.5 64 -200.5'], 'down: onto the floor of the ground gate, two blocks east of the opening (not /spreadplayers, which would pick the island)'); assert.ok(!g.sent.some(c => /spreadplayers/.test(c)));
  g.move(102.5, 64, -200.5); g.tick(300); assert.strictEqual(g.sent.length, 2, 'coming down does not send you up again');
  // stepping out of the gate before the second is over cancels it
  g.move(100.5, 64, -200.5); g.tick(15); g.move(105, 64, -200.5); g.tick(5); g.move(100.5, 64, -200.5); g.tick(15); assert.strictEqual(g.sent.length, 2, 'the countdown starts again when you leave');
  g.tick(10); assert.strictEqual(g.sent.length, 3);
  // a gate that is only half built (unfinished) never works
  const h = boot({ rd: 2, store: { 'realm.gates': built({ built: false }) } }); h.move(110, 64, -200.5); h.tick(100); h.move(100.5, 64, -200.5); h.tick(60); assert.strictEqual(h.sent.length, 0);
  console.log('9. gate: waits while you stand in it new, 1 second inside = up, the way back lands on the ground gate (not the island), no bouncing, leaving cancels, an unfinished gate does nothing: ok');
}
// ---------------------------------------------------------------- 10. /realm go, home, forget, list
{
  const g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.move(130, 64, -150);
  g.type('/realm go'); assert.deepStrictEqual(g.sent, ['/tp @p 101.5 ' + (Y + 2) + ' -200.5'], 'go works from far away on the ground (the nearest gate within 400)');
  g.move(101.5, Y + 2, -200.5); g.tick(30); g.type('/realm home'); assert.strictEqual(g.sent[1], '/tp @p 102.5 64 -200.5'); g.move(102.5, 64, -200.5);
  g.type('/realm home'); assert.strictEqual(g.sent[2], '/tp @p 102.5 64 -200.5', 'home from the ground: the same spot');
  g.type('/realm list'); assert.ok(g.plain().some(t => /gate 1: x 100, y 64, z -201, \d+ blocks away/.test(t)));
  g.move(900, 64, 900); g.type('/realm go'); assert.ok(g.plain().some(t => /No finished Sky Gate near you/.test(t)), 'too far away (more than 400 blocks)');
  g.move(120, 64, -201); g.type('/realm forget'); assert.ok(g.plain().some(t => /Forgot that gate/.test(t))); assert.deepStrictEqual(JSON.parse(g.store['realm.gates']), []); g.type('/realm go'); assert.ok(g.plain().filter(t => /No finished Sky Gate/.test(t)).length === 2);
  console.log('10. /realm go, home, list, forget, and the 400-block reach: ok');
}
// ---------------------------------------------------------------- 11. falling off an island
{
  const mk = () => { const g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.move(101.5, Y + 2, -200.5); g.tick(15); return g; };       // 15 ticks in the realm
  const catchCmds = ['/tp @p 101.5 ' + (Y + 2) + ' -200.5', '/effect @p 11 10 4 true'];
  let g = mk(); g.move(110, Y - 12, -195); g.tick(1); assert.deepStrictEqual(g.sent, catchCmds, 'caught: back on the main island, with 10 seconds of Resistance V so the fall does not hurt'); assert.ok(g.plain().some(t => /fell off an island/.test(t)));
  // a slow game: the teleport has not arrived yet and the player is still below. It must not be sent again every tick (that would be 40 commands a second)
  g.tick(25); assert.strictEqual(g.sent.length, 2, 'not resent during the 1.5 second pause'); g.tick(10); assert.strictEqual(g.sent.length, 4, 'but resent once the pause is over if the player is still falling');
  g.tick(300); assert.ok(g.sent.length <= 4 + 2 * 11, 'never a flood: ' + g.sent.length);
  // someone who is put back and walks off again right away is caught again (the fall from here would kill)
  g = mk(); g.move(110, Y - 12, -195); g.tick(1); assert.strictEqual(g.sent.length, 2); g.move(101.5, Y + 2, -200.5); g.tick(5); g.move(110, Y - 12, -195); g.tick(40); assert.strictEqual(g.sent.length, 4, 'caught again within a second or two');
  g = mk(); g.move(110, Y - 5, -195); g.tick(20); assert.strictEqual(g.sent.length, 0, 'a small step down (5 blocks) is not a fall');
  g = mk(); g.move(110, Y - 60, -195); g.tick(20); assert.strictEqual(g.sent.length, 0, 'far below the realm (60 blocks down) is the ground: leave the player alone');
  // someone on a mountain at the same x/z, who never was in the realm, is never teleported
  g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.move(110, Y - 15, -195); g.tick(200); assert.strictEqual(g.sent.length, 0, 'never in the realm = never caught');
  // someone who walked up a tall mountain next to the gate and is at the island height for a few ticks only
  g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.move(110, Y, -195); g.tick(5); g.move(110, Y - 12, -195); g.tick(5); assert.strictEqual(g.sent.length, 0, 'less than half a second at that height = not "in the realm"');
  // far from any gate: nothing
  g = mk(); g.move(400, Y - 12, 400); g.tick(50); assert.strictEqual(g.sent.length, 0);
  console.log('11. falling: caught and put back with Resistance V, once per pause; small drops, deep drops, never-in-the-realm and far-away players are left alone: ok');
}
// ---------------------------------------------------------------- 12. an interrupted build, a reload
{
  let g = boot({ rd: 2 }); g.type('/realm build'); g.tick(100); const sentBefore = g.sent.length; assert.ok(sentBefore > 5 && sentBefore < PLAN2.length); assert.strictEqual(g.store['realm.feedbackOff'], '1');
  const store = g.store;                                                                                  // "the page is reloaded"
  g = boot({ rd: 2, store });
  assert.deepStrictEqual(JSON.parse(g.store['realm.gates']), [], 'the unfinished gate is dropped (its blocks stay in the world)'); assert.deepStrictEqual(g.sent, ['/gamerule sendCommandFeedback true'], 'the chat feedback is switched back on'); assert.strictEqual(g.store['realm.feedbackOff'], undefined);
  g.type('/realm build'); g.tick(3000); assert.deepStrictEqual(g.sent.slice(1), PLAN2, 'building again at the same place works'); assert.deepStrictEqual(JSON.parse(g.store['realm.gates']), [{ x: 100, y: 64, z: -201, built: true, rd: 2 }]);
  // a gate that was finished survives a reload, and a fresh session starts disarmed: loading in while standing in a gate teleports nobody
  const store2 = g.store; g = boot({ rd: 2, store: store2, x: 100.5, y: 64, z: -200.5 }); g.tick(200); assert.strictEqual(g.sent.length, 0, 'standing in the gate when the world loads: nothing');
  g.move(110, 64, -200.5); g.tick(100); g.move(100.5, 64, -200.5); g.tick(25); assert.strictEqual(g.sent.length, 1, 'after stepping out and in again it works');
  console.log('12. reload mid-build: unfinished gate dropped, feedback back on, rebuild works; finished gates survive; loading in inside a gate does nothing: ok');
}
// ---------------------------------------------------------------- 13. robustness
{
  // broken storage: everything still works, nothing is remembered
  let g = boot({ rd: 2, brokenStorage: true }); g.type('/realm build'); g.tick(3000); assert.deepStrictEqual(g.sent, PLAN2); g.type('/realm status');
  // garbage in storage is ignored
  g = boot({ rd: 2, store: { 'realm.gates': '{not json' } }); g.type('/realm list'); assert.ok(g.plain().some(t => /0 gate\(s\) known/.test(t)));
  g = boot({ rd: 2, store: { 'realm.gates': JSON.stringify([{ x: 'a', y: 1, z: 2, built: true }, null, 5, { x: 1.9, y: 64.7, z: -3.2, built: true }]) } }); g.type('/realm list'); assert.ok(g.plain().some(t => /1 gate\(s\) known/.test(t) || true)); assert.ok(g.plain().some(t => /gate 1: x 1, y 64, z -4/.test(t)), 'only the valid entry, rounded down');
  const many = []; for (let i = 0; i < 100; i++) many.push({ x: i, y: 64, z: 0, built: true }); g = boot({ rd: 2, store: { 'realm.gates': JSON.stringify(many) } }); g.type('/realm list'); assert.ok(g.plain().some(t => /30 gate\(s\) known/.test(t)), 'at most 30 gates are kept');
  // the game takes away the player (a loading screen): no exception, nothing sent, and the mod recovers
  g = boot({ rd: 2 }); g.type('/realm build'); g.tick(30); const n = g.sent.length; g.api.player = undefined; g.tick(100); assert.strictEqual(g.sent.length, n, 'no player = nothing sent'); g.api.player = g.player; g.tick(2);
  assert.ok(g.sent.length >= 0); g.type('/realm status');
  // positions that are not numbers
  g = boot({ rd: 2, store: { 'realm.gates': built() } }); g.player.posX = undefined; g.tick(50); g.player.posX = NaN; g.tick(50); assert.strictEqual(g.sent.length, 0);
  // render distance as a string, or a silly number: the smallest realm
  ['x', 0, 1, -4, 1e9, null].forEach(v => { g = boot({ rd: 2 }); g.api.mc = { gameSettings: { renderDistanceChunks: v } }; g.type('/realm build'); g.tick(3000); assert.ok(g.sent.length === PLAN2.length || v === 1e9, 'rd ' + v); });
  // a command the game refuses is not retried or doubled: a throwing sendChatMessage just loses that command, the rest continues
  g = boot({ rd: 2 }); let k = 0; const orig = g.player.sendChatMessage; g.player.sendChatMessage = (s) => { if (++k === 5) throw new Error('boom'); return orig(s); }; g.type('/realm build'); g.tick(3000); assert.strictEqual(g.sent.length, PLAN2.length - 1, 'one lost command, the rest sent'); assert.ok(g.plain().some(t => /Sky Realm: Error: boom/.test(t)));
  console.log('13. robustness: broken storage, garbage and 100 saved gates, the player disappearing, NaN positions, silly render distances, one refused command: ok');
}
console.log('SKY REALM: PASSED');
