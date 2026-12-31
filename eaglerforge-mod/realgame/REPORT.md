# Real-game measurements: Sky Realm (realm.js v11) and Redsteel (redsteel.js v15)

Everything here was measured in the REAL EaglercraftX 1.8.8 (u53, sha256 `37b7a696...a41dcb`) patched with EaglerForgeInjector v2.7.97
("EaglerForge" ticked, Minify off, "Make modded client"), run headless in Chromium 159 with software WebGL (SwiftShader), 800x450, in a 4-CPU
sandbox, with the mods loaded the same way the game loads them (Mod Manager storage = IndexedDB `EF_MODS`). The mods were **not edited**
(copies of `eaglerforge-mod/realm.js` and `redsteel.js` were seeded; the only addition is a `//# sourceURL` comment line so the profiler can name them).

**Read the numbers as RELATIVE.** Software WebGL on 4 shared CPUs is not a Mac: absolute milliseconds and frame rates mean nothing for the kid's machine,
and two idle worlds in this sandbox differ by up to ~10 percentage points of main-thread busy time (terrain/trees differ: the seed field did not take, every world is random).
The useful question is "what changes when the mod builds", and the profiler tells us which functions are responsible.

## 1. Short answers

* **The mods' own JavaScript is irrelevant.** realm.js used **50-84 ms of self time in a 45 s build** on the main thread (0.1-0.2 %), redsteel.js **7 ms in 33 s of idle**, realm.js switched off **3 ms in 33 s**.
  Largest realm.js functions: `tickBody`, `hud`, `perfNow`, `posf`, `splitFill` (a few ms each). The mod's own `/realm lag` meter agreed (0.05 ms per tick on average, worst 18.5 ms).
* **In this sandbox `/realm build 8` does not make the game visibly stall.** Main-thread update events (the 20 Hz game tick) have p95 71 ms idle vs 73-77 ms while building, worst gap 87 ms idle vs 156-174 ms while building.
  Busy time of the main thread went from about the same-world idle level +0 to +9 percentage points (details in the table). I could **not reproduce "really laggy"**.
* **Splitting /fill into pieces of 60 (run C) vs whole commands (run B) helps only a little here:** main busy 33.9 % vs 40 %, meshing 475 vs 1051 ms, block placing 226 vs 331 ms, worst tick gap 156 vs 174 ms. (One run each: treat as a hint, not a proof.)
* **Single commands in empty sky (y 152-184, 22 blocks from the player) are cheap:** /fill of 10, 60 and 169 blocks, glowstone, sea lantern and stone each cost within +-130 ms of busy time over a 6 s window next to a ~2400 ms baseline (noise level), and the worst tick gap stayed 76-97 ms (baseline 84 ms). Every block was verified to be really placed (ids 1, 89, 169).
* **What the game is actually spending time on (idle and building alike):** TeaVM's emulation of Java `long` (`Long_create`, `Long_fromInt`, `Long_mul`, `Long_shru`, `Long_lo`...) is the single biggest group: about 40-45 % of all main-thread busy time (non-idle samples) and 27-37 % in the server worker;
  it grows the most during building (chunk keys, `LongHashSet`, `ChunkProviderServer.chunkExists`). Then entity/GUI/GL code and chunk meshing (`VisGraph`, `CompiledChunk.isLayerEmpty`, `ExtendedBlockStorage.get`).
  Lighting (`checkLightFor`, `updateLightByType`, ...) was only 20-80 ms per run: **lighting was NOT the cost here** (a 8-island realm lights little; the sky above flat ground is already lit).

## 2. Not tested / unknown (be careful with conclusions)

* The kid's real hardware, a real GPU, their render distance (this game reports 4 chunks), their resource pack and a long session.
* Only the first stage of the build (`/realm build 8`: gate + main island + first islands, ~60-70 commands, 41-47 s) was measured. The rest of the parkour is built while walking along it, the kitten room near the finish and the portal scanner were **not** run (it needs the player to travel; headless I did not try).
* Only ONE run per scenario (plus 5 repetitions for single commands). I did not measure run-to-run variance beyond the idle spread described above.
* Redsteel's per-frame render hooks cannot be separated from world-to-world noise: run E (redsteel only) had 39.6 % main busy but the same world's settle windows showed 43 %, while run D (realm + redsteel injected) showed 31 %.

## 3. Things that did not work / surprises

* **The injector page works headless.** Only two cosmetic CDN stylesheets (cdnjs, maxcdn) are blocked by the sandbox; patching a 69 MB HTML takes ~10 s. Output: `processed.html` 78 MB (never committed).
* **No "Mods" button on the main menu** in this build: the EaglerForge Mod Manager overlay (screenshot 01) appears at start-up. I seeded mods through IndexedDB (`addFileMod(name, text)` is a global in the patched page) and reloaded; the loader prints `[EaglerML] Successfully loaded realm.js via method A.` Mods are executed as `data:text/javascript,...` scripts (that is how to find them in a profile).
* **Roughly 1 world creation in 3-4 hangs forever on "Downloading terrain"** (screenshot 04): 4 hangs in about 14 boots (both mods twice, realm.js alone twice; redsteel.js alone 0 of 3, no mod 0 of 2). The client keeps ticking normally (I paused it in the debugger: it was sending position packets), the server never delivers terrain. Not caused by one mod (realm alone hung too). Cause unknown; `fullrun2.sh` simply restarts the browser. **Does the kid ever see this?** Unknown.
  Because of one hang I first thought "realm + redsteel together hang", so run D loads **realm.js through the loader and injects redsteel.js with `eval` into the running page**. The injected redsteel printed no chat message in D (in E, loaded normally, it printed "Redsteel: crafting recipes registered..."), so whether it initialised completely in D is **unverified**; its hooks/ticks did run (D's mod-JS total includes it).
* Profiler start/stop itself freezes the page ~1 s: the harness ignores gaps in the first 2.5 s of each profile (an early version reported fake 0.8 s stalls at idle).
* Playwright's `page.mouse.click` works on the game canvas (the game has mouse focus, `mc.inGameHasFocus` = 1) in headless Chromium: a "Pointer Lock requires a user gesture" page error appears once at boot but later clicks work.
* The seed field did not take (spawn differs every run), the world is always creative with cheats on after one click on "Game Mode".

## 4. Step 6: API assumptions checked in the real game

| # | assumption | verdict | evidence |
|---|---|---|---|
| 1 | `ModAPI.hooks.methods` is a big table with the keys the mods look for | **YES** | 19067 keys. `/_RenderItem_renderModel/`: `nmcre_RenderItem_renderModel`, `...renderModel0`, `...renderModel1`. `/_EntityOcelot_interact$/`: `nmep_EntityOcelot_interact`. `/_Item_getColorFromItemStack$/`: `nmi_Item_getColorFromItemStack` (10 more with other class names: ItemColored, ItemLeaves, ItemLilyPad, ItemDoublePlant, ItemArmor, ...). `/_LayerArmorBase_renderLayer/`: `nmcrel_LayerArmorBase_renderLayer`. Also `nlev_EaglercraftUUID_hashCode`. `Object.keys(H)` + regex filter costs 2.2-7.2 ms per call (first call slowest): do it once, never per tick. |
| 2a | `ModAPI.mc.gameSettings.keyBindUseItem.isKeyDown()` works | **YES, but returns a NUMBER (0/1), not a boolean** | `isKeyDown: 0`, `typeof` = number |
| 2b | `ModAPI.mc.objectMouseOver` and `.entityHit` readable | **YES** | `objectMouseOver` is an object, `.entityHit` is `null` or an entity wrapper (was an ocelot when the crosshair was on it). `.typeOfHit` is a Java enum: converting it to string throws "Cannot convert a Symbol value to a string" |
| 2c | `ModAPI.mc.gameSettings.renderDistanceChunks` | **YES** | number, 4 |
| 3a | `world.loadedEntityList.size()/get(i)`, `e.posX/posY/posZ`, `getClassById("net.minecraft.entity.passive.EntityOcelot").instanceOf(raw)` | **YES** | list of 15-17 entities; ocelots found via instanceOf; positions are plain numbers. `.size()` costs 0.5 us |
| 3b | `/summon Ozelot x y z {Age:-9999999,PersistenceRequired:1b}` | **YES** | "Object successfully summoned"; wrapper reports `isChild()` = 1 |
| 3c | `/entitydata @e[type=Ozelot,r=3,c=1] {CustomName:"Aitheright Kitten"}` | **YES** (note: r=6 worked as well) | `getCustomNameTag()` then returns the name (as a Java string object: convert with `ModAPI.util.unstr(x)`; direct JS comparison does not work) |
| 3d | wrapper offers `isTamed()`, `getOwnerId()`, `getCustomNameTag()` | **YES** | all three are functions. `isTamed()` returns a number 0/1, `getOwnerId()` returns a Java string object (`unstr` gives "") |
| 3e | `/entitydata ... {OwnerUUID:"<ModAPI.player.getUniqueID().toString()>"}` makes `isTamed()` true | **NO (not observed)** | `getUniqueID().toString()` returns a Java string object, `unstr` gives `f629d973-...`. The server accepts the command (chat: "Entity data updated to: {... OwnerUUID:\"f629...\" ...}") but 2 s and 5 s later the client entity still has `isTamed()` = 0 and `getOwnerId()` = "" (3 attempts, with AI on and off, also with Sitting). I could not tell whether the server entity really became tamed (the client copy did not). **realm.js `/realm kitten tame` uses exactly this command: it probably does not work.** |
| 4 | block reading as in `makeReader()`/`blockPosCtor()` | **YES** | BlockPos(int,int,int) constructor found via `ModAPI.reflect`; `getChunkFromBlockCoords(pos).isEmpty()` = false in loaded chunks. Ids: stone **1**, lava (as placed by `/setblock ... lava`) **10** (flowing lava; source lava would be 11: handle both), redstone_block **152**, red_sandstone **179**, stained_glass **95** (any colour: data value not visible through the id), air 0, glowstone 89, sea_lantern 169. One complete read costs **3.6 us** (constructor ~0, chunk check 2.1, state+block+id 2.1) |
| 5 | with fish in hand, a real right-click on the canvas reaches the `EntityOcelot.interact` hook | **YES** | Wrapped `nmep_EntityOcelot_interact`; with the crosshair on a frozen (`NoAI`) kitten, 4 real `page.mouse.click(..., {button:'right'})` fired the hook **8 times (2 per click: the game calls it twice)**; realm.js's own `/realm kitten` panel agreed ("right-clicks on ocelots seen 4, on the kitten 4"; its judge said "wild, creative -> not counted"). `mc.rightClickMouse()` also fired it (2 calls). **Not verified:** that vanilla taming then works (see below) and that fish *given to a tamed kitten* are counted, because I never got a tamed kitten. |
| 6a | rate of the "update" event at idle | **20.05 per second** | 202 events in 10 s: p50 49.3 ms, p95 71 ms, max 95 ms (also 20.0/s in every run) |
| 6b | cost of `ModAPI.util.wrap` / wrapper reads | **tiny** | `wrap(raw)` 0.15 us, property read 0.22 us, method call 0.4 us, `ModAPI.util.str("/fill ...")` 0.75 us |

Vanilla taming test (not conclusive): 15-20 right-clicks with raw fish in hand did not tame the kitten. With `NoAI:1b` taming cannot work in vanilla (the tempt AI must be running); with AI on the crosshair was never on the (moving) kitten (0 of 20), so it proves nothing. Rerun with a sitting/fenced kitten if it matters (`verify5.js`).

## 5. How it was run (exact commands)

```
# prerequisites: node + playwright (global), the original HTML downloaded to an empty directory (never committed)
mkdir /tmp/dl_game && curl -L -o /tmp/dl_game/game.html https://github.com/Eaglercraft-Archive/unminified-eaglercraft-builds/releases/download/u53/EaglercraftX_1.8_Offline_en_US.html
sha256sum /tmp/dl_game/game.html        # 37b7a6967c78598abcd444d39f73c5c7636d1d803571b2fdac6d7761a0a41dcb
mkdir /tmp/patched && NODE_PATH=$(npm root -g) node patch.js /tmp/dl_game/game.html /tmp/patched      # drives the injector page, saves /tmp/patched/processed.html
(cd /tmp/patched && python3 -m http.server 8000 &)
./runall.sh                            # runs A + cmdA + B-D + verify + E + F (about 1 hour; each run = fresh browser profile and fresh world)
python3 -I tables.py                   # markdown tables from results/*.json
```
Files: `patch.js` (injector), `startbrowser.sh` (Chromium with SwiftShader and CDP port 9222), `lib.js` (menu clicks: `enterWorld`, IndexedDB mod seeding), `boot.js`, `prof.js` (raw CDP client: attaches the page and every worker with `Target.setAutoAttach flatten:true`, `Profiler.setSamplingInterval` 500 us, self time per function), `measure.js` (categories, gap statistics, busy bursts, mod attribution), `run.js` (one run: settle, profile, command, wait for "is ready!"), `cmdtest.js` (single commands), `verify*.js` (Step 6), `fullrun2.sh` (fresh browser + retry for the "Downloading terrain" hang), `step6.sh`, `inject.js`.
Menu coordinates at 800x450: content warning Done (400,222), profile Done (400,252), "Do not show again" (400,257), Singleplayer (400,169), Create New World (478,407) then (400,161), game mode button (400,125) twice = Creative, More World Options (400,196), Done (400,196), Create (320,431). Cheats are ON by default after that.
Raw data: `results/*.json` (summaries; raw CPU profiles are not kept), screenshots in `screenshots/`.
Categories are regexes on the readable Java names (see `measure.js`); "mod JS" = frames whose script URL is a `data:text/javascript` script (the loader) or has the mod's sourceURL.

## 6. Measured tables (generated by `tables.py`)

### Runs: busy % and event-gap distribution

| run | what | wall s | main busy % | worker busy % | rAF gap p50/p95/max ms | update gap p50/p95/max ms | updates/s |
|---|---|---|---|---|---|---|---|
| A | idle 30 | 34 | 25.7 | 12.3 | 34/45/72 | 48/71/87 | 20.0 |
| B | build /realm build 8 | 44 | 40 | 23 | 45/64/238 | 49/73/174 | 20.0 |
| C | build /realm build 8 | 47 | 33.9 | 24.9 | 46/67/169 | 48/77/156 | 20.0 |
| D | build /realm build 8 | 47 | 31.3 | 18.9 | 37/53/171 | 46/73/164 | 20.0 |
| E | idle 30 | 34 | 39.6 | 23.9 | 38/51/98 | 46/71/92 | 20.0 |
| F | idle 30 | 34 | 25.5 | 17.6 | 39/53/103 | 46/78/96 | 20.0 |

### Where the time goes (ms of sampled self time; run length in the first table)


**main thread**

| category | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| mod JS (realm/redsteel) | 0 | 50 | 84 | 79 | 7 | 3 |
| Java long arithmetic (TeaVM Long_*) | 3861 | 6595 | 6801 | 5794 | 6513 | 3934 |
| TeaVM runtime ($rt_*) | 236 | 734 | 682 | 340 | 448 | 355 |
| lighting | 23 | 71 | 77 | 58 | 30 | 38 |
| block placing / world | 8 | 331 | 226 | 41 | 3 | 112 |
| meshing / chunk render | 280 | 1051 | 475 | 492 | 176 | 166 |
| packets / network | 38 | 207 | 128 | 94 | 105 | 47 |
| entities / rendering other | 1228 | 2235 | 2151 | 2103 | 1897 | 1368 |
| other game code | 2408 | 5361 | 4447 | 4584 | 3431 | 2082 |
| native/program (WebGL, GC-less natives) | 379 | 523 | 591 | 546 | 355 | 302 |
| GC | 67 | 143 | 163 | 351 | 171 | 78 |
| idle | 24653 | 25939 | 30868 | 31736 | 19998 | 24759 |

**worker thread**

| category | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| mod JS (realm/redsteel) | 0 | 0 | 0 | 0 | 0 | 0 |
| Java long arithmetic (TeaVM Long_*) | 1112 | 3442 | 4377 | 3344 | 3279 | 2211 |
| TeaVM runtime ($rt_*) | 77 | 207 | 220 | 149 | 163 | 110 |
| lighting | 25 | 51 | 48 | 20 | 30 | 14 |
| block placing / world | 90 | 175 | 271 | 167 | 145 | 79 |
| meshing / chunk render | 0 | 1 | 1 | 0 | 0 | 1 |
| packets / network | 40 | 80 | 123 | 81 | 65 | 53 |
| entities / rendering other | 511 | 1415 | 1479 | 1026 | 1055 | 714 |
| other game code | 2046 | 4223 | 4692 | 3708 | 2825 | 2489 |
| native/program (WebGL, GC-less natives) | 75 | 96 | 104 | 107 | 73 | 55 |
| GC | 64 | 210 | 255 | 102 | 227 | 90 |
| idle | 28913 | 33217 | 34979 | 37260 | 25026 | 27167 |

**Run A main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1530.1 |
| `Long_fromInt` | 652.9 |
| `Long_mul` | 382.9 |
| `Long_shru` | 340.6 |
| `Long_lo` | 308.6 |
| `nlev_EaglercraftRandom_nextInt` | 277.2 |
| `Long_shr` | 220.1 |
| `nmwc_Chunk_getBlockState` | 144.2 |
| `bindVertexArray` | 137.5 |
| `JavaError` | 134.9 |
| `nmcr_RenderGlobal_renderBlockLayer` | 132.9 |
| `Long_and` | 122.5 |
| `Long_add` | 89.5 |
| `$rt_exception` | 85.6 |
| `nmw_World_getChunkFromBlockCoords` | 79.2 |

longest busy bursts (start ms, duration ms, top functions):
- 0 ms, 130 ms: (program) 38, Long_create 26, Long_fromInt 12
- 10445 ms, 25 ms: Long_create 7, uniform1f 4, Long_fromInt 2
- 19609 ms, 23 ms: Long_create 4, Long_mul 2, nlevit_ClientMain__main 2
- 10500 ms, 22 ms: nlev_EaglercraftRandom_nextInt 4, bindTexture 3, Long_mul 3
- 7846 ms, 21 ms: Long_create 5, Long_lo 3, Long_mul 2

**Run A worker:e0c4ecf7: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 431.1 |
| `postMessage` | 361.3 |
| `setTimeout` | 184.1 |
| `Long_fromInt` | 132.9 |
| `nmwcs_ExtendedBlockStorage_get` | 85.4 |
| `Long_shru` | 83.4 |
| `Long_fromNumber` | 74 |
| `Long_lo` | 67.8 |
| `$rt_createLongArray` | 64.3 |
| `jl_System_currentTimeMillis` | 57.5 |
| `Long_mul` | 52.2 |
| `nlevss_EaglerIntegratedServerWorker_mainLoop` | 47.2 |
| `nlevssi_ServerPlatformSingleplayer_immediateContinueTeaVM$_asyncCall_$` | 44.2 |
| `nmwg_ChunkProviderServer_chunkExists` | 43.9 |
| `Long_and` | 40.8 |

longest busy bursts (start ms, duration ms, top functions):
- 9978 ms, 140 ms: (garbage collector) 36, cjj_Deflate_longest_match 24, jl_System_doArrayCopy 20
- 10190 ms, 73 ms: Long_create 18, Long_fromInt 4, Long_lo 4
- 10141 ms, 42 ms: cjj_Deflate_longest_match 11, cjj_Deflate_deflate_slow 4, nmwcs_AnvilChunkLoader_writeChunkToNBT 2
- 5691 ms, 19 ms: postMessage 1, Long_create 1, nme_Entity_handleWaterMovement 1
- 0 ms, 18 ms: Long_create 4, Long_fromInt 2, Long_shr 1

**Run B main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 2584.5 |
| `Long_fromInt` | 1125.5 |
| `Long_mul` | 615 |
| `Long_shru` | 552.2 |
| `Long_lo` | 547.3 |
| `Long_shr` | 394.2 |
| `$rt_exception` | 314.9 |
| `nmcrc_VisGraph_func_178604_a` | 278.5 |
| `nlev_EaglercraftRandom_nextInt` | 276.4 |
| `Long_and` | 250.1 |
| `$rt_suspending` | 211.4 |
| `(anon)` | 206.8 |
| `nmwcs_ExtendedBlockStorage_get` | 188.7 |
| `Long_shl` | 133.3 |
| `Long_add` | 130.9 |

longest busy bursts (start ms, duration ms, top functions):
- 3303 ms, 197 ms:  57, (program) 31, Long_create 18
- 0 ms, 138 ms: Long_create 33, (program) 29, Long_fromInt 16
- 3535 ms, 121 ms:  63, Long_create 13, (program) 6
- 23478 ms, 84 ms: Long_create 16, Long_shr 9, Long_fromInt 6
- 3740 ms, 75 ms: nmwc_Chunk_getBlockState 7, Long_fromInt 6, $rt_suspending 6

**Run B worker:41ae0216: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1551.9 |
| `postMessage` | 405.2 |
| `Long_fromInt` | 395.7 |
| `Long_lo` | 248.3 |
| `Long_shru` | 247.6 |
| `setTimeout` | 200.5 |
| `Long_shl` | 179.2 |
| `Long_mul` | 171.6 |
| `Long_and` | 161.1 |
| `nmwcs_ExtendedBlockStorage_get` | 148.8 |
| `(anon)` | 119.5 |
| `nmwg_ChunkProviderServer_chunkExists` | 117.6 |
| `Long_shr` | 98.7 |
| `Long_xor` | 90.1 |
| `$rt_createLongArray` | 87.1 |

longest busy bursts (start ms, duration ms, top functions):
- 18426 ms, 302 ms: cjj_Deflate_longest_match 55, cjj_Deflate_deflate_slow 29, jl_System_doArrayCopy 17
- 10776 ms, 187 ms: Long_create 33, Long_shr 20, Long_and 15
- 8626 ms, 137 ms: (garbage collector) 101, Long_create 8, nmu_Vec3i 3
- 2726 ms, 87 ms: jl_String_charAt 10,  7, nme_EntityLivingBase_onUpdate 7
- 18731 ms, 80 ms: Long_create 17, Long_lo 4, nmn_CompressedStreamTools_read0 3

**Run C main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 2742.9 |
| `Long_fromInt` | 1095.7 |
| `Long_mul` | 641.8 |
| `Long_lo` | 575.6 |
| `Long_shru` | 548 |
| `Long_shr` | 452.3 |
| `nlev_EaglercraftRandom_nextInt` | 376.7 |
| `$rt_exception` | 326 |
| `Long_and` | 239.3 |
| `$rt_suspending` | 198 |
| `nmwcs_ExtendedBlockStorage_get` | 159.1 |
| `bindVertexArray` | 154.4 |
| `Long_add` | 140.4 |
| `(anon)` | 139 |
| `nmcrc_CompiledChunk_isLayerEmpty` | 136.9 |

longest busy bursts (start ms, duration ms, top functions):
- 3490 ms, 138 ms: $rt_suspending 92, (program) 13,  7
- 3762 ms, 117 ms: Long_lo 10, $rt_suspending 7, (program) 6
- 3334 ms, 110 ms:  32, Long_lo 11, Long_create 8
- 12174 ms, 102 ms: Long_create 12, Long_shr 8, Long_fromInt 8
- 3200 ms, 101 ms: nlev_EaglercraftRandom_nextInt 17, (program) 7, tickBody 6

**Run C worker:666bf990: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1990.5 |
| `Long_fromInt` | 512.6 |
| `postMessage` | 476.1 |
| `Long_shru` | 346 |
| `Long_lo` | 313.9 |
| `nmwcs_ExtendedBlockStorage_get` | 234.8 |
| `Long_mul` | 222.1 |
| `Long_and` | 214.3 |
| `setTimeout` | 209.6 |
| `Long_shl` | 189 |
| `nmwg_ChunkProviderServer_chunkExists` | 168.7 |
| `Long_xor` | 126.5 |
| `(anon)` | 120.4 |
| `cch_LongObjectHashMap_get` | 117.4 |
| `Long_or` | 113.9 |

longest busy bursts (start ms, duration ms, top functions):
- 18615 ms, 406 ms: cjj_Deflate_longest_match 87, cjj_Deflate_deflate_slow 33, Long_create 24
- 2816 ms, 124 ms: $rt_suspending 17, Long_create 10, cch_LongObjectHashMap_get 8
- 7715 ms, 123 ms: (garbage collector) 91, Long_create 6, Long_shru 2
- 1 ms, 109 ms: Long_create 30, cch_LongObjectHashMap_get 8, Long_shru 6
- 13765 ms, 87 ms: Long_create 19, cch_LongHashSet_add 8, Long_shr 8

**Run D main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 2311.8 |
| `Long_fromInt` | 981.4 |
| `Long_mul` | 546.1 |
| `Long_shru` | 462.4 |
| `Long_lo` | 450.4 |
| `Long_shr` | 364.6 |
| `nlev_EaglercraftRandom_nextInt` | 354.4 |
| `nmwc_Chunk_getBlockState` | 253.8 |
| `Long_and` | 222.3 |
| `JavaError` | 216.2 |
| `nmcrc_CompiledChunk_isLayerEmpty` | 168.7 |
| `bindVertexArray` | 166.8 |
| `$rt_exception` | 114.7 |
| `Long_add` | 110.4 |
| `Long_shl` | 95.7 |

longest busy bursts (start ms, duration ms, top functions):
- 13517 ms, 136 ms: Long_create 17, Long_fromInt 11, jl_System_doArrayCopy 9
- 14276 ms, 111 ms: Long_create 19, Long_fromInt 11, Long_and 9
- 0 ms, 89 ms: (program) 26, Long_create 12, Long_fromInt 9
- 12764 ms, 78 ms: Long_create 9, Long_shr 7, Long_fromInt 6
- 6901 ms, 71 ms: Long_create 12, Long_lo 6, Long_fromInt 6

**Run D worker:7136a511: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1482.7 |
| `postMessage` | 433 |
| `Long_fromInt` | 353.3 |
| `Long_shru` | 263.1 |
| `Long_lo` | 247.5 |
| `setTimeout` | 219 |
| `Long_mul` | 165.1 |
| `Long_shl` | 156.2 |
| `Long_and` | 144.5 |
| `nmwcs_ExtendedBlockStorage_get` | 133.8 |
| `cjj_Deflate_longest_match` | 106.9 |
| `nmwg_ChunkProviderServer_chunkExists` | 102.4 |
| `nmwc_Chunk_getBlockState` | 102.1 |
| `Long_shr` | 101 |
| `Long_xor` | 89.3 |

longest busy bursts (start ms, duration ms, top functions):
- 12838 ms, 289 ms: cjj_Deflate_longest_match 56, (garbage collector) 31, Long_create 18
- 13151 ms, 169 ms: cjj_Deflate_longest_match 49, cjj_Deflate_deflate_slow 21, jl_System_doArrayCopy 10
- 13590 ms, 118 ms: Long_create 29, Long_lo 12, Long_shr 11
- 12140 ms, 72 ms: Long_create 20, Long_fromInt 7, Long_shr 7
- 1 ms, 71 ms: Long_create 19, Long_shru 11, Long_fromInt 3

**Run E main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 2902 |
| `Long_fromInt` | 976.5 |
| `Long_shru` | 569.4 |
| `Long_mul` | 502.7 |
| `Long_lo` | 428.1 |
| `nmcm_ChunkProviderClient_provideChunk` | 284 |
| `Long_shl` | 237.7 |
| `$rt_exception` | 236.6 |
| `Long_and` | 235.4 |
| `nlev_EaglercraftRandom_nextInt` | 233.4 |
| `Long_shr` | 224.9 |
| `nmwc_Chunk_getBlockState` | 224.4 |
| `nmcrc_CompiledChunk_isLayerEmpty` | 153.3 |
| `cch_LongObjectHashMap_hashKey` | 151 |
| `Long_or` | 104.7 |

longest busy bursts (start ms, duration ms, top functions):
- 0 ms, 133 ms: (program) 26, Long_create 22, Long_fromInt 9
- 155 ms, 65 ms: Long_create 20, Long_fromInt 4, Long_shru 4
- 22235 ms, 54 ms: Long_create 10, nlev_EaglercraftRandom_nextInt 6, Long_fromInt 5
- 5558 ms, 44 ms: Long_create 10, Long_fromInt 4, setOrientation 4
- 22152 ms, 39 ms: Long_create 10, nmce_EntityPlayerSP_onLivingUpdate 6, TeaVMThread.push 3

**Run E worker:f746625e: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1587 |
| `Long_fromInt` | 328.4 |
| `postMessage` | 295.4 |
| `Long_mul` | 267.1 |
| `Long_lo` | 208.5 |
| `Long_shru` | 202.6 |
| `setTimeout` | 137 |
| `Long_shl` | 136.4 |
| `Long_and` | 121.6 |
| `cjj_Deflate_longest_match` | 95.9 |
| `nmwcs_ExtendedBlockStorage_get` | 80.6 |
| `Long_add` | 77.7 |
| `nmwg_ChunkProviderServer_chunkExists` | 77.5 |
| `Long_or` | 74.7 |
| `(anon)` | 73.6 |

longest busy bursts (start ms, duration ms, top functions):
- 20291 ms, 1059 ms: Long_create 339, Long_mul 71, Long_fromInt 70
- 19543 ms, 745 ms: Long_create 302, Long_mul 66, Long_fromInt 35
- 21439 ms, 517 ms: cjj_Deflate_longest_match 96, (garbage collector) 54, nmwcs_AnvilChunkLoader_writeChunkToNBT 31
- 4892 ms, 275 ms: Long_create 90, Long_mul 22, Long_lo 16
- 17643 ms, 189 ms: Long_create 58, Long_mul 17, Long_fromInt 13

**Run F main: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 1653 |
| `Long_fromInt` | 667.3 |
| `Long_mul` | 381.7 |
| `Long_shru` | 322.6 |
| `Long_lo` | 289.1 |
| `nlev_EaglercraftRandom_nextInt` | 285.8 |
| `$rt_exception` | 242.2 |
| `Long_shr` | 211.3 |
| `Long_and` | 127.5 |
| `bindVertexArray` | 112.4 |
| `ju_ArrayList_ensureCapacity` | 107.7 |
| `nmcm_ChunkProviderClient_provideChunk` | 104.4 |
| `nmwcs_ExtendedBlockStorage_get` | 103.4 |
| `Long_add` | 80.9 |
| `nlevo_FixedFunctionPipeline_update` | 58.5 |

longest busy bursts (start ms, duration ms, top functions):
- 0 ms, 117 ms: Long_create 30, (program) 26, Long_fromInt 9
- 17878 ms, 32 ms: Long_fromInt 8, $rt_exception 5, Long_mul 3
- 17776 ms, 31 ms: Long_fromInt 5, nlevi_PlatformInput_update0 4, nmcm_WorldClient_doVoidFogParticles 4
- 5923 ms, 30 ms: Long_create 7, Long_fromInt 4, Long_lo 2
- 10234 ms, 27 ms: Long_create 8, Long_fromInt 3, Long_mul 3

**Run F worker:da44e357: top 15 by self time (ms)**

| fn | ms |
|---|---|
| `Long_create` | 984.8 |
| `postMessage` | 315.5 |
| `Long_fromInt` | 269.8 |
| `setTimeout` | 185.6 |
| `Long_shru` | 172.5 |
| `Long_lo` | 138.5 |
| `Long_shl` | 121.6 |
| `Long_mul` | 117.4 |
| `nmwg_ChunkProviderServer_chunkExists` | 89.4 |
| `Long_and` | 88.5 |
| `nmwcs_ExtendedBlockStorage_get` | 68.8 |
| `nmwc_Chunk_getBlockState` | 68.3 |
| `TeaVMThread.push` | 67.3 |
| `nmwg_ChunkProviderServer_provideChunk` | 61.5 |
| `Long_fromNumber` | 60.2 |

longest busy bursts (start ms, duration ms, top functions):
- 17221 ms, 166 ms: (garbage collector) 44, cjj_Deflate_longest_match 26, cjj_Deflate__tr_tally 17
- 17399 ms, 117 ms: cjj_Deflate_longest_match 33, cjj_Deflate__tr_tally 9, nmwcs_AnvilChunkLoader_writeChunkToNBT 7
- 1 ms, 55 ms: Long_create 12, Long_lo 5, Long_shru 3
- 17519 ms, 33 ms: Long_fromInt 7, Long_create 3, Long_mul 2
- 21174 ms, 28 ms: Long_create 3, Long_shru 2, (garbage collector) 2

### Single commands in empty sky (5 reps, 6 s window each, no mods)

baseline (no command, 6 s): main busy 2424 ms, worker busy 1047 ms, max update gap 84 ms

| command | main busy ms (mean / max) | extra over baseline (mean) | worker busy ms (mean / max) | extra | worst update gap ms (mean / max) |
|---|---|---|---|---|---|
| fill10 | 2536 / 2588 | +112 | 1132 / 1234 | +85 | 87 / 97 |
| fill60 | 2558 / 2653 | +133 | 1087 / 1227 | +40 | 82 / 90 |
| fill169 | 2455 / 2592 | +30 | 1051 / 1075 | +4 | 77 / 82 |
| glowstone | 2479 / 2523 | +54 | 1127 / 1283 | +80 | 76 / 80 |
| sea_lantern | 2395 / 2450 | -29 | 1096 / 1270 | +49 | 81 / 90 |
| stone | 2435 / 2484 | +10 | 1119 / 1260 | +73 | 79 / 91 |
