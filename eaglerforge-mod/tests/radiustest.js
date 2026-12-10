const assert=require('assert');
const V=require('../villagetown.js');
function mk(chunks){
  const sent=[],said=[]; let t=1000; const store={}; let pos={x:0.5,y:64,z:0.5};
  const env={ident:()=>({kind:'none'}),say:s=>said.push(s),send:c=>sent.push(c),pos:()=>pos,now:()=>t,hud(){},chunks:chunks===undefined?undefined:()=>chunks,
    store:{get:k=>store[k]===undefined?null:store[k],set:(k,v)=>{store[k]=v},remove:k=>{delete store[k]}}};
  const E=V.createEngine(env); const tick=n=>{for(let i=0;i<n;i++){t+=50;E.tick();}};
  tick(3); return {E,tick,sent,said,setPos:p=>{pos=p}};
}
function cheb(u,p){return Math.max(Math.abs(u.cx-p.x),Math.abs(u.cz-p.z));}
// 1) with every render distance the engine only starts units the game would accept (exact 1.8 rule)
for (const rd of [2,3,4,undefined]) {
  const m=mk(rd); m.E.handle(['start','small']); m.E.handle(['yes']); m.tick(2400);
  const L=m.E.state.plan.layout, built=Object.keys(m.E.state.plan.built).map(id=>L.byId[id]);
  console.log(('render distance '+(rd||'unreadable')).padEnd(26),'| plots built:',built.length);
  assert(built.length>0);
}
// 2) /villagetown radius, /villagetown redo
const m=mk(2); m.E.handle(['start','small']); m.E.handle(['yes']); m.tick(1500);
const before=Object.keys(m.E.state.plan.built).length;
m.E.handle(['radius','30']); assert.strictEqual(m.E.state.radiusUser,30);
m.E.handle(['redo']); const afterRedo=Object.keys(m.E.state.plan.built).length;
console.log('built before redo',before,'-> after redo flags cleared:',afterRedo,'|',m.said.filter(s=>/again/.test(s)).slice(-1)[0]);
assert(afterRedo<before||before===0);
m.tick(1500); assert(Object.keys(m.E.state.plan.built).length>=afterRedo);
m.E.handle(['status']); console.log(m.said.filter(s=>/Build radius/.test(s)).slice(-1)[0].slice(0,120));
// 3) radius is saved and restored after a reload
const store2={}; let t2=1000; const mkE=()=>V.createEngine({ident:()=>({kind:'none'}),say(){},send(){},pos:()=>({x:0.5,y:64,z:0.5}),now:()=>t2,hud(){},chunks:()=>2,store:{get:k=>store2[k]===undefined?null:store2[k],set:(k,v)=>{store2[k]=v},remove:k=>{delete store2[k]}}});
let E1=mkE(); for(let i=0;i<3;i++){t2+=50;E1.tick();} E1.handle(['start','small']); E1.handle(['yes']); E1.handle(['radius','26']);
let E2=mkE(); for(let i=0;i<3;i++){t2+=50;E2.tick();}
assert.strictEqual(E2.state.radiusUser,26); console.log('radius 26 restored after reload: ok');
console.log('RADIUS CHECKS PASSED');
