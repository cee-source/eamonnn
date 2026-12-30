(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 const click=async(x,y,o={})=>{await page.mouse.move(x,y);await sleep(150);await page.mouse.down(o);await sleep(120);await page.mouse.up(o);await sleep(400)};
 await click(327,291); await click(350,167); await click(345,291); await click(368,167);
 console.log(await H.shot('s1f_a'));
 await page.keyboard.down('Shift'); await click(443,184); await page.keyboard.up('Shift'); await sleep(500);
 console.log(await H.shot('s1f_b')); process.exit(0)})();
