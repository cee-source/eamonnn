(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H;
 console.log(await wev(`(()=>{const Hk=ModAPI.hooks.methods;self.__dmg2=[];const k='nme_EntityLivingBase_attackEntityFrom';const o=Hk[k];Hk[k]=function($this,src,amt){try{let dt='';try{dt=ModAPI.util.unstr(src.$damageType)}catch(e){dt='?'};let nm='';try{nm=String(ModAPI.util.unstr(ModAPI.util.wrap($this).getName()))}catch(e){nm='?'};self.__dmg2.push([nm,String(dt),amt])}catch(e){self.__dmgErr=String(e)}return o.apply(this,arguments)};return 'hooked2'})()`));
 await cmd('/kill @e[type=Zombie]'); await sleep(500);
 await cmd('/summon Zombie 12.5 71 -2.5 {NoAI:1b,PersistenceRequired:1b,Health:100f,Fire:-100s,ArmorItems:[{},{},{},{id:"minecraft:leather_helmet",Count:1b}]}',2500);
 await page.evaluate(()=>{ModAPI.player.rotationYaw=-90;ModAPI.player.rotationPitch=0;ModAPI.player.inventory.currentItem=0}); await sleep(800);
 await page.mouse.move(400,225); await page.mouse.click(400,225); await sleep(1500);
 console.log(await wev('JSON.stringify(self.__dmg2)'), await wev('String(self.__dmgErr)'));
 process.exit(0)})();
