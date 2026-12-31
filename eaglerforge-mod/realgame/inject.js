// usage: node inject.js redsteel.js  -> evals the mod source (copy) in the running page, like a loader would
const L=require('./lib.js'),fs=require('fs');(async()=>{const {page}=await L.connect();const f=process.argv[2];
 await page.evaluate(s=>{(0,eval)(s)},fs.readFileSync(L.REPO+f,'utf8')+'\n//# sourceURL='+f+'\n');console.log('injected',f);process.exit(0)})();
