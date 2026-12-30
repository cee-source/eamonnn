// usage: node bootu.js brewing.js,realm.js,redsteel.js  -> mods stored as web@http://127.0.0.1:8001/<n>?v=12 (URL mods like the user's)
const L=require('./lib.js');
(async()=>{const {b,page}=await L.connect(); const mods=(process.argv[2]||'').split(',').filter(Boolean);
 const url='http://localhost:8000/processed.html';
 await page.goto(url,{waitUntil:'load'});
 await page.waitForFunction(()=>typeof addMod==='function',null,{timeout:120000});
 await page.evaluate(async()=>{await resetMods()});
 for(const m of mods) await page.evaluate(async n=>{await addMod('http://127.0.0.1:8001/'+n+'?v=12')},m);
 console.log('mods:',await page.evaluate(()=>getMods()));
 // reuse enterWorld's menu part: seedMods would reset, so replicate with a no-op seed
 L.seedMods=async()=>{};
 const t=Date.now(); await L.enterWorld(page,url,[],'inworld_url'); console.log('in world after',(Date.now()-t)/1000,'s'); process.exit(0);})();
