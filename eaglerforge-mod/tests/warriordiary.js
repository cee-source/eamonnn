const vm=require('vm'),fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(''+require('path').join(__dirname,'..','warrior-diary.js')+'','utf8');
const chat=[],sent=[],ev={};let instanceOfCalls=0,distCalls=0,getCalls=0;
const mk=(id,cls,hp,d2)=>({cls,hp,d2,id,getEntityId(){return this.id},getHealth(){return this.hp},getDistanceSqToEntity(){distCalls++;return this.d2}});
const ents=[];
for(let i=0;i<400;i++)ents.push(mk(1000+i,'EntityZombie',20,10000));      // far away
const near=mk(1,'EntityZombie',20,25), nearDead=mk(2,'EntitySkeleton',20,16), farDead=mk(3,'EntitySpider',0,900);
ents.push(near,nearDead,farDead);
const list={size:()=>ents.length,get(i){getCalls++;return ents[i]}};
const classes={};
const ModAPI={flavour:'injector',util:{str:x=>x},meta:{title(){},description(){},credits(){}},require(){},
  reflect:{getClassById(id){const short=id.split('.').pop();return {instanceOf(o){instanceOfCalls++;return o.cls===short}}}},
  addEventListener(n,f){ev[n]=f},displayToChat(t){chat.push(t)},player:{getRef(){return {}},sendChatMessage(t){sent.push(t)}},world:{loadedEntityList:list},mc:{}};
const store={};
const doc={body:{appendChild(){}},createElement(){return {style:{},set textContent(v){},parentNode:null}},getElementById(){return null},head:{appendChild(){}}};
const sb={ModAPI,document:doc,window:{addEventListener(){}},localStorage:{getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v}},console:{log(){}},setTimeout:()=>0,setInterval:()=>1,clearInterval(){},Date,Math,JSON,Object,String,Array,isFinite,parseInt,parseFloat};
vm.createContext(sb);vm.runInContext(src,sb);
// 1) first 10 ticks: welcome + first scan (primes)
for(let t=0;t<10;t++)ev.update();
assert(chat.some(l=>/Dear Diary/.test(l)),'welcome');
assert(getCalls<=500,'scan capped at 500 entities, got '+getCalls);
assert(distCalls<=500,'distance checks capped');
const firstInst=instanceOfCalls;
assert(firstInst<40,'only nearby mobs get class-checked, got '+firstInst);
// 2) a nearby mob dies -> counted on next scan; the far dead spider is not
near.hp=0;
for(let t=0;t<10;t++)ev.update();
const quest=chat.filter(l=>/Defend the Village: 1\/5/.test(l));
assert.strictEqual(quest.length,1,'zombie kill counted exactly once: '+JSON.stringify(chat.slice(-4)));
// the skeleton that was already dead at the first scan was not counted (primed), far spider ignored
// 3) scan off => no more work
ev.sendchatmessage({message:'/warrior scan off'});
const before=getCalls;near.hp=20;
for(let t=0;t<30;t++)ev.update();
assert.strictEqual(getCalls,before,'no scanning while off');
assert(chat.some(l=>/Kill counting is now OFF/.test(l)));
ev.sendchatmessage({message:'/warrior scan on'});
for(let t=0;t<10;t++)ev.update();
assert(getCalls>before,'scanning resumes');
// 4) /redsteel
const e2={message:'/redsteel'};ev.sendchatmessage(e2);
assert.strictEqual(e2.preventDefault,true);
const cmd=sent[sent.length-1];
console.log('redsteel command ('+cmd.length+' chars):',cmd);
assert(cmd.length<=100,'must fit the 100 character chat limit');
assert(/golden_sword/.test(cmd)&&/Redsteel Sword/.test(cmd)&&/id:16,lvl:36/.test(cmd)&&cmd.length<=100);
console.log('all checks passed; instanceOf calls on first scan:',firstInst,'getCalls total first scan:',getCalls);
// 5) huge world: 1000 old far mobs, a new zombie near the player at the END is still found, work is capped
{
  const big=[];for(let i=0;i<1000;i++)big.push(mk(5000+i,'EntityZombie',20,10000));
  const fresh=mk(9,'EntityZombie',20,9);big.push(fresh);
  list.size=()=>big.length;list.get=i=>{getCalls++;return big[i]};
  const g0=getCalls;
  for(let t=0;t<10;t++)ev.update();            // scan sees it alive (already primed)
  fresh.hp=0;
  const q0=chat.filter(l=>/Defend the Village: 2\/5/.test(l)).length;
  for(let t=0;t<10;t++)ev.update();
  assert(getCalls-g0<=1010,'at most 500 per scan, got '+(getCalls-g0));
  assert.strictEqual(chat.filter(l=>/Defend the Village: 2\/5/.test(l)).length,q0+1,'new zombie at the end of a 1000-entity list is counted');
  console.log('big-world check passed; entities visited over two scans:',getCalls-g0);
}
