const fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M,wev}=await require('./bw.js')(); const R={};
 const tail=n=>page.evaluate(n=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<n;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o},n);
 await M.cmd(page,'/gamerule sendCommandFeedback true');
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor);
 // case 7: three potions + 1 dust (stand at px+3, pz+6)
 const X=px+3,Y=py,Z=pz+6;
 await M.cmd(page,`/setblock ${X} ${Y} ${Z} brewing_stand`);await sleep(700);
 for(const sl of [0,1,2]){await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.${sl} potion 1 8203`);await sleep(600);}
 await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.3 glowstone_dust 1`);await sleep(700); R.case7setup=await tail(2);
 // case 8: stand where the player stands, relative coordinates keep the command short
 await M.cmd(page,'/setblock ~ ~ ~ brewing_stand');await sleep(700);
 await M.cmd(page,'/replaceitem block ~ ~ ~ slot.container.0 potion 1 1 {CustomPotionEffects:[{Id:10,Amplifier:127}]}');await sleep(700);R.case8setup=await tail(1);
 await M.cmd(page,'/replaceitem block ~ ~ ~ slot.container.3 glowstone_dust 1');await sleep(700);
 const dump=(x,z)=>`(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const o={};for(const [k,$t] of (self.__stands||[])){if(k!=='${x},${z}')continue;const te=ModAPI.util.wrap($t);const a=[];for(let i=0;i<4;i++){const s=te.getStackInSlot(i);if(!s){a.push(null);continue}let tag='';try{const t=s.getTagCompound();tag=t?U(t.toString()):''}catch(e){tag='ERR'}a.push([s.getItemDamage(),s.stackSize,tag.slice(0,160)])}return JSON.stringify(a)}return 'stand not seen'})()`;
 await wev(`(()=>{const H=ModAPI.hooks.methods,k='nmt_TileEntityBrewingStand_update';if(self.__capt2)return;self.__capt2=1;self.__stands=new Map();const o=H[k];H[k]=function($this){try{const p=ModAPI.util.wrap($this).getPos();self.__stands.set(p.getX()+','+p.getZ(),$this)}catch(e){self.__standErr=String(e)}return o.apply(this,arguments)}})()`);
 for(let t=0;t<=70;t+=10){console.log('t='+t,'\n  case7 3 bottles+1 dust:',(await wev(dump(X,Z))).replace(/CustomPotionEffects/g,'CPE'),'\n  case8 amp127+1 dust:',(await wev(dump(px,pz))).replace(/CustomPotionEffects/g,'CPE')); R['t'+t]=[await wev(dump(X,Z)),await wev(dump(px,pz))]; await sleep(10000);}
 // tooltip numerals
 R.translate=await wev(`(()=>{const f=ModAPI.hooks.methods.nmu_StatCollector_translateToLocal;const o={};for(let n=1;n<=7;n++){try{o['potency.'+n]=String(ModAPI.util.unstr(f(ModAPI.util.str('potion.potency.'+n))))}catch(e){o['potency.'+n]='ERR '+String(e).slice(0,60)}}return JSON.stringify(o)})()`);
 R.translateClient=await page.evaluate(()=>{const f=ModAPI.hooks.methods.nmu_StatCollector_translateToLocal;const o={};for(let n=1;n<=7;n++){try{o['potency.'+n]=String(ModAPI.util.unstr(f(ModAPI.util.str('potion.potency.'+n))))}catch(e){o['potency.'+n]='ERR '+String(e).slice(0,60)}}return o});
 console.log('translate (client)',JSON.stringify(R.translateClient));console.log('translate (worker)',R.translate);
 await M.cmd(page,'/give @p potion 1 8235 {CustomPotionEffects:[{Id:8,Amplifier:4,Duration:1800}],display:{Lore:["Level 5"]}}');await sleep(1500);
 R.give=await tail(1);console.log('give',JSON.stringify(R.give));
 R.tooltip=await page.evaluate(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};try{const inv=ModAPI.player.inventory;const out=[];for(let i=0;i<9;i++){const s=inv.mainInventory[i];if(s&&U(s.getUnlocalizedName&&s.getUnlocalizedName())==='item.potion'){const l=s.getTooltip(ModAPI.player.getRef?ModAPI.player:ModAPI.player,false);const n=l.size();const t=[];for(let k=0;k<n;k++)t.push(U(l.get(k)));out.push({slot:i,dmg:s.getItemDamage(),tooltip:t})}}return out}catch(e){return 'ERR '+String(e).slice(0,150)}});
 console.log('tooltip',JSON.stringify(R.tooltip));
 fs.writeFileSync('results/brew_proof3.json',JSON.stringify(R,null,1));process.exit(0)})();
