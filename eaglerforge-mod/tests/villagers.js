// Every villager must spawn in open air (two blocks high) on solid ground: a villager inside a block suffocates.
const assert=require('assert');
const V=require('../villagetown.js');
const {runCmd}=require('./worldsim.js');
const solidOk=b=>b&&b!=='air'&&b!=='torch'&&b!=='water';
for (const crowd of [0,1,3,6]) {
  const L=V.makeLayout({x:0,y:64,z:0},'town'), gy=L.gy, w=new Map(), spots=[];
  L.units.forEach(u=>V.renderAll(V.unitCommands(L,u,{hallBuilt:true,crowd}),null).out.forEach(c=>{ const m=c.match(/^\/summon Villager (-?[\d.]+) (-?[\d.]+) (-?[\d.]+)/); if(m) spots.push([Math.floor(+m[1]),+m[2],Math.floor(+m[3]),c]); else runCmd(w,c,null,null); }));
  // the hall is built over the centre plot: its interior must stay villager-free (no spot may be inside it)
  const hr=L.hallRect; let bad=[], inHall=0, dup=new Set(), dups=0;
  for(const [x,y,z,c] of spots){
    const feet=w.get(x+','+y+','+z), head=w.get(x+','+(y+1)+','+z), ground=w.get(x+','+(y-1)+','+z);
    if(x>=hr.x0&&x<=hr.x1&&z>=hr.z0&&z<=hr.z1) inHall++;
    if((feet&&feet!=='air')||(head&&head!=='air')||!solidOk(ground)) bad.push(c+'  feet='+feet+' head='+head+' ground='+ground);
    const k=x+','+z+','+y; if(dup.has(k)) dups++; dup.add(k);
  }
  console.log('villagers per house '+crowd+': total villagers in the village',spots.length,'| in open air on ground:',spots.length-bad.length,'| stacked on the same block:',dups,'| inside the hall area:',inHall);
  if(bad.length) console.log('   first problems:\n   '+bad.slice(0,6).join('\n   '));
  assert.strictEqual(bad.length,0,'every villager spawns in open air on solid ground');
  assert.strictEqual(inHall,0); assert.strictEqual(dups,0,'no two villagers on the same block');
  if(crowd===0) assert(spots.length>=14,'shopkeepers and named villagers remain'); 
}
console.log('VILLAGERS SPAWN SAFELY: PASSED');
