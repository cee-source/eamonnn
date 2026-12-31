(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 await page.keyboard.press('Escape'); await sleep(800);
 console.log(JSON.stringify(await page.evaluate(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const inv=ModAPI.player.inventory,o=[];for(let i=0;i<36;i++){const s=inv.mainInventory[i];if(s){let t='';try{const g=s.getTagCompound();t=g?U(g.toString()):''}catch(e){t='E'}o.push([i,U(s.getUnlocalizedName()),s.stackSize,t])}}return o})));
 process.exit(0)})();
