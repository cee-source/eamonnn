(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 await wev('self.__dmg2.length=0');
 await cmd('/kill @e[type=Zombie]'); await sleep(500); await wev('self.__dmg2.length=0');
 await cmd('/summon Zombie 12.5 71 -2.5 {NoAI:1b,Health:100f,Fire:-100s}',2500); console.log(await H.tail(1));
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=0}); await sleep(800);
 console.log(await page.evaluate(()=>{const o=ModAPI.mc.objectMouseOver;return o&&o.entityHit?'entity':'no entity'}));
 await page.mouse.move(400,225); await page.mouse.click(400,225); await sleep(1500);
 console.log(await wev('JSON.stringify(self.__dmg2)'));
 process.exit(0)})();
