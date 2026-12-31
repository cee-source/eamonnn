// usage: node patch.js <game.html> <outdir>
const {chromium}=require('playwright');
(async()=>{
  const [,,src,outdir]=process.argv;
  const b=await chromium.launch(); const ctx=await b.newContext({acceptDownloads:true});
  const p=await ctx.newPage();
  p.on('console',m=>console.log('[page]',m.text().slice(0,200)));
  p.on('requestfailed',r=>console.log('[reqfail]',r.url()));
  await p.goto('https://eaglerforge.github.io/EaglerForgeInjector/',{waitUntil:'load'});
  await p.screenshot({path:outdir+'/injector.png'});
  console.log(await p.evaluate(()=>[...document.querySelectorAll('input,button,select')].map(e=>e.tagName+':'+e.type+':'+(e.id||e.name)+':'+(e.value||e.textContent).slice(0,40)+':'+e.checked).join('\n')));
  await p.setInputFiles('input[type=file]',src);
  const dl=p.waitForEvent('download',{timeout:900000});
  await p.click('#giveme');
  let last='';
  const t=setInterval(async()=>{try{const x=await p.evaluate(()=>document.body.innerText.match(/(Awaiting|Done|Error|[A-Z][a-z]+ing)[^\n]*/g)?.slice(0,3).join(' | '));if(x!==last){last=x;console.log('status:',x)}}catch(e){}},5000);
  const d=await dl; clearInterval(t);
  await d.saveAs(outdir+'/processed.html'); console.log('saved',d.suggestedFilename());
  await b.close();
})();
