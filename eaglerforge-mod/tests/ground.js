// The village is levelled to the REAL ground, not to the player's feet: starting it while flying used to build the whole village in the sky
// (crash report: villagers at y=92, pigs at y=64 underneath them).
const assert=require('assert');
const V=require('../villagetown.js');
function mk({feet,blocks,reader=true}){
  let t=1000; const said=[], sent=[], store={};
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push(c),pos:()=>({x:10.5,y:feet,z:20.5}),now:()=>t,hud(){},
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}},
    ...(reader?{blockAt:(x,y,z)=>blocks(x,y,z)}:{})};
  const E=V.createEngine(env); for(let i=0;i<3;i++){t+=50;E.tick();}
  return {E,said,sent};
}
const flat=(ground)=>(x,y,z)=> y<ground?'dirt': y===ground?'grass':'air';
const groundOf=(g)=>g.E.state.pending&&g.E.state.pending.origin.y-1;

// 1. flying 28 blocks above flat ground at y=64: the village sits on the ground
{ const g=mk({feet:93,blocks:flat(64)}); g.E.handle(['start']);
  assert.strictEqual(groundOf(g),64,'levelled to the ground, not to y=92'); assert.ok(g.said.some(s=>/28 blocks above the ground/.test(s)),'the player is told: '+g.said.join(' | '));
  const L=V.makeLayout(g.E.state.pending.origin,'town'); assert.strictEqual(L.gy,64);
  console.log('1. flying at y=93 over ground y=64 -> village ground y='+groundOf(g)+': ok'); }
// 2. standing on the ground: nothing changes, no scary message
{ const g=mk({feet:65,blocks:flat(64)}); g.E.handle(['start']); assert.strictEqual(groundOf(g),64); assert.ok(!g.said.some(s=>/blocks above the ground/.test(s)));
  console.log('2. standing on the ground: ground y='+groundOf(g)+', no warning: ok'); }
// 3. flying above a tree: leaves and logs are not the ground
{ const b=(x,y,z)=>{ if(x===10&&z===20){ if(y>=70&&y<=72) return 'leaves'; if(y>=65&&y<=69) return 'log'; } return flat(64)(x,y,z); };
  const g=mk({feet:80,blocks:b}); g.E.handle(['start']); assert.strictEqual(groundOf(g),64,'trees are skipped');
  console.log('3. above a tree: ground y='+groundOf(g)+': ok'); }
// 4. tall grass, flowers and snow on the ground are skipped too
{ for(const plant of ['block#31','block#38','block#175','block#78']){
    const b=(x,y,z)=> y===65?plant:flat(64)(x,y,z); const g=mk({feet:66,blocks:b}); g.E.handle(['start']); assert.strictEqual(groundOf(g),64,plant); }
  console.log('4. tall grass / flower / double plant / snow layer on top: skipped: ok'); }
// 5. the game cannot be read: the old rule (the player's feet) still applies, silently
{ const g=mk({feet:93,blocks:()=>null}); g.E.handle(['start']); assert.strictEqual(groundOf(g),92); assert.ok(!g.said.some(s=>/above the ground/.test(s)));
  const g2=mk({feet:93,blocks:null,reader:false}); g2.E.handle(['start']); assert.strictEqual(groundOf(g2),92);
  console.log('5. blocks unreadable / no reader: falls back to the feet (y-1=92) as before: ok'); }
// 6. water or lava under the player: refuse, do not start
{ for(const liquid of ['water','flowing_water','block#10','block#11']){
    const g=mk({feet:80,blocks:(x,y,z)=> y<=63?liquid:'air'}); g.E.handle(['start']);
    assert.strictEqual(g.E.state.pending,null,'no village over '+liquid); assert.ok(g.said.some(s=>/water|lava/.test(s)),'told why: '+g.said.join('|')); }
  console.log('6. water / lava below: refused with a message: ok'); }
// 7. the hall, typed first, is levelled to the ground as well, and the village later joins it
{ const g=mk({feet:93,blocks:flat(64)}); g.E.handle(['hall']);
  assert.ok(g.E.state.hallAt,'hall planned'); assert.strictEqual(g.E.state.hallAt.y-1,64,'hall ground y');
  console.log('7. /villagetown hall while flying: hall ground y='+(g.E.state.hallAt.y-1)+': ok'); }
// 8. /villagetown all while flying builds the tour around the real ground
{ const g=mk({feet:93,blocks:flat(64)}); g.E.handle(['all']); const P=g.E.state.plan; assert.ok(P,'planned'); assert.strictEqual(P.layout.gy,64);
  console.log('8. /villagetown all while flying: plan ground y='+P.layout.gy+': ok'); }
console.log('GROUND DETECTION: PASSED');
