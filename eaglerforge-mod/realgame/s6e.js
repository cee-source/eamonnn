(async()=>{const H=await require('./h.js')();const {page,sleep}=H;
 await H.shot('s6e_after'); console.log('open:',await page.evaluate(()=>{const s=ModAPI.mc.currentScreen;return s?'screen':'none'}));
 await page.keyboard.down('Escape'); await sleep(100); await page.keyboard.up('Escape'); await sleep(800);
 console.log('after another Esc:',await page.evaluate(()=>ModAPI.mc.currentScreen?'screen':'none'));
 process.exit(0)})();
