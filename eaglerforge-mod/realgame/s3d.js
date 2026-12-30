(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 await page.keyboard.press('Escape'); await sleep(800);
 console.log(await wev(`JSON.stringify(Object.keys(ModAPI.hooks.methods).filter(k=>/EntityLivingBase_(attackEntityFrom|damageEntity)|EntityPlayer_(attackTargetEntityWithCurrentItem|getHeldItem)|ItemPotion_onItemUseFinish|EntityPlayer_addPotion|EntityLivingBase_addPotionEffect/.test(k)))`));
 process.exit(0)})();
