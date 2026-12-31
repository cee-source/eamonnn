(async()=>{const {chromium}=require('playwright');const H=await require('./h.js')();const {page,sleep}=H;
 await page.mouse.move(300,270);await sleep(200);await page.mouse.move(318,277);await sleep(1200);await H.shot('s3_tooltip');process.exit(0)})();
