(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 await cmd('/setblock 9 71 -2 air');
 await page.evaluate(p=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=p},38); await sleep(700);
 console.log(await page.evaluate(()=>{const o=ModAPI.mc.objectMouseOver;const b=o&&o.blockPos;return b?[b.getX(),b.getY(),b.getZ()]:null}));
 await page.mouse.click(400,225,{button:'right'}); await sleep(1500);
 console.log(await H.shot('s1e')); process.exit(0)})();
