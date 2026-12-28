const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M,logs}=await require('./bw.js')();
 await M.cmd(page,'/brewcheck'); await sleep(2500);
 console.log(JSON.stringify(await page.evaluate(()=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<5;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o}),null,1));
 console.log('worker logs',JSON.stringify(logs.slice(-8)));process.exit(0)})();
