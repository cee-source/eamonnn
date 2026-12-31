(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 for(const pitch of [38,42,46,50]){
 await page.evaluate(p=>{ModAPI.player.rotationYaw=0;ModAPI.player.rotationPitch=p},pitch); await sleep(700);
 console.log(pitch,await page.evaluate(()=>{const o=ModAPI.mc.objectMouseOver;const b=o&&o.blockPos;return b?[b.getX(),b.getY(),b.getZ()]:null}));}
 process.exit(0)})();
