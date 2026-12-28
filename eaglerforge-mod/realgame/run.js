// usage: node run.js <name> idle|build [seconds] [precmd,precmd...]   (browser must already be in a world; see boot.js)
const M=require('./measure.js'), fs=require('fs');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const [,,name,mode,arg,pre]=process.argv;
 const {page}=await M.L.connect(); await M.instrument(page);
 const c=await M.P.cdp(); const pr=await M.P.profilers(c,'localhost:8000');
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world")});
 if(process.env.INJECT){ /* load a mod into the running page (used when the loader hangs with both mods) */ const src=fs.readFileSync(M.L.REPO+process.env.INJECT,'utf8')+'\n//# sourceURL='+process.env.INJECT+'\n'; await page.evaluate(s=>{(0,eval)(s)},src); await sleep(6000); console.log('injected',process.env.INJECT,(await M.chatSince(page,0)).map(x=>x[1].replace(/\u00a7./g,'').slice(0,100)).slice(-3)); }
 for(const k of (pre||'').split(';').filter(Boolean)){await M.cmd(page,k);await sleep(1500);}
 // settle: wait until the game is quiet (chunk loading/generation finished)
 for(let i=0;i<(+process.env.SETTLE||10);i++){await pr.start();await sleep(4000);const s=M.summarizeAll(await pr.stop());const mb=s.main.busyPct,wb=Object.entries(s).filter(([k])=>k.startsWith('worker')).map(([k,v])=>v.busyPct);console.log('settle',mb,wb);if(mb<20&&Math.max(0,...wb)<12)break;}
 await M.resetStamps(page); await page.evaluate(()=>{__m.cmds.length=0}); const chat0=(await M.chatSince(page,0)).length;
 const pos=await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ]);
 const t0=Date.now(); await pr.start(); await sleep(2500); /* Profiler.start itself freezes the page ~1 s: ignore that */ await M.resetStamps(page); await page.evaluate(()=>{__m.cmds.length=0}); const perf0=await page.evaluate(()=>performance.now());
 let finished=null;
 if(mode==='idle'){await sleep((+arg||30)*1000);}
 else{ await M.cmd(page,arg||'/realm build 8');
   for(let i=0;i<1200;i++){await sleep(1000);const ch=await M.chatSince(page,chat0);if(ch.some(x=>/is ready!/.test(x[1]))){finished=(Date.now()-t0)/1000;break;}}
   await sleep(3000); }
 const wall=(Date.now()-t0)/1000;
 const stamps=await page.evaluate(()=>({raf:__m.raf.slice(),upd:__m.upd.slice(),cmds:__m.cmds.slice()})); const profs=await pr.stop();
 const res={name,mode,arg,pos,wallSec:wall,finishedAfterSec:finished,summary:M.summarizeAll(profs),
   raf:M.gapStats(stamps.raf),upd:M.gapStats(stamps.upd),
   chat:(await M.chatSince(page,chat0)).map(x=>x[1].replace(/\u00a7./g,'')).slice(0,40),
   pageErrors:0};
 res.cmdsRelMs=stamps.cmds.map(x=>[+(x[0]-perf0).toFixed(0),x[1]]); res.updGapsOver200=(()=>{const u=stamps.upd,o=[];for(let i=1;i<u.length;i++)if(u[i]-u[i-1]>200)o.push([+(u[i-1]-perf0).toFixed(0),+(u[i]-u[i-1]).toFixed(0)]);return o})();
 fs.writeFileSync('results/'+name+'.json',JSON.stringify(res,null,1));
 console.log(JSON.stringify({wall,finished,raf:res.raf,upd:res.upd,main:{busy:res.summary.main.busyPct,cats:res.summary.main.cats},chat:res.chat.slice(-4)},null,1));
 await M.L.shot(page,'after_'+name);
 process.exit(0);})();
