(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 console.log('attr',await wev(`(()=>{try{const p=ModAPI.server.serverConfigManager.playerEntityList.get(0);const S=ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes");const k=Object.keys(S.staticVariables||{});const ad=S.staticVariables.attackDamage;const inst=p.getEntityAttribute(ad);return JSON.stringify({keys:k.slice(0,12),val:inst.getAttributeValue(),base:inst.getBaseValue()})}catch(e){return 'ERR '+String(e).slice(0,200)}})()`));
 await cmd('/gamerule doDaylightCycle false'); await cmd('/time set 18000');
 await cmd('/kill @e[type=Zombie]'); await sleep(500);
 await cmd('/summon Zombie 12.5 71 -2.5 {NoAI:1b,Health:100f}',2500); await wev('self.__dmg2.length=0');
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=5}); await sleep(800);
 console.log('screen',await page.evaluate(()=>ModAPI.mc.currentScreen?'open':'none'), await page.evaluate(()=>ModAPI.mc.objectMouseOver&&ModAPI.mc.objectMouseOver.entityHit?'entity':'no entity'));
 await page.mouse.move(400,225); await page.mouse.down(); await sleep(150); await page.mouse.up(); await sleep(1500);
 console.log('hand hit with strength 1e6:',await wev('JSON.stringify(self.__dmg2)'));
 // jump
 const y0=await page.evaluate(()=>ModAPI.player.posY);
 await page.keyboard.down('Space'); await sleep(300); const y1=await page.evaluate(()=>ModAPI.player.posY); await page.keyboard.up('Space'); await sleep(1500);
 console.log('jump: y before',y0,'during',y1,'after',await page.evaluate(()=>ModAPI.player.posY));
 await H.shot('s5c'); process.exit(0)})();
