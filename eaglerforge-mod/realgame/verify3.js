// Step 6 items 3 + 5, third pass: frozen kitten (NoAI) in front of the crosshair, chat read from the game's chat GUI, then a real right-click.
const M=require('./measure.js'), fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const {page}=await M.L.connect(); await M.instrument(page); const R={};
 const J=(name,v)=>{R[name]=v;console.log(name,JSON.stringify(v).slice(0,500))};
 await page.evaluate(()=>{ModAPI.require("player");ModAPI.require("world");
  window.U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};
  window.chatTail=n=>{try{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<Math.min(n,c.size());i++){const l=c.get(i);o.push(U(l.getChatComponent().getUnformattedText()))}return o}catch(e){return ['ERR '+e]}};
  window.ocelots=()=>{const list=ModAPI.world.loadedEntityList;const cls=ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot");const out=[];for(let i=0;i<list.size();i++){const e=list.get(i);if(cls.instanceOf(e.getRef?e.getRef():e))out.push({x:+e.posX.toFixed(2),y:+e.posY.toFixed(2),z:+e.posZ.toFixed(2),tamed:e.isTamed(),owner:U(e.getOwnerId()),name:U(e.getCustomNameTag()),child:e.isChild(),age:e.getGrowingAge()})}return out};});
 // clean up earlier ocelots
 await M.cmd(page,'/kill @e[type=Ozelot]'); await sleep(1500);
 const P=await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ]); const px=Math.floor(P[0])+0.5, py=Math.floor(P[1]), pz=Math.floor(P[2])+0.5;
 const d=2; await page.evaluate(({d})=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=Math.atan((1.62-0.2)/d)*180/Math.PI;},{d});
 const tx=px, tz=pz+d;
 await M.cmd(page,`/summon Ozelot ${tx} ${py} ${tz} {Age:-9999999,PersistenceRequired:1b,NoAI:1b}`); await sleep(2500);
 J('summon_ocelots',await page.evaluate(()=>ocelots())); J('chat_after_summon',await page.evaluate(()=>chatTail(3)));
 await M.cmd(page,'/entitydata @e[type=Ozelot,r=6,c=1] {CustomName:"Aitheright Kitten"}'); await sleep(1500);
 J('entitydata_name_chat',await page.evaluate(()=>chatTail(2))); J('after_name',await page.evaluate(()=>ocelots()));
 const uuid=await page.evaluate(()=>U(ModAPI.player.getUniqueID().toString())); J('uuid',uuid);
 await M.cmd(page,`/entitydata @e[type=Ozelot,r=6,c=1] {OwnerUUID:"${uuid}"}`); await sleep(2000);
 J('entitydata_owner_chat',await page.evaluate(()=>chatTail(2))); J('after_owner',await page.evaluate(()=>ocelots()));
 // right-click test
 await M.cmd(page,'/give @p fish 5'); await sleep(1000);
 J('held',await page.evaluate(()=>{try{const s=ModAPI.player.inventory.getCurrentItem();return s?U(s.getDisplayName()):'empty'}catch(e){return 'ERR '+e}}));
 const hookKey=await page.evaluate(()=>{const H=ModAPI.hooks.methods;const k=Object.keys(H).find(k=>/_EntityOcelot_interact$/.test(k));window.__fired=[];const o=H[k];H[k]=function(){window.__fired.push(performance.now());return o.apply(this,arguments)};return k}); J('hookKey',hookKey);
 const cross=()=>page.evaluate(()=>{const m=ModAPI.mc.objectMouseOver;let e=null;try{e=m&&m.entityHit}catch(x){}return {entityHit:e?'entity':'none',focus:ModAPI.mc.inGameHasFocus,ent:e?ModAPI.reflect.getClassById("net.minecraft.entity.passive.EntityOcelot").instanceOf(e.getRef?e.getRef():e):null}});
 J('crosshair_before',await cross());
 const res=[]; for(let i=0;i<4;i++){ await sleep(500); const c0=await cross(); await page.mouse.click(400,225,{button:'right'}); await sleep(1500); res.push({crossBefore:c0,fired:await page.evaluate(()=>window.__fired.length)}); }
 J('page.mouse right clicks',res);
 J('realm_kitten_after_clicks',null); await M.cmd(page,'/realm kitten'); await sleep(1500); J('realm_kitten_chat',await page.evaluate(()=>__m.chat.slice(-6).map(x=>x[1].replace(/\u00a7./g,''))));
 // fall back: call the game's own right-click
 const before=await page.evaluate(()=>window.__fired.length);
 R.gameRightClickMouse=await page.evaluate(()=>{try{ModAPI.mc.rightClickMouse();return 'called'}catch(e){return 'ERR '+String(e).slice(0,100)}}); await sleep(1500);
 J('hook fired by mc.rightClickMouse()',(await page.evaluate(()=>window.__fired.length))-before);
 J('ocelot_final',await page.evaluate(()=>ocelots())); J('chat_tail',await page.evaluate(()=>chatTail(5)));
 await M.L.shot(page,'verify3'); fs.writeFileSync('results/verify3.json',JSON.stringify(R,null,1)); process.exit(0);})();
