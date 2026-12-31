(async()=>{const {wev}=await require('./bw.js')();
 console.log(await wev(`(()=>{const te=ModAPI.util.wrap(self.__stand);const s=te.getStackInSlot(0);const w=ModAPI.util.wrap(s);const o={direct:typeof s.getUnlocalizedName,doubleWrap:typeof w.getUnlocalizedName,wrapIsSame:w===s,sRefType:typeof s.getRef};
   try{const r=s.getRef?s.getRef():null;o.rawKeys=r?Object.keys(r).slice(0,5):null;const w2=ModAPI.util.wrap(r);o.wrapRaw=typeof w2.getUnlocalizedName}catch(e){o.err=String(e)}
   o.items={potionitem:typeof ModAPI.items.potionitem,glow:typeof ModAPI.items.glowstone_dust,eq:s.getItem()===ModAPI.items.potionitem};
   try{o.getEffectsKeys=Object.keys(ModAPI.items.potionitem).filter(k=>/getEffects/.test(k))}catch(e){}
   try{const pc=ModAPI.reflect.getClassById("net.minecraft.potion.PotionHelper");o.phStatic=Object.keys(pc.staticMethods).filter(k=>/getPotionEffects/.test(k));const r8=pc.staticMethods.getPotionEffects.method(8203,0);const l=ModAPI.util.wrap(r8);o.ph8203=l.size()}catch(e){o.phErr=String(e).slice(0,120)}
   return JSON.stringify(o)})()`));process.exit(0)})();
