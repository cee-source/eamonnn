(async()=>{const H=await require('./h.js')(); const {page,cmd,sleep}=H;
 await cmd('/brewcheck',3000); await cmd('/brewing',2000);
 console.log(JSON.stringify(await H.tail(9),null,1)); console.log(H.logs.slice(-20));
 process.exit(0)})();
