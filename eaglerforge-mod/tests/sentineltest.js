// Sentinels: every one must equal what the unit's own commands leave in the world; walls get 2, houses shell/floor/roof/door.
const assert=require('assert');
const V=require('../villagetown.js');
const {runCmd}=require('./worldsim.js');
const L=V.makeLayout({x:0,y:64,z:0},'town');
let withS=0, kinds={};
for(const u of L.units){
  const s=V.sentinelsFor(L,u,false), w=new Map();
  V.renderAll(V.unitCommands(L,u,{hallBuilt:false}),null).out.forEach(c=>runCmd(w,c,null,null));
  assert.ok(s.length<=8,u.id+' too many sentinels');
  for(const q of s){ assert.notStrictEqual(q.b,'air'); const got=w.get(q.x+','+q.y+','+q.z); if(q.b==='*solid*') assert.ok(got&&got!=='air',u.id+' keep-fill sentinel must not be air'); else assert.strictEqual(got,q.b,u.id+' sentinel '+JSON.stringify(q)+' is not what the unit leaves there'); }
  if(u.type==='wall'){ assert.strictEqual(s.length,2,u.id+' wall piece needs 2 sentinels'); assert.ok(s.every(q=>q.b==='cobblestone')); }
  if(u.kind==='house'||u.kind==='shop'||u.kind==='landmark'){ const bs=s.map(q=>q.b); assert.ok(bs.includes('wooden_door'),u.id+' door'); assert.ok(bs.includes('planks')&&s.length>=3,u.id+' floor/shell/roof'); assert.ok(s.length>=4&&s.length<=8,u.id+' wants 4 to 8'); assert.ok(bs.includes('*solid*'),u.id+' covers the underground gap fill (spot must not be air)'); }
  if(s.length) withS++; kinds[u.type+(u.kind||'')]=(kinds[u.type+(u.kind||'')]||0)+1;
}
assert.ok(withS>=L.units.length-2,'almost every unit has sentinels: '+withS+'/'+L.units.length);
assert.ok(V.blockMatches('planks','minecraft:planks')&&V.blockMatches('wooden_door','oak_door')&&!V.blockMatches('planks','air'));
console.log('SENTINELS: PASSED ('+withS+'/'+L.units.length+' units, '+JSON.stringify(kinds)+')');
