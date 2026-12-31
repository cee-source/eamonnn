(async()=>{const {wev}=await require('./bw.js')();
 console.log(await wev(`(()=>{const o={};const pc=ModAPI.reflect.getClassById("net.minecraft.potion.PotionHelper");const r8=pc.staticMethods.getPotionEffects.method(8203,0);o.rawHasGetRef=typeof r8.getRef;const l=ModAPI.util.wrap(r8);o.size=l.size();const e=l.get(0);o.eHasGetRef=typeof e.getRef;o.eKeys=Object.keys(e).slice(0,8);o.eGetPotionID=typeof e.getPotionID;
   const raw=e.getRef?e.getRef():e;o.rawKeys=Object.keys(raw).slice(0,8);const w=ModAPI.util.wrap(raw);o.wrapRawGetPotionID=typeof w.getPotionID;o.wrapKeys=Object.keys(w).slice(0,8);
   o.protoFns=Object.getOwnPropertyNames(Object.getPrototypeOf(e)||{}).slice(0,10);
   try{o.fieldPotionID=e.potionID;o.fieldAmp=e.amplifier;o.fieldDur=e.duration}catch(x){o.fieldErr=String(x)}
   try{o.viaW=[w.getPotionID(),w.getAmplifier(),w.getDuration()]}catch(x){o.viaWErr=String(x).slice(0,80)}
   try{o.viaE=[e.getPotionID(),e.getAmplifier(),e.getDuration()]}catch(x){o.viaEErr=String(x).slice(0,80)}
   try{o.getPotionId=[typeof e.getPotionId, typeof w.getPotionId]}catch(x){}
   return JSON.stringify(o)})()`));process.exit(0)})();
