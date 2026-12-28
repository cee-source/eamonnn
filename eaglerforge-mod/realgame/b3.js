const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {c,page,W,wev,logs,M}=await require('./bw.js')();
 if(process.env.NOPLACE===undefined){}
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor);
 const X=px+2,Y=py,Z=pz; console.log('stand at',X,Y,Z);
 console.log('items potion-ish',await wev(`JSON.stringify(Object.keys(ModAPI.items).filter(k=>/potion|dust|glow/i.test(k)))`));
 await wev(`(()=>{const H=ModAPI.hooks.methods,k='nmt_TileEntityBrewingStand_update';if(self.__capt)return;self.__capt=1;const o=H[k];H[k]=function($this){self.__stand=$this;self.__calls=(self.__calls||0)+1;return o.apply(this,arguments)}})()`);
 if(!process.env.KEEP){ await M.cmd(page,`/setblock ${X} ${Y} ${Z} brewing_stand`); await sleep(1500);
 await M.cmd(page,process.env.ITEMS?`/blockdata ${X} ${Y} ${Z} ${process.env.ITEMS}`:`/blockdata ${X} ${Y} ${Z} {Items:[{Slot:0b,id:373,Count:1b,Damage:8203s},{Slot:3b,id:348,Count:3b}]}`); await sleep(1500);}
 const dump=`(()=>{try{let te=self.__stand?ModAPI.util.wrap(self.__stand):null;if(!te)return 'NO STAND';const o=[];
   const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};
   for(let i=0;i<4;i++){const s=te.getStackInSlot(i);if(!s){o.push(null);continue}let tag='';try{const t=s.getTagCompound();tag=t?U(t.toString()):''}catch(e){tag='ERR '+e}o.push({n:U(s.getUnlocalizedName?s.getUnlocalizedName():''),dmg:s.getItemDamage(),cnt:s.stackSize,tag:tag.slice(0,200)})}
   let bt='?';try{bt=te.getField(0)}catch(e){}return JSON.stringify({bt,calls:self.__calls,o})}catch(e){return 'ERR '+e+' '+(e.stack||'').slice(0,200)}})()`;
 for(let i=0;i<+(process.env.N||22);i++){console.log(i*5,'s',await wev(dump)); await sleep(5000);}
 console.log('WORKERLOGS',JSON.stringify(logs.filter(l=>/Brewing/i.test(l)).slice(-10)));
 await M.cmd(page,'/brewcheck'); await sleep(2000);
 console.log(JSON.stringify(await page.evaluate(()=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<4;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o})));
 process.exit(0)})();
