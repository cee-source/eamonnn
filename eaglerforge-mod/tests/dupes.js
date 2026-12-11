// Villagers must never stack (the field crash report showed five "Mayor"s on one spot), whatever the engine goes through:
// a second pass, /villagetown tour redo, a page reload in the middle, a game whose entities cannot be read, killed villagers.
const assert=require('assert');
const V=require('../villagetown.js');
const {makeGame}=require('./gamesim.js');
const {expectedWorld}=require('./worldsim.js');
function runAll(g){ g.tick(3); g.E.handle(['all']); let n=0; while((g.E.state.tour||g.E.state.hallJob)&&n<3600000){ g.tick(200); n+=200; } return n; }
function redo(g){ g.E.handle(['tour','redo']); let n=0; while(g.E.state.tour&&n<3600000){ g.tick(200); n+=200; } }
const expected=(g)=>expectedWorld(g.E.state.plan.layout,g.E.state.plan.layout.units).ents.size;

// 1. the game shows entities: three redo passes change nothing, and nothing doubles
{
  const g=makeGame({rdReal:2,perChunkMs:900}); runAll(g); const want=expected(g);
  assert.strictEqual(g.ents.size,want,'first run places every villager'); assert.strictEqual(g.ents.total,g.ents.size);
  for(let i=0;i<3;i++){ redo(g); assert.strictEqual(g.ents.total,g.ents.size,'redo #'+(i+1)+' doubled villagers'); }
  assert.strictEqual(g.ents.size,want);
  console.log('1. entities readable: '+want+' villagers, 3 redo passes later still '+g.ents.size+' (summoned '+g.ents.total+' times in all): ok');
}
// 2. the game cannot show entities: never repeat a summon (a few refused ones stay missing, but nothing ever stacks)
{
  const g=makeGame({rdReal:2,perChunkMs:2500,noEntities:true}); runAll(g); const want=expected(g);
  const first=g.ents.size; assert.strictEqual(g.ents.total,g.ents.size);
  for(let i=0;i<3;i++){ redo(g); assert.strictEqual(g.ents.total,g.ents.size,'redo #'+(i+1)+' doubled villagers without an entity view'); }
  assert.strictEqual(g.ents.size,first,'nothing is summoned again when the game cannot be looked at');
  console.log('2. entities NOT readable: '+first+'/'+want+' villagers, 3 redo passes added '+(g.ents.size-first)+' and doubled none: ok');
}
// 3. villagers were killed (/kill @e[type=Villager]): a redo brings back exactly the missing ones
{
  const g=makeGame({rdReal:2,perChunkMs:900}); runAll(g); const want=expected(g);
  const keep=[...g.ents].filter((_,i)=>i%2===0); g.ents.clear(); keep.forEach(k=>g.ents.add(k)); g.ents.total=g.ents.size;   // half of them are gone
  const gone=want-g.ents.size; assert.ok(gone>100);
  redo(g);
  assert.strictEqual(g.ents.size,want,'the killed villagers came back'); assert.strictEqual(g.ents.total,want,'and nobody doubled');
  console.log('3. '+gone+' villagers killed, one redo summoned exactly '+gone+' again (total '+g.ents.total+'): ok');
}
// 4. a page reload in the middle: the new engine knows what was already summoned
{
  const g=makeGame({rdReal:2,perChunkMs:900,noEntities:true}); g.tick(3); g.E.handle(['all']); let n=0;
  while(g.E.state.tour&&n<400000&&g.ents.size<60){ g.tick(200); n+=200; }   // part-way, some villagers exist
  const before=g.ents.size; assert.ok(before>=10&&before<200,'mid-way: '+before);
  const saved=JSON.parse(g.store[V.STORE_PREFIX+'o.'+g.E.state.plan.origin.x+'_'+g.E.state.plan.origin.y+'_'+g.E.state.plan.origin.z]);
  assert.ok(saved.summoned&&Object.keys(saved.summoned).length>0,'the save holds the summon counters');
  const E2=V.createEngine(g.env); g.swapEngine(E2); g.E=E2; g.tick(3);                       // "reload": a new engine with the same storage and world
  assert.ok(E2.state.plan&&E2.state.plan.summoned&&Object.keys(E2.state.plan.summoned).length>0,'counters survive the reload');
  E2.handle(['tour','redo']); n=0; while(E2.state.tour&&n<3600000){ g.tick(200); n+=200; }
  assert.strictEqual(g.ents.total,g.ents.size,'the reload doubled villagers');
  console.log('4. reload after '+before+' villagers: counters restored, after finishing '+g.ents.size+' villagers, none doubled: ok');
}
// 5. old saves (no counters) and damaged saves load without errors
{
  const s=V.sanitizeSave({origin:{x:0,y:64,z:0},size:'town',built:['p1','w2'],summoned:{p1:3,w2:'x',zz:4,p9:9999,p5:-2},speed:4});
  assert.deepStrictEqual(s.summoned,{p1:3},'only valid counters survive: '+JSON.stringify(s.summoned));
  assert.deepStrictEqual(V.sanitizeSave({origin:{x:0,y:64,z:0},size:'town',built:[]}).summoned,{},'old save: no counters');
  console.log('5. saves: ok');
}
console.log('VILLAGERS NEVER STACK: PASSED');
