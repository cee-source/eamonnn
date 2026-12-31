const V=require('../villagetown.js');
function run(label, script){
  const sent=[],said=[]; let t=1000; const store={};
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push(c),pos:()=>({x:0.5,y:64,z:0.5}),now:()=>t,hud(){},
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}}};
  const E=V.createEngine(env);
  const tick=(n)=>{for(let i=0;i<n;i++){t+=50;E.tick();}};
  tick(3); script(E,tick);
  console.log(label.padEnd(46),'cmd blocks:',sent.filter(c=>/command_block/.test(c)).length,' redstone:',sent.filter(c=>/redstone_block/.test(c)).length,' hallJob left:',!!E.state.hallJob,' hallDone:',!!(E.state.plan&&E.state.plan.hallDone),' plots built:',E.state.plan?Object.keys(E.state.plan.built).length:0);
}
run('laggy: /hall then start+yes after 5 s',(E,tick)=>{E.handle(['hall']);tick(100);E.handle(['start','small']);E.handle(['yes']);tick(3000);});
run('/hall, wait 40 s, then start+yes',(E,tick)=>{E.handle(['hall']);tick(800);E.handle(['start','small']);E.handle(['yes']);tick(3000);});
run('start+yes first, then /hall',(E,tick)=>{E.handle(['start','small']);E.handle(['yes']);tick(200);E.handle(['hall']);tick(3000);});
run('stop during hall cancels it',(E,tick)=>{E.handle(['hall']);tick(40);E.handle(['stop']);tick(800);});
