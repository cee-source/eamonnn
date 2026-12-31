// worker-side CDP helper: const {c,page,W,wev,logs}=await require('./bw.js')()
const P=require('./prof.js'),M=require('./measure.js');
module.exports=async function(){
 const {page}=await M.L.connect(); await M.instrument(page);
 const c=await P.cdp(); const {targetInfos}=await c.send('Target.getTargets'); const pt=targetInfos.find(t=>t.type==='page'&&t.url.includes('localhost:8000'));
 const {sessionId:ps}=await c.send('Target.attachToTarget',{targetId:pt.targetId,flatten:true});
 const W=[],logs=[]; c.on(m=>{if(m.method==='Target.attachedToTarget'&&m.params.targetInfo.type==='worker')W.push(m.params.sessionId);
   if(m.method==='Runtime.consoleAPICalled'&&W.includes(m.sessionId))logs.push(m.params.args.map(a=>a.value??a.description??'').join(' ').slice(0,400));});
 await c.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},ps); await new Promise(r=>setTimeout(r,1500));
 for(const w of W)await c.send('Runtime.enable',{},w); await new Promise(r=>setTimeout(r,1000));
 const wev=async(expr)=>{const r=await c.send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true},W[0]);return r.exceptionDetails?'EXC '+JSON.stringify(r.exceptionDetails.exception&&r.exceptionDetails.exception.description||r.exceptionDetails.text).slice(0,500):r.result.value};
 return {c,page,W,wev,logs,M};
};
