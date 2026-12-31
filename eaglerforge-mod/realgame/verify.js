// Step 6: verify API assumptions in the REAL game. usage: node verify.js   (needs a world with realm.js + redsteel.js loaded)
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {page}=await M.L.connect(); await M.instrument(page);
 const R={}; const ev=(name,fn,arg)=>page.evaluate(fn,arg).then(v=>{R[name]=v;console.log(name,JSON.stringify(v).slice(0,600))}).catch(e=>{R[name]='THROWN '+e.message.slice(0,200);console.log(name,'THROWN',e.message.slice(0,200))});
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world")});
 // 1. hooks
 await ev('1_hooks',()=>{const t0=performance.now();const H=ModAPI.hooks.methods;const keys=Object.keys(H);
   const f=re=>keys.filter(k=>re.test(k)).map(k=>k+' ('+typeof H[k]+')');
   const t1=performance.now(); const ms=[];for(let i=0;i<5;i++){const a=performance.now();Object.keys(H).filter(k=>/_RenderItem_renderModel/.test(k)&&typeof H[k]==="function");ms.push(performance.now()-a)}
   return {total:keys.length,renderModel:f(/_RenderItem_renderModel/),ocelotInteract:f(/_EntityOcelot_interact$/),getColor:f(/_Item_getColorFromItemStack$/),getColorAny:f(/_getColorFromItemStack/),layerArmor:f(/_LayerArmorBase_renderLayer/),uuidHash:f(/EaglercraftUUID_hashCode/),keysAndFilterMs:ms.map(x=>+x.toFixed(2))}});
 // 2. mc settings
 await ev('2_mc',()=>{const o={};const gs=ModAPI.mc.gameSettings;
   try{o.useKeyDown=gs.keyBindUseItem.isKeyDown()}catch(e){o.useKeyDownErr=String(e).slice(0,100)}
   try{const m=ModAPI.mc.objectMouseOver;o.objectMouseOver=m===null?'null':m===undefined?'undefined':typeof m;o.entityHitType=m?typeof m.entityHit:'n/a';o.typeOfHit=m&&m.typeOfHit?String(m.typeOfHit):'n/a'}catch(e){o.mopErr=String(e).slice(0,100)}
   try{o.renderDistanceChunks=gs.renderDistanceChunks;o.rdType=typeof gs.renderDistanceChunks}catch(e){o.rdErr=String(e).slice(0,100)}
   return o});
 // 4. block reading, like realm.js
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world");});
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor); R.player=[px,py,pz];
 const bx=px+3,bz=pz+3,by=py+6; // 7 test blocks in the air above ground
 const blocks=['stone','lava','redstone_block','red_sandstone','stained_glass','air','glowstone'];
 await M.cmd(page,'/gamerule sendCommandFeedback false'); await sleep(500);
 for(let i=0;i<blocks.length;i++){await M.cmd(page,`/setblock ${bx+i} ${by} ${bz} ${blocks[i]}`);await sleep(300);} await M.cmd(page,`/setblock ${bx+7} ${by} ${bz} stained_glass 3`); await sleep(2500);
 await ev('4_blocks',({bx,by,bz,blocks})=>{
   function rawOf(x){return x&&typeof x.getRef==="function"?x.getRef():x}
   let bpCtor=null; const ids=["net.minecraft.util.BlockPos","net.minecraft.util.math.BlockPos"];
   for(const id of ids){let cls=null;try{cls=ModAPI.reflect.getClassById(id)}catch(e){} const list=(cls&&cls.constructors)||[]; for(const c of list){if(c.length!==3)continue; try{const t=ModAPI.util.wrap(c(1,2,3)); if(t.getX()===1&&t.getY()===2&&t.getZ()===3){bpCtor=c;break}}catch(e){}} if(bpCtor)break;}
   if(!bpCtor) return {error:'no BlockPos ctor'};
   const out={ctorFound:true,ids:{}}; const rd=(x,y,z)=>{const pos=bpCtor(x,y,z);const ch=ModAPI.world.getChunkFromBlockCoords(pos);const empty=!!(ch&&ch.isEmpty());const bs=ModAPI.world.getBlockState(pos);return {empty,id:ModAPI.util.getIdFromBlock(rawOf(bs.getBlock()))}};
   blocks.forEach((b,i)=>{try{out.ids[b]=rd(bx+i,by,bz)}catch(e){out.ids[b]='ERR '+e}}); try{out.ids['stained_glass:3']=rd(bx+7,by,bz)}catch(e){}
   const N=3000; let t=performance.now(); for(let i=0;i<N;i++)rd(bx,by,bz); out.readFullUs=+((performance.now()-t)*1000/N).toFixed(1); // pos ctor + chunk check + getBlockState + getBlock + id
   const pos=bpCtor(bx,by,bz); t=performance.now(); for(let i=0;i<N;i++){const bs=ModAPI.world.getBlockState(pos);ModAPI.util.getIdFromBlock(rawOf(bs.getBlock()))} out.readNoCtorUs=+((performance.now()-t)*1000/N).toFixed(1);
   t=performance.now(); for(let i=0;i<N;i++)bpCtor(bx,by,bz); out.ctorUs=+((performance.now()-t)*1000/N).toFixed(1);
   t=performance.now(); for(let i=0;i<N;i++)ModAPI.world.getChunkFromBlockCoords(pos).isEmpty(); out.chunkEmptyUs=+((performance.now()-t)*1000/N).toFixed(1);
   return out},{bx,by,bz,blocks});
 // 6. update rate + wrap cost
 await M.resetStamps(page); await sleep(10000);
 R['6_updateRate']=M.gapStats(await page.evaluate(()=>__m.upd)); console.log('6_updateRate',JSON.stringify(R['6_updateRate']));
 await ev('6_wrapCost',()=>{const N=20000;const out={};const raw=ModAPI.player.getRef?ModAPI.player.getRef():null;
   let t=performance.now(); for(let i=0;i<N;i++)ModAPI.util.wrap(raw); out.wrapUs=+((performance.now()-t)*1000/N).toFixed(2);
   const w=ModAPI.util.wrap(raw); t=performance.now(); let s=0; for(let i=0;i<N;i++)s+=w.posX; out.propReadUs=+((performance.now()-t)*1000/N).toFixed(2);
   t=performance.now(); for(let i=0;i<N;i++)w.getHealth(); out.methodCallUs=+((performance.now()-t)*1000/N).toFixed(2);
   t=performance.now(); for(let i=0;i<N;i++)ModAPI.player.posX; out.playerPropUs=+((performance.now()-t)*1000/N).toFixed(2);
   t=performance.now(); for(let i=0;i<N;i++)ModAPI.util.str("/fill 1 2 3 4 5 6 stone"); out.strUs=+((performance.now()-t)*1000/N).toFixed(2);
   t=performance.now(); for(let i=0;i<2000;i++)ModAPI.world.loadedEntityList.size(); out.entityListSizeUs=+((performance.now()-t)*1000/2000).toFixed(2); return out});
 // 3. entities
 const yaw=await page.evaluate(()=>ModAPI.player.rotationYaw);
 const ox=Math.round(px-Math.sin(yaw*Math.PI/180)*2), oz=Math.round(pz+Math.cos(yaw*Math.PI/180)*2); R.yaw=yaw;
 await M.cmd(page,`/summon Ozelot ${ox} ${py} ${oz} {Age:-9999999,PersistenceRequired:1b}`); await sleep(2500);
 const entInfo=()=>page.evaluate(()=>{const o={};const list=ModAPI.world.loadedEntityList;o.size=list.size();const cls=ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot");o.clsFound=!!cls;o.ocelots=[];
   for(let i=0;i<list.size();i++){const e=list.get(i);let raw=e.getRef?e.getRef():e;let inst=false;try{inst=cls.instanceOf(raw)}catch(er){inst='ERR '+er}; if(inst===true){const d={x:e.posX,y:e.posY,z:e.posZ}; for(const m of ['isTamed','getOwnerId','getCustomNameTag','isChild','getGrowingAge','getDisplayName']){try{const v=e[m]();d[m]=typeof v==='object'&&v!==null?(ModAPI.util.unstr?String(ModAPI.util.unstr(v.getRef?v.getRef():v)).slice(0,60):'obj'):v}catch(er){d[m]='ERR '+String(er).slice(0,60)}} d.fns=typeof e.isTamed+'/'+typeof e.getOwnerId+'/'+typeof e.getCustomNameTag; o.ocelots.push(d)}}
   o.firstEntityPos=list.size()?[list.get(0).posX,list.get(0).posY,list.get(0).posZ]:null; return o});
 R['3a_afterSummon']=await entInfo(); console.log('3a',JSON.stringify(R['3a_afterSummon']));
 await M.cmd(page,'/gamerule sendCommandFeedback true'); await sleep(300);
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {CustomName:"Aitheright Kitten"}`); await sleep(1500);
 R['3b_afterName']=await entInfo(); console.log('3b',JSON.stringify(R['3b_afterName']));
 const uuid=await ev('3_uuid',()=>String(ModAPI.util.unstr(ModAPI.player.getUniqueID().toString())));
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${R['3_uuid']}",Sitting:0b}`); await sleep(1500);
 R['3c_afterOwner']=await entInfo(); console.log('3c',JSON.stringify(R['3c_afterOwner']));
 R.chatDuring=(await M.chatSince(page,0)).map(x=>x[1].replace(/\u00a7./g,'')).slice(-12);
 fs.writeFileSync('results/verify.json',JSON.stringify(R,null,1)); console.log('written'); process.exit(0);})();
