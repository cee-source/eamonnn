const assert=require('assert');
const V=require('../villagetown.js');
const {runCmd,expectedWorld,audit,villagersInFrom}=require('./worldsim.js');
function makeGame2({rdReal,rdEngine}){
  const W=new Map(), ents=new Set(), cbs=new Map(); let t=1000; const P={x:0.5,y:64,z:0.5}; let prev=null,lastTp=-1e9,refused=0,accepted=0,tps=0,cbRun=0,cbRefused=0;
  const said=[],store={};
  const loaded=()=> (t-lastTp>=6000||!prev)?V.loadedTest(P,rdReal):V.loadedTest(prev,rdReal);
  const absolute=(text,base)=>text.split(/\s+/).map(tok=>/^~/.test(tok)?String(base[ (tok._i||0) ]):tok); // placeholder, replaced below
  function execRel(text,base){ // text without slash, '~' relative to base [x,y,z]
    const t=text.trim().split(/\s+/); let ci=0; const out=t.map((tok,i)=>{ if(/^~/.test(tok)){ const axis=(t[0]==='fill')?((i-1)%3):((i-1)%3); return String(base[axis]+(tok.length>1?Number(tok.slice(1)):0)); } return tok; });
    return runCmd(W,out.join(' '),ents,loaded());
  }
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),pos:()=>({x:P.x,y:P.y,z:P.z}),now:()=>t,hud(){},villagersIn:(...a)=>villagersInFrom(ents)(...a),chunks:rdEngine===undefined?undefined:()=>rdEngine,
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}},
    send:c=>{
      const tp=c.match(/^\/tp @p (-?\d+) (-?\d+) (-?\d+)/); if(tp){ prev={x:P.x,z:P.z}; P.x=+tp[1]+0.5; P.z=+tp[3]+0.5; lastTp=t; tps++; return; }
      if(/^\/(effect|gamerule)/.test(c)) return;
      const cb=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) command_block 0 replace \{Command:"(.*)"\}$/);
      if(cb){ if(runCmd(W,c.replace(/ replace \{.*$/,''),ents,loaded())){ W.set(cb[1]+','+cb[2]+','+cb[3],'command_block'); cbs.set(cb[1]+','+cb[2]+','+cb[3],cb[4]); accepted++; } else refused++; return; }
      const rs=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) redstone_block$/);
      if(rs){ runCmd(W,c,ents,loaded()); accepted++; const key=(Number(rs[1])-1)+','+rs[2]+','+rs[3]; if(cbs.has(key)){ const b=key.split(',').map(Number); if(execRel(cbs.get(key),b)) cbRun++; else cbRefused++; } return; }
      (runCmd(W,c,ents,loaded())?accepted++:refused++); } };
  const E=V.createEngine(env);
  return {E,W,ents,P,said,tick:n=>{for(let i=0;i<n;i++){t+=50;E.tick();}},stats:()=>({refused,accepted,tps,cbRun,cbRefused}),now:()=>t,setPos:(x,z)=>{P.x=x;P.z=z;}};
}
// ===== A) /villagetown all: plan + hall + tour =====
for(const rd of [2,3]){
  const g=makeGame2({rdReal:rd,rdEngine:rd}); g.tick(3); g.E.handle(['all']);
  const L=g.E.state.plan.layout; let n=0; while((g.E.state.tour||g.E.state.hallJob)&&n<600000){g.tick(200);n+=200;}
  const a=audit(g,L), st=g.stats(), total=L.units.length;
  console.log('all, rd '+rd+':'.padEnd(2),'units',a.built+'/'+total,'| incomplete-but-built',a.wrong,'| command blocks that ran',st.cbRun,'refused',st.cbRefused,'| other refused',st.refused,'| game time',Math.round((g.now()-1000)/60000),'min');
  assert.strictEqual(a.wrong,0); assert.strictEqual(a.built,total); assert.strictEqual(st.cbRefused,0); assert.strictEqual(st.refused,0);
  const ex=expectedWorld(L,L.units); let miss=0; for(const [k,v] of ex.w){ if(v==='air'||v==='standing_sign'&&false)continue; if(g.W.get(k)!==v) miss++; }
  console.log('     blocks missing',miss,'| villagers',g.ents.size,'of',ex.ents.size,'| status',g.E.state.status);
  assert.strictEqual(miss,0); assert.strictEqual(g.ents.size,ex.ents.size); assert.strictEqual(g.ents.total,g.ents.size,'no villager was summoned twice');
}
// ===== B) walking mode: /villagetown go while walking a square spiral at 4 blocks/s =====
{
  const g=makeGame2({rdReal:2,rdEngine:2}); g.tick(3); g.E.handle(['go']);
  const L=g.E.state.plan.layout; let x=0,z=0,dir=0,len=14,leg=0,step=0;
  const dirs=[[1,0],[0,1],[-1,0],[0,-1]];
  for(let sec=0;sec<900;sec++){ // 15 minutes
    for(let k=0;k<4;k++){ x+=dirs[dir][0]; z+=dirs[dir][1]; if(++step>=len){step=0;dir=(dir+1)%4; if(++leg%2===0)len+=14;} }
    g.setPos(x+0.5,z+0.5); g.tick(20);
  }
  const a=audit(g,L), st=g.stats();
  console.log('walking 15 min:'.padEnd(16),'units built',a.built+'/'+L.units.length,'| built-but-incomplete',a.wrong,'| refused',st.refused);
  assert.strictEqual(a.wrong,0); assert.strictEqual(st.refused,0); assert(a.built>10);
}
// ===== C) the engine believes a bigger render distance than the game really has =====
{
  const g=makeGame2({rdReal:2,rdEngine:4}); g.tick(3); g.E.handle(['tour']);
  const L=g.E.state.plan.layout; let n=0; while(g.E.state.tour&&n<600000){g.tick(200);n+=200;}
  const a=audit(g,L); console.log('engine believes rd 4, game has 2:'.padEnd(36),'built-but-incomplete',a.wrong,'| refused',g.stats().refused,'(this is why /villagetown chunks 2 exists)');
  g.E.handle(['reset']); 
}
console.log('ALL FLOWS PASSED');
