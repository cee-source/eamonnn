(async()=>{const H=await require('./h.js')();const {page}=H;
 console.log(JSON.stringify(await page.evaluate(()=>{const o={};const step=(n,f)=>{try{o[n]=f()}catch(e){o[n+'_ERR']=String(e&&e.message||e).slice(0,200)}};
  const gui=ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI);let cg;
  step('corr',()=>{cg=gui.getCorrective();return typeof cg+' '+Object.keys(cg).slice(0,10)});
  step('cgLines',()=>typeof cg.chatLines); step('cgSize',()=>cg.chatLines.size());
  step('line0',()=>{const cl=cg.chatLines.get(0);return Object.keys(cl).slice(0,10).join(',')+' | '+typeof cl.getChatComponent});
  step('text',()=>{const cl=cg.chatLines.get(0);const c=cl.getChatComponent();const w=ModAPI.util.wrap(c.getRef?c.getRef():c);const t=w.getUnformattedText();return typeof t+' '+(typeof t==='string'?t.slice(0,30):'obj')});
  return o})));
 process.exit(0)})();
