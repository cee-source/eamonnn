(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H; const rd=require('./h.js').rdInv;
 const sel=n=>page.evaluate(n=>{ModAPI.player.inventory.currentItem=n},n);
 await cmd('/clear @p'); await cmd('/give @p iron_sword 1 0 {ench:[{id:16,lvl:2},{id:34,lvl:3}]}'); await sel(0); await sleep(400);
 console.log('before',await wev(rd));
 await cmd('/brewlevel 1000000',2000); console.log((await H.tail(2)).join('\n'));
 console.log('after',await wev(rd));
 // knockback with limits ON
 await cmd('/clear @p'); await cmd('/give @p iron_sword'); await sel(0); await sleep(400);
 await cmd('/brewlevel knockback 1000',2000); console.log((await H.tail(1)).join('\n')); console.log(await wev(rd));
 await cmd('/brewlimits off',2000); console.log((await H.tail(1)).join('\n'));
 await cmd('/brewlevel knockback 1000',2000); console.log((await H.tail(1)).join('\n')); console.log(await wev(rd));
 await cmd('/brewlimits',2000); console.log((await H.tail(1)).join('\n'));
 await cmd('/brewlimits on',2000); console.log((await H.tail(1)).join('\n'));
 // odd inputs
 await cmd('/brewlevel foo 5',1500); console.log('foo:',(await H.tail(1)).join('\n').slice(0,200));
 await cmd('/clear @p'); await sleep(500); await cmd('/brewlevel 5',1500); console.log('empty hand:',(await H.tail(1)).join('\n'));
 await cmd('/give @p iron_sword'); await sel(0); await sleep(400); await cmd('/brewlevel 5',1500); console.log('plain sword /brewlevel 5:',(await H.tail(1)).join('\n'));
 process.exit(0)})();
