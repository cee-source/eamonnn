const V=require('../villagetown.js');
const {runCmd,audit,expectedWorld,villagersInFrom}=require('./worldsim.js');
/** A game that behaves like 1.8: commands are refused outside the loaded chunks; after a /tp new chunks must be
 *  generated (perChunkMs each, already generated ones load fast); the player does not move until their own chunk has loaded. */
/** A Map that remembers every write with the time it happened, so a "client" can see the world 300 ms later. */
class RecMap extends Map{ constructor(clock){ super(); this.clock=clock; this.log=[]; } set(k,v){ if(this.log) this.log.push([this.clock()+0,k,v]); return super.set(k,v); } }
function makeGame({rdReal=2,rdEngine,perChunkMs=900,groundY=64,withBlockAt=false,clientDelayMs=300,noEntities=false}){
  let t=1000; const W=new RecMap(()=>t), C=new Map(), ents=new Set(), cbs=new Map(), generated=new Set();
  const P={x:0.5,y:64,z:0.5}; let prev=null, tpInfo=null, refused=0, accepted=0, tps=0, cbRun=0, cbRefused=0;
  const said=[], store={}; const chunkOf=(x,z)=>(Math.floor(x/16))+','+(Math.floor(z/16));
  const region=(p)=>{ const cx=Math.floor(p.x/16), cz=Math.floor(p.z/16), out=[]; for(let a=-rdReal;a<=rdReal;a++)for(let b=-rdReal;b<=rdReal;b++) out.push((cx+a)+','+(cz+b)); return out; };
  region({x:0.5,z:0.5}).forEach(k=>generated.add(k));                   // spawn area exists from the start
  function settleGeneration(){ // chunks generated so far when the player leaves a spot early
    if(!tpInfo||tpInfo.done) return; const n=Math.floor((t-tpInfo.t0-500)/perChunkMs); tpInfo.missing.slice(0,Math.max(0,n)).forEach(k=>generated.add(k)); }
  function update(){ // advance the chunk-loading model
    if(!tpInfo||tpInfo.done) return;
    const el=t-tpInfo.t0;
    if(!tpInfo.playerLoaded && el>=tpInfo.playerAt){ tpInfo.playerLoaded=true; tpInfo.fallStart=t; }
    if(el>=tpInfo.allAt){ tpInfo.done=true; region(P).forEach(k=>generated.add(k)); }
  }
  const isLoaded=(x,z)=>{ update(); const k=chunkOf(x,z);
    if(!tpInfo||tpInfo.done) return V.loadedTest(P,rdReal)(x,z);
    if(prev&&V.loadedTest(prev,rdReal)(x,z)) return true;                 // the old area is still loaded for a while
    return !!tpInfo.playerLoaded && k===chunkOf(P.x,P.z); };
  function execRel(text,base){ const tk=text.trim().split(/\s+/); const out=tk.map((tok,i)=>/^~/.test(tok)?String(base[(i-1)%3]+(tok.length>1?Number(tok.slice(1)):0)):tok); return runCmd(W,out.join(' '),ents,isLoaded); }
  const chatLines=[];
  const flush=()=>{ let n=0; while(n<W.log.length&&W.log[n][0]+clientDelayMs<=t){ C.set(W.log[n][1],W.log[n][2]); n++; } if(n) W.log.splice(0,n); };
  // blockAt: the client's own copy of the world (300 ms behind); null for chunks outside the player's loaded area
  const blockAt=(x,y,z)=>{ flush(); if(!isLoaded(x,z)) return null; const v=C.get(x+','+y+','+z); return v===undefined?'air':v; };
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),now:()=>t,hud(){},...(noEntities?{}:{villagersIn:(...a)=>villagersInFrom(ents)(...a)}),...(withBlockAt?{blockAt,chatTail:(n)=>chatLines.slice(-n)}:{}),chunks:rdEngine===undefined?undefined:()=>rdEngine,
    pos:()=>{ update(); let y=P.y; if(tpInfo&&!tpInfo.done||tpInfo&&tpInfo.fallStart){ y=tpInfo.hoverY; if(tpInfo.fallStart) y=Math.max(groundY,tpInfo.hoverY-0.5*((t-tpInfo.fallStart)/50)); } return {x:P.x,y,z:P.z}; },
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}},
    send:c=>{
      const tp=c.match(/^\/tp @p (-?\d+) (-?\d+) (-?\d+)/);
      if(tp){ settleGeneration(); prev={x:P.x,z:P.z}; P.x=+tp[1]+0.5; P.z=+tp[3]+0.5; tps++;
        const reg=region(P), missing=reg.filter(k=>!generated.has(k)); const own=chunkOf(P.x,P.z);
        tpInfo={t0:t,missing,hoverY:+tp[2],playerAt:500+(generated.has(own)?60:perChunkMs),allAt:500+Math.max(60*reg.length*0.3,missing.length*perChunkMs),done:false,playerLoaded:false,fallStart:0}; return; }
      if(/^\/(effect|gamerule)/.test(c)) return; update();
      const cb=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) command_block 0 replace \{Command:"(.*)"\}$/);
      if(cb){ if(runCmd(W,c.replace(/ replace \{.*$/,''),ents,isLoaded)){ W.set(cb[1]+','+cb[2]+','+cb[3],'command_block'); cbs.set(cb[1]+','+cb[2]+','+cb[3],cb[4]); accepted++; } else refused++; return; }
      const rs=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) redstone_block$/);
      if(rs){ runCmd(W,c,ents,isLoaded); accepted++; const key=(Number(rs[1])-1)+','+rs[2]+','+rs[3]; if(cbs.has(key)){ const b=key.split(',').map(Number); if(execRel(cbs.get(key),b)) cbRun++; else cbRefused++; } return; }
      (runCmd(W,c,ents,isLoaded)?accepted++:refused++); } };
  let E=V.createEngine(env);
  return {E,W,ents,P,said,env,store,swapEngine:(e2)=>{E=e2;},tick:n=>{for(let i=0;i<n;i++){t+=50;E.tick();}},stats:()=>({refused,accepted,tps,cbRun,cbRefused}),now:()=>t,setPos:(x,z)=>{P.x=x;P.z=z;prev=null;tpInfo=null;}};
}
module.exports={makeGame,audit,expectedWorld};
if(require.main===module){
  const assert=require('assert');
  const run=(sc)=>{ const g=makeGame({rdReal:2,rdEngine:undefined,perChunkMs:sc.perChunkMs,withBlockAt:!!sc.blockAt}); g.tick(3); g.E.handle(['all']);
    const L=g.E.state.plan.layout; let n=0; while((g.E.state.tour||g.E.state.hallJob)&&n<3600000){g.tick(200);n+=200;}
    const a=audit(g,L), st=g.stats(), ex=expectedWorld(L,L.units); let miss=0,total=0; for(const [k,v] of ex.w){ if(v==='air')continue; total++; if(g.W.get(k)!==v) miss++; }
    const S=g.E.state, verified=Object.keys(S.verified).length, failed=Object.keys(S.failed).length;
    console.log(sc.name.padEnd(44),'| built',a.built+'/'+L.units.length,'| built-but-incomplete',a.wrong,'| blocks missing',miss,'of',total,'| villagers',g.ents.size+'/'+ex.ents.size,'| refused',st.refused+st.cbRefused,'| verified',verified,'failed',failed,'| game time',Math.round((g.now()-1000)/60000),'min');
    return {g,L,a,miss,ex,S,verified,failed,n}; };
  const missing=(g,ex)=>{ let m=0; for(const [k,v] of ex.w){ if(v==='air')continue; if(g.W.get(k)!==v) m++; } return m; };
  // 1. old behaviour: blockAt NOT available (the engine must run unchanged)
  for(const sc of [{name:'no blockAt: fast machine (0.9 s per chunk)',perChunkMs:900,must:true},{name:'no blockAt: slow machine (2.5 s per chunk)',perChunkMs:2500,must:true},{name:'no blockAt: brutal machine (5 s per chunk)',perChunkMs:5000,must:false}]){
    const r=run(sc), {g,ex}=r;
    assert.strictEqual(r.verified,0,'nothing is "verified" without blockAt'); assert.strictEqual(r.failed,0);
    assert.strictEqual(g.ents.total,g.ents.size,sc.name+': no villager was summoned twice');
    if(sc.must){ assert.strictEqual(r.miss,0,sc.name); assert.strictEqual(g.ents.size,ex.ents.size); assert.strictEqual(r.a.wrong,0); }
    else { // the brutal machine may need more goes: /villagetown tour redo
      let tries=0, m2=r.miss, n=0; while(m2&&tries<3){ tries++; g.E.handle(['tour','redo']); n=0; while(g.E.state.tour&&n<3600000){g.tick(200);n+=200;} m2=missing(g,ex); console.log('     after /villagetown tour redo #'+tries+': blocks missing',m2); }
      assert.strictEqual(m2,0); assert.strictEqual(g.ents.size,ex.ents.size,sc.name+': villagers after redo'); assert.strictEqual(g.ents.total,g.ents.size,sc.name+': no villager doubled by the redo passes'); } }
  // 2. blockAt available (300 ms client delay, null outside the loaded area): no redo needed, even on the brutal machine
  for(const sc of [{name:'blockAt: fast machine (0.9 s per chunk)',perChunkMs:900},{name:'blockAt: slow machine (2.5 s per chunk)',perChunkMs:2500},{name:'blockAt: brutal machine (5 s per chunk)',perChunkMs:5000}]){
    sc.blockAt=true; const r=run(sc), {g,ex,S}=r;
    assert.strictEqual(r.miss,0,sc.name+': blocks missing without any tour redo');
    assert.strictEqual(g.ents.size,ex.ents.size,sc.name+': villagers'); assert.strictEqual(g.ents.total,g.ents.size,sc.name+': no villager was summoned twice');
    assert.strictEqual(r.a.wrong,0,sc.name+': a unit was marked built while incomplete');
    assert.strictEqual(r.failed,0,sc.name+': nothing may end up in the failed list');
    assert.strictEqual(S.canRead,true);
    assert.ok(r.verified>0,'units were verified'); }
  console.log('SLOW-LOADING GAMES: PASSED');
}
