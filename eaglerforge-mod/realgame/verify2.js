// Step 6 items 2,3,5 (second pass). usage: node verify2.js  (world with realm.js loaded; redsteel optional)
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {page}=await M.L.connect(); await M.instrument(page); const R={};
 const ev=async(name,fn,arg)=>{try{R[name]=await page.evaluate(fn,arg)}catch(e){R[name]='THROWN '+e.message.split('\n')[0].slice(0,200)};console.log(name,JSON.stringify(R[name]).slice(0,700));return R[name]};
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world")});
 await ev('2_mc',()=>{const o={};const gs=ModAPI.mc.gameSettings;const kb=gs.keyBindUseItem;o.keyBindType=typeof kb;try{const v=kb.isKeyDown();o.isKeyDown=v;o.isKeyDownType=typeof v}catch(e){o.isKeyDownErr=String(e).slice(0,80)}
   const m=ModAPI.mc.objectMouseOver;o.mop=m==null?String(m):'object';if(m){try{o.entityHit=m.entityHit==null?String(m.entityHit):'object'}catch(e){o.entityHitErr=String(e).slice(0,80)};try{o.hitVec=typeof m.hitVec}catch(e){}}
   o.renderDistanceChunks=gs.renderDistanceChunks;return o});
 await ev('uuid',()=>{const u=ModAPI.player.getUniqueID();const s=u.toString();return {type:typeof s,value:typeof s==='string'?s:(()=>{try{return String(ModAPI.util.unstr(s.getRef?s.getRef():s))}catch(e){return 'ERR '+e}})()}});
 const uuid=R.uuid&&R.uuid.value;
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ]));
 await M.cmd(page,'/gamerule sendCommandFeedback true');
 await M.cmd(page,'/give @p fish 5'); await sleep(800);
 // face +z (yaw 0), look down toward an ocelot 2 blocks ahead
 await page.evaluate(()=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=35;});
 const sx=Math.floor(px)+0.5, sz=Math.floor(pz)+2.5;
 await M.cmd(page,`/summon Ozelot ${sx} ${Math.floor(py)} ${sz} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2500);
 const ent=()=>page.evaluate(()=>{const list=ModAPI.world.loadedEntityList;const cls=ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot");const out=[];
   for(let i=0;i<list.size();i++){const e=list.get(i);const raw=e.getRef?e.getRef():e;if(cls.instanceOf(raw)){const d={x:e.posX,y:e.posY,z:e.posZ,tamed:e.isTamed(),owner:e.getOwnerId(),name:e.getCustomNameTag()};try{d.ownerType=typeof d.owner;d.ownerStr=typeof d.owner==='string'?d.owner:String(ModAPI.util.unstr(d.owner.getRef?d.owner.getRef():d.owner))}catch(er){d.ownerStr='ERR'}out.push(d)}}return out});
 R.ocelot1=await ent(); console.log('ocelot1',JSON.stringify(R.ocelot1));
 await M.cmd(page,'/entitydata @e[type=Ozelot,r=6,c=1] {CustomName:"Aitheright Kitten"}'); await sleep(1500);
 R.ocelot2=await ent(); console.log('after CustomName',JSON.stringify(R.ocelot2));
 const chatBefore=(await M.chatSince(page,0)).length;
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${uuid}"}`); await sleep(2000);
 R.ocelot3=await ent(); console.log('after OwnerUUID',JSON.stringify(R.ocelot3));
 R.chatAfterOwner=(await M.chatSince(page,chatBefore)).map(x=>x[1].replace(/\u00a7./g,'')).slice(0,5);
 // 5. real right-click. Make sure an ocelot is summoned again (it may have gone) and under the crosshair
 if(!R.ocelot3.length){await M.cmd(page,`/summon Ozelot ${sx} ${Math.floor(py)} ${sz} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2000);}
 const hookKey=await page.evaluate(()=>{const H=ModAPI.hooks.methods;const k=Object.keys(H).find(k=>/_EntityOcelot_interact$/.test(k));window.__fired=[];const o=H[k];H[k]=function(){window.__fired.push([performance.now(),arguments.length]);return o.apply(this,arguments)};return k});
 R.hookKey=hookKey;
 // keep the kitten in front of the crosshair, check the crosshair
 await M.cmd(page,`/tp @e[type=Ozelot,c=1] ${sx} ${Math.floor(py)} ${sz}`); await sleep(500);
 R.crosshair=await page.evaluate(()=>{const m=ModAPI.mc.objectMouseOver;return m?{entityHit:m.entityHit?'object':String(m.entityHit),typeOfHit:(()=>{try{return String(m.typeOfHit.name||m.typeOfHit)}catch(e){return 'sym'}})()}:'null'});
 console.log('crosshair',JSON.stringify(R.crosshair));
 const clicks=[];
 for(let i=0;i<4;i++){ await M.cmd(page,`/tp @e[type=Ozelot,c=1] ${sx} ${Math.floor(py)} ${sz}`); await sleep(400);
   await page.mouse.click(400,225); await sleep(1200);
   clicks.push(await page.evaluate(()=>({fired:window.__fired.length,ent:ModAPI.mc.objectMouseOver&&ModAPI.mc.objectMouseOver.entityHit?'hit':'none'}))); }
 R.rightClickDispatch='page.mouse.click = LEFT button! see below'; R.leftClicks=clicks;
 // real right click
 const clicksR=[];
 for(let i=0;i<4;i++){ await M.cmd(page,`/tp @e[type=Ozelot,c=1] ${sx} ${Math.floor(py)} ${sz}`); await sleep(400);
   await page.mouse.click(400,225,{button:'right'}); await sleep(1200);
   clicksR.push(await page.evaluate(()=>({fired:window.__fired.length,held:(()=>{try{return String(ModAPI.util.unstr(ModAPI.player.inventory.getCurrentItem().getDisplayName().getRef?ModAPI.player.inventory.getCurrentItem().getDisplayName():ModAPI.player.inventory.getCurrentItem().getDisplayName()))}catch(e){return 'n/a'}})()}))); }
 R.rightClicks=clicksR; R.hookFired=await page.evaluate(()=>window.__fired);
 R.realmKitten=null; await M.cmd(page,'/realm kitten'); await sleep(2000); R.realmKittenChat=(await M.chatSince(page,0)).slice(-10).map(x=>x[1].replace(/\u00a7./g,''));
 R.pageErrors=0; await M.L.shot(page,'verify2');
 fs.writeFileSync('results/verify2.json',JSON.stringify(R,null,1)); console.log('written'); process.exit(0);})();
