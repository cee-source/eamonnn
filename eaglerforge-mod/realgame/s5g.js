(async()=>{const H=await require('./h.js')();const {page,sleep,cmd,wev}=H; const rd=require('./h.js').rdInv;
 const sel=n=>page.evaluate(n=>{ModAPI.player.inventory.currentItem=n},n);
 for(const [name,give,lv] of [['jump boost','potion 1 8203','1000'],['instant health','potion 1 8197','1000'],['water bottle','potion 1 0','1000'],['regeneration 3 args','potion 1 8193','1000 30'],['splash strength','potion 1 16393','1000'],['speed max minutes','potion 1 8194','5000 max']]){
  await cmd('/clear @p'); await cmd('/give @p '+give); await sel(0); await sleep(400);
  await cmd('/brewlevel '+lv,2000);
  console.log('== '+name+' ('+give+' / '+lv+')'); console.log((await H.tail(1)).join('\n')); console.log(await wev(rd));}
 await cmd('/brewcheck',3000); console.log((await H.tail(4)).reverse().slice(1,2).join('\n'));
 process.exit(0)})();
