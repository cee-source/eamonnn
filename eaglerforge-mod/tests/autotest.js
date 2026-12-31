const assert=require('assert');
const V=require('../villagetown.js');
const store={}; let t=1000;
let POS={x:0.5,y:64,z:0.5};
const mk=()=>{const said=[];const sent=[];const E=V.createEngine({ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push(c),pos:()=>POS,now:()=>t,hud(){},store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}}});return {E,said,sent,tick:n=>{for(let i=0;i<n;i++){t+=50;E.tick();}}};};
// /villagetown go in a fresh world
let a=mk(); a.tick(3); a.E.handle(['go']); a.tick(1200);
console.log('go: status',a.E.state.status,'| plots built',Object.keys(a.E.state.plan.built).length,'| sent',a.sent.length);
assert.strictEqual(a.E.state.status,'running'); assert(Object.keys(a.E.state.plan.built).length>0);
// reload 10 s later: continues by itself, no /resume needed
t+=10000; POS={x:44.5,y:64,z:0.5}; let b=mk(); b.tick(3);   // walked east a bit before the reload
console.log('reload soon after ->',b.E.state.status,'|',b.said.filter(s=>/continuing/.test(s))[0]);
assert.strictEqual(b.E.state.status,'running');
const before=Object.keys(b.E.state.plan.built).length; b.tick(1200);
assert(Object.keys(b.E.state.plan.built).length>=before && b.sent.length>0); console.log('it kept building by itself:',b.sent.length,'commands sent after the reload');
// reload 31 minutes later: waits for /resume (could be a different world)
t+=31*60*1000; let c=mk(); c.tick(3);
console.log('reload 31 min later ->',c.E.state.status); assert.strictEqual(c.E.state.status,'stopped');
c.E.handle(['go']); assert.strictEqual(c.E.state.status,'running'); console.log('/villagetown go then resumes it: ok');
console.log('AUTO-RESUME CHECKS PASSED');
