// shared helpers. NODE_PATH=$(npm root -g) node script.js
const {chromium}=require('playwright'); const fs=require('fs');
const REPO='/home/user/eamonnn/eaglerforge-mod/';
exports.launch=async function(opts={}){
  const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl','--use-gl=angle','--no-sandbox']});
  const ctx=await b.newContext({viewport:{width:800,height:450},deviceScaleFactor:1});
  const page=await ctx.newPage();
  page.logs=[]; page.on('console',m=>{page.logs.push(m.type()+': '+m.text().slice(0,300))}); page.on('pageerror',e=>page.logs.push('PAGEERROR: '+String(e).slice(0,300)));
  return {b,ctx,page};
};
// seed mods into IndexedDB then reload. mods = ['realm.js',...]
exports.seedMods=async function(page,url,mods){
  await page.goto(url,{waitUntil:'load'});
  await page.waitForFunction(()=>typeof addFileMod==='function',null,{timeout:120000});
  await page.evaluate(async()=>{await resetMods()});
  for(const m of mods){ const t=fs.readFileSync(REPO+m,'utf8')+'\n//# sourceURL='+m+'\n'; await page.evaluate(async([n,t])=>{await addFileMod(n,t)},[m,t]); }
  console.log('mods in IDB:',await page.evaluate(()=>getMods()));
};
exports.shot=(page,n)=>page.screenshot({path:'/tmp/shots/'+n+'.png'});
// boot the game from a fresh browser profile, pass the first-run screens, create a creative world (seed 1234, cheats on) and wait until ModAPI.player exists
exports.enterWorld=async function(page,url,mods,tag){
  await exports.seedMods(page,url,mods);
  await page.reload(); await page.waitForTimeout(8000);
  await page.getByText('Done',{exact:true}).click();              // EaglerForge mod-manager overlay
  await page.waitForTimeout(25000);
  await page.mouse.click(400,222); await page.waitForTimeout(2000); // content-warning "Done"
  await page.mouse.click(400,252); await page.waitForTimeout(3000); // edit-profile "Done"
  await page.mouse.click(400,257); await page.waitForTimeout(3000); // "Do not show again"
  await page.mouse.click(400,169); await page.waitForTimeout(30000); // Singleplayer (worker boot is slow)
  await page.mouse.click(478,407); await page.waitForTimeout(2500); // Create New World
  await page.mouse.click(400,161); await page.waitForTimeout(2500); // "Create New World" in chooser
  await page.mouse.click(400,125); await page.waitForTimeout(500);  // survival -> hardcore
  await page.mouse.click(400,125); await page.waitForTimeout(500);  // -> creative
  await page.mouse.click(400,196); await page.waitForTimeout(1500); // More World Options
  await page.mouse.click(400,70); await page.keyboard.type('1234'); // seed
  await page.mouse.click(400,196); await page.waitForTimeout(800);  // Done
  await page.mouse.click(320,431);                                   // Create New World
  await page.waitForFunction(()=>{try{ModAPI.require("player");return !!ModAPI.player&&!!ModAPI.world&&ModAPI.mc.currentScreen===null}catch(e){return false}},null,{timeout:+(process.env.WORLD_WAIT_MS||240000),polling:2000}).catch(e=>console.log('wait world fail'));
  if(tag) await exports.shot(page,tag);
};

// attach to the long-lived chromium started by startbrowser.sh (CDP port 9222); returns {b,ctx,page}
exports.connect=async function(){
  const b=await chromium.connectOverCDP('http://localhost:9222');
  const ctx=b.contexts()[0]; let page=ctx.pages()[0]||await ctx.newPage();
  await page.setViewportSize({width:800,height:450});
  return {b,ctx,page};
};

exports.REPO=REPO;
