# GAMEPLAY / INTEGRATION CONTRACT (binding; extends ENGINE.md which defines MC.CFG, coordinates, block ids, MC.World, MC.mesher, MC.Body, MC.atlas)

Read first: ENGINE.md (same folder). Audit facts you must respect: recon/A1-ground.md (terrain/world dependencies) and recon/A2-input-ui.md
(input/HUD/title/save), recon/A3-rendering-loop.md when present. Line numbers in those reports refer to /home/user/eamonnn/index.html (5514 lines);
the build template /home/user/eamonnn/gow/index.template.html is the same text with +2 lines after line 1108.

## Policy
- All new code = fragments in gow/src/NN-name.js (see ENGINE.md for fragment rules). Only ONE fragment, 90-mc-integrate.js, and the template edits may
  reference LEGACY globals (scene, camera, renderer, units, villagers, ghostKeys, _camYaw, _camPitch, cameraMode, gameState, playerHP, damagePlayer, setHUD,
  chatPrint, playAt, playUI, audioCtx, _mkBuf, CS ...). Every other fragment gets what it needs through `MC.env`, an object that 90-mc-integrate.js fills at
  init and that tests fill with fakes: {THREE, scene, camera, ghostKeys, getYaw(), setYawPitch(y,p), isLocked(), audio:{playUI(buf)|null, playAt(pos,buf)|null},
  hooks:{damage(amount,cause), setHUDText(s), chat(s), getDaylight()->0..1, getSunDir()->{x,y,z}, entitiesNear(x,y,z,r)->[{kind,ref,x,y,z}] , onBlockBreak(...)}}.
  Fragments must tolerate missing optional env entries (check before use).
- Real three.js r128 only (see DECISIONS.md "THREE r128 API discipline"); pure logic must not touch THREE/DOM at load. THREE-using code lives in the adapter fragments
  (31, 50 (camera/hand), 51 (outline/particles/drops), 70, 61 (DOM)) and only calls the small, standard r128 surface: Group, Mesh, InstancedMesh, BufferGeometry,
  BufferAttribute (+Uint32 index via new THREE.BufferAttribute(arr,1)), MeshBasicMaterial{map,vertexColors,alphaTest,transparent,opacity,depthWrite,side,fog,color},
  CanvasTexture/DataTexture, EdgesGeometry, LineSegments, LineBasicMaterial, BoxGeometry, PlaneGeometry, Points, PointsMaterial, Vector3, Matrix4/Object3D for instances.
- Anything that runs per frame must avoid allocations (reuse temp vectors) and DOM writes only when values change.
- All time-dependent logic takes dt seconds; clamp dt to 0.05 upstream.

## Fragment map and owners (numbers = load order)
31-mc-chunks.js   ADAPTER   THREE adapter for the world: MC.renderer
70-mc-sky.js      ADAPTER   sun/moon/stars/clouds + sky tint helpers: MC.sky
50-mc-player.js   PLAYER    first-person controller around MC.Body, camera, hand/held item model: MC.player
51-mc-interact.js PLAYER    targeting, block outline, breaking with crack overlay, placing, particles, item drops/pickup: MC.interact
60-mc-inventory.js UI       items, tools, food, recipes, inventory data model (pure): MC.ITEMS (extends), MC.items, MC.inv, MC.recipes, MC.craft
61-mc-hud.js      UI        all new DOM: hotbar, hearts, hunger, air, F3 debug, tooltip, damage flash, underwater tint, inventory + crafting screens, CSS: MC.hud
90-mc-integrate.js INTEGRATOR MC.init, MC.tick, MC.groundY, MC.snapMovers, MC.explode, MC.mapColor, save/load, settings, legacy glue + all template edits

## APIs (exact)
### MC.renderer (31)
init({scene, world /*MC.World*/, atlasTexture /*THREE.Texture*/, renderDistance /*chunks, default 6*/ }) ; renderer.group is the THREE.Group added to scene.
update(focusX, focusZ, dt)   // world-space focus (NOT camera.position when possessing); builds <= budget chunk meshes per call, nearest first, unloads beyond renderDistance+1 (keep world data), remeshes dirty chunks (world.takeDirty), budget ~4 ms/frame
syncLoad(radiusChunks, focusX, focusZ)  // synchronously generate+mesh everything within radius (used before the first frame and after reseed)
setRenderDistance(n) ; setDaylight(f /*0 night..1 day*/) // multiplies material colours; night is blue-dark, never fully black (min ~0.22)
rebuildAll() ; reset(world) // drop all meshes and adopt a new MC.World ; stats() -> {meshedChunks, pendingChunks, triangles, drawCalls, lastBuildMs} ; dispose()
Chunk meshes: THREE.Mesh(solid) and THREE.Mesh(water) per chunk positioned at (cx*16,0,cz*16), matrixAutoUpdate=false, castShadow=receiveShadow=false, userData.mcChunk={cx,cz}, name 'mc-chunk'.
solid material = MeshBasicMaterial{map:atlasTexture, vertexColors:true, alphaTest:0.5, side:FrontSide, fog:true}; water = MeshBasicMaterial{map, vertexColors:true, transparent:true, opacity:0.75, depthWrite:false, fog:true}. Atlas texture: magFilter NearestFilter, minFilter NearestMipmapLinearFilter, generateMipmaps true, flipY default (true), anisotropy 1, encoding default.
### MC.sky (70)
init({scene, camera}) ; update(dt, daylight /*0..1*/, sunDir /*{x,y,z} unit, pointing FROM eye TO sun*/, eye /*{x,y,z}*/) // everything follows the eye; sun/moon are camera-facing textured squares at distance ~150 (fog:false, depthWrite:false, renderOrder -10), stars (Points) fade in when daylight<0.35, clouds = 1 big horizontal plane at y~eye+? or fixed world y (~48) with a pixel-cloud CanvasTexture (NearestFilter) scrolling slowly, tinted by daylight, fog:false
setCloudsVisible(b) ; dispose()
### MC.player (50)
init(env) ; mode: 'survival'|'creative' (setMode(m)) ; body: MC.Body ; tick(dt, input) where input = {keys: env.ghostKeys object (KeyW KeyA KeyS KeyD Space ShiftLeft ControlLeft...), uiOpen:bool, dead:bool}
 -> reads yaw from env.getYaw(), steps body against MC.world, sets camera position to body.eyePos(), applies sprint FOV kick (70 -> 78 eased), underwater flag, damage on landing via env.hooks.damage(dmg,'fall'), drowning via air counter (player.air 0..300 ticks style = seconds*?: keep air in seconds 15->0, damage 2 HP-half-hearts equivalents every second at 0),
 double-tap W within 300 ms = sprint toggle, double-tap Space in creative toggles flight, sneak lowers eye.
 Public state: pos (feet), eye(), onGround, inWater, headInWater, flying, sprinting, sneaking, air, fallDistance. teleport(x,y,z), respawn(x,y,z), snapshot()/restore(s).
 Hand model: attachHand(camera) builds a small group parented to the camera (so it survives camera re-parenting by legacy possession code: it must live on a child of camera and be hidden when cameraMode!=='ghost' via setHandVisible(b)); showing the selected item (block cube using atlas UVs, or flat item icon quad), swing animation (MC.player.swing()), bob while walking, equip animation on slot change.
### MC.interact (51)
init(env) ; update(dt) // target via MC.world.raycast from camera world position/direction with reach MC.CFG.REACH (creative 6), updates outline mesh and target info
pointer(button /*0 left,2 right*/, down /*bool*/) // from mouse events; left down starts breaking (creative: instant), up cancels; right down places once (and repeats at 4/s while held)
breaking: progress = dt / breakTime(blockId, heldItem) ; breakTime from MC.items.breakTime(blockId, itemId) (tool speed/tier, hardness, 5x slower with wrong tool/tier); crack overlay uses atlas tiles destroy_0..9 on a slightly inflated cube; on completion: world.setBlock(..., AIR), drops (survival) via MC.items drops -> dropItem, particles, env.hooks.onBlockBreak(bx,by,bz,id), sound hooks, swing.
place: from MC.inv.selected() if it is a placeable block; target cell = hit cell + normal; allowed only if cell is replaceable and the new block's AABB does not intersect the player body (and not inside entities if env.hooks.entitiesNear says so); survival consumes one; creative does not.
Other public: target {bx,by,bz,nx,ny,nz,dist,id}|null ; swing() ; spawnBreakParticles(bx,by,bz,id) ; dropItem(x,y,z,itemId,count,vx,vy,vz) ; explosionEffects(x,y,z,r) ; tickDrops done inside update ; drops are small spinning/bobbing mini cubes (or flat icons), merge/despawn after 300 s, picked up within 1.5 blocks -> MC.inv.add, pop sound hook.
Particles: pooled (<=256) InstancedMesh of tiny cubes tinted with MC.BLOCKS[id].color, gravity, 0.5-1 s life.
### MC.inv / MC.items / MC.recipes / MC.craft (60, pure)
Item ids: blocks use their block id (1..255); non-block items start at 256 (MC.ITEMS[id] = {id,name,stack(1..64),kind:'tool'|'food'|'material'|'wand'|'misc', tool:{type:'pickaxe'|'axe'|'shovel'|'sword'|'hoe',tier:1..4,speed,damage,durability}, food:{hunger,saturation}, icon: sprite key}).
MC.items.get(id) -> unified def for block or item (name, stack, isBlock, placeable) ; MC.items.breakTime(blockId, heldItemId|0) -> seconds (Infinity for bedrock; MC rules: base = hardness*1.5 (hardness*5 if the block needs a tool tier you lack... use harvest rule: wrong tool or too low tier => hardness*5), divided by tool speed when type matches; creative => 0) ; MC.items.drops(blockId, heldItemId, rng) -> [{id,count}] (cobblestone needs pickaxe: no drop without; leaves sometimes sapling/apple; grass -> dirt; ores -> ore items for coal/diamond else ore blocks; tall grass -> sometimes nothing)
Item atlas: 16x16 procedural pixel-art icons for all non-block items (sticks, coal, iron/gold ingots, diamond, apple, bread, raw+cooked porkchop and beef, wooden/stone/iron/diamond pickaxe+axe+shovel+sword, hoe optional, magic wand (the legacy mana bolt), bow optional, arrows optional) generated from palette-indexed string sprites; MC.items.iconPixels(id,size) -> Uint8ClampedArray (blocks delegate to MC.atlas.iconPixels).
MC.inv = {slots:Array(36) of {id,count,dur?}|null (0..8 hotbar), sel:0..8, add(id,count)->leftover, remove(id,count)->bool, count(id), has(id,count), selected()->slot|null, consumeSelected(n=1)->bool, setSlot(i,slot), swap(i,j), clear(), creative:bool (infinite blocks: selected() never decreases), onChange(fn)->unsubscribe, serialize()->plain JSON, deserialize(json), starterKit(mode)}.
Starter kit survival: wooden pickaxe+axe+sword? NO: survival starts with wooden pickaxe, wooden axe, wooden sword, 16 planks, 8 apples? ... implement something sensible and Minecraft-like including the wand in slot 9 (legacy mana bolt, kind 'wand'); creative: wand + a varied block palette in the hotbar.
Recipes: MC.recipes = [{id, out:{id,count}, ingredients:[{id,count}], station:'hand'|'table'|'furnace'}] covering logs->planks (4), planks->sticks (4), crafting table, furnace (8 cobble), wooden/stone/iron/diamond tools, torch (coal+stick), bricks, glass (furnace: sand), cooked food (furnace), iron/gold ingots (furnace), TNT (gunpowder is absent: use sand+coal? choose a simple balanced recipe), stone bricks, sandstone, wool dye none. MC.craft.list(station, inventory) -> [{recipe, craftable:bool}] ; MC.craft.make(recipeId, inventory) -> bool.
### MC.hud (61, DOM)
init(env) injects <style id="mc-css"> and builds #mc-hud container (z-index layers per A2 section 2.4: hotbar, hearts row, hunger row, air row, xp bar optional, tooltip, F3 panel, damage flash, underwater overlay, inventory/crafting screen z150) and hides legacy #player-hp-wrap. update(dt, s) with s={hp,maxHp,hunger,air,mode,sel,underwater,possessing,dead} (DOM writes only on change). setVisible(b) ; isOpen() (inventory/crafting/chat) ; openInventory(station /*'hand'|'table'|'furnace'*/) ; closeInventory() ; toggleDebug(b) ; setDebugInfo(fn) ; toast(text, ms) ; flashDamage() ; onSlotSelect(fn).
Hotbar/hearts follow A2 2.4 coordinates and Minecraft's look (pixel-art 9-slice GUI built from CSS borders or small canvases, item icons from MC.items.iconPixels drawn into canvases/dataURLs with image-rendering:pixelated, counts bottom-right with 1px text shadow, selected slot white frame). GUI scale = 2 when viewport height >= 560 else 1. Hearts: 10 hearts = maxHp, half-heart granularity (ceil(hp/ (maxHp/20))), low-health shake, damage blink. All fonts: font-family 'Courier New', monospace; text-shadow 2px 2px #3f3f3f.
Inventory screen: 352x332 panel, 4x9 slot grid + hotbar row, click to pick up/place stacks (left = whole stack, right = half), shift-click quick move, drag not required, crafting list on the right with craftable highlight (MC.craft.list), creative mode shows a scrollable block/item palette tab instead of crafting. Esc/E closes. While open: cursor visible (integration releases pointer lock) and game input ignored.
### 90 MC.init / MC.tick (INTEGRATOR; legacy-facing)
MC.init(cfg:{seed, mode, renderDistance}) called once at load BEFORE the legacy terrain build (try/catch; on failure MC.on=false and legacy terrain proceeds); MC.tick(dt) once per frame from animate() (see A3 for insertion points) in this order: sky/daylight, player (physics+camera), interact, renderer.update, hud.update.
MC.groundY(x,z) -> world y of the walkable surface (top solid, non-leaf block; works for ungenerated columns by generating the chunk lazily) ; MC.surfaceY(x,z,{water:true}) ; MC.isSolidAt(x,y,z) ; MC.snapMovers(dt) (units, villagers: y=groundY smoothed) ; MC.explode(x,y,z,r,opts) -> carves + particles + drops + remesh ; MC.mapColor(wx,wz)->css colour ; MC.eyeWorld() -> {x,y,z} (camera world position, also when the camera is re-parented to a unit or fort) ; MC.serialize()/MC.deserialize(json) (seed, mode, edits, inventory, player pos, daytime) ; MC.newWorld({seed,mode}) ; settings persisted in localStorage 'gow_settings'.
Legacy-facing guards: every template hook is `if(MC.on) ...`; MC.on false = legacy behaviour unchanged.

## Key/mouse bindings (resolved from A2 section 1.7; binding)
Digits 1-9 hotbar (ONLY when command menu closed, not possessing, no UI open); wheel hotbar; LMB: nearer of entity/voxel: friendly P1 unit/fort -> possess (legacy), enemy unit/mob in reach (3.5) -> melee with held sword (or fist 1.0 dmg), voxel -> hold to break, nothing and wand selected -> legacy mana bolt spawnPlayerShot(); RMB: friendly unit/fort -> possess/interact, villager -> legacy talk, crafting table/furnace -> open station UI, else place selected block; Space jump (double tap creative: fly) ; radio push-to-talk moves to V ; Shift sneak (flight descend) ; Ctrl or double-tap W sprint ; E inventory (ghost mode only; legacy E abilities while possessing unchanged) ; G possess looked-at unit/fort (old E behaviour) ; Q drop one ; F3 debug ; F5 reserved ; F6 or Ctrl+Shift+S save (plain Ctrl+S only when unlocked) ; T open chat ; Esc closes UI first ; F lock/unlock unchanged. In the artifact iframe (_noLock fallback) drag-look must keep working: a stationary press (<=6px movement) held >250 ms mines, a tap breaks one hit/places.

## Save format (binding)
saveData.ver = 2; saveData.mc = {seed, mode, pos:[x,y,z], yaw, pitch, flying, hp, hunger, inv:MC.inv.serialize(), dayT} ; voxel edits are stored separately under localStorage key 'gow_vox_<slot>' = JSON from world.exportEdits() (try/catch, QuotaExceeded -> chat warning); autosave slot id 'autosave' rewritten in place every 60 s and on visibilitychange. Old saves (no mc) still load (flat arena home area makes old unit coordinates valid).

## Arena (binding)
Flat arena rect x[-21,108] z[-21,40], blend 24 (A1 7.3). RAW_MAP conversion passes a MODIFIED map: tiles WATER (2,5),(5,2),(5,4), MOUNTAIN (0,5),(6,9),(7,9) and FOREST (1,7) are converted to PLAIN because fixed structures or the camera spawn stand there; all other tiles convert as in ENGINE.md. Spawn: camera at (21, ground+1.62, 29) facing -Z (yaw 0). Corridor between bases stays flat grass.
