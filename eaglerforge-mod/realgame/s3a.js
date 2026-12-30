(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep,wev}=H;
 await cmd('/clear @p'); await cmd('/give @p iron_sword'); await page.evaluate(()=>{ModAPI.player.inventory.currentItem=0}); await sleep(500);
 await cmd('/brewlevel',1500); console.log('usage:',JSON.stringify(await H.tail(1)));
 await cmd('/brewlevel sharpness 1000000000000',2000); console.log(JSON.stringify(await H.tail(2)));
 const rd=`(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const p=ModAPI.server.serverConfigManager.playerEntityList.get(0);const o=[];for(let i=0;i<9;i++){const s=p.inventory.getStackInSlot?p.inventory.getStackInSlot(i):p.inventory.mainInventory[i];if(s){const t=s.getTagCompound();o.push([i,U(s.getUnlocalizedName()),s.stackSize,t?U(t.toString()):''])}}return JSON.stringify(o)})()`;
 console.log('server NBT:',await wev(rd));
 console.log('client NBT:',await page.evaluate(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const s=ModAPI.player.inventory.mainInventory[0];const t=s&&s.getTagCompound();return t?U(t.toString()):'none'}));
 process.exit(0)})();
