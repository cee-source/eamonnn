(async()=>{const H=await require('./h.js')();const {wev}=H;
 console.log(await wev(`JSON.stringify(self.__dmg.map(x=>[x[0],typeof x[1],typeof x[2]=='number'?x[2]:String(x[2]).slice(0,30)]))`));process.exit(0)})();
