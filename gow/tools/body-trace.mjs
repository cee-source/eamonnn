// Prints a numeric trace of MC.Body for a scripted input sequence on a small fake world.
// Usage: node gow/tools/body-trace.mjs [--dt 0.05] [--script "jump:1,fwd:20,sprint:20,sneak:10"] [--water]
// script = comma list of "<action>:<steps>" ; actions: idle, fwd, back, left, right, jump, fwdjump, sprint, sneak, fly (toggle flight, 1 step), up, down.
import { loadMC } from '../test/load.mjs';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const MC = loadMC(['00-mc-core.js', '01-mc-blocks.js', '40-mc-body.js']);
const B = MC.B, dt = Number(arg('dt', 0.05));
const water = !!arg('water', false);
// floor top at by=0; 1-block step at x>=4 ; optional pool at x<0 (water by 1..3)
const world = { getBlock(x, y, z) {
  if (y <= 0) return B.STONE;
  if (x >= 4 && y === 1) return B.STONE;
  if (water && x < 0 && y <= 3) return B.WATER;
  return 0; } };
const script = String(arg('script', 'idle:4,jump:1,idle:16,fwd:20,fwdjump:1,fwd:10,sprint:10,sneak:10,idle:6')).split(',').map((s) => s.split(':'));
const inputs = { idle: {}, fwd: { fwd: 1, yaw: -Math.PI / 2 }, back: { fwd: -1, yaw: -Math.PI / 2 }, left: { strafe: -1, yaw: -Math.PI / 2 }, right: { strafe: 1, yaw: -Math.PI / 2 },
  jump: { jump: true }, fwdjump: { fwd: 1, jump: true, yaw: -Math.PI / 2 }, sprint: { fwd: 1, sprint: true, yaw: -Math.PI / 2 }, sneak: { fwd: 1, sneak: true, yaw: -Math.PI / 2 },
  up: { flyUp: true }, down: { flyDown: true } };
const b = new MC.Body({ x: water ? -3.5 : 0.5, y: 0.4 + (water ? 6 : 0), z: 0.5 });
b.onLand = (d) => console.log('   onLand fall=' + d.toFixed(3));
b.onSplash = (s) => console.log('   onSplash speed=' + s.toFixed(3));
console.log('step  action    x       y       z      vx      vy      vz   gnd wat head fly snk fall  eye');
let n = 0;
for (const [act, cnt] of script) {
  for (let i = 0; i < Number(cnt); i++) {
    if (act === 'fly') b.setFlying(!b.flying); else b.step(world, inputs[act] || {}, dt);
    n++;
    const f = (v) => v.toFixed(3).padStart(7);
    console.log(String(n).padStart(4), act.padEnd(8), f(b.pos.x), f(b.pos.y), f(b.pos.z), f(b.vel.x), f(b.vel.y), f(b.vel.z), b.onGround ? ' Y ' : ' . ', b.inWater ? 'Y' : '.', b.headInWater ? ' Y ' : ' . ', b.flying ? 'Y' : '.', b.sneaking ? 'Y' : '.', b.fallDistance.toFixed(2).padStart(5), b.eyeHeight.toFixed(2));
  }
}
