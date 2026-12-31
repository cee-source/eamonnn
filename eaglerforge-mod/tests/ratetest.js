const assert=require('assert');
const V=require('../villagetown.js');
function sim(label,{speed,spikes}){
  const sent=[]; let t=1000; const store={}, said=[];
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push({t,c}),pos:()=>({x:0.5,y:64,z:0.5}),now:()=>t,hud(){},
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}}};
  const E=V.createEngine(env);
  if(speed) E.handle(['speed',String(speed)]);
  E.handle(['hall']);
  let ticks=0, hallDoneAt=null;
  while(t<400000 && !(E.state.plan&&E.state.plan.hallDone) && ticks<80000){
    t += (spikes && ticks%97===0) ? 1500 : 50;   // a 1.5 second freeze every 97 ticks
    ticks++; E.tick();
    if(!E.state.hallJob && hallDoneAt===null) hallDoneAt=t;
  }
  // per-second maximum
  let maxPerSec=0; for(let i=0;i<sent.length;i++){ let n=0; for(let j=i;j<sent.length&&sent[j].t-sent[i].t<1000;j++)n++; maxPerSec=Math.max(maxPerSec,n); }
  // biggest burst inside one tick time-stamp
  const byT={}; sent.forEach(x=>byT[x.t]=(byT[x.t]||0)+1); const maxBurst=Math.max(...Object.values(byT));
  console.log(label.padEnd(34),'sent',sent.length,'| max in any 1 s:',maxPerSec,'| max at one instant:',maxBurst,'| hall done after',((hallDoneAt-1000)/1000).toFixed(1),'s');
  return {maxPerSec,maxBurst,sent:sent.length};
}
let r=sim('default speed 4/s, smooth 20 tps',{});
const HALLN=V.hallCommands(V.makeLayout({x:0,y:64,z:0},'town'),{rd:2}).cmds.length;
assert(r.maxPerSec<=6 && r.sent===HALLN);
r=sim('default speed 4/s, 1.5 s freezes',{spikes:true});
assert(r.maxPerSec<=6 && r.maxBurst<=2 && r.sent===HALLN);
r=sim('speed 1/s, freezes',{speed:1,spikes:true});
assert(r.maxPerSec<=3 && r.maxBurst<=2);
console.log('rate limit checks passed');
