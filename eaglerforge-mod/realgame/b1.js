const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {c,page,W,wev,logs,M}=await require('./bw.js')(); console.log('workers',W.length);
 console.log('boxes',await page.evaluate(()=>[...document.querySelectorAll('div')].map(d=>d.innerText).filter(t=>/Brewing/.test(t)).slice(0,2)));
 await M.cmd(page,'/brewing'); await sleep(2500); await M.cmd(page,'/brewcheck'); await sleep(2500);
 console.log('CHAT',JSON.stringify((await M.chatSince(page,0)).map(x=>x[1].replace(/\u00a7./g,''))));
 console.log('GUI',JSON.stringify(await page.evaluate(()=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<Math.min(8,c.size());i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))};return o})));
 console.log('WORKERLOGS',JSON.stringify(logs.filter(l=>/Brewing|brew/i.test(l)).slice(0,20)));
 console.log('keys',await wev(`(()=>{const H=ModAPI.hooks.methods;return JSON.stringify(Object.keys(H).filter(k=>/BrewingStand|_ItemPotion_|PotionHelper/.test(k)))})()`));
 process.exit(0)})();
