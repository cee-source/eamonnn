(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 await cmd('/gamerule doDaylightCycle false'); await cmd('/time set 18000'); 
 await cmd('/kill @e[type=Zombie]'); await sleep(500);
 await cmd('/summon Zombie 12.5 71 -2.5 {NoAI:1b,Health:100f}',2500); await wev('self.__dmg2.length=0');
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=0}); await sleep(800);
 console.log(await page.evaluate(()=>{const o=ModAPI.mc.objectMouseOver;return o&&o.entityHit?'entity':'no entity'}));
 await H.shot('s3i');
 for(let i=0;i<2;i++){await page.mouse.move(400,225); await page.mouse.down(); await sleep(150); await page.mouse.up(); await sleep(1200);}
 console.log(await wev('JSON.stringify(self.__dmg2)'));
 process.exit(0)})();
