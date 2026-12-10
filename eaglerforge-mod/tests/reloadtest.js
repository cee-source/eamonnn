const assert=require('assert');
const V=require('../villagetown.js');
const store={}; let t=1000; const said=[];
function mkEngine(sent){
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push(c),pos:()=>({x:0.5,y:64,z:0.5}),now:()=>t,hud(){},
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}}};
  return V.createEngine(env);
}
const tick=(E,n)=>{for(let i=0;i<n;i++){t+=50;E.tick();}};
// ---- run 1: start the hall, "reload" part-way
const sent1=[]; let E=mkEngine(sent1); tick(E,3);
E.handle(['hall']);
tick(E,300);                                    // ~15 s of game time
const reached=sent1.length;
console.log('run 1 sent',reached,'of 120 hall commands, then the page was reloaded');
assert(reached>5 && reached<V.hallCommands(V.makeLayout({x:0,y:64,z:0},'town'),{rd:2}).cmds.length);
const rec=JSON.parse(store[V.STORE_PREFIX+'hall']); console.log('saved record: step',rec.i,'of',rec.total);
assert(rec.i>0 && rec.i<=reached);
// ---- run 2: brand-new engine, same saved data
const sent2=[]; E=mkEngine(sent2); t+=20000; tick(E,3);
console.log('after reload the chat said:',said.filter(s=>/unfinished/.test(s)).slice(-1)[0]);
assert(said.some(s=>/unfinished Command Block Hall was found/.test(s)));
E.handle(['hall']);
console.log('resume message:',said.filter(s=>/Continuing from step/.test(s)).slice(-1)[0]);
tick(E,4000);                                    // 200 s
const all=new Set(sent1.concat(sent2));
const cb=[...all].filter(c=>/command_block/.test(c)).length, rs=[...all].filter(c=>/redstone_block/.test(c)).length;
console.log('run 2 sent',sent2.length,'| together the two runs placed',cb,'command blocks and',rs,'redstone blocks | hall job left:',!!E.state.hallJob,'| record cleared:',store[V.STORE_PREFIX+'hall']===undefined);
const NB=V.hallCommands(V.makeLayout({x:0,y:64,z:0},'town'),{rd:2}).blocksUsed; assert.strictEqual(cb,NB); assert.strictEqual(rs,NB); assert(!E.state.hallJob); assert(store[V.STORE_PREFIX+'hall']===undefined);
// the complete hall = every command of a fresh hall build
const L=V.makeLayout({x:0,y:64,z:0},'small'); const full=V.hallCommands(L).cmds;
assert(full.every(c=>all.has(c)),'every hall command was sent by one of the two runs');
// ---- a stale record (older than 30 minutes) is ignored
store[V.STORE_PREFIX+'hall']=JSON.stringify({v:1,origin:{x:0,y:64,z:0},size:'small',i:60,total:120,at:t-31*60*1000});
const sent3=[]; E=mkEngine(sent3); tick(E,3); E.handle(['hall']); tick(E,10);
assert(!said.slice(-6).some(s=>/Continuing from step 56/.test(s)),'stale record ignored');
console.log('stale record ignored: ok');
// ---- heavy fills cost more
console.log('cost of a 5200-block fill:',V.commandCost('/fill 0 64 0 19 76 19 air'),'| of a setblock:',V.commandCost('/setblock 0 64 0 stone'));
assert(V.commandCost('/fill 0 64 0 19 76 19 air')===6 && V.commandCost('/setblock 0 64 0 stone')===1);
console.log('ALL RELOAD CHECKS PASSED');
