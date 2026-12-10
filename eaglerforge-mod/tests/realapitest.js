// Smoke test of the real-ModAPI part with a fake ModAPI: blockAt(), chatErrors(), the start probe and the hook.
const assert=require('assert');
const world=new Map([['10,64,10',4],['11,64,10',64]]);   // cobblestone, wooden_door
const chat=[]; // newest first, like GuiNewChat.chatLines
const posObj=(x,y,z)=>({getX:()=>x,getY:()=>y,getZ:()=>z,__pos:[x,y,z]});
const comp=t=>({getUnformattedText:()=>t,getRef(){return this;}});
const listObj=a=>({size:()=>a.length,get:i=>a[i]});
const handlers={}; const shown=[];
const methods={ nmcg_GuiNewChat_printChatMessage:function($this,c){ chat.unshift({getChatComponent:()=>comp(c.t)}); } };
const player={posX:10.5,posY:65,posZ:10.5};
const loadedChunk=(x,z)=>x>>4===0&&z>>4===0;
global.ModAPI={flavour:'injector',util:{str:s=>s,unstr:s=>s,wrap:o=>o,getIdFromBlock:b=>b.id},meta:{title(){},description(){},credits(){}},require(){},
  is_1_12:false,player,
  world:{getChunkFromBlockCoords:p=>({isEmpty:()=>!loadedChunk(p.__pos[0],p.__pos[2])}),getBlockState:p=>({getBlock:()=>({id:world.get(p.__pos.join(','))||0})}),getWorldInfo:()=>({getWorldName:()=>'w',getSpawnX:()=>0,getSpawnZ:()=>0})},
  javaClient:{$theWorld:{},$thePlayer:{},$ingameGUI:{$persistantChatGUI:{chatLines:listObj(chat),getCorrective(){return this;}}}},
  reflect:{getClassById:id=>id==='net.minecraft.util.BlockPos'?{constructors:[(a,b,c)=>posObj(a,b,c)]}:null},
  hooks:{methods},
  displayToChat:t=>{ shown.push(t); methods.nmcg_GuiNewChat_printChatMessage({}, {t}); },
  addEventListener:(n,f)=>{handlers[n]=f;}};
const els=[]; global.window={addEventListener(){}}; global.document={body:{appendChild(){}},createElement:()=>{const e={style:{},appendChild(){},addEventListener(){}}; els.push(e); return e;},getElementById:()=>null};
const lastReport=()=>{ const r=els.filter(e=>/^VILLAGETOWN REPORT/.test(e.textContent||'')); return r.length?r[r.length-1].textContent:''; };
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
require('../villagetown.js');
assert.ok(handlers.update&&handlers.sendchatmessage,'listeners registered');
// the game prints a command reply (through the hooked method, like the network handler does)
methods.nmcg_GuiNewChat_printChatMessage({}, {t:'Cannot place blocks outside of the world'});
const realNow=Date.now; let fake=realNow(); Date.now=()=>fake;
for(let i=0;i<5;i++){ handlers.update({}); fake+=1500; }       // 3 s probe delay passes
const probeLine=shown.find(l=>/block reading/.test(l)); assert.ok(probeLine,'probe says something: '+shown.join(' | '));
assert.ok(/block reading: yes/.test(probeLine)&&/chat reading: yes \(chat lines\)/.test(probeLine),probeLine);
// report: block reading sample + reply lines (the engine is created inside; ask it via the chat command)
let reportText=''; const ev={message:'/villagetown report',preventDefault:false}; handlers.sendchatmessage(ev); assert.strictEqual(ev.preventDefault,true);
reportText=lastReport(); assert.ok(/block reading: yes \(sample at your feet: cobblestone\)/.test(reportText),reportText.slice(0,900));
assert.ok(/Cannot place blocks outside of the world/.test(reportText),'reply line shown in report');
assert.ok(!/\| \[Villagetown chat check/.test(reportText),'own probe line is not a game reply');
// blockAt itself, through the exposed engine env: use the report sample at a known position
player.posX=10.5; player.posY=65; player.posZ=10.5; world.set('10,64,10',98);
handlers.sendchatmessage({message:'/villagetown report'}); assert.ok(/sample at your feet: stonebrick/.test(lastReport()),'blockAt maps id 98 -> stonebrick');
player.posX=500.5; player.posZ=500.5; handlers.sendchatmessage({message:'/villagetown report'});
assert.ok(/block reading: no \(sample at your feet: unreadable\)/.test(lastReport()),'unloaded chunk -> null (unreadable)');
console.log('REAL API (MOCK): PASSED');
