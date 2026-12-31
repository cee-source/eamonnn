// usage: node cmdtest.js <tag>   single-command costs in empty sky (y150+), 5 reps each; needs a world (boot.js)
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const tag=process.argv[2]||'cmd'; const {page}=await M.L.connect(); await M.instrument(page);
 const c=await M.P.cdp(); const pr=await M.P.profilers(c,'localhost:8000');
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world")});
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor);
 await M.cmd(page,'/gamerule sendCommandFeedback false'); await sleep(1000);
 const WIN=6000;
 async function trial(cmd){
   await sleep(2000); await pr.start(); await sleep(2500); /* Profiler.start freezes the page ~1 s: skip it */ await M.resetStamps(page);
   if(cmd) await M.cmd(page,cmd); await sleep(WIN); const upd=await page.evaluate(()=>__m.upd.slice()); const profs=await pr.stop();
   const s=M.summarizeAll(profs); const w=Object.entries(s).find(([k])=>k.startsWith('worker'))[1];
   const g=M.gapStats(upd);
   return {mainBusyMs:+(s.main.totalMs*s.main.busyPct/100).toFixed(0),workerBusyMs:+(w.totalMs*w.busyPct/100).toFixed(0),maxUpdGap:+g.max.toFixed(0),p95UpdGap:+g.p95.toFixed(0),
     mainCats:s.main.cats,mainBurst:s.main.bursts[0],workerBurst:w.bursts[0]};
 }
 const base=[]; for(let i=0;i<4;i++) base.push(await trial(null));
 const types=[['fill10',(x,y,z)=>`/fill ${x} ${y} ${z} ${x+9} ${y} ${z} stone`],['fill60',(x,y,z)=>`/fill ${x} ${y} ${z} ${x+9} ${y} ${z+5} stone`],['fill169',(x,y,z)=>`/fill ${x} ${y} ${z} ${x+12} ${y} ${z+12} stone`],
   ['glowstone',(x,y,z)=>`/setblock ${x} ${y} ${z} glowstone`],['sea_lantern',(x,y,z)=>`/setblock ${x} ${y} ${z} sea_lantern`],['stone',(x,y,z)=>`/setblock ${x} ${y} ${z} stone`]];
 const res={tag,px,pz,window_ms:WIN,baseline:base,types:{}};
 for(let ti=0;ti<types.length;ti++){ const [nm,f]=types[ti]; res.types[nm]=[];
   const bx=px-22+(ti%3)*16, bz=pz-22+Math.floor(ti/3)*16;
   for(let r=0;r<5;r++){ const cmd=f(bx,152+r*8,bz); const t=await trial(cmd); t.cmd=cmd; res.types[nm].push(t); console.log(nm,r,t.mainBusyMs,t.workerBusyMs,t.maxUpdGap); } }
 fs.writeFileSync('results/'+tag+'.json',JSON.stringify(res,null,1)); console.log('done'); process.exit(0);})();
