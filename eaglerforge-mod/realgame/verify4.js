// tame tests: (a) OwnerUUID on a normal (AI on) kitten, 5 s wait, (b) real vanilla taming by right-clicking with fish (page.mouse), up to 15 clicks
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page}=await M.L.connect(); await M.instrument(page); const R={}; const J=(n,v)=>{R[n]=v;console.log(n,JSON.stringify(v).slice(0,400))};
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world");window.U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};
  window.ocelots=()=>{const list=ModAPI.world.loadedEntityList;const cls=ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot");const out=[];for(let i=0;i<list.size();i++){const e=list.get(i);if(cls.instanceOf(e.getRef?e.getRef():e))out.push({x:+e.posX.toFixed(1),z:+e.posZ.toFixed(1),tamed:e.isTamed(),owner:U(e.getOwnerId()),sitting:e.isSitting?e.isSitting():'n/a'})}return out}});
 const P=await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ]); const px=Math.floor(P[0])+0.5,py=Math.floor(P[1]),pz=Math.floor(P[2])+0.5;
 const uuid=await page.evaluate(()=>U(ModAPI.player.getUniqueID().toString()));
 await M.cmd(page,'/kill @e[type=Ozelot]'); await sleep(1500);
 await M.cmd(page,`/summon Ozelot ${px+1} ${py} ${pz+1} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2500);
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${uuid}"}`); await sleep(5000);
 J('a_OwnerUUID_normalAI_5s',await page.evaluate(()=>ocelots()));
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${uuid}",Sitting:1b}`); await sleep(3000);
 J('a2_OwnerUUID_plus_Sitting',await page.evaluate(()=>ocelots()));
 await M.cmd(page,'/kill @e[type=Ozelot]'); await sleep(1500);
 await page.evaluate(()=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=Math.atan(1.42/2)*180/Math.PI});
 await M.cmd(page,`/summon Ozelot ${px} ${py} ${pz+2} {Age:-9999999,PersistenceRequired:1b,NoAI:1b}`); await sleep(2500);
 await M.cmd(page,'/give @p fish 5'); await sleep(800);
 let n=0,tamed=false; for(;n<15&&!tamed;n++){await page.mouse.click(400,225,{button:'right'});await sleep(900);tamed=(await page.evaluate(()=>ocelots()))[0]?.tamed===1;}
 J('b_vanilla_taming_clicks_until_tamed',{clicks:n,tamed,ocelots:await page.evaluate(()=>ocelots())});
 fs.writeFileSync('results/verify4.json',JSON.stringify(R,null,1));process.exit(0)})();
