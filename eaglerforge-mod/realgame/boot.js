// usage: node boot.js realm.js,redsteel.js   (needs startbrowser.sh first). Boots game, creates world, leaves page in world.
const L=require('./lib.js');
(async()=>{const {b,page}=await L.connect(); const mods=(process.argv[2]||'').split(',').filter(Boolean);
 const t=Date.now(); await L.enterWorld(page,'http://localhost:8000/processed.html',mods,'inworld'); console.log('in world after',(Date.now()-t)/1000,'s'); process.exit(0);})();
