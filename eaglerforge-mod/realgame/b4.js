(async()=>{const {wev}=await require('./bw.js')();
 console.log(await wev(`(()=>{const raw=ModAPI.server.worldServers[0].loadedTileEntityList;const o={keys:Object.keys(raw).slice(0,10),ctor:raw.constructor&&raw.constructor.name};const w=ModAPI.util.wrap(raw);o.wkeys=Object.keys(w).slice(0,10);o.size=raw.size;o.sizeFn=typeof raw.size;const d=raw.data||raw.array;o.hasData=!!d;try{o.len=raw.size}catch(e){}o.data0=d&&d.length;return JSON.stringify(o)})()`));
 process.exit(0)})();
