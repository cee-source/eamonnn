(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 await cmd('/give @p potion 1 8193'); await cmd('/setblock 9 71 -1 brewing_stand');
 await page.evaluate(p=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=p},38); await sleep(700);
 await page.mouse.click(400,225,{button:'right'}); await sleep(1500);
 console.log(await H.shot('s2a')); process.exit(0)})();
