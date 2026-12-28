const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{const {page,M}=await require('./bw.js')();
 const [px,py,pz]=(await page.evaluate(()=>[ModAPI.player.posX,ModAPI.player.posY,ModAPI.player.posZ])).map(Math.floor);const X=px+2,Y=py,Z=pz;
 const tail=n=>page.evaluate(n=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<n;i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o},n);
 await M.cmd(page,'/gamerule sendCommandFeedback true');
 for(const c of [`/setblock ${X} ${Y} ${Z} brewing_stand`,`/blockdata ${X} ${Y} ${Z} {Items:[{Slot:0b,id:"minecraft:potion",Count:1b,Damage:8203s},{Slot:3b,id:"minecraft:glowstone_dust",Count:3b,Damage:0s}]}`]){await M.cmd(page,c);await sleep(1500);console.log(c.slice(0,30),JSON.stringify(await tail(3)).slice(0,500));}
 process.exit(0)})();
