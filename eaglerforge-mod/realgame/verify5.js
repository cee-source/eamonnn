// (c) is the server-side owner really set? read the entity's NBT back with an empty /entitydata; (d) vanilla taming with AI ON (tempt AI needed), 20 right-clicks
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page}=await M.L.connect(); await M.instrument(page); const R={}; const J=(n,v)=>{R[n]=v;console.log(n,JSON.stringify(v).slice(0,700))};
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world");window.U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};
  window.chatTail=n=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<Math.min(n,c.size());i++)o.push(U(c.get(i).getChatComponent().getUnformattedText()));return o};
  window.ocelots=()=>{const list=ModAPI.world.loadedEntityList;const cls=ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot");const out=[];for(let i=0;i<list.size();i++){const e=list.get(i);if(cls.instanceOf(e.getRef?e.getRef():e))out.push({x:+e.posX.toFixed(1),z:+e.posZ.toFixed(1),tamed:e.isTamed(),owner:U(e.getOwnerId())})}return out}});
 const P=await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ]); const px=Math.floor(P[0])+0.5,py=Math.floor(P[1]),pz=Math.floor(P[2])+0.5;
 const uuid=await page.evaluate(()=>U(ModAPI.player.getUniqueID().toString()));
 await M.cmd(page,'/kill @e[type=Ozelot]'); await sleep(2000); J('after_kill',await page.evaluate(()=>ocelots()));
 await M.cmd(page,`/summon Ozelot ${px+1} ${py} ${pz+1} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2500);
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${uuid}"}`); await sleep(2000);
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {}`); await sleep(1500);
 const t=await page.evaluate(()=>chatTail(1)[0]||''); J('c_nbt_readback',{ownerUUIDinNBT:/OwnerUUID:"[0-9a-f-]{36}"/.test(t),ownerEmpty:/Owner:""/.test(t),tameFlagsSeen:(t.match(/(Sitting|OwnerUUID|Owner|CatType):[^,]*/g)||[]).slice(0,5),client:await page.evaluate(()=>ocelots())});
 await M.cmd(page,'/kill @e[type=Ozelot]'); await sleep(2000);
 await M.cmd(page,`/summon Ozelot ${px} ${py} ${pz+2} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2500);
 await M.cmd(page,'/give @p fish 5'); await sleep(800);
 let n=0,tamed=false,aimed=0; for(;n<20&&!tamed;n++){
   // aim at the kitten wherever it is (it moves): yaw/pitch from the entity position
   await page.evaluate(()=>{const o=ocelots()[0];if(!o)return;const p=ModAPI.player,dx=o.x-p.posX,dz=o.z-p.posZ;p.rotationYaw=Math.atan2(-dx,dz)*180/Math.PI;p.rotationPitch=Math.atan2(1.42,Math.hypot(dx,dz))*180/Math.PI});
   await sleep(300); aimed+= (await page.evaluate(()=>{const m=ModAPI.mc.objectMouseOver;try{return m&&m.entityHit?1:0}catch(e){return 0}}));
   await page.mouse.click(400,225,{button:'right'});await sleep(900);tamed=(await page.evaluate(()=>ocelots()))[0]?.tamed===1;}
 J('d_vanilla_taming_AI_on',{clicks:n,crosshairOnKitten:aimed,tamed,ocelots:await page.evaluate(()=>ocelots())});
 fs.writeFileSync('results/verify5.json',JSON.stringify(R,null,1));process.exit(0)})();
