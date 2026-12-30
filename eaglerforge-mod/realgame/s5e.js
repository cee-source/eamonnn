(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 console.log(await wev(`(()=>{const p=ModAPI.server.serverConfigManager.playerEntityList.get(0);const S=ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes");const ad=S.staticVariables.attackDamage;const ra=ad.getRef?ad.getRef():ad;ra.$maximumValue=1e300;const inst=p.getEntityAttribute(ad);const o={};try{inst.setBaseValue(inst.getAttributeBaseValue?inst.getAttributeBaseValue():2)}catch(e){o.setErr=String(e).slice(0,80)};o.val=inst.getAttributeValue();return JSON.stringify(o)})()`));
 await sleep(500);
 await wev('self.__dmg2.length=0');
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=5}); await sleep(500);
 await page.mouse.move(400,225); await page.mouse.down(); await sleep(150); await page.mouse.up(); await sleep(1500);
 console.log('hit:',await wev('JSON.stringify(self.__dmg2)'));
 process.exit(0)})();
