const V=require('../villagetown.js');
const {runCmd,audit,expectedWorld}=require('./worldsim.js');
/** A game that behaves like 1.8: commands are refused outside the loaded chunks; after a /tp new chunks must be
 *  generated (perChunkMs each, already generated ones load fast); the player does not move until their own chunk has loaded. */
function makeGame({rdReal=2,rdEngine,perChunkMs=900,groundY=64}){
  const W=new Map(), ents=new Set(), cbs=new Map(), generated=new Set(); let t=1000;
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
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),now:()=>t,hud(){},chunks:rdEngine===undefined?undefined:()=>rdEngine,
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
  const E=V.createEngine(env);
  return {E,W,ents,P,said,tick:n=>{for(let i=0;i<n;i++){t+=50;E.tick();}},stats:()=>({refused,accepted,tps,cbRun,cbRefused}),now:()=>t,setPos:(x,z)=>{P.x=x;P.z=z;prev=null;tpInfo=null;}};
}
module.exports={makeGame,audit,expectedWorld};
if(require.main===module){
  const assert=require('assert');
  for(const sc of [{name:'fast machine (0.9 s per new chunk)',perChunkMs:900,must:true},{name:'slow machine (2.5 s per new chunk)',perChunkMs:2500,must:true},{name:'brutal machine (5 s per new chunk)',perChunkMs:5000,must:false}]){
    const g=makeGame({rdReal:2,rdEngine:undefined,perChunkMs:sc.perChunkMs}); g.tick(3); g.E.handle(['all']);
    const L=g.E.state.plan.layout; let n=0; while((g.E.state.tour||g.E.state.hallJob)&&n<900000){g.tick(200);n+=200;}
    const a=audit(g,L), st=g.stats(); const ex=expectedWorld(L,L.units); let miss=0,total=0; for(const [k,v] of ex.w){ if(v==='air')continue; total++; if(g.W.get(k)!==v) miss++; }
    console.log(sc.name.padEnd(38),'| built',a.built+'/'+L.units.length,'| built-but-incomplete',a.wrong,'| blocks missing',miss,'of',total,'| villagers',g.ents.size+'/'+ex.ents.size,'| refused',st.refused+st.cbRefused,'| game time',Math.round((g.now()-1000)/60000),'min');
    if(sc.must){ assert.strictEqual(miss,0,sc.name); assert.strictEqual(g.ents.size,ex.ents.size); assert.strictEqual(a.wrong,0); }
    else { // the brutal machine may need more goes: /villagetown tour redo
      let tries=0, m2=miss; while(m2&&tries<3){ tries++; g.E.handle(['tour','redo']); n=0; while(g.E.state.tour&&n<900000){g.tick(200);n+=200;} m2=0; for(const [k,v] of ex.w){ if(v==='air')continue; if(g.W.get(k)!==v) m2++; } console.log('     after /villagetown tour redo #'+tries+': blocks missing',m2); }
      assert.strictEqual(m2,0); } }
  console.log('SLOW-LOADING GAMES: PASSED');
}
