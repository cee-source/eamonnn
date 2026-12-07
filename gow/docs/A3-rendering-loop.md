# A3 - Rendering / Lighting / Sky / Day-Night / Materials / Audio / Startup order / Loop hotspots

Source: /home/user/eamonnn/index.html (5514 lines, three.js r128, one classic `<script>` lines 628-5501, `'use strict'` at 629).
Template: /home/user/eamonnn/gow/index.template.html is identical through line 1108; line 1109 is a blank line and `/*@MC-MODULES@*/` follows (+2 lines for everything after 1108).
All line numbers below are for the CURRENT index.html (add +2 for the template after line 1108).
Ground/terrain dependencies and input/UI are covered in A1/A2 and not repeated, except where startup order forces a mention.

KEY FACT FOR LOOK: `renderer.outputEncoding` is never set (stays LinearEncoding) and no texture sets `.encoding`. So colours are shown raw, with no sRGB conversion. Atlas texels x vertex colour x fog come out exactly as authored. Use raw 0..1 values (for example the Minecraft sky #78A7FF becomes (0.47,0.65,1.0)). Do NOT switch to sRGBEncoding; it would change every legacy material.

---------------------------------------------------------------------------------------------------
## 1. Renderer / scene / camera / lights / sky / CSS

| Line | Current | Effect | Change for vibrant Minecraft look |
|---|---|---|---|
| 732 | `scene.background = new THREE.Color(0x1a2840)` | Flat clear colour. Overwritten every frame by tickDayNight (5017). Visible wherever the sky dome is clipped (see sky dome). | Initial value only. Set to the day sky, e.g. `0x78A7FF`. MUST stay a `THREE.Color` because 5017 calls `.setRGB`. |
| 733 | `scene.fog = new THREE.FogExp2(0x1a2840, 0.018)` | Exp2 fog. tickDayNight sets density 0.025 (day) to 0.103 (night) at 5014. Day visibility is about 50 units (fog factor 1-exp(-(0.025*d)^2) is 0.89 at 60u). | For voxel render distance use density about 0.006-0.010 (day) or switch to linear `THREE.Fog(color, near, far)`. If linear: delete/replace line 5014 (`scene.fog.density=` silently does nothing on Fog), keep `.color.setRGB` at 5018. |
| 736 | `new THREE.PerspectiveCamera(70, aspect, 0.1, 200)` | fov 70, near 0.1, far 200. | Raise `far` to at least the chunk render distance + margin (300-500). Sky dome radius 185 (967) must stay under far. near 0.1 is fine. |
| 919 | `new THREE.WebGLRenderer({ antialias:true })` | MSAA on. | Keep (helps NearestFilter block edges), optionally add `powerPreference:'high-performance'`. |
| 920 | `renderer.setPixelRatio(devicePixelRatio)` | Full DPR (2-3x on retina) with ~100 chunks plus 100 entities plus shadow pass is heavy. The resize handler (929-933) never updates it. | `Math.min(devicePixelRatio, 1.5)` or 1 for a crisp-pixel look; fill-rate saver. |
| 922-923 | `shadowMap.enabled=true`, `PCFSoftShadowMap` | Whole extra depth pass of every castShadow mesh. | Set `enabled=false`, plus 940 `sun.castShadow=false`. The voxel terrain is MeshBasic with no shadows anyway, so only building self-shadows are lost. No per-mesh edits needed (castShadow flags are harmless when disabled). Biggest cheap perf win. |
| 924-925 | `toneMapping = ReinhardToneMapping; exposure 1.18` | Reinhard: c' = 1.18c/(1+1.18c), so a pure-white MeshBasic texel renders as grey 0.54. This is the main cause of the dull look. Fog is applied AFTER tone mapping in r128, so fog/background colours are not tone-mapped. | `renderer.toneMapping = THREE.NoToneMapping;` (delete 925 or leave, it is ignored). Then retune light intensities (below) or legacy buildings clip to white. Alternative if Reinhard must stay: `toneMapped:false` on the voxel materials (buildings then look different from terrain; not recommended). |
| 936 | `AmbientLight(0x6688bb, 0.55)` (`_ambLight`) | Overwritten each frame at 5011-5012. | Initial only. |
| 938-944 | `sun = DirectionalLight(0xffe0b0, 2.0)` at (30,60,20), `castShadow`, 2048 map, bias -0.0003, shadow cam +-80/far 200, `scene.add(sun)` | Sun position is STATIC: tickDayNight changes only intensity. `sun.target` is not in the scene (target stays at origin) and the shadow frustum is fixed around the origin, so shadows already stop 80 units from origin. | Set 940 `castShadow=false` (and 941-943 become dead). If a moving sun is wanted for entity lighting: in tickDayNight `sun.position.copy(camera.position).addScaledVector(sunDir,60)` (target direction then stays equivalent because target is origin; or `sun.target.position.copy(camera.position); scene.add(sun.target)`). |
| 946-948 | `fill = DirectionalLight(0x4466aa, 0.4)` at (-20,30,-15) | NEVER changed by tickDayNight. At night it is the only meaningful light on lit meshes (ambient about 0.03). | Scale with daylight in tickDayNight, e.g. `fill.intensity = 0.12 + 0.25*dl`, or entities have a different night brightness than terrain. |
| 953-964 | `_skyCanvas` 2x512 vertical gradient: zenith `#060e1c`, `#0d2040`, `#1a3a6e`, `#2a5a8a`, `#3d7a9a`, horizon `#5a8a90`, `#4a5a50` | At noon the dome is DARK NAVY, not blue (the bright blue `scene.background` shows only where the dome is clipped). The gradient is baked once; tickDayNight never touches the dome, so at night the dome is still the same navy and is NOT fogged (`fog:false`). | Replace stops with a Minecraft sky: zenith `#5b8dff`/`#78A7FF`, horizon `#c0d8ff`. Better: make the dome follow day/night (repaint the 2x512 canvas + `_skyTex.needsUpdate=true` only when `Math.abs(n-lastN)>0.01`, or use a small ShaderMaterial/vertexColors dome with zenith/horizon uniforms). See section 2 for hooks. |
| 965-970 | `_skyDome = SphereGeometry(185,32,16)` at origin, `MeshBasicMaterial({map, BackSide, fog:false, depthWrite:false})` | Dome is NOT re-centred on the camera. Camera far=200 clips the far side as soon as the camera leaves the origin area (camera starts at (21,1.6,29): far side is at about 220 > 200). Beyond 185 from origin the camera is outside the dome entirely. | Add `_skyDome.position.copy(camera.position)` each frame (in tickDayNight or MC.tick). Keep radius < camera.far. MeshBasicMaterial is tone-mapped by default (irrelevant once NoToneMapping). |
| 973-977 | PMREM of `_skyTex`, `scene.environment = _envMap`, `_pmrem.dispose()` | Built ONCE at load from the canvas contents at that moment. Only Standard/Physical materials use it (buildings, ground ghost, water). MeshBasic and Lambert ignore it. Changing the gradient stops at 956-962 changes the env map too (brighter sky means brighter, bluer building ambient). | For a flatter MC look set `scene.environment = null` (also drop `envMapIntensity`), then raise building ambient. Or repaint the gradient BEFORE line 973 so the env is bright. |
| CSS 109 | `#game-canvas { filter: saturate(0.72) contrast(1.07) hue-rotate(-8deg); display:block; cursor:none; }` | CSS filter on a full-screen WebGL canvas (desaturate, cool tint, costs compositing every frame). | Change to `#game-canvas { display:block; cursor:none; }` (DO NOT delete the whole line: display/cursor are needed). `#game-canvas.menu-blur { filter: blur(8px) }` at 295 and `transition: filter 0.5s` at 294 stay valid and still work because `.menu-blur` is more specific. |
| CSS 135-141 | `#vignette` radial gradient: transparent to 0.45 at 68% to 0.82 black at 100% | Heavy dark corners, kills the bright look. | Soften (e.g. `rgba(0,0,0,0) 60%, rgba(0,0,0,0.18) 100%`) or `display:none`. Markup at 549. |
| CSS 143-148 and 550 | `#grain-overlay` 256x256 canvas, opacity 0.055, `mix-blend-mode:overlay` | Noise on top. | Remove for pixel look: `display:none` on the canvas (550) and delete the call at 5490. |
| 5243-5254 | `_updateGrain()`: every 5th frame `createImageData(256,256)` (65 536 px, 262 KB alloc) plus `Math.random()` per pixel, `putImageData` | About 0.3-0.5 ms avg CPU + GC churn. | Remove the call (5490) or hoist the ImageData out of the function. |

### Lights inventory
- Global: ambient (936), sun (938), fill (946). No hemisphere light.
- PointLights (all dynamic-light count affects EVERY Standard/Lambert shader program): forge `PointLight(0xff6600,3.0,8)` at 2000 (blacksmith), mine lantern `PointLight(0xffaa22,1.5,5)` at 2047, medic heal aura `PointLight(0x22ff77,2.4,...)` created/destroyed at 1657-1665. Adding or removing a light changes the program key and forces a recompile of all lit materials in view (frame hitch of 100+ ms the first time E is pressed, and again on every toggle). FIX: create the medic light once at `spawnMedic`/`buildMedicMesh` with `intensity=0` and toggle `.intensity` (2.4 or 0). Do not toggle `.visible` either (invisible lights are dropped from the light list too).
- castShadow: virtually all building/unit meshes (1168-1345, 1374, 1497-1594, 1782, 1820, 1943-2110, 2160-2231, 2522-2535, 2731-2968, 4112 crater receive). Terrain receive: 2307, 2312, 2571-2639 (legacy, goes away). After 922/940 are disabled none of this matters.
- Light mismatch trap: voxel terrain is MeshBasic (does not read lights) while buildings/units use Standard/Lambert. At night `_ambLight` is about 0.03 and `sun` is 0 (5011/5013), so lit meshes go near black while a daylight-tinted voxel terrain stays visible. Give both the same night floor (see tickDayNight proposal in section 2).

### Retuning lights after dropping tone mapping (r128, non-physical lights)
Lit result is roughly `albedo * (ambient + sun*N.L)` (the PI factors cancel). Currently noon = ambient 1.4 + sun 3.8, which only survives because Reinhard squashes it. With NoToneMapping use about ambient 0.7-0.8 and sun 1.0-1.2 at noon, fill 0.25.

---------------------------------------------------------------------------------------------------
## 2. Day / night system

Constants (declared late, 2270-2276):
```
2271 const DAY_LENGTH = 120;   // seconds per full cycle
2272 let   _dayT = 0;          // 0 = bright noon; 60 = deep night
2275 function nightness(){ return 0.5-0.5*Math.cos((_dayT/DAY_LENGTH)*Math.PI*2); }  // 0 day .. 1 night
2276 function isDaytime(){ return nightness()<0.5; }   // not used anywhere else
```
- `_dayT` range 0..120 (wraps with `%` at 5008). Starts at 0 = full noon. 120 s per day is very short for a sandbox; change 2271 to 600-1200 for an MC feel (waves use their own timers `_waveTimer`, unaffected).
- Callers: `tickDayNight(dt)` at 5422 (menu state) and 5471 (play state). `nightness()` is read in tickDayNight (5009), tickNightRest (5029, threshold `n>0.55`) and tickVillagers (5088, `goToSleep = n>0.62 && !_bellRinging`). Nothing else reads `_dayT`. There is NO HUD clock element (the only `clock` is `THREE.Clock` at 5413), and NO window glow / emissive night code (house windows at 2168-2170 are a static translucent 0xaaddff plane).

### tickDayNight() (5007-5019) - every property it updates per frame
```
5008 _dayT=(_dayT+dt)%DAY_LENGTH;
5009 const n=nightness();
5011 _ambLight.intensity = 1.4*(1-n*0.98);                       // 1.4 day -> 0.028 night
5012 _ambLight.color.setRGB(0.60+(1-n)*0.40, 0.75+(1-n)*0.25, 1.0);
5013 sun.intensity = 3.8*(1-n);                                   // 3.8 -> 0
5014 scene.fog.density = 0.025 + n*0.078;                         // 0.025 -> 0.103
5016 const sr=0.42*(1-n), sg=0.60*(1-n), sb=0.82*(1-n)+0.02;     // sky colour
5017 scene.background.setRGB(sr, sg, sb);                         // requires THREE.Color
5018 scene.fog.color.setRGB(sr, sg, sb);                          // requires fog with .color
```
NOT updated: sun position/colour (fixed 30,60,20 / 0xffe0b0), fill light, sky dome texture/colours (static), PMREM env, sun/moon/stars (none exist), forge/mine point lights, house windows, HUD. Anything that is `fog:false` (dome) ignores night fog.
Type dependencies: line 5014 needs `scene.fog.density` (FogExp2); 5017 needs `scene.background` to be a `THREE.Color` (a Texture or null would throw `setRGB is not a function` / TypeError every frame); 5018 needs `scene.fog.color`. These are the ONLY readers/writers of scene.background and scene.fog besides 732-733. If the sky becomes a shader dome or `scene.background` is replaced, edit 5016-5018.

### Deriving daylight + sun direction for the voxel layer
```js
const ph   = (_dayT/DAY_LENGTH)*Math.PI*2;          // 0 noon, PI midnight
const elev = Math.cos(ph);                           // sun height -1..1  (== 1-2*nightness())
const dl   = THREE.MathUtils.smoothstep(elev,-0.15,0.35);  // 0..1 daylight (Minecraft-like fast dusk/dawn)
const sunDir  = new THREE.Vector3(Math.sin(ph)*0.85, elev, 0.35).normalize();  // sun sets toward +X
const moonDir = sunDir.clone().negate();
```
(Equivalent without `_dayT`: `dl = clamp(1.5*(1-n)-0.15, 0, 1)`, `elev = 1-2n`.) Both `dl` and `n` are pure functions of `_dayT`, so MC can compute them itself: `_dayT`, `DAY_LENGTH`, `nightness` are initialised at 2271-2275, i.e. before the recommended `MC.init()` site (2294) but AFTER the marker (1109); read them only inside functions called after load.

Proposed tickDayNight replacement (all in one place, runs in menu AND play state):
```js
function tickDayNight(dt){
  _dayT=(_dayT+dt)%DAY_LENGTH;
  const n=nightness(), dl=Math.min(1,Math.max(0,1.5*(1-n)-0.15));
  const floor=0.22;                                   // shared night floor for lit meshes AND voxel terrain
  _ambLight.intensity = 0.28 + 0.50*dl;               // retuned for NoToneMapping
  _ambLight.color.setRGB(0.55+0.45*dl, 0.65+0.35*dl, 1.0);
  sun.intensity = 1.1*dl;
  fill.intensity = 0.10 + 0.20*dl;
  scene.fog.density = 0.008 + n*0.010;                // or switch to linear Fog
  const sr=0.47*dl+0.02, sg=0.65*dl+0.03, sb=1.0*dl+0.08;   // MC day #78A7FF, night deep blue
  scene.background.setRGB(sr,sg,sb); scene.fog.color.setRGB(sr,sg,sb);
  if(window.MC) MC.onDayNight(dl, n, sunDir);         // terrain tint, sun/moon/stars/clouds, dome follow
}
```

### Hooks for square sun / moon / stars / clouds
- Create one `THREE.Group` `skyRig` in MC.init, `scene.add(skyRig)`. Per frame (in MC.onDayNight, which tickDayNight calls in both game states): `skyRig.position.copy(camera.position)`; also `_skyDome.position.copy(camera.position)`.
- Sun/moon: two `PlaneGeometry(40,40)` (square) `MeshBasicMaterial({map:pixelTex, fog:false, depthWrite:false, transparent:true})`, `renderOrder = -1`/1, positioned at `sunDir*150` / `moonDir*150` (keep < `camera.far` and < dome radius 185 if the dome stays) and `lookAt(skyRig origin)`. Set `.visible` by elevation.
- Stars: `THREE.Points` with `sizeAttenuation:false`, `fog:false`, `transparent:true`, `material.opacity = n` (only when n>0.4), rotate the Points group with `ph`.
- Clouds: flat low-poly boxes/planes at y about 0.7*far above camera, drifting in X; colour `(0.55+0.45*dl)`; `fog:false` or short fog; `depthWrite:false`.
- Terrain tint: ONE shared voxel material per pass, `mat.color.setRGB(t,t,t)` where `t = floor + (1-floor)*dl` (optionally warm dusk `(1, 0.85+0.15*dl, 0.75+0.25*dl)`). No remesh needed; baked vertex-colour light stays. Fog then handles colour blending automatically (MeshBasicMaterial `fog:true` default).
- Sun direction for baked "sun-facing" tinting: faces facing `sunDir` could be tinted via a material colour uniform only if per-face-normal groups are separate meshes; otherwise bake fixed (top 1.0, sides 0.8/0.6, bottom 0.5) as in Minecraft and use only `dl` for time-of-day.

---------------------------------------------------------------------------------------------------
## 3. SCRIPT STARTUP ORDER (top to bottom)

Everything is one classic `<script>` evaluated once, top to bottom. `let/const/class` have a TDZ; function declarations are hoisted (callable anywhere, but their bodies read consts at call time). `animate()` is the very last statement (5493).

| Line(s) | Statement | Notes |
|---|---|---|
| 627 | `<script src=three r128>` | THREE global available. |
| 629 | `'use strict'` | |
| 632-633 | `chatLog`, `chatIn` consts | DOM lookups. chatPrint (3084, hoisted) is safe to call at load after this. |
| 650-667 | arrays: `units, destructibles, enemyLastSeen, playerShots, sparks, unitShots, ghosts, oilCauldrons, spikeTraps, villagers, houses, castles, towers, craters, tents, catapults, boulders`, `_bellMeshRef` | |
| 670-684 | wave/gold/HP state, `BLDG_COST`, `playerGold`, `playerHP`, `_gameOver`, HP functions | |
| 702-713 | `_intelMap`, `_revealedCells` (assigned at 712-713), `OPENAI_API_KEY`, `COLS, ROWS, CS (709)`, `ENEMY_BASE_X/Z`, `WORLD_BOUND` | |
| 714-728 | `T`, `RAW_MAP`, `tileAt` | |
| 731-738 | `scene`, background, fog, `CX/CZ`, `camera` | |
| 741-747 | `audioListener` (child of camera), `audioCtx`, autoplay unlock listeners (click/keydown, once) | |
| 749-881 | `_mkBuf`, all `SND_*` buffers (built at load; works while ctx is suspended) | |
| 883-917 | `playAt`, `playUI`, `_windSource/_windGain`, `_initWind`, `tickWind` | tickWind reads `gameState` (TDZ, but only runs in animate). |
| 919-933 | `renderer` created, appended to body, resize listener | `#game-canvas` exists from here. |
| 936-948 | `_ambLight`, `sun`, `fill` | |
| 951-977 | sky canvas, `_skyTex`, `_skyDome`, PMREM env | |
| 980-1056 | `_mkTex`, `_rpt`, `_TEX_GRASS/STONE/WOOD`, `_NRM_GRASS/STONE` | |
| 1059-1096 | `MAT`, `MAT_BIOME`, `LEAF_COLS`, `leafMat`, `BMAT` | |
| 1099-1108 | `collidables`, `flagMeshes`, `checkBuildingCollision` | |
| **1109** | **MC-MODULES marker (new code here)** | see TDZ list below |
| 1117-1155 | `seededRand` (fn), `_P` perm table (1123, filled by IIFE 1124-1131), noise fns, `generateHeight`, `_chunkTerrainY` | `_P` is TDZ before 1123. |
| 1157-1161 | `_INST_*` geometry/materials, `_DUMMY_OBJ` | |
| 1164-2250 | building/castle/tower/unit mesh builders (functions) and misc consts (`TOWER_HP` 1438, `MEDIC_*` 1618-1622, `_mineTimer` 2007, `_gateOpen`... 2065-2068, `_VCOLS` 2218) | no side effects at load except consts. |
| 2256-2268 | name pools | |
| **2271-2276** | `DAY_LENGTH`, `_dayT`, `nightness`, `isDaytime` | |
| 2279-2283 | `WHEAT_A, WHEAT_B, GRANARY, FORGE_WP, KEEP_POS` (Vector3, y=0.4 hard-coded) | |
| 2286-2293 | `forts, arrows, shockwaves, chunks (2289), _lastCX/_lastCZ, ARROW_GEO/MAT, BLAST_R` | |
| **2295-2340** | **"Build terrain"**: `envGroup` (2296), `BASE_GEO`, 14x10 cell loop. The HQ cell (col0,row0) calls `spawnTower` (2335) and sets `t.mesh.position.y=0.4` (2336). | If the loop is removed, keep a `spawnTower(BMAT.flagP1, 1.5, 1.5, 1)` call. |
| 2343-2347 | mid-map fortress at y 0.4, `envGroup.add` | requires `envGroup` or must move to `scene`. |
| 2350-2358 | 2 P1 archer forts y 0.4, `forts.push` | |
| 2361-2381 | `_buildEnemyBase` IIFE (towers, fortress, forts, walls) y 0.4 | |
| 2384-2421 | `buildTown` IIFE (houses, bell, smith, mine, walls; calls chatPrint) y 0.4 | |
| 2425-2443 | tents (P1, P2) y 0.4 | |
| 2447, 2449 | `spawnCastle(1,-5,-5)`, `spawnCastle(2,84,12)` | |
| 2452-2490 | bell state, `ringBell`, `spawnVillager` (fn) | |
| 2493-2496 | `CHUNK_CELLS, CHUNK_W`, `BIOME` | TDZ before this line. |
| 2498-2691 | biome fns, `buildChunk` | |
| 2693-2715 | `updateChunks` fn | |
| **2716** | **`updateChunks();`** at load (first legacy chunk build around camera (21,29): 25 chunks) | |
| 2719-3000 | unit mesh builders / `spawnUnit` etc (fns), `fireballs`, `FB_GEO` | |
| 3278-3319 | initial spawns: 5 P1 + 5 P2 soldiers, TNT, wizard, cook, spy, ranger, assassin, funny, cavalry, builders, shield, medic, 9 villagers (all y=0.4) | |
| 3321-3339 | `units.forEach` init (HP bars etc. via addHPBar/addStaminaBar 5-line fns at 4275/4737) | |
| 3342-3358 | `selRing`, `selStratRing` | |
| 3360-3376 | `groundPlane`, `cameraMode`, `ghostLocked`, `possessedUnit`... | |
| 3381-3393 | `ghostKeys`, `GHOST_SPD`, `_fwd...`, `_camYaw/_camPitch`, `_terrainRay` | |
| 3532-3550 | `_initFullscreenBtn` IIFE, `_noLock` | |
| 3552-3697 | pointerlock/keydown/keyup listeners, `controlMode` (3697) | |
| 3814-3880 | mouse listeners, `raycaster` (3855), click listener on canvas (3858) | |
| 4139-4146 | `playerMana`, `MAX_MANA`..., `SHOT_GEO/MAT`, `_shotRay` | |
| 4267-4273 | unit combat consts, `_unitShotRay` | |
| 4460-4470 | `BUILD_*`, `_buildStatusEl`, `GHOST_MAT` | |
| 4667-4735 | FOG/INTEL/REVEAL consts | |
| 4763-4791 | `_miniCtx`, `_MINI_*`, `_miniSnaps`, `_miniCanvas` | |
| 4930-4935 | radio HUD consts | |
| 5007-5019 | `tickDayNight` | |
| 5024-5025 | `VILLAGER_SPD*` | |
| 5167-5172 | cmd menu consts | |
| 5243-5244 | `_grainCtx`, `_grainFrame` | |
| **5259** | **`let gameState = 'TITLE'`** | TDZ before this; only read inside functions. |
| 5262-5276 | `_initMenuState` IIFE: adds `menu-blur` to canvas, hides HUD | |
| 5413 | `const clock = new THREE.Clock()` | |
| 5415-5492 | `animate()` | |
| 5493 | `animate();` first frame | |
| 5498-5500 | window.tsNav etc. | |

### TDZ traps for code inserted at the marker (line 1109)
Module code at 1109 runs when the script reaches that line. Safe to read AT LOAD (declared above 1109): `scene, camera, CX, CZ, audioListener, audioCtx, _mkBuf, playAt, playUI, renderer, _ambLight, sun, fill, _skyCanvas/_skyTex/_skyDome, _mkTex, _rpt, _TEX_*, _NRM_*, MAT, MAT_BIOME, BMAT, LEAF_COLS, leafMat, collidables, flagMeshes, units, destructibles, castles, towers, tents, houses, villagers, craters, COLS, ROWS, CS, T, RAW_MAP, tileAt, ENEMY_BASE_X/Z, WORLD_BOUND, playerGold, playerHP, chatLog` and the hoisted function declarations.
NOT yet initialised at 1109 (ReferenceError "Cannot access before initialization" if touched at load; fine inside functions called later):
- `_P` (1123; so `generateHeight/_n2/_chunkTerrainY` are unusable at marker-load time even though the function declarations are hoisted; fine from MC.init at 2294 on)
- `DAY_LENGTH`, `_dayT` (2271-2272) so `nightness()` (hoisted function) THROWS if called at marker load. First safe point is 2294.
- `KEEP_POS, WHEAT_A..FORGE_WP` (2279-2283), `forts, arrows, shockwaves, chunks, _lastCX, _lastCZ, ARROW_*, BLAST_R` (2286-2293)
- `envGroup, BASE_GEO` (2296-2298), `CHUNK_CELLS, CHUNK_W, BIOME` (2493-2496), `U_COL` (2719), `selRing/selStratRing` (3342), `cameraMode, ghostLocked, possessedUnit, isPossessing` (3371-3376), `ghostKeys, _terrainRay` (3381-3393), `controlMode` (3697), `raycaster` (3855), `playerMana, MAX_MANA, _shotRay` (4139-4146), `gameState` (5259), `clock` (5413), `_grainCtx` (5243).
Rule: the MC module may define its namespace/functions at 1109 and build its audio buffers there (needs only `_mkBuf`/`audioCtx`), but must read `chunks`, `forts`, `_dayT`, `DAY_LENGTH`, `nightness`, `gameState`, `cameraMode`, `possessedUnit`, `selRing`, `ghostKeys`, `controlMode`, `playerMana`, `raycaster`, etc. only inside functions invoked after load (MC.tick, MC.onDayNight, event handlers).

### Exactly where `MC.init()` must run
Insert `MC.init();` between line 2293 (`const BLAST_R = 5 * CS;`) and the `// ─── Build terrain` banner at 2295. At that point scene/camera/renderer/audio/materials/BMAT, `_dayT/DAY_LENGTH/nightness`, `KEEP_POS`, `chunks`, `forts` exist, it is BEFORE the legacy cell loop (2300-2340), before every building/tower/castle/tent/villager/unit spawn at y=0.4 (2335-2449, 3288-3319; they can now query `MC.heightAt`), and before the first `updateChunks()` (2716). It must NOT read `envGroup` (2296), `CHUNK_W/CHUNK_CELLS/BIOME` (2493-2496) or anything after 2293. MC.init should synchronously build at least the chunk ring around the camera spawn (21,1.6,29) (and the P1 base/HQ area) so spawn-time `heightAt` queries are valid, then stream the rest in MC.tick with a per-frame meshing budget (about 2-3 ms; dt is clamped to 0.05 at 5417).
Also add a one-time `renderer.compile(scene,camera)` after MC.init (optional) to avoid the first-frame shader hitch behind the menu blur.
If `updateChunks()` at 2716 and 5485 are removed/stubbed (A1), `chunks` stays an empty Map so legacy raycasts at 3399/4241/4494 do not crash.

### animate() (5415-5492) and where MC hooks go
```
5416 requestAnimationFrame(animate)
5417 dt = min(clock.getDelta(), 0.05);  t = clock.getElapsedTime()
5421-5426 if(gameState !== 'PLAYING'): tickDayNight(dt); flag wave; renderer.render; return
5428      if(_gameOver){ render; return }            // no ticks, no day/night, no MC
5431-5438 flags, selRing pulse
5441-5445 mana regen + updateAmmoBar() + HP regen + updatePlayerHPBar()    <- DOM writes every frame
5447-5483 tick* calls (shots, sparks, combat, unit shots, HP bars 5452, stamina bars 5453, unit movement 5454, scout, TNT, ... builders 5468, oil, spikes, tickDayNight 5471, nightRest, villagers 5473, shield, medics, castle/tower HP bars, fog of war 5478, intel 5479, terrain reveal 5480, mini snap 5481, drawMiniMap 5482, tickWind 5483)
5484      wizard cooldowns
5485      updateChunks()            <- legacy streaming, based on camera.position BEFORE this frame's camera move
5486-5487 tickGhost(dt) (camera move + getGroundY y lock) / tickPossess(dt) (unit move; sets mesh.position.y = 0.4 at 3499)
5490      _updateGrain();  5491 renderer.render
```
Menu state (`gameState !== 'PLAYING'`, i.e. TITLE until `_doStartPlaying` at 5365): ONLY `tickDayNight(dt)`, flag wobble and `render`. Camera is static at (21,1.6,29) looking at (21,1.6,15) (737-738), canvas has CSS `blur(8px)` (5263), no `updateChunks`, no unit/villager ticks. So the voxel world, sky and day/night must render correctly with only `MC.onDayNight` (via tickDayNight) running; add `MC.tick(dt)` after 5422 so queued chunk meshing can finish during the menu.
Recommended insertions in the PLAYING path:
1. Replace line 5485 `updateChunks();` (or delete it) and put `MC.tick(dt)` AFTER the camera/possess moves, i.e. right after line 5487, so chunk streaming uses this frame's camera position.
2. Right after `MC.tick(dt)` add the snap-movers-to-ground post-pass (units, villagers, shield men, builders, catapults, boulders if needed, spike/cauldron ghosts): `for(const u of units) u.mesh.position.y = MC.heightAt(x,z)+0.4`; same for `villagers`. It MUST come after tickPossess because 3499 hard-resets `mesh.position.y = 0.4` every frame (unless 3499 is patched, see A1), and after all movers (5454, 5473, 5474, 5475). Camera in possess mode is parented to the unit mesh (3446) so it follows automatically; ghost camera y is set in tickGhost (3424).
3. HP/stamina bars (5452-5453) run before the snap, so they trail by one frame in Y: either call the snap earlier plus patch 3499, or accept (1.4/1.28 offsets, not noticeable).
4. `MC.onDayNight` is called from tickDayNight (see section 2) so both states are covered; do not call it again from animate.
5. `_gameOver` branch (5428) skips everything including day/night: fine.
6. Add `MC.explode(pos, BLAST_R)` hook in `explode(unit)` (4074; crater creation at 4108-4115 uses a flat disc at y 0.44, which will float above/in the voxel terrain).

---------------------------------------------------------------------------------------------------
## 4. Materials and textures

Texture helpers:
- `_mkTex(size, fn)` (980-984): square `<canvas>`, `CanvasTexture`, `wrapS=wrapT=RepeatWrapping`. Default filters (Linear mag, LinearMipmapLinear min, mipmaps generated, no anisotropy). `_rpt(tex,rx,ry)` (985-987): `tex.clone()` + repeat; each clone is a separate GPU texture upload of the same canvas. Called per call site, including each `makeHouseMesh` (2159) and `makeBellMesh` (2196) call.
- Canvas sizes: `_TEX_GRASS` 256 (990), `_TEX_STONE` 256 (1005), `_TEX_WOOD` 128 (1020), `_NRM_GRASS` 256 (1034), `_NRM_STONE` 256 (1044). All drawn with random soft circles/strokes (not pixel art). Cost at load: few thousand arc draws (about tens of ms).

| Material | Line | Used by | Verdict |
|---|---|---|---|
| `MAT.grass` | 1060 | legacy terrain only (2306, 2619, 2638) | drop with terrain |
| `MAT.trunk` | 1064 | `makeTree` 1167, `makeFallenLog` 2533, instanced trunks 2667 (all terrain-only) | drop with terrain |
| `MAT.mountain` | 1067 | terrain 2327, 2521/2524 boulders, 2589/2596 | drop with terrain |
| `MAT.snow`, `MAT.water`, `MAT.waterBed` | 1071-1076 | terrain only (2329, 2311-2313, 2570-2576, 2601) | drop (water look can be reused for the voxel water material) |
| `MAT_BIOME.sand/dryRock/dense/river` | 1079-1084 | `buildChunk` only (2578, 2582, 2619) | drop |
| `LEAF_COLS`, `leafMat`, `_INST_LEAF_MATS`, `_INST_TRUNK_GEO`, `_INST_CANOPY_*_GEO` | 1085-1086, 1157-1161 | makeTree (1166), instanced trees (2667-2669) | drop with chunks/trees |
| `_TEX_GRASS`, `_NRM_GRASS` | 990, 1034 | only MAT.grass | drop (saves two 256 canvases) |
| `_TEX_STONE`, `_NRM_STONE`, `_TEX_WOOD` | 1005-1056 | also `BMAT.stone/wood` and house/bell meshes | MUST STAY |
| `BMAT.stone` (1090), `.wood` (1092), `.dark` (1091), `.flagP1/P2/N` (1093-1095) | buildings, flags (1179-1345, 1968-1970, 2011-2013, 2074-2089, 2107, 2334, 2343, 2364-2366, 2645, 2649, 4522) | MUST STAY (flags are animated via `flagMeshes`). |
| `GHOST_MAT` (4465), `ARROW_MAT` (2292), `SHOT_MAT` (4145), HP-bar MeshBasic mats (4278-4283, 4738-4744), per-unit Lambert mats (2729-2745 etc.) | | MUST STAY |
Safe-to-keep alternative: leave all MAT/leaf code defined and just stop calling it (function bodies are only evaluated at call time). Removing the definitions saves roughly 50-100 ms of load and about 8 GPU textures. If `MAT` is removed, also remove `makeTree` (1164), `makeBoulder` (2519), `makeFallenLog` (2531), `buildChunk` (2539) and the loop at 2300-2340, otherwise they reference a missing identifier at runtime.

### Cheap pixel-art restyle of building materials (NearestFilter)
- In `_mkTex` (983) after creating the texture: `t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapLinearFilter;` (or `NearestFilter` with `generateMipmaps=false`). `tex.clone()` in `_rpt` copies filters, so BMAT and house/bell textures inherit it. This is a 1-line change but noisy 256 px stipple will just look like sharp noise.
- Better: add a downsample step in `_mkTex` (after `fn(...)`): draw the 256 canvas into a 16x16 or 32x32 canvas with `imageSmoothingEnabled=true` (averages) and use THAT canvas for the CanvasTexture; with Nearest filters you get chunky MC-style pixels with the same stone/wood palette and zero new art. Use repeat counts as is (BMAT.stone 2x2, wood 3x3, house 2x2).
- Drop normal maps for the flat MC look: remove `normalMap:_rpt(_NRM_STONE,2,2), normalScale:...` from BMAT.stone (1090); saves a texture sample and a tangent calc per fragment.
- Set `metalness:0`, `roughness:1` on BMAT (1090-1092) and kill `scene.environment` to stop the PBR sheen; bump BMAT colours to saturated MC hues if desired (wood `0x9c6b3a`, stone `0x8a8a8a`).
- Anisotropy not set anywhere; irrelevant for Nearest.
- Voxel atlas texture: build a NEW `CanvasTexture` (power-of-two size, e.g. 256x256 of 16x16 tiles) with `magFilter=NearestFilter`, `minFilter=NearestMipmapLinearFilter` plus tile padding (or `generateMipmaps=false` + `NearestFilter`) to avoid bleeding. `MeshBasicMaterial({map:atlas, vertexColors:true, fog:true})`, leaves `alphaTest:0.5`, water a separate transparent material.

---------------------------------------------------------------------------------------------------
## 5. Audio

Machinery (741-917):
- `audioListener = new THREE.AudioListener(); camera.add(audioListener)` (741-742). `audioCtx = audioListener.context` (743). The listener follows the camera automatically through render updates.
- Autoplay: `['click','keydown'].forEach(ev=>document.addEventListener(ev, ()=>{ if(audioCtx.state==='suspended') audioCtx.resume().then(_initWind); else _initWind(); }, {once:true}))` (744-747). `_doStartPlaying` also calls `audioCtx.resume()` at 5371. `playAt` and `playUI` return immediately while `audioCtx.state==='suspended'` (884, 894), so sounds are silently dropped until the first user gesture; no queueing.
- `_mkBuf(fn, dur)` (749-754): mono AudioBuffer at ctx sample rate, `d[i] = fn(t_seconds, p_0to1)`, called sequentially for i=0..len, so stateful closures (low-pass filters) work if created fresh per buffer. Buffers can be created while the context is suspended.
- `playAt(worldPos, buffer, refDist=CS(3), rolloff=2.5)` (883-891): allocates an `Object3D` anchor, adds it to `scene`, creates a `PositionalAudio` (distanceModel 'inverse', `setMaxDistance(60)`), plays, and removes the anchor on `source.onended`. Gain at distance d is `ref/(ref+rolloff*(d-ref))`: with defaults (3, 2.5) at 10 u it is 0.15 (very quiet). Per call it allocates an Object3D plus a PannerNode (no disconnect), so avoid it for high-rate sounds like footsteps.
- `playUI(buffer)` (893-898): `createBufferSource` through a gain of 0.9 to `destination`. Non-positional, no pitch control.
- Wind (780-791, 903-917): looping buffer, gain driven in `tickWind` by `setTargetAtTime` every frame (5483). `SND_WIND` buffer is generated at load.
- Amplitude convention for baked buffers: peak about 0.4-0.75 (e.g. `SND_HIT` 0.6, `SND_HAMMER` 0.6, `SND_CASTLE_HIT` 0.75, `SND_BOULDER_HIT` 0.8); long ones up to 0.9. Keep new SFX peaks at 0.3-0.6; UI/own sounds through `playUI` (x0.9), world sounds through `playAt` with `refDist` about 4-8 (block interaction near the player) and rolloff about 1.0-1.5. Existing refDist values: 1.5CS-10 for impacts (4959, 4073 etc.), rolloff 1.5-2.5.
- Existing sounds worth reusing for MC: `SND_HIT` (hurt), `SND_CASTLE_HIT` (hard block break), `SND_BOULDER_HIT` (explosion fallback), `SND_CASTLE_FALL` (big explosion), `SND_SPIKE`, `SND_HAMMER` (placing).

How to add MC block/hurt/explosion sounds with the same machinery (all inside the MC module at the marker; needs only `_mkBuf`, `audioCtx`, `playAt`, `playUI`, which exist above 1109):
```js
function _noiseBuf(dur, lpA, env, tone){            // fresh filter state per buffer
  let lp=0;
  return _mkBuf((t,p)=>{ lp = lp*lpA + (Math.random()*2-1)*(1-lpA);
    return (lp*1.8*(env(p)) + (tone?Math.sin(2*Math.PI*tone*(1-p*0.4)*t)*Math.exp(-p*10)*0.35:0)) * 0.5; }, dur);
}
const MC_SND = {
  breakStone: [..variants..],               // 3 variants each: lpA 0.55..0.75, tone 140..180, dur 0.22
  breakDirt:  _noiseBuf(0.20, 0.85, p=>Math.exp(-p*9), 0),
  breakWood:  _noiseBuf(0.22, 0.60, p=>Math.exp(-p*8), 190),
  place:      _noiseBuf(0.12, 0.70, p=>Math.exp(-p*22), 120),
  step:       _noiseBuf(0.10, 0.90, p=>p<0.1?p/0.1:Math.exp(-(p-0.1)*18), 0),  // soft thud, vol 0.25 peak
  hurt:       _mkBuf((t,p)=>Math.sin(2*Math.PI*(210-p*120)*t)*Math.exp(-p*7)*0.55, 0.28),
  explode:    _mkBuf((t,p)=>{ /* brown noise + 45 Hz sine, env exp(-p*2.2) */ }, 1.4),
};
```
- Play helper with pitch/volume variation (non-positional, for the player's own actions and footsteps): a small function copying `playUI` but with `src.playbackRate.value = 0.85+Math.random()*0.3` and `gain.gain.value = vol`. Needed because playUI has fixed gain and rate. Guard with `audioCtx.state==='suspended'` like the existing helpers.
- World events (block broken by an explosion, other units): `playAt(new THREE.Vector3(x,y,z), MC_SND.breakStone[i], 6, 1.2)`.
- Footsteps: call the pitch helper (not playAt) every about 0.35-0.5 m of travel in tickGhost/possess; pick buffer by block under feet.
- Each new sound is built at load once (cost about few ms total); to cut variants, derive them by pitch rate rather than separate buffers.

---------------------------------------------------------------------------------------------------
## 6. Frame-loop hotspots with about 100 chunks and 100 entities

1. Per-shot full-scene work (4171-4255 `tickPlayerShots`): for EVERY player shot EVERY frame it rebuilds `units.flatMap(... traverse ...)` (4184: array of every mesh of every unit, about 3-20 per unit), traverses every castle (4209-4210) and tower (4226-4227) mesh tree again, then 4241 raycasts `[envGroup, ...chunks.values()]` recursively (against ALL terrain meshes; with 100 merged chunk meshes that is 100 mesh BVH-less triangle loops of tens of thousands of triangles each, per shot per frame). Fix: cache `unit._hitMeshes` once at spawn (the same traverse that already sets `unitRef` at 2760, 2786, ...) and a global `_unitHitList` rebuilt only when `units` changes; sphere pre-test (distance to the shot segment less than 1.2) before `intersectObjects`; cache castle/tower mesh lists; replace the terrain raycast with `MC.raycast`/voxel DDA or `heightAt(x,z) > pos.y` point test (A1/A2 own the replacement).
2. `tickUnitShots` (4384-4460): per shot per frame `units.filter(...)` plus `flatMap(traverse)` (4395-4396). Same fix. (Allocation heavy: every frame creates hundreds of arrays under combat.)
3. Event-handler allocations: `units.flatMap(traverse)` and `forts.flatMap(traverse)` in the click handler (3872, 3875), E-key handler (3630, 3633), ghost-click (3858-3880 region). Not per-frame but allocate on every click; use the same cached lists.
4. `getGroundY` (3395-3405): `intersectObjects([envGroup, ...chunks.values()], true)` with a new `Vector3` each call; called 2x per frame in tickGhost (3415, 3423) plus possess/ghost placement (3459, 4494). With 100 chunk meshes this is the single worst per-frame raycast. Replace with `MC.heightAt(x,z)` (A1 territory).
5. DOM writes every frame (5442, 5445): `updateAmmoBar()` (4148-4152) and `updatePlayerHPBar()` (686-690) each do 2 `getElementById` plus `style.width` and `textContent` writes every frame even when values are unchanged. mana regenerates continuously only below MAX; HP regen likewise. Fix: cache the 4 elements in consts and compare to last integer percentage/number before writing (or throttle to 10 Hz).
6. `tickTerrainReveal` (4729-4735 plus `_revealAt` 4721-4727): for every P1 unit every frame it builds up to about 29 template strings `${cx},${cz}` and `Set.add`s them (about 100 units x 29 = about 2900 string allocations/frame). Fix: remember `u._rcx/_rcz` and call `_revealAt` only when the unit's reveal cell changes; use numeric keys (`(cx+32768)*65536+(cz+32768)`).
7. `drawMiniMap` (4828-4922) every frame (5482): clearRect + up to about 24x24 cells each building a template string for `_revealedCells.has`, unit dots, castle shapes. Fix: redraw at 10 Hz (every 6th frame) and with numeric keys. Also `tickMiniSnap` (4773) allocates a 100-object array 5x/s (fine).
8. HP and stamina bars (4290-4301, 4747-4761): per unit per frame `lookAt` + 4 extra draw calls (bg+fill x2, all `depthTest:false`, renderOrder 999/1000) = 400 extra draw calls at 100 units. Fix: hide (`pivot.visible=false`) when hp==maxHp and stamina full, or beyond about 30 units from the camera; or merge into one instanced quad set.
9. Draw-call count: every unit builds its own geometries and materials (e.g. 2727-2745 `new CylinderGeometry/MeshLambertMaterial` per unit; mats not shared), so 100 units are about 300 meshes plus 400 bar meshes; the shadow pass doubles the unit cost. Disabling shadows (922/940) and bar culling are the cheap fixes; sharing geometry/material by player in `buildUnitMesh` is the next step.
10. Light-count recompile hitch on medic E-press (1657-1665) - see section 1 (pre-create the light, toggle intensity).
11. `_updateGrain` (5245-5254) every 5th frame allocation of 262 KB ImageData plus 65 k random fills; removable (section 1).
12. `playAt` allocates per call (883-891); `tickCombatAudio` (3058-3082) and tickIntel (4687) call it for scout pings and warnings; acceptable at current rates but do NOT use it for footsteps/block sounds at high frequency (section 5).
13. `tickWind` (911-917, called 5483) calls `setTargetAtTime` every frame, piling automation events; only update when the target volume changes by more than 0.01.
14. O(n^2) loops: tickUnitCombat (4314), tickFogOfWar (4668), tickIntel (4687, also `units.includes` per intel entry at 4690), tickCombatAudio (3058): about 10 k distance checks each at 100 units; acceptable (about 0.1 ms) but they all read `u.mesh.position` so keep positions authoritative on the mesh.
15. Renderer: `setPixelRatio(devicePixelRatio)` (920) with MSAA plus CSS `filter` on the canvas (109) are the main GPU/compositor costs; cap DPR at 1.5 and drop the filter.
16. `setOpacity()` (3050-3053) toggles `material.transparent` on every material of a mesh (ranger stealth, 3017, 4603): each flip recompiles that material's program; minor but can hitch.

---------------------------------------------------------------------------------------------------
## Patch-site summary (rendering/loop concern only)
1. CSS 109 (remove filter, keep display/cursor)
2. CSS 135-141 (vignette soften/hide)
3. 550 / CSS 143 (hide grain) and 5490 (remove `_updateGrain()` call)
4. 732 (background colour)
5. 733 (fog density/type)
6. 736 (camera far)
7. 920 (pixel ratio)
8. 922-923 (shadows off)
9. 924-925 (NoToneMapping)
10. 936 / 938 / 940 / 946 (initial light values, sun.castShadow=false)
11. 956-962 (sky gradient stops) plus `_skyDome` follow camera
12. 976 (scene.environment optional)
13. 983 (`_mkTex` Nearest and/or downsample) and 1090 (normalMap removal)
14. 1109 (MC module insert; audio buffers, helpers)
15. 2271 (DAY_LENGTH)
16. 2294 (`MC.init()` call)
17. 5007-5019 (tickDayNight rewrite + `MC.onDayNight`)
18. 5422 (menu branch `MC.tick(dt)`)
19. 5485 (remove `updateChunks()`) and after 5487 (`MC.tick(dt)` + snap-movers pass)
20. 686-690 and 4148-4152 (cache DOM refs / change-detect), or at call sites 5442/5445
21. 3630/3633, 3872/3875, 4184, 4210/4227, 4396 (cached unit/castle/tower hit-mesh lists)
22. 4729-4735 (reveal throttle) and 5482 (minimap throttle)
23. 1657-1665 (medic PointLight pre-create + intensity toggle)
24. 4074 (explode hook `MC.explode`) and crater 4108-4115
Related to A1 (listed only for ordering): 3499 (`mesh.position.y = 0.4`), 3395 (getGroundY), 4241, 4494, 2300-2340 loop (keep HQ `spawnTower`), 2716 (`updateChunks()` at load).
