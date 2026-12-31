// Raw CDP client + sampling-profiler helpers (main thread + every worker). Node 22 global WebSocket.
exports.cdp=async function(){
  const ver=await (await fetch('http://localhost:9222/json/version')).json();
  const ws=new WebSocket(ver.webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
  let id=0; const pend=new Map(), listeners=[];
  ws.onmessage=ev=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);} else listeners.forEach(f=>f(m));};
  const c={send:(method,params={},sessionId)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params,sessionId}));}),on:f=>listeners.push(f),close:()=>ws.close()};
  return c;
};
// Profilers: attach to the page target + auto-attach all workers. returns {start(), stop()->{main:[profiles],workers:[profiles]}}
exports.profilers=async function(c,pageUrlPart){
  const {targetInfos}=await c.send('Target.getTargets');
  const pt=targetInfos.find(t=>t.type==='page'&&t.url.includes(pageUrlPart));
  const {sessionId:ps}=await c.send('Target.attachToTarget',{targetId:pt.targetId,flatten:true});
  const sessions=[{sid:ps,kind:'main',url:pt.url}];
  c.on(m=>{if(m.method==='Target.attachedToTarget'&&m.params.targetInfo.type==='worker'&&m.sessionId===ps){sessions.push({sid:m.params.sessionId,kind:'worker',url:m.params.targetInfo.url});}});
  await c.send('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:false,flatten:true},ps);
  await new Promise(r=>setTimeout(r,1500));
  for(const s of sessions){await c.send('Profiler.enable',{},s.sid); await c.send('Profiler.setSamplingInterval',{interval:+(process.env.PROF_US||500)},s.sid);}
  return {sessions,pageSession:ps,
    async start(){for(const s of sessions)await c.send('Profiler.start',{},s.sid);},
    async stop(){const out=[];for(const s of sessions){const r=await c.send('Profiler.stop',{},s.sid);out.push({kind:s.kind,url:s.url,profile:r.profile});}return out;}};
};
// summarize one profile -> {totalMs,busyMs,idleMs,gcMs,top:[{name,ms}],byUrl:{},bySelf:Map}
exports.summarize=function(profile){
  const nodes=new Map(profile.nodes.map(n=>[n.id,n])); const self=new Map();
  const dt=profile.timeDeltas; let total=0;
  for(let i=0;i<profile.samples.length;i++){const d=(dt[i+1]!==undefined?dt[i+1]:dt[i])/1000; total+=d; const n=nodes.get(profile.samples[i]); const cf=n.callFrame; const key=(cf.functionName||'(anon)')+'|'+(cf.url||'')+':'+cf.lineNumber; self.set(key,(self.get(key)||0)+d);}
  const idle=(self.get('(idle)|:-1')||0);
  const prog=(self.get('(program)|:-1')||0), gc=(self.get('(garbage collector)|:-1')||0), root=(self.get('(root)|:-1')||0);
  return {totalMs:total,idleMs:idle,programMs:prog,gcMs:gc,busyMs:total-idle-prog-root,self};
};
