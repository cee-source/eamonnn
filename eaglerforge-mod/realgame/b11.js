const fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M,wev}=await require('./bw.js')(); const R={};
 const tail=n=>page.evaluate(n=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<n;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o},n);
 await M.cmd(page,'/gamerule sendCommandFeedback true'); await M.cmd(page,'/clear @p'); await sleep(800);
 // case 8 retry: damage 33 (already "thick" bit) so the game itself does nothing; Amplifier 127 is the top
 await M.cmd(page,'/tp @p ~4 ~ ~-6'); await sleep(1500);
 await M.cmd(page,'/setblock ~ ~ ~ brewing_stand');await sleep(700);
 await M.cmd(page,'/replaceitem block ~ ~ ~ slot.container.0 potion 1 33 {CustomPotionEffects:[{Id:10,Amplifier:127}]}');await sleep(700);R.case8setup=await tail(1);
 await M.cmd(page,'/replaceitem block ~ ~ ~ slot.container.3 glowstone_dust 1');await sleep(700);
 const p=await page.evaluate(()=>[Math.floor(ModAPI.player.posX),Math.floor(ModAPI.player.posZ)]);
 const dump=`(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};for(const [k,$t] of self.__stands){if(k!=='${p[0]},${p[1]}')continue;const te=ModAPI.util.wrap($t);const a=[];for(let i=0;i<4;i++){const s=te.getStackInSlot(i);if(!s){a.push(null);continue}let tag='';try{const t=s.getTagCompound();tag=t?U(t.toString()):''}catch(e){tag='ERR'}a.push([s.getItemDamage(),s.stackSize,tag.slice(0,160)])}return JSON.stringify(a)}return 'stand not seen'})()`;
 for(let t=0;t<=50;t+=10){R['case8_t'+t]=await wev(dump);console.log('case8 t='+t,R['case8_t'+t]);await sleep(10000);}
 // tooltip + drink of a level-5 potion
 await M.cmd(page,'/give @p potion 1 8235 {CustomPotionEffects:[{Id:8,Amplifier:4,Duration:1800}]}');await sleep(1500);R.give=await tail(1);console.log('give',JSON.stringify(R.give));
 R.tooltip=await page.evaluate(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};try{const inv=ModAPI.player.inventory,out=[];for(let i=0;i<9;i++){const s=inv.mainInventory[i];if(s){const n=U(s.getUnlocalizedName());if(n==='item.potion'){let tt;try{const l=s.getTooltip(ModAPI.player,false);tt=[];for(let k=0;k<l.size();k++)tt.push(U(l.get(k)))}catch(e){tt='getTooltip ERR '+String(e).slice(0,100)}out.push({slot:i,dmg:s.getItemDamage(),name:U(s.getDisplayName()),tooltip:tt})}}}return out}catch(e){return 'ERR '+String(e).slice(0,150)}});
 console.log('tooltip',JSON.stringify(R.tooltip));
 // drink: hold right mouse ~2.5 s
 await page.evaluate(()=>{ModAPI.player.inventory.currentItem=0});
 await page.mouse.move(400,225); await page.mouse.down({button:'right'}); await sleep(2800); await page.mouse.up({button:'right'}); await sleep(1500);
 R.effects=await page.evaluate(()=>{try{const m=ModAPI.player.getActivePotionEffects();const out=[];const l=m;const n=l.size?l.size():0;for(let i=0;i<n;i++){const e=l.get(i);out.push({id:e.potionID,amp:e.amplifier,dur:e.duration})}return out}catch(e){return 'ERR '+String(e).slice(0,150)}});
 console.log('effects after drinking',JSON.stringify(R.effects));
 await M.L.shot(page,'brew_tooltip');
 fs.writeFileSync('results/brew_proof4.json',JSON.stringify(R,null,1));process.exit(0)})();
