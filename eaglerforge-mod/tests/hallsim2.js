const assert=require('assert');
const V=require('../villagetown.js');
const L=V.makeLayout({x:0,y:64,z:0},'small'); const gy=L.gy;
function fillApply(w,[x1,y1,z1,x2,y2,z2],b,mode){
  const lo=[Math.min(x1,x2),Math.min(y1,y2),Math.min(z1,z2)],hi=[Math.max(x1,x2),Math.max(y1,y2),Math.max(z1,z2)];
  for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
    const e=x===lo[0]||x===hi[0]||y===lo[1]||y===hi[1]||z===lo[2]||z===hi[2], k=x+','+y+','+z;
    if(mode==='keep'){ if(!w.has(k)||w.get(k)==='air')w.set(k,b); } else if(mode==='hollow') w.set(k,e?b:'air'); else w.set(k,b);
  }
}
function runCmd(w,text,base){ // text: with or without leading slash; base=[x,y,z] for '~'
  const t=text.replace(/^\//,'').trim().split(/\s+/); const rc=(tok,i)=>tok.startsWith('~')?base[i]+(tok.length>1?Number(tok.slice(1)):0):Number(tok);
  if(t[0]==='fill'){ fillApply(w,[rc(t[1],0),rc(t[2],1),rc(t[3],2),rc(t[4],0),rc(t[5],1),rc(t[6],2)],t[7],t[9]||'replace'); }
  else if(t[0]==='setblock'){ w.set(rc(t[1],0)+','+rc(t[2],1)+','+rc(t[3],2),t[4]); }
}
const h=V.hallCommands(L);
console.log('hall: ',h.cmds.length,'commands |',h.blocksUsed,'command blocks | buildings built completely:',h.names.join(', '),'| skipped units:',h.skipped);
assert(h.cmds.every(c=>c.length<=100),'every hall command fits in 100 characters');
// play the hall: chat commands in order; a redstone block fires the command block next to it
const W1=new Map(), cbText=new Map();
for(const c of h.cmds){
  const m=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) command_block 0 replace \{Command:"(.*)"\}$/);
  if(m){ W1.set(m[1]+','+m[2]+','+m[3],'command_block'); cbText.set(m[1]+','+m[2]+','+m[3],m[4]); continue; }
  const r=c.match(/^\/setblock (-?\d+) (-?\d+) (-?\d+) redstone_block$/);
  if(r){ W1.set(r[1]+','+r[2]+','+r[3],'redstone_block'); const key=(Number(r[1])-1)+','+r[2]+','+r[3]; if(cbText.has(key)) runCmd(W1,cbText.get(key),[Number(r[1])-1,Number(r[2]),Number(r[3])]); continue; }
  runCmd(W1,c,[0,0,0]);
}
let cb=0,rs=0,paired=0; for(const [k,v] of W1){ if(v==='command_block'){cb++; const [x,y,z]=k.split(',').map(Number); if(W1.get((x+1)+','+y+','+z)==='redstone_block')paired++;} if(v==='redstone_block')rs++; }
console.log('hall blocks: command blocks',cb,'| redstone',rs,'| paired',paired);
assert(cb===h.blocksUsed&&rs===h.blocksUsed&&paired===cb);
// compare every built unit with what the lazy builder would place
let missing=0, checked=0;
for(const id of h.units){
  const u=L.byId[id], W2=new Map();
  V.renderAll(V.unitCommands(L,u,{hallBuilt:true}),null).out.forEach(c=>{ if(!/^\/summon/.test(c)) runCmd(W2,c,[0,0,0]); });
  let um=0,n=0;
  for(const [k,v] of W2){ if(v==='air'||v==='standing_sign')continue; n++; if(W1.get(k)!==v){ um++; console.log('      differs at',k,'expected',v,'got',W1.get(k)); } }
  checked+=n; missing+=um;
  console.log('  ',id,u.kind.padEnd(8),(u.lm?u.lm.name:'').padEnd(10),'blocks the builder places:',String(n).padStart(4),'| missing or different after the hall:',um);
}
console.log('TOTAL differences:',missing,'of',checked);
assert.strictEqual(missing,0);
console.log('HALL BUILDS WHOLE BUILDINGS: PASSED');
