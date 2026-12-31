(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 await page.keyboard.down('e'); await sleep(150); await page.keyboard.up('e'); await sleep(1000);
 console.log('screen',await page.evaluate(()=>ModAPI.mc.currentScreen?'open':'none'));
 await wev('self.__dmg2.length=0');
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=0}); await sleep(800);
 for(let i=0;i<2;i++){await page.mouse.move(400,225); await page.mouse.down(); await sleep(150); await page.mouse.up(); await sleep(1200);}
 console.log(await wev('JSON.stringify(self.__dmg2)'));
 await H.shot('s3j'); process.exit(0)})();
