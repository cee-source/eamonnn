const V=require('../villagetown.js');
const L=V.makeLayout({x:0,y:64,z:0},'full'); const gy=L.gy;
let bad=0,checked=0,tooLong=0;
function apply(cmds,world){
  for(const s of cmds){
    if(s.length>100) tooLong++;
    const t=s.trim().split(/\s+/);
    if(t[0]==='/fill'){
      const [x1,y1,z1,x2,y2,z2]=t.slice(1,7).map(Number), b=t[7], mode=t[9]||'replace';
      const lo=[Math.min(x1,x2),Math.min(y1,y2),Math.min(z1,z2)], hi=[Math.max(x1,x2),Math.max(y1,y2),Math.max(z1,z2)];
      for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++){
        const edge=x===lo[0]||x===hi[0]||y===lo[1]||y===hi[1]||z===lo[2]||z===hi[2];
        if(mode==='hollow') world.set(x+','+y+','+z, edge?b:'air'); else world.set(x+','+y+','+z,b);
      }
    } else if(t[0]==='/setblock'){ world.set(t.slice(1,4).join(','), t[4]); }
  }
}
const passable=b=>!b||b==='air'||b==='torch'||b==='wooden_door'; // doors are walk-through once opened
for(const u of L.units){
  if(u.kind!=='house'&&u.kind!=='shop'&&u.kind!=='landmark')continue;
  const world=new Map();
  apply(V.renderAll(V.unitCommands(L,u,{}),null).out,world);
  // find the door: wooden_door at gy+1 with another at gy+2 above it
  let door=null; for(const [k,v] of world){ if(v==='wooden_door'){ const [x,y,z]=k.split(',').map(Number); if(y===gy+1&&world.get(x+','+(gy+2)+','+z)==='wooden_door'){door=[x,y,z];break;} } }
  checked++;
  if(!door){bad++; if(bad<4)console.log('NO DOOR',u.id,u.kind);continue;}
  const [dx,dy,dz]=door;
  const out=world.get(dx+','+dy+','+(dz+1)), inn=world.get(dx+','+dy+','+(dz-1)), inn2=world.get(dx+','+(dy+1)+','+(dz-1)), floor=world.get(dx+','+(dy-1)+','+(dz-1));
  const ok=passable(inn)&&passable(inn2)&&floor&&floor!=='air'&&passable(out);
  if(!ok){bad++; if(bad<4)console.log('BLOCKED',u.id,u.kind,{out,inn,inn2,floor});}
}
console.log(`checked ${checked} buildings, blocked/no-door: ${bad}, commands over 100 chars: ${tooLong}`);
