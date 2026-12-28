(async()=>{const {c,page,W,wev,logs,M}=await require('./bw.js')();
 console.log(await wev(`JSON.stringify({keys:Object.keys(ModAPI).filter(k=>/server|world|mc|items|reflect|util/i.test(k)),srv:ModAPI.server?Object.keys(ModAPI.server).slice(0,15):null,ded:ModAPI.dedicatedServer?Object.keys(ModAPI.dedicatedServer).slice(0,15):null,items:{potion:typeof ModAPI.items.potion,gd:typeof ModAPI.items.glowstone_dust}})`));
 console.log(await wev(`typeof ModAPI.hooks.methods.nmt_TileEntityBrewingStand_update`));
 process.exit(0)})();
