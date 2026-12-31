(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H; const rd=require('./h.js').rdInv;
 const sel=n=>page.evaluate(n=>{ModAPI.player.inventory.currentItem=n},n);
 await cmd('/clear @p'); await cmd('/give @p potion 1 8201'); await sel(0); await sleep(400);
 console.log('before',await wev(rd));
 await cmd('/brewlevel 1000000',2000); console.log((await H.tail(1)).join('\n'));
 console.log('after',await wev(rd));
 console.log('client NBT:',await page.evaluate(()=>{const U=x=>String(ModAPI.util.unstr(x.getRef?x.getRef():x));const s=ModAPI.player.inventory.mainInventory[0];const t=s&&s.getTagCompound();return t?U(t.toString()):'none'}));
 await cmd('/brewcheck',3000); console.log((await H.tail(4)).reverse().join('\n'));
 process.exit(0)})();
