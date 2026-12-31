// Brewing proof: several stands in parallel, dump slots every 10 s. usage: node b8.js <seconds>
const fs=require('fs'); const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M,wev,logs}=await require('./bw.js')();
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor);
 await wev(`(()=>{const H=ModAPI.hooks.methods,k='nmt_TileEntityBrewingStand_update';if(self.__capt2)return;self.__capt2=1;self.__stands=new Map();const o=H[k];H[k]=function($this){try{const p=ModAPI.util.wrap($this).getPos();self.__stands.set(p.getX()+','+p.getZ(),$this)}catch(e){self.__standErr=String(e)}return o.apply(this,arguments)}})()`);
 const cases=[
  ['1 leaping I + 3 dust','{Items:[{Slot:0b,id:373,Count:1b,Damage:8203s},{Slot:3b,id:348,Count:3b}]}'],
  ['2 water bottle + 1 dust','{Items:[{Slot:0b,id:373,Count:1b,Damage:0s},{Slot:3b,id:348,Count:1b}]}'],
  ['3 awkward + 1 dust','{Items:[{Slot:0b,id:373,Count:1b,Damage:16s},{Slot:3b,id:348,Count:1b}]}'],
  ['4 regeneration + redstone','{Items:[{Slot:0b,id:373,Count:1b,Damage:8193s},{Slot:3b,id:331,Count:1b}]}'],
  ['5 fire resistance + 2 dust','{Items:[{Slot:0b,id:373,Count:1b,Damage:8195s},{Slot:3b,id:348,Count:2b}]}'],
  ['6 splash regeneration + 2 dust','{Items:[{Slot:0b,id:373,Count:1b,Damage:16385s},{Slot:3b,id:348,Count:2b}]}'],
  ['7 three leaping + 1 dust','(replaceitem x4)'],
  ['8 amplifier-127 custom regen + 1 dust','(replaceitem)']];
 const stands=[]; await M.cmd(page,'/gamerule sendCommandFeedback false');
 for(let i=0;i<cases.length;i++){const X=px+3+i*2,Y=py,Z=pz+3; await M.cmd(page,`/setblock ${X} ${Y} ${Z} brewing_stand`); await sleep(700); stands.push([X,Y,Z]);}
 const tail=()=>page.evaluate(()=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<2;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o});
 await M.cmd(page,'/gamerule sendCommandFeedback true');
 for(let i=0;i<cases.length;i++){if(cases[i][1].startsWith('(')){continue} const [X,Y,Z]=stands[i]; const cmd=`/blockdata ${X} ${Y} ${Z} ${cases[i][1]}`; if(cmd.length>100)console.log('TOO LONG',i,cmd.length); await M.cmd(page,cmd); await sleep(700);}
 {const [X,Y,Z]=stands[6]; for(const sl of [0,1,2]){await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.${sl} 373 1 8203`);await sleep(600);} await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.3 348 1`);await sleep(600);console.log('case7 feedback',JSON.stringify(await tail()))}
 {const [X,Y,Z]=stands[7]; // 8: custom potion Amplifier 127 + 1 dust (replaceitem keeps commands short)
  await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.0 373 1 8193 {CustomPotionEffects:[{Id:10b,Amplifier:127b,Duration:900}]}`); await sleep(700);
  await M.cmd(page,`/replaceitem block ${X} ${Y} ${Z} slot.container.3 348 1`); await sleep(700); console.log('case8 feedback',JSON.stringify(await tail()));}
 const dump=`(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const out={};
  for(const [k,$t] of self.__stands){const te=ModAPI.util.wrap($t);const o=[];for(let i=0;i<4;i++){const s=te.getStackInSlot(i);if(!s){o.push(null);continue}let tag='';try{const t=s.getTagCompound();tag=t?U(t.toString()):''}catch(e){tag='ERR'}o.push([s.getItemDamage(),s.stackSize,tag.slice(0,230)])}out[k]={bt:te.getField(0),o}}return JSON.stringify(out)})()`;
 const T=+process.argv[2]||110; const rows=[]; const t0=Date.now();
 for(let t=0;t<=T;t+=10){const d=JSON.parse(await wev(dump)); rows.push({t,d}); console.log('t='+t); stands.slice(0,8).forEach((s,i)=>{const e=d[(s[0])+','+s[2]];console.log('  ',cases[i][0],'|',e?JSON.stringify(e.o).replace(/CustomPotionEffects/g,'CPE').slice(0,260):'(stand not seen)')}); await sleep(10000-(Date.now()-t0-t*1000)%10000);}
 await M.cmd(page,'/brewcheck'); await sleep(2500);
 const chk=await page.evaluate(()=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<4;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o}); console.log('BREWCHECK',JSON.stringify(chk));
 fs.writeFileSync('results/'+(process.env.OUT||'brew_proof')+'.json',JSON.stringify({cases:cases.map(c=>c[0]),rows,brewcheck:chk,workerBrewLogs:logs.filter(l=>/Brewing/.test(l)).slice(-10)},null,1));process.exit(0)})();
