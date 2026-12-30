(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 console.log(await page.evaluate(()=>{const p=ModAPI.player;return JSON.stringify([p.posX,p.posY,p.posZ,p.rotationYaw,p.rotationPitch,String(ModAPI.mc.objectMouseOver&&ModAPI.mc.objectMouseOver.blockPos&&ModAPI.mc.objectMouseOver.blockPos.getX&&[ModAPI.mc.objectMouseOver.blockPos.getX(),ModAPI.mc.objectMouseOver.blockPos.getY(),ModAPI.mc.objectMouseOver.blockPos.getZ()])])}));
 console.log(await H.shot('s1c')); process.exit(0)})();
