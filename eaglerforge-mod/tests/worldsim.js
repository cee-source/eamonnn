const assert=require('assert');
const V=require('../villagetown.js');
function fillApply(w,[x1,y1,z1,x2,y2,z2],b,mode){
  const lo=[Math.min(x1,x2),Math.min(y1,y2),Math.min(z1,z2)],hi=[Math.max(x1,x2),Math.max(y1,y2),Math.max(z1,z2)];
  for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
    const e=x===lo[0]||x===hi[0]||y===lo[1]||y===hi[1]||z===lo[2]||z===hi[2], k=x+','+y+','+z;
    if(mode==='keep'){ if(!w.has(k)||w.get(k)==='air')w.set(k,b); } else if(mode==='hollow') w.set(k,e?b:'air'); else w.set(k,b);
  }
}
/** apply one command to world w; isLoaded(x,z) decides whether the game accepts it (like 1.8 does) */
function runCmd(w,text,ents,isLoaded){
  const t=text.replace(/^\//,'').trim().split(/\s+/);
  if(t[0]==='fill'){ if(isLoaded&&!V.cmdLoaded('/'+t.join(' '),isLoaded)) return false; fillApply(w,t.slice(1,7).map(Number),t[7],t[9]||'replace'); return true; }
  if(t[0]==='setblock'){ const x=Number(t[1]),z=Number(t[3]); if(isLoaded&&!isLoaded(Math.floor(x),Math.floor(z))) return false; w.set(t[1]+','+t[2]+','+t[3],t[4]); return true; }
  if(t[0]==='summon'){ const x=Number(t[2]),z=Number(t[4]); if(isLoaded&&!isLoaded(Math.floor(x),Math.floor(z))) return false; if(ents){ ents.add(t[2]+','+t[3]+','+t[4]); ents.total=(ents.total||0)+1; } return true; }
  return true;
}
/** what the client sees of the entities (positions of villagers) in a box: lets the engine avoid summoning a villager twice */
function villagersInFrom(ents){ return (x0,z0,x1,z1)=>[...ents].map(s=>s.split(',').map(Number)).filter(a=>a[0]>=x0&&a[0]<=x1&&a[2]>=z0&&a[2]<=z1).map(a=>({x:a[0],y:a[1],z:a[2]})); }
function expectedWorld(L,sizeUnits){ const w=new Map(), ents=new Set(); sizeUnits.forEach(u=>V.renderAll(V.unitCommands(L,u,{hallBuilt:false}),null).out.forEach(c=>runCmd(w,c,ents,null))); return {w,ents}; }
function makeGame({rdReal,rdEngine,loadMs=6000}){
  const W=new Map(), ents=new Set(); let t=1000; const P={x:0.5,y:64,z:0.5}; let prev=null, lastTp=-1e9, refused=0, accepted=0, tps=0;
  const said=[]; const store={};
  const loaded=()=> (t-lastTp>=loadMs||!prev) ? V.loadedTest(P,rdReal) : V.loadedTest(prev,rdReal);
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),pos:()=>({x:P.x,y:P.y,z:P.z}),now:()=>t,hud(){},villagersIn:(...a)=>villagersInFrom(ents)(...a),chunks:rdEngine===undefined?undefined:()=>rdEngine,
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}},
    send:c=>{ const tp=c.match(/^\/tp @p (-?\d+) (-?\d+) (-?\d+)/); if(tp){ prev={x:P.x,z:P.z}; P.x=+tp[1]+0.5; P.z=+tp[3]+0.5; lastTp=t; tps++; return; }
      if(/^\/(effect|gamerule)/.test(c)) return; (runCmd(W,c,ents,loaded())?accepted++:refused++); } };
  const E=V.createEngine(env);
  return {E,W,ents,P,said,env,tick:(n)=>{for(let i=0;i<n;i++){t+=50;E.tick();}},stats:()=>({refused,accepted,tps}),now:()=>t,setPos:(x,z)=>{P.x=x;P.z=z;}};
}
/** every unit that the engine marked built must really be complete in the world */
function audit(g,L){
  let wrong=0, built=0, partial=[];
  for(const id of Object.keys(g.E.state.plan.built)){ const u=L.byId[id]; built++;
    const exp=new Map(); V.renderAll(V.unitCommands(L,u,{hallBuilt:false}),null).out.forEach(c=>runCmd(exp,c,null,null));
    let miss=0; for(const [k,v] of exp){ if(v==='air')continue; if(g.W.get(k)!==v) miss++; }
    if(miss){ wrong++; partial.push(id+':'+miss); } }
  return {built,wrong,partial:partial.slice(0,5)};
}
module.exports={makeGame,audit,runCmd,expectedWorld,villagersInFrom};
if(require.main===module){
  for(const sc of [{name:'tour, game says rd 2, real rd 2',rdReal:2,rdEngine:2},{name:'tour, render distance unreadable, real 2',rdReal:2,rdEngine:undefined},{name:'tour, unreadable, real rd 4',rdReal:4,rdEngine:undefined}]){
    const g=makeGame(sc); g.tick(3); g.E.handle(['start','town']); g.E.handle(['yes']); g.E.handle(['tour']);
    const L=g.E.state.plan.layout; let n=0; while(g.E.state.tour && n<2000000){g.tick(200); n+=200;}
    const a=audit(g,L), st=g.stats(), total=L.units.length;
    console.log(sc.name.padEnd(46),'| units built',a.built+'/'+total,'| marked built but incomplete:',a.wrong,'| teleports',st.tps,'| refused',st.refused,'| game time',Math.round((g.now()-1000)/60000),'min');
    assert.strictEqual(a.wrong,0,'no unit may be marked built while incomplete: '+a.partial.join(' '));
    assert.strictEqual(a.built,total,'tour builds every unit');
    const ex=expectedWorld(L,L.units); let miss=0; for(const [k,v] of ex.w){ if(v==='air')continue; if(g.W.get(k)!==v) miss++; }
    console.log('     whole village: blocks missing',miss,'of',[...ex.w.values()].filter(v=>v!=='air').length,'| villagers placed',g.ents.size,'of',ex.ents.size);
    assert.strictEqual(miss,0); assert.strictEqual(g.ents.size,ex.ents.size); assert.strictEqual(g.ents.total,g.ents.size,'no villager was summoned twice');
  }
  console.log('TOUR BUILDS THE WHOLE VILLAGE UNDER 1.8 LOADING RULES: PASSED');
}
