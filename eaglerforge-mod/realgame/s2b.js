(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 const click=async(x,y,o={})=>{await page.mouse.move(x,y);await sleep(150);await page.mouse.down(o);await sleep(120);await page.mouse.up(o);await sleep(400)};
 await click(327,291); await click(374,194); await click(471,291); await click(398,167);
 console.log(await H.shot('s2b')); await page.keyboard.press('Escape');
 for(let t=0;t<=80;t+=10){console.log('t='+t); await sleep(10000);} 
 process.exit(0)})();
