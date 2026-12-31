// helpers for report 3: const H=await require('./h.js')(); H.page, H.wev (worker eval), H.cmd, H.tail(n), H.shot(name)
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
module.exports=async function(){
 const B=await require('./bw.js')(); const {page,M,wev,logs,c,W}=B;
 const tail=n=>page.evaluate(n=>{const c=ModAPI.mc.ingameGUI.persistantChatGUI.chatLines,o=[];for(let i=0;i<Math.min(n,c.size());i++){const t=c.get(i).getChatComponent().getUnformattedText();o.push(typeof t==='string'?t:String(ModAPI.util.unstr(t.getRef?t.getRef():t)))}return o},n);
 const cmd=async(s,w=1500)=>{await M.cmd(page,s);await sleep(w)};
 const shot=async n=>{await page.screenshot({path:'/tmp/shots/'+n+'.png'});return '/tmp/shots/'+n+'.png'};
 return {...B,tail,cmd,shot,sleep};
};
module.exports.rdInv=`(()=>{const U=x=>{try{return x==null?null:typeof x==='string'?x:String(ModAPI.util.unstr(x.getRef?x.getRef():x))}catch(e){return 'ERR'}};const p=ModAPI.server.serverConfigManager.playerEntityList.get(0);const o=[];for(let i=0;i<9;i++){const s=p.inventory.getStackInSlot(i);if(s){const t=s.getTagCompound();o.push([i,U(s.getUnlocalizedName()),s.getItemDamage(),s.stackSize,t?U(t.toString()):''])}}return JSON.stringify(o)})()`;
