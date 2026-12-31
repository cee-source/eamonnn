(async()=>{const H=await require('./h.js')();
 console.log('workers',H.W.length);
 console.log(JSON.stringify(await H.tail(12),null,1));
 console.log(await H.page.evaluate(()=>JSON.stringify({mods:[...document.querySelectorAll('script[data-ismod]')].map(s=>[s.getAttribute('data-hash'),s.src.length]),v:ModAPI.mc.thePlayer!=null})));
 await H.shot('s0'); process.exit(0)})();
