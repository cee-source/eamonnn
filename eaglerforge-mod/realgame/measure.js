// helpers for measurement runs
const L=require('./lib.js'), P=require('./prof.js'), fs=require('fs');
exports.L=L; exports.P=P;
exports.instrument=async function(page){
  await page.evaluate(()=>{
    if(window.__m) return;
    window.__m={raf:[],upd:[],chat:[],t0:performance.now()};
    (function loop(){__m.raf.push(performance.now());requestAnimationFrame(loop)})();
    ModAPI.addEventListener("update",()=>__m.upd.push(performance.now()));
    __m.cmds=[]; const sp=ModAPI.player, osc=sp.sendChatMessage; sp.sendChatMessage=function(s){try{__m.cmds.push([performance.now(),String(ModAPI.util.unstr(s))])}catch(e){} return osc.apply(this,arguments)};
    const orig=ModAPI.displayToChat; ModAPI.displayToChat=function(x){try{__m.chat.push([performance.now(),typeof x==='string'?x:JSON.stringify(x)])}catch(e){} return orig.apply(this,arguments)};
  });
};
exports.resetStamps=(page)=>page.evaluate(()=>{__m.raf.length=0;__m.upd.length=0;});
exports.cmd=(page,c)=>page.evaluate(c=>{ModAPI.player.sendChatMessage(ModAPI.util.str(c))},c);
exports.chatSince=(page,n)=>page.evaluate(n=>__m.chat.slice(n),n);
function pct(a,p){if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(p*s.length))];}
exports.gapStats=function(ts){const g=[];for(let i=1;i<ts.length;i++)g.push(ts[i]-ts[i-1]);return {n:ts.length,p50:pct(g,.5),p95:pct(g,.95),max:g.length?Math.max(...g):null,meanHz:ts.length>1?1000*(ts.length-1)/(ts[ts.length-1]-ts[0]):null};};
// categories (regex on function name; first match wins)
const CATS=[['mod JS (realm/redsteel)',/^$/],['lighting',/checkLight|updateLight|relightBlock|generateSkylightMap|LightFor|initSkylight|recheckGaps|getLightFor|setLightFor|getLightFromNeighbors|updateSkylight|getRawLight|propagate/i],
 ['block placing / world',/setBlockState|setBlock|markBlockForUpdate|notifyNeighbors|notifyBlock|fill|CommandBlock|ExtendedBlockStorage|Chunk_setBlock/i],
 ['meshing / chunk render',/RenderGlobal|ChunkRenderDispatcher|RenderChunk|WorldRenderer|ChunkCompile|VertexBuffer|BlockModelRenderer|BlockRendererDispatcher|WorldVertexBufferUploader|BakedQuad|RegionRenderCache|ChunkCache|setupTerrain|renderBlock|rebuildChunk|updateChunk/i],
 ['packets / network',/Packet|NetHandler|NetworkManager|EaglerNetworkManager|S2|C0|Serializ|PacketBuffer|ByteBuf/i],
 ['entities / rendering other',/Render|Entity|GuiIngame|EntityRenderer|GlStateManager|EaglercraftGPU|OpenGL|GL|Shader|Framebuffer|Model/i]];
const isMod=(url,modUrls=['realm.js','redsteel.js'])=>url.startsWith('data:text/javascript')||modUrls.some(u=>url.includes(u)); // the loader runs mods as data: scripts
exports.categorize=function(self,modUrls=['realm.js','redsteel.js']){
  const cat={}; for(const [k,v] of self){let [name,url]=k.split('|'); name=name.replace(/^ModAPI\.hooks\.methods\./,''); let c;
    if(name==='(idle)')c='idle'; else if(name==='(program)')c='native/program (WebGL, GC-less natives)'; else if(name==='(garbage collector)')c='GC'; else if(name==='(root)')c='root';
    else if(isMod(url,modUrls))c='mod JS (realm/redsteel)';
    else if(/^(Long_|\$rt_createLong)/.test(name))c='Java long arithmetic (TeaVM Long_*)'; else if(/^\$rt_exception|^\$rt_/.test(name))c='TeaVM runtime ($rt_*)'; else {c='other game code'; for(const [cn,re] of CATS.slice(1)) if(re.test(name)){c=cn;break;}}
    cat[c]=(cat[c]||0)+v;}
  return cat;};
exports.top=function(self,n=15){return [...self.entries()].filter(([k])=>!/^\((idle|root|program|garbage collector)\)/.test(k)).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([k,v])=>({fn:k.split('|')[0],loc:(k.split('|')[1]||'').split('/').pop().slice(0,30),ms:+v.toFixed(1)}));};
exports.summarizeAll=function(profs){ // profs from profilers.stop()
  const out={};
  for(const p of profs){const s=P.summarize(p.profile); const key=p.kind+(p.kind==='worker'?':'+p.url.slice(-8):'');
    const modFns=[...s.self.entries()].filter(([k])=>isMod(k.split('|')[1]||'')).sort((a,b)=>b[1]-a[1]);
    out[key]={modTotalMs:+modFns.reduce((a,[,v])=>a+v,0).toFixed(1),modTop:modFns.slice(0,10).map(([k,v])=>({fn:k.split('|')[0],line:k.split(':').pop(),ms:+v.toFixed(1)})),bursts:exports.bursts(p.profile),totalMs:+s.totalMs.toFixed(0),idleMs:+s.idleMs.toFixed(0),busyPct:+(100*(s.totalMs-s.idleMs-(s.self.get('(root)|:-1')||0))/s.totalMs).toFixed(1),programMs:+s.programMs.toFixed(0),gcMs:+s.gcMs.toFixed(0),top15:exports.top(s.self,15),cats:Object.fromEntries(Object.entries(exports.categorize(s.self)).map(([k,v])=>[k,+v.toFixed(0)]))};}
  return out;};

// longest busy bursts (consecutive non-idle samples) in a profile; startMs relative to profile start
exports.bursts=function(profile,n=5,minGapMs=3){
  const nodes=new Map(profile.nodes.map(x=>[x.id,x])); const dt=profile.timeDeltas; let t=0; const B=[]; let cur=null;
  for(let i=0;i<profile.samples.length;i++){const d=(dt[i+1]!==undefined?dt[i+1]:dt[i])/1000; const start=t; t+=d; const cf=nodes.get(profile.samples[i]).callFrame; const idle=cf.functionName==='(idle)';
    if(idle){ if(cur&&start-cur.end>=minGapMs){B.push(cur);cur=null;} continue; }
    if(!cur)cur={start,end:t,self:new Map()}; cur.end=t; const k=cf.functionName+'|'+cf.url; cur.self.set(k,(cur.self.get(k)||0)+d);}
  if(cur)B.push(cur);
  return B.sort((a,b)=>(b.end-b.start)-(a.end-a.start)).slice(0,n).map(b=>({startMs:+b.start.toFixed(0),durMs:+(b.end-b.start).toFixed(0),cats:Object.fromEntries(Object.entries(exports.categorize(b.self)).map(([k,v])=>[k,+v.toFixed(0)]).sort((a,c)=>c[1]-a[1]).slice(0,4)),top:[...b.self.entries()].sort((a,c)=>c[1]-a[1]).slice(0,3).map(([k,v])=>k.split('|')[0].replace('ModAPI.hooks.methods.','')+' '+v.toFixed(0))}));};
