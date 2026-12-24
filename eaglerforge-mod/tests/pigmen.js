// Pig Man Riders (pigmen.js): the command sequence, the pacing, the natural spawner and the safety cases, against a mock ModAPI.
const assert = require('assert'), path = require('path');
const FILE = path.join(__dirname, '..', 'pigmen.js');
const SEC = '§';
const pure = require(FILE);                                  // no ModAPI yet: exports the pure parts
const UUID = '12345678-1234-1234-1234-123456789abc';

function boot(o) {
  o = o || {};
  const R = { chat: [], sent: [], listeners: {}, ents: o.ents || [], banners: [], store: Object.assign({}, o.store), clock: 1000000, dt: 50 };
  R.required = [];
  const api = { flavour: 'injector', meta: { title() {}, description() {}, credits() {}, }, util: { str: s => s, unstr: s => s },
    // like the real Injector: ModAPI.player / ModAPI.world appear only after some mod calls require('player') / require('world')
    require(name) { R.required.push(name); if (name === 'player') api.player = playerObj; if (name === 'world') api.world = worldObj; },
    displayToChat: t => R.chat.push(t), addEventListener: (n, f) => { (R.listeners[n] = R.listeners[n] || []).push(f); } };
  const playerObj = { posX: 100.4, posY: 64, posZ: -200.6, sendChatMessage: s => R.sent.push(s), getUniqueID: () => ({ toString: () => UUID }) };
  if (o.noPos) { delete playerObj.posX; }
  if (o.noUuid) delete playerObj.getUniqueID;
  const worldObj = o.noEntities ? {} : { loadedEntityList: { size: () => R.ents.length, get: i => R.ents[i] } };
  R.playerObj = playerObj; R.worldObj = worldObj;
  if (o.rd) api.mc = { gameSettings: { renderDistanceChunks: o.rd } };
  Date.now = () => R.clock;
  Math.random = o.rand || (() => 0.5);                       // fixed: the gap between natural spawns is 180 + 0.5 x 180 = 270 s, so the timeline of the tests never depends on luck
  global.ModAPI = api;
  global.localStorage = { getItem: k => (k in R.store ? R.store[k] : null), setItem: (k, v) => { R.store[k] = String(v); }, removeItem: k => { delete R.store[k]; } };
  global.document = { body: { appendChild(e) { R.banners.push({ text: e.textContent, css: e.style.cssText }); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE);
  R.fire = (n, d) => (R.listeners[n] || []).forEach(f => f(d));
  R.tick = (n) => { for (let i = 0; i < (n || 1); i++) { R.clock += R.dt; R.fire('update'); } };
  R.type = (s) => { const ev = { message: s, preventDefault: false }; R.fire('sendchatmessage', ev); if (!ev.preventDefault) R.sent.push(s); return ev; };
  R.plain = () => R.chat.map(t => t.replace(/§./g, ''));
  if (!o.noJoin) R.tick(2);                                  // the world is joined on the first game tick, like in a real session
  return R;
}
const rider = (name) => ({ getCustomNameTag: () => name });

// ---------------------------------------------------------------- 1. the command sequence
{
  for (const mount of ['horse', 'spider', 'zombie']) {
    const q = pure.sequence({ px: 100, py: 64, pz: -200, tx: 120, tz: -185, mount, uuid: UUID }), id = { horse: 'Horse', spider: 'Spider', zombie: 'Zombie' }[mount];
    pure.checkCommands(q);                                    // every command at most 100 characters, no section sign
    assert.strictEqual(q[0], '/summon PigZombie 100 64 -200 {CustomName:"P1",Riding:{id:"' + id + '"}}', mount + ': the rider is summoned on its mount at your position');
    assert.strictEqual(q[1], '/entitydata @e[type=' + id + ',x=100,y=64,z=-200,c=1] {CustomName:"H1"}', mount + ': the mount gets the temporary name H1');
    assert.strictEqual(q[2], '/spreadplayers 120 -185 0 3 false @e[name=H1]', mount + ': then it is moved away (the rider rides along)');
    const text = q.join('\n'), idx = (re) => q.findIndex(c => re.test(c));
    assert.ok(idx(/Anger:32767s/) > 2, 'the rider only gets angry AFTER it was moved away from you');
    assert.ok(/slot\.weapon 267\b/.test(text), 'iron sword');
    pure.ARMOUR.forEach(a => assert.ok(new RegExp('slot\\.armor\\.' + a[0] + ' ' + a[1] + ' 1 0 \\{display:\\{color:0\\}\\}').test(text), 'black leather ' + a[0]));
    assert.ok(/HurtBy:"12345678-1234-1234-1234-123456789abc"/.test(text), 'you are the target'); assert.ok(!/followRange/.test(text), 'the normal search range: a range of 64 made the pathfinding too heavy'); assert.ok(!/PersistenceRequired/.test(text), 'leftover riders may despawn');
    assert.ok(/DropChances:\[0\.25F,0\.25F,0\.25F,0\.25F,0\.25F\]/.test(text), 'the sword and armour can be looted');
    assert.ok(/Anger/.test(text) && !/slot\.weapon 283/.test(text));
    // the names P1/H1 are temporary: the batch ends by renaming both, so the next rider can use them again
    assert.strictEqual(q[q.length - 2], '/entitydata @e[name=P1] {CustomName:"Pig Man Rider",DropChances:[0.25F,0.25F,0.25F,0.25F,0.25F]}');
    assert.ok(/^\/entitydata @e\[name=H1\] \{CustomName:"[A-Za-z ]+"\}$/.test(q[q.length - 1]), 'mount renamed last');
    assert.ok(idx(/CustomName:"Pig Man Rider"/) > idx(/slot\.armor\.feet/), 'renamed after the equipment (the equipment commands select it by P1)');
  }
  const horse = pure.sequence({ px: 1, py: 2, pz: 3, tx: 4, tz: 5, mount: 'horse', uuid: null }).join('\n');
  assert.ok(/Tame:1b,Variant:4,SaddleItem:\{id:329,Count:1\}/.test(horse), 'Nightmare: tame, black, saddled (a saddled horse is steered by its rider)');
  assert.ok(/movementSpeed",Base:0\.5d/.test(horse) && /maxHealth",Base:60d\}\],Health:60f/.test(horse), 'fast and strong'); assert.ok(/CustomName:"Nightmare"/.test(horse));
  assert.ok(!/HurtBy/.test(horse), 'no uuid, no HurtBy');
  assert.ok(/slot\.armor\.head 298\b(?! 1)/.test(pure.sequence({ px: 1, py: 2, pz: 3, tx: 4, tz: 5, mount: 'zombie' }).join('\n')), 'a zombie mount gets a helmet (it would burn by day)');
  // the extremes of the world
  pure.checkCommands(pure.batch([pure.sequence({ px: -29999999, py: 255, pz: -29999999, tx: -29999999, tz: -29999999, mount: 'zombie', uuid: UUID })]));
  const b = pure.batch([pure.sequence({ px: 1, py: 2, pz: 3, tx: 4, tz: 5, mount: 'horse' })]);
  assert.strictEqual(b[0], '/gamerule sendCommandFeedback false'); assert.strictEqual(b[b.length - 1], '/gamerule sendCommandFeedback true');
  console.log('1. sequence: 3 mounts, every command <= 100 characters (also at the world edge), order, iron sword, 4 black leather pieces, angry only after moving away, names reusable: ok');
}
// ---------------------------------------------------------------- 2. the ring around you follows your render distance
{
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const expected = { 2: [6, 12], 3: [20, 28], 4: [22, 30], 8: [22, 30] };
  Object.keys(expected).forEach(rd => {
    const r = pure.ringRange(Number(rd)); assert.deepStrictEqual([r.min, r.max], expected[rd], 'render distance ' + rd + ': ' + JSON.stringify(r));
    const safe = rd * 16 - 14; assert.ok(r.max + r.spread <= safe - 3 || r.max === 9, 'the farthest spot (+ the spread) is inside the loaded land: ' + (r.max + r.spread) + ' <= ' + (safe - 3));
    let min = 1e9, max = 0; for (let i = 0; i < 2000; i++) { const p = pure.ringPoint(100, -200, rnd, r), d = Math.hypot(p.x - 100, p.z + 200); min = Math.min(min, d); max = Math.max(max, d); }
    assert.ok(min >= r.min - 1 && max <= r.max + 1, 'rd ' + rd + ': riders appear ' + min.toFixed(1) + '-' + max.toFixed(1) + ' blocks away');
  });
  assert.deepStrictEqual(pure.ringRange(undefined), pure.ringRange(2), 'unknown render distance = the smallest, 2 chunks'); assert.deepStrictEqual(pure.ringRange(1), pure.ringRange(2));
  // in the game: the riders are placed inside the loaded land, using the render distance the game reports
  for (const [rd, lo, hi] of [[2, 6, 12], [4, 22, 30], [undefined, 6, 12]]) {
    const g = boot({ rd }); g.type('/pigman'); g.tick(300);
    const sp = g.sent.find(c => /^\/spreadplayers/.test(c)).split(' '), d = Math.hypot(Number(sp[1]) - 100, Number(sp[2]) + 201);
    assert.ok(d >= lo - 1 && d <= hi + 1, 'render distance ' + rd + ': the rider is placed ' + d.toFixed(1) + ' blocks away, expected ' + lo + '-' + hi); assert.strictEqual(sp[4], '3');
  }
  console.log('2. ring: follows the render distance (2 chunks: 6-12 blocks, 4+ chunks: 22-30), always inside the loaded land (no terrain generation freeze), unreadable = 2 chunks: ok');
}
// ---------------------------------------------------------------- 3. /pigman: pacing, feedback, queue
{
  const g = boot({}); assert.ok(g.banners.some(b => /Pig Man Riders v3 loaded\. Natural spawns ON/.test(b.text) && /2e7d32/.test(b.css)), 'green box');
  const ev = g.type('/pigman'); assert.strictEqual(ev.preventDefault, true, 'the command is not sent to the game as text');
  assert.ok(g.plain().some(t => /Pig Man Rider coming: 1 on a Nightmare/.test(t)));
  g.tick(400);
  const s = g.sent; assert.strictEqual(s[0], '/gamerule sendCommandFeedback false', 'quiet first'); assert.strictEqual(s[s.length - 1], '/gamerule sendCommandFeedback true', 'feedback back at the end');
  assert.strictEqual(s.length, 2 + 15, 'one horse rider = 15 commands + 2 gamerule commands: ' + s.length);
  assert.ok(g.sent.every(c => c.length <= 100 && c.indexOf(SEC) < 0));
  // pacing: never more than 3-4 commands in any second (20 ticks), and no catch-up burst after a lag spike
  const g2 = boot({}); g2.type('/pigman 2'); const perTick = []; for (let i = 0; i < 600; i++) { const before = g2.sent.length; g2.tick(1); perTick.push(g2.sent.length - before); }
  for (let i = 0; i + 20 <= perTick.length; i++) assert.ok(perTick.slice(i, i + 20).reduce((a, b) => a + b, 0) <= 4, 'at most 4 commands per second');
  assert.ok(Math.max.apply(null, perTick) <= 1, 'one command per tick at most'); assert.strictEqual(g2.sent.length, 2 + 30, 'two riders');
  // the second rider starts only after the first one was renamed (the temporary names P1/H1 are reused)
  const sums = g2.sent.map((c, i) => [c, i]).filter(x => /^\/summon/.test(x[0])).map(x => x[1]), rename = g2.sent.findIndex(c => /CustomName:"Pig Man Rider"/.test(c));
  assert.strictEqual(sums.length, 2); assert.ok(rename < sums[1], 'rider 1 is finished before rider 2 is summoned');
  // 3 spiders, usage, limits
  const g3 = boot({}); g3.type('/pigman 3 spider'); g3.tick(1500); assert.strictEqual(g3.sent.filter(c => /^\/summon PigZombie .*Riding:\{id:"Spider"\}/.test(c)).length, 3, 'three spider riders');
  const g4 = boot({}); g4.type('/pigman 99'); g4.tick(800);   // (a natural spawn would only come after 90 s = 1800 ticks)
  assert.strictEqual(g4.sent.filter(c => /^\/summon/.test(c)).length, 3, 'at most 3 at once');
  const g5 = boot({}); g5.type('/pigman banana'); g5.tick(100); assert.strictEqual(g5.sent.length, 0); assert.ok(g5.plain().some(t => /Usage: \/pigman/.test(t)));
  console.log('3. /pigman: quiet batch, 15 commands per rider, <= 3 per second, no burst, riders one after the other, 3 spiders, max 3, usage message: ok');
}
// ---------------------------------------------------------------- 4. natural spawns
{
  const g = boot({}); g.tick(20 * 85); assert.strictEqual(g.sent.length, 0, 'nothing in the first 85 seconds');
  g.tick(20 * 12); assert.ok(g.sent.length > 0 && g.sent[0] === '/gamerule sendCommandFeedback false', 'the first natural spawn after about 90 seconds'); assert.ok(g.plain().some(t => /A Pig Man Rider is hunting you!/.test(t)));
  g.tick(20 * 20); const first = g.sent.filter(c => /^\/summon/.test(c)).length; assert.strictEqual(first, 1);
  g.tick(20 * 170); assert.strictEqual(g.sent.filter(c => /^\/summon/.test(c)).length, 1, 'the next one is not due within 3 minutes');
  g.tick(20 * 200); assert.strictEqual(g.sent.filter(c => /^\/summon/.test(c)).length, 2, 'the next one comes 3-6 minutes after the first');
  // the cap: two riders alive = no new spawn, it checks again a minute later
  const gc = boot({ ents: [rider('Pig Man Rider'), rider('Cow')] }); gc.tick(20 * 400); assert.strictEqual(gc.sent.filter(c => /^\/summon/.test(c)).length, 0, 'one rider alive: none added');
  gc.ents.length = 0; gc.tick(20 * 70); assert.strictEqual(gc.sent.filter(c => /^\/summon/.test(c)).length, 1, 'one minute after they died a new one comes');
  // leftover Nightmares count too (a horse stays when its rider dies): two of them and no rider = still no new spawn
  const gh = boot({ ents: [rider('Nightmare'), rider('Nightmare')] }); gh.tick(20 * 400); assert.strictEqual(gh.sent.filter(c => /^\/summon/.test(c)).length, 0, 'two Nightmares alive: none added');
  const gh1 = boot({ ents: [rider('Nightmare')] }); gh1.tick(20 * 100); assert.strictEqual(gh1.sent.filter(c => /^\/summon/.test(c)).length, 1, 'one Nightmare alive is fine');
  // off / on
  const go = boot({}); go.type('/pigman spawn off'); assert.ok(go.plain().some(t => /spawns are OFF/.test(t))); assert.strictEqual(go.store['pigmen.spawn'], 'off'); go.tick(20 * 60 * 20); assert.strictEqual(go.sent.length, 0, 'off: nothing in 20 minutes');
  go.type('/pigman spawn on'); go.tick(20 * 100); assert.ok(go.sent.some(c => /^\/summon/.test(c)), 'on again: a spawn after about 90 seconds');
  const gp = boot({ store: { 'pigmen.spawn': 'off' } }); gp.tick(20 * 600); assert.strictEqual(gp.sent.length, 0, 'the off switch is remembered after a reload'); assert.ok(gp.banners.some(b => /Natural spawns OFF/.test(b.text)));
  // an unreadable entity list does not stop spawning, and the status says so
  const gn = boot({ noEntities: true }); gn.tick(20 * 100); assert.ok(gn.sent.some(c => /^\/summon/.test(c))); gn.type('/pigman status'); assert.ok(gn.plain().some(t => /cannot read the entity list/.test(t)));
  // leaving the world forgets the queue (no commands into the title screen)
  const gl = boot({}); gl.type('/pigman 2'); gl.tick(30); const n0 = gl.sent.length; gl.listeners.update.forEach(f => { const w = global.ModAPI.world; global.ModAPI.world = null; f(); global.ModAPI.world = w; }); gl.tick(300);
  assert.ok(gl.sent.length <= n0 + 22, 'after leaving and re-entering the old queue is gone: ' + (gl.sent.length - n0) + ' more');
  console.log('4. natural spawns: first after ~90 s, then every 3-6 min, cap of 1 rider + 2 Nightmares alive, /pigman spawn off/on (remembered), unreadable entity list, queue dropped when you leave: ok');
}
// ---------------------------------------------------------------- 5. mounts
{
  const g = boot({}); g.type('/pigman mount zombie'); assert.ok(g.plain().some(t => /Mount for natural spawns: zombie/.test(t))); g.type('/pigman'); g.tick(500);
  assert.ok(g.sent.some(c => /Riding:\{id:"Zombie"\}/.test(c)) && g.sent.some(c => /slot\.armor\.head 298$/.test(c)), 'the chosen mount is used and gets a helmet');
  g.type('/pigman mount nightmare'); assert.ok(g.plain().some(t => /Mount for natural spawns: horse/.test(t)));
  g.type('/pigman mount dragon'); assert.ok(g.plain().some(t => /Mount for natural spawns: horse/.test(t)), 'an unknown mount changes nothing');
  console.log('5. mounts: horse (Nightmare), spider, zombie with a helmet, unknown ignored: ok');
}
// ---------------------------------------------------------------- 6. safety
{
  const g = boot({ noPos: true }); g.type('/pigman'); assert.strictEqual(g.sent.length, 0); assert.ok(g.plain().some(t => /cannot read your position/.test(t)));
  const g2 = boot({ noUuid: true }); g2.type('/pigman'); g2.tick(500); assert.ok(g2.sent.some(c => /^\/summon/.test(c)) && !g2.sent.some(c => /HurtBy/.test(c)), 'without a readable uuid it still works (no HurtBy)');
  // an interrupted batch (page reload) leaves the feedback switched off: the next world join switches it on again
  const g3 = boot({}); g3.type('/pigman'); g3.tick(60); assert.strictEqual(g3.store['pigmen.feedbackOff'], '1', 'the flag is set while a batch is running');
  const store = Object.assign({}, g3.store);                 // what the browser kept while the batch was running
  g3.tick(400); assert.strictEqual(g3.store['pigmen.feedbackOff'], undefined, 'the flag is cleared when a batch finishes');   // (before the next boot: each boot makes its own game the global one)
  const g4 = boot({ store }); g4.tick(5);
  assert.strictEqual(g4.sent[0], '/gamerule sendCommandFeedback true', 'restored on the next join'); assert.strictEqual(g4.store['pigmen.feedbackOff'], undefined);
  g4.type('/pigman feedback on'); assert.strictEqual(g4.sent[g4.sent.length - 1], '/gamerule sendCommandFeedback true');
  // REGRESSION ("it says join a world first"): the mod alone must ask the game for the player AND the world, or ModAPI.world never exists
  const g5 = boot({}); assert.ok(g5.required.indexOf('player') >= 0 && g5.required.indexOf('world') >= 0, 'requires player and world: ' + g5.required.join(','));
  g5.type('/pigman'); assert.ok(!g5.plain().some(t => /Join a world first/.test(t)), 'no "join a world first" while you are in a world'); assert.ok(g5.plain().some(t => /Pig Man Rider coming/.test(t)));
  // negative control: a game where nobody required the world really is "not in a world" for the mod
  const g6 = boot({ noJoin: true }); delete global.ModAPI.world; g6.type('/pigman'); assert.ok(g6.plain().some(t => /Join a world first/.test(t)), 'the message still appears when there really is no world');
  // no ModAPI at all: it only says so
  delete global.ModAPI; const banners = []; global.document = { body: { appendChild(e) { banners.push(e.textContent); } }, createElement: () => ({ style: {}, textContent: '' }) };
  delete require.cache[FILE]; require(FILE); assert.ok(banners.some(t => /cannot run here/.test(t)));
  console.log('6. safety: unreadable position, no uuid, interrupted batch restores the chat feedback, no ModAPI: ok');
}
// ---------------------------------------------------------------- 7. a slow game gets no new riders
{
  const g = boot({}); g.dt = 200;                                // a game that runs at 5 ticks per second
  g.tick(40); g.type('/pigman status'); assert.ok(g.plain().some(t => /Game speed: SLOW/.test(t)), 'status: ' + g.plain().slice(-3).join(' | '));
  g.type('/pigman 3'); assert.ok(g.plain().some(t => /running slowly, so only one rider/.test(t))); g.tick(1000);
  assert.strictEqual(g.sent.filter(c => /^\/summon/.test(c)).length, 1, 'only one rider while the game is slow');
  const g2 = boot({}); g2.dt = 200; g2.tick(20 * 400 / 4 * 1);   // about 400 s of game time at 200 ms per tick: the natural spawn is due but postponed again and again
  assert.strictEqual(g2.sent.filter(c => /^\/summon/.test(c)).length, 0, 'no natural spawn while the game is slow');
  g2.dt = 50; g2.tick(20 * 140); assert.ok(g2.sent.some(c => /^\/summon/.test(c)), 'the game recovered: the natural spawn comes');
  console.log('7. slow game: status says so, one rider at most, no natural spawns until it recovers: ok');
}
// ---------------------------------------------------------------- 8. /pigman clear
{
  const g = boot({ ents: [rider('Pig Man Rider'), rider('Pig Man Rider'), rider('Nightmare'), rider('Cow')] }); g.type('/pigman clear'); g.tick(300);
  const kills = g.sent.filter(c => /^\/kill/.test(c));
  assert.strictEqual(kills.filter(c => c === '/kill @e[type=PigZombie,c=1]').length, 3, 'riders: 2 counted + 1 spare'); assert.strictEqual(kills.filter(c => c === '/kill @e[name=Nightmare,c=1]').length, 2, 'Nightmares: 1 counted + 1 spare');
  assert.ok(kills.every(c => /,c=1\]$/.test(c)), 'every /kill matches exactly one entity (c=1): this game version needs that');
  const g2 = boot({ noEntities: true }); g2.type('/pigman clear'); g2.tick(300); assert.strictEqual(g2.sent.filter(c => /^\/kill/.test(c)).length, 6, 'unreadable entity list: 3 + 3 kills');
  assert.deepStrictEqual(pure.clearCommands(1, 1), ['/kill @e[type=PigZombie,c=1]', '/kill @e[name=Nightmare,c=1]']);
  console.log('8. /pigman clear: one /kill per rider and per Nightmare, each with c=1, a spare of each, 3+3 when the entity list cannot be read: ok');
}
console.log('PIG MAN RIDERS: PASSED');
