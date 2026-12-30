(async()=>{const H=await require('./h.js')();const {page}=H;
 console.log(JSON.stringify(await page.evaluate(()=>{const plain=t=>String(t).replace(/\u00a7./g,'');const raw=x=>x&&typeof x.getRef==='function'?x.getRef():x;const jstr=x=>{try{if(x==null)return '';const r=raw(x);return typeof r==='string'?r:String(ModAPI.util.unstr(r))}catch(e){return ''}};
 const compText=c=>{try{return plain(jstr(ModAPI.util.wrap(raw(c)).getUnformattedText()))}catch(e){return ''}};
 const gui=ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI);const lines=gui.chatLines;const n=lines.size(),out=[];for(let i=0;i<n&&i<16;i++){out.push(compText(lines.get(i).getChatComponent()).slice(0,70))}return out.reverse()}),null,1));
 process.exit(0)})();
