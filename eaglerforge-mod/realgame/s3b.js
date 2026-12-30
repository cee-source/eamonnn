(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep,wev}=H;
 await page.mouse.move(400,225); await page.keyboard.down('e'); await sleep(150); await page.keyboard.up('e'); await sleep(1500);
 console.log(await page.evaluate(()=>{const s=ModAPI.mc.currentScreen;return s?s.constructor.name:'null'}));
 await H.shot('s3b_inv0'); process.exit(0)})();
