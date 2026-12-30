(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 for(const pitch of [55,65,75]){
 await page.evaluate(p=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=p},pitch); await sleep(500);
 await page.mouse.click(400,225,{button:'right'}); await sleep(1500);
 const s=await page.evaluate(()=>{const s=ModAPI.mc.currentScreen;return s?String(s.constructor&&s.constructor.name)+'|'+Object.keys(s).length:null});
 console.log(pitch,s); if(s){console.log(await H.shot('s1b'));break}}
 process.exit(0)})();
