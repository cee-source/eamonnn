const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M}=await require('./bw.js')();
 await M.cmd(page,'/give @p potion 1 8235 {CustomPotionEffects:[{Id:8,Amplifier:4,Duration:1800}]}');await sleep(1200);
 await page.evaluate(()=>{ModAPI.player.inventory.currentItem=0});await sleep(300);
 await page.mouse.move(400,225); await page.mouse.down({button:'right'}); await sleep(3200); await page.mouse.up({button:'right'}); await sleep(1200);
 console.log(JSON.stringify(await page.evaluate(()=>{const o={};const p=ModAPI.player;try{o.held=String(ModAPI.util.unstr(p.inventory.getCurrentItem().getDisplayName().getRef?p.inventory.getCurrentItem().getDisplayName().getRef():p.inventory.getCurrentItem().getDisplayName()))}catch(e){o.held='none/'+String(e).slice(0,50)}
  try{const m=p.activePotionsMap;o.mapType=typeof m;const ks=m.keySet?m.keySet():null;o.keys=ks?ks.size():null;const w=ModAPI.util.wrap(m.getRef?m.getRef():m);const vs=w.values();const it=vs.iterator();const a=[];while(it.hasNext()){const e=it.next();a.push({id:e.potionID,amp:e.amplifier,dur:e.duration})}o.effects=a}catch(e){o.mapErr=String(e).slice(0,120)}
  return o})));process.exit(0)})();
