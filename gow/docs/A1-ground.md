# A1 — Ground / terrain / world-geometry dependencies (index.html, 5514 lines)

All line numbers refer to the CURRENT file (`/home/user/eamonnn/index.html`, 5514 lines, script `<script>` 628-5501, `'use strict'` at 629).
Legend for action: **KEEP** (flat-arena assumption fine) · **SNAP** (use `MC.groundY(x,z)`) · **REPLACE** (legacy code swapped for voxel code) · **REMOVE** (legacy only/dead) · **HOOK** (needs voxel-destruction / voxel-collision hook).

---------------------------------------------------------------------------------------------------
## 0. TL;DR — the ten facts the architect must know

1. **There is NO terrain collision for movers, anywhere.** `checkBuildingCollision()` (1102) and `collidables` (1099) are defined/filled but `checkBuildingCollision` is *never called*. `craters` (663) is written (4114) and never read. Units, villagers, the ghost camera walk straight through buildings, water, mountains. Only `getGroundY()` (ray down) gives the commander a floor.
2. **Unit/villager Y is never maintained.** `tickUnitMovement` (3891-3931) only changes x/z; every spawn hard-codes `y=0.4`. The one place that re-writes Y each frame is `tickPossess` (`mesh.position.y = 0.4`, **3492**) and the villager walk-bob (**5157**, `0.4+|sin|*0.042`). So a single post-pass snap is easy — but 3492 and 5157 must be edited because they run later/inside and would overwrite it.
3. **`getGroundY()` (3395-3405) does not return terrain height.** It raycasts `[envGroup, ...chunks.values()]` recursively from y=100 and returns the *first Mesh hit*: water-surface planes (y 0.32 / 0.16), tree canopies (InstancedMesh cones), boulders, mountain cone peaks, fallen logs, ruin walls, and (because `envGroup.add(fort)` at 2346) the mid-map fortress roof. It falls back to `0` (not 0.4) if nothing is hit. Costs 2 full-scene raycasts per frame in ghost mode (3415, 3423).
4. **The legacy world is flat only by accident to the EAST.** I evaluated `_chunkTerrainY` offline: it is exactly 0 for the whole box x 43..110, z -15..60 (so the enemy base at (82,15) is on y=0.4 ground), but it **rises steeply to the west/north**: at (-5,-5) it is 18.96, at (-1.5,-1.5)≈17, west of x=-6 it is 19..27. The P1 mega-castle (`spawnCastle(1,-5,-5)`, 2447) and the north/west village walls (x=-1.5 / z=-1.5, 2116) are therefore **buried inside a ~17-19 high hill in the legacy game** (only the top of the 22-high keep sticks out). In a flat arena that bug disappears — the flat rectangle must reach x,z ≈ -13.
5. **`camera.position` is NOT world position while possessing a unit or a fort** (camera is re-parented to the mesh, `unit.mesh.add(camera)` 3445, `fort.mesh.add(camera)` 3946; local pos (0,1.5,0.5) / (0,3.9,0)). `updateChunks` (2694-2695), `drawMiniMap` (4835), `tickTerrainReveal` (4730), `tickFogOfWar` (4672), `tickIntel` (4694-4699), `tickWind` (913), "follow me" (3193) all read `camera.position` → during possession chunk streaming / minimap / fog / reveal are centred on ~(0,0). A voxel chunk streamer MUST use a world-space eye position (`camera.getWorldPosition` or `possessedUnit.mesh.position`), not `camera.position`.
6. **RAW_MAP tile conversion collides with placed structures.** The gatehouse (7.5,15.5) stands on WATER tile (2,5); south-wall segment centre (6,15.5) on WATER (2,5); east-wall segments x=16.5 at z=7.5-ish/12 touch WATER (5,2),(5,4); south-wall seg (0,15.5) on MOUNTAIN (0,5); tent #3 (4.5,22.5) on FOREST (1,7); **camera start (21,29) is on MOUNTAIN tile (7,9)** (x 21..24 z 27..30 → rock). Mid-fortress/forts/smith/mine/houses/bell/tents are on PLAIN. Converting tiles literally puts lakes/rock under buildings and the spawn inside stone.
7. **Chunk size changes meaning.** Legacy chunk = 16 cells × 3 = **48 world units**, loaded 5×5 around the camera (±2), unloaded at >3. A 16-block voxel chunk is 16 units: 5×5 would be only ±40 units. Gameplay needs ground data far from the camera (enemy base at x=82 is 61 units from the home spawn; catapult range 70; fort range 36; hunt range 40; fog far 200). `MC.groundY` must therefore work for **unloaded** columns (lazy heightmap from the pure noise function + edit-diff map) and the arena chunks should stay resident.
8. **`_camYaw = Math.PI` (3388) vs initial camera facing -Z (738 `lookAt(CX,1.6,CZ)` from z=29 → looks to -Z = yaw 0).** On the first mouse/touch look event `camera.quaternion` is rebuilt from `_camYaw=π`, i.e. the view flips 180° to +Z. The comment says "looking toward -Z" but THREE yaw π faces +Z. New spawn code should set `_camYaw=0` (or derive it from the quaternion).
9. **Only mana bolts collide with terrain.** Arrows (3971-4008), unit shots (4384-4455), fireballs (2869-2888), catapult boulders are pure-math projectiles with no terrain test; in a voxel world with hills/walls they will fly through everything unless given an `MC.isSolid` step check.
10. **Dead/legacy code to delete:** `generateHeight` 1144, `checkBuildingCollision` 1102, `craters` consumer (none), `selStratRing` 3352-3358, `groundPlane`/`_groundHit` 3360-3361, `_spawnAt` 3278, `selectedUnit` (always null, 3351/5182), `T.PLAIN`, `WHEAT_B` (2280, unused).

---------------------------------------------------------------------------------------------------
## 1. Y-coordinate sites (movers and effects)

### 1.1 Canonical post-pass recommendation
Add ONE function `MC.snapMovers(dt)` called in `animate()` **after `tickVillagers(dt)`/`tickShieldMen`/`tickMedics` (5473-5475) and before `tickCastleHPBars` (5476)**, iterating:
* `units[]` (all, incl. invisible P2): `m.position.y = MC.groundY(m.position.x, m.position.z)` (+0 — every unit mesh origin is its feet; body offsets are baked into child meshes).
* `villagers[]`: `y = MC.groundY(x,z) + bob` where bob = the existing `|sin(performance.now()*0.006+idx)|*0.042` only while moving. Easiest: replace literal `0.4` at 5157 with `MC.groundY(...)` and run the snap for stationary ones (they keep the last y otherwise).
* `selRing.position.y = groundY+0.02` (3448, 3494).
Caveats / order traps:
* `tickHPBars` (5452) and `tickStaminaBars` (5453) run **before** `tickUnitMovement` (5454), so bars lag one frame; with a snap pass add them after the snap or accept 1-frame lag. They are relative to mesh.y (`+1.4` 4294, `+1.28` 4751) so they follow automatically.
* `tickPossess` runs **last** (5487) and force-writes `mesh.position.y = 0.4` (3492): **must be edited** (physics or `MC.groundY`) or it overrides the snap and the camera (child at local y=1.5) sits underground.
* `tickUnitCombat` `u.mesh.lookAt(x, u.mesh.position.y, z)` (4334) is Y-neutral — fine.
* `dest` vectors are created with `y=0` or `y=0.4` everywhere (3101-3104, 3126, 3203, 3237-3239, 3347… ) but `tickUnitMovement` uses only `dest.x/dest.z` (3909-3911) → their Y is irrelevant (KEEP).
* Units are never constrained by terrain: if outside the arena a scouting/confused/chasing unit (random dests up to 6·CS=18 away: 3042, 3237, 3917, 4363) walks into a lake/cliff, snapping alone makes it teleport up 1-block cliffs. Optional **HOOK** in `tickUnitMovement` after 3928: reject/slide the step if `MC.groundY(newx,newz)-curY > 1.1` or target column is deep water/lava.

### 1.2 Table of all Y sites, grouped by literal value

| # | Site (line) | Literal | Meaning | Action |
|---|---|---|---|---|
| G1 | spawnShieldMan 1529 | 0.4 | feet on ground | SNAP |
| G2 | spawnMedic 1626 | 0.4 | feet | SNAP |
| G3 | spawnCatapult 1788 | 0.4 | feet (mesh origin = ground) | SNAP |
| G4 | tickEnemyWaves 1878 (`u.mesh.position.set(wx,0.4,wz)`) | 0.4 | wave spawn (hidden until fog) | SNAP |
| G5 | spawnCavalry 1950 | 0.4 | feet | SNAP |
| G6 | spawnVillager 2474 | 0.4 | feet | SNAP |
| G7 | spawnUnit 2754 | 0.4 | feet | SNAP |
| G8 | spawnTNT 2782 | 0.4 | feet | SNAP |
| G9 | spawnWizard 2807 | 0.4 | feet | SNAP |
| G10 | spawnCook 2831 | 0.4 | feet | SNAP |
| G11 | spawnSpy 2852 | 0.4 | feet | SNAP |
| G12 | spawnRanger 2906 | 0.4 | feet | SNAP |
| G13 | spawnAssassin 2930 | 0.4 | feet | SNAP |
| G14 | spawnFunnyMan 2954 | 0.4 | feet | SNAP |
| G15 | spawnBuilder 2988 | 0.4 | feet | SNAP |
| G16 | `_spawnAt` 3280 | 0.4 | dead helper | REMOVE |
| G17 | P2 start placements 3289, 3292, 3294-3299, 3302, 3305, 3307, 3309 | 0.4 | feet (absolute coords near (82,15)) | SNAP (the post-pass covers them) |
| G18 | tsLoadSlot unit restore 5354 `set(s.x,0.4,s.z)` | 0.4 | feet | SNAP |
| G19 | spawnCastle 1405 `mesh.position.set(wx,0.4,wz)`; ruins 1416 | 0.4 | building base = block-layer-0 top | KEEP (arena flat) |
| G20 | spawnTower 1453; tower rubble 1473; HQ tower `t.mesh.position.y=0.4` 2336 | 0.4 | building base | KEEP |
| G21 | village walls 2119, 2123, 2127, 2131, 2135; gatehouse 2139 | 0.4 | building base | KEEP |
| G22 | mid fortress 2346 (`envGroup.add(fort)`), P1 archer forts 2353, enemy fortress 2367, enemy forts 2372, enemy walls 2379 | 0.4 | building base | KEEP (but 2346 adds to `envGroup` — see T16) |
| G23 | houses 2389, bell 2397, smith 2403, mine 2412, tents 2428 / 2439 | 0.4 | building base | KEEP |
| G24 | houses[]/tents[] `pos` Vector3 y 0.4: 2392, 2407, 2431, 2432, 2442; `ringBell` dest 2465 | 0.4 | waypoints (Y ignored by movers) | KEEP |
| G25 | waypoint consts WHEAT_A/WHEAT_B/GRANARY/FORGE_WP/KEEP_POS 2279-2283 | 0.4 | waypoints | KEEP |
| G26 | commoner workA/workB 2482-2483, wander dest 5146 | 0.4 | waypoint | KEEP |
| G27 | villager walk bob 5157 | 0.4 + 0..0.042 | feet + bob (runs every moving frame) | SNAP (`groundY+bob`) |
| G28 | player-built: ghost 4511 `mesh.position.set(pos.x,0.4,pos.z)` and 4513 `ghost.pos` | 0.4 (ignores `pos.y`) | foundation | SNAP (`MC.groundY` + foundation levelling, see B-section) |
| G29 | completeBuilding: cauldron 4526, spike 4532, wall/barracks 4543; tower 4522 → spawnTower(1453); catapult 4538 → spawnCatapult(1788) | 0.4 | foundation | SNAP |
| G30 | selRing 3448, 3494 | 0.42 | decal 2 cm above ground | SNAP (`groundY+0.02`) |
| G31 | crater disc 4111 `set(pos.x,0.44,pos.z)` (radius BLAST_R=15) | 0.44 | decal | REPLACE (voxel scorch / carve, see D) |
| G32 | oil slick disc 4628 (radius CS*2.2=6.6) | 0.43 | decal | SNAP (or voxel overlay; sloped ground clips a flat disc) |
| G33 | tent floor `floor.position.y = 0.43` (local, 2189) | 0.43 local | NOTE: mesh origin is at 0.4 so the floor disc is at world 0.83 (pre-existing float bug) | KEEP / fix to 0.03 |
| G34 | water surface planes: home grid 2314 (y 0.32), chunk WATER 2573 (0.32), RIVER 2579 (0.16); beds 2311/2570/2576 | 0.32/0.16 | legacy water level | REMOVE (voxel water; water level in voxel world: top of layer 0 is 0.4, `waterLevel` should be chosen below this for the arena corridor) |
| G35 | ghost camera: `camera.position.y = yAfter + 1.6` 3424 | 1.6 | eye height | SNAP→ voxel player eye (feet+1.6) |
| G36 | exitPossession `getGroundY(ux,uz)+1.6`, z+2 3459 | 1.6 | eye; also +2 z offset may land in a block | SNAP (use `MC.safeSpot`) |
| G37 | initial camera 735-738 `set(CX,1.6,CZ+14)` = (21,1.6,29), `lookAt(CX,1.6,CZ)` | 1.6 | title-screen camera | SNAP (spawn at `MC.groundY(21,29)+1.6`; (21,29) is inside tile-(7,9) rock in the naive conversion) |
| G38 | possess eye `camera.position.set(0,1.5,0.5)` local 3446 | 1.5 | eye inside unit (local; relative to mesh so OK once mesh is snapped) | KEEP |
| G39 | possessed forced `mesh.position.y = 0.4` 3492 | 0.4 | feet (written every frame!) | SNAP/REPLACE (physics) |
| G40 | fort possess eye local (0,3.9,0) 3947; click-fire `from.y+=3.9` 3885; AI fort `from.y+=3.9` 4033; target `to.y+=0.8` 4034 | 3.9 / 0.8 | offsets from fort/unit origin (relative) | KEEP |
| G41 | exitFortPossession `set(wx, fort.mesh.position.y+8, wz+4)` 3954 | +8, z+4 | relative; commander is then ABOVE ground → with voxel gravity he falls 8 blocks (fall damage!) | HOOK: land on `MC.groundY` or suppress fall damage |
| G42 | arrow vs unit hit test `unit.mesh.position.y+0.7` 3994 | +0.7 | relative | KEEP |
| G43 | arrow→castle/unit-shot→castle/tower tests use XZ only 3981-3982, 4427-4428, 4441-4442 | — | no Y | KEEP |
| G44 | spawnPlayerShot 4158: `camera.position + dir*0.5` | camera world? — **uses camera.position directly, correct only in ghost mode** (shots only fire in ghost mode: click handler 3864-3879) | KEEP |
| G45 | spawnUnitShot origin `y += 0.8` 4304, `dir=to+0.8-origin` 4305 | +0.8 | relative | KEEP |
| G46 | fireball from `u.mesh.position + 1.0` 3645; AoE XZ only 2879-2881; no terrain test | +1.0 | relative | KEEP (+HOOK solid-stop, see D) |
| G47 | catapult boulder origin `(cat.wx, 2.8, cat.wz)` **absolute** 1811 | 2.8 | launch height | SNAP (`groundY+2.4`) |
| G48 | boulder dest y `0.5` **absolute** 1814, arc `+sin(p*π)*14` 1834, impact `imp.clone().setY(0.5)` 1854 | 0.5 | impact height | SNAP (`MC.groundY(tx,tz)+0.1`) |
| G49 | spawnShockwave `pos.y += 0.5` 4123; callers: fireball pos 2882, castle (wx,3,wz) 1418, tower (wx,4,wz) 1474, boulder 1854, TNT `pos` 4116 | 0.5 / 3 / 4 absolute | disc scaled (r, 0.22r, r) with r up to BLAST_R=15 (4132) → on hills it clips | SNAP the pos |
| G50 | castle HP bar `pivot.position.set(c.wx, 31, c.wz)` **absolute** 1393 | 31 | above keep (keep top ≈ 30.4) | KEEP (arena flat) |
| G51 | tower HP bar `(t.wx, 11.5, t.wz)` **absolute** 1482 | 11.5 | | KEEP (but player-built towers via 4522 on non-flat ground need `+groundY`; `tower.mesh.position.y` is available) |
| G52 | unit HP bar `+1.4` 4294; stamina bar `+1.28` 4751 | relative | KEEP |
| G53 | shield-man link line `.setY(0.8)` **absolute** 1577 (both endpoints) | 0.8 | SNAP (`mesh.y+0.8`) |
| G54 | playAt anchors with absolute y (castle hits y 3/4 at 3984, 4214, 4231, 4430, 4444; boulder impacts use `imp`; 1824 `(cat.wx,1.5,cat.wz)`) | audio only | KEEP |
| G55 | medic aura PointLight local (0,0.9,0) 1660 | relative | KEEP |
| G56 | `u.mesh.position.clone().setY(...)`/`tp.y=0` etc. in AI 3203, 4347 | y=0 dest | KEEP (ignored) |
| G57 | wizard teleport 3655-3662: moves 30 units along facing, **x/z clamped to the home grid** `[0.5,41.5]×[0.5,29.5]` (3658-3659), no Y change | — | REPLACE clamp (use WORLD_BOUND) + SNAP y (post-pass / possess physics) |
| G58 | cavalry hoof y=0 local 1915 etc. (mesh internals, 0.4 offset not used) | — | KEEP |
| G59 | gate door `_gateDoor.position.y = open?4.5:2.0` 2150 (local to gatehouse) | local | KEEP |
| G60 | `sparks` (spawnSpark 4164: at hit point), `shockwaves`, `playerShots` mesh pos | world hit points | KEEP |

Notes on "rings": `selRing` (3342-3348) is the only ring in use; `selStratRing` 3352-3358 is created and never shown/updated (REMOVE).

### 1.3 Where each mover's Y is *consumed* (needs correctness after snap)
* `tickArrows` hit test `dy` uses `unit.mesh.position.y+0.7` (3994) — fine once y is snapped.
* Raycast hits on units (4184-4186, 4396-4397, 3629-3632, 3872-3873) use `matrixWorld`; since the snap changes `position.y`, matrices update on the next `renderer.render` (r128 `scene.autoUpdate`), i.e. 1-frame stale — harmless.
* Fog/intel/terrain-reveal use XZ only.

---------------------------------------------------------------------------------------------------
## 2. Terrain system catalogue (what to replace)

| # | Item (line) | What it is | Users | Action |
|---|---|---|---|---|
| T1 | `COLS=14, ROWS=10, CS=3` 709 | home grid dims, tile size | `CX/CZ` 735; envGroup loop 2300; wizard clamp 3658-3659; train clamp 5232; tileAt guards 3031, 3077; HQ `col<COLS/2` flag choice 2334; `CS` used EVERYWHERE as generic "tile = 3 units" distance scale (ranges: FOG, BLAST_R, BUILD_RANGE, MEDIC_HEAL_RANGE, FORT_RANGE, hunt…) | KEEP the constants (CS is a gameplay scale, not terrain) |
| T2 | `ENEMY_BASE_X=82, ENEMY_BASE_Z=15` 710 | enemy base centre | waves 1875-1884, P2 spawns 3283-3309, tents 2435, base 2361, patrol 4354-4363, homePos 1884/1958/3335, minimap colour 4849 | KEEP |
| T3 | `WORLD_BOUND=300` 711 | soft clamp | **only** `tickPossess` 3490-3491 (ghost camera & AI units are unbounded) | KEEP; also clamp ghost / world generation range |
| T4 | `T` enum 714 | tile types PLAIN0 FOREST1 WATER2 MOUNTAIN3 HQ4 | RAW_MAP, 2305-2337, 3031, 3077 | keep only as conversion input |
| T5 | `RAW_MAP` 716-727 (10 rows × 14 cols) | tile data (see §7.2 tile coordinates) | 2302 (`tileAt`), 3031, 3077 | KEEP as worldgen input data |
| T6 | `tileAt(c,r)` 728 | **throws** on out-of-range (`RAW_MAP[r][c]` of undefined row → TypeError) — all callers pre-guard `col>=0&&col<COLS&&row>=0&&row<ROWS` | 2302, 3031, 3077 | KEEP (guarded) or REPLACE by `MC.biomeAt` |
| T7 | `CX,CZ` 735 + camera init 736-738 | start camera (21,1.6,29) looking −Z | title-screen background render, `getGhostPlacementPos` fallback | SNAP (see L-section) |
| T8 | `MAT` terrain mats 1059-1077 (grass, trunk, mountain, snow, water, waterBed) + `MAT_BIOME` 1079-1084 (sand, dryRock, dense, river) + `leafMat`/`LEAF_COLS` 1085-1086 | PBR materials (MeshStandardMaterial with canvas textures `_TEX_GRASS`… 990-1056, `_NRM_*`) | terrain only, plus `MAT.trunk` in makeTree/instanced trees; `BMAT` (1089-1096) is separate (buildings) | REMOVE terrain ones (keep `BMAT`); textures 990-1056 + `_mkTex/_rpt` 980-987 still used by `BMAT`, house (2159) → KEEP those |
| T9 | `_P`, `_n2` Perlin 1123-1142 | deterministic 2D noise 0..1, seed 0xdeadbeef, period 256 lattice | `generateHeight`, `_chunkTerrainY`, `getBiome`, nothing else | KEEP / reuse for worldgen (add 3D/other seeds) |
| T10 | `generateHeight` 1144-1146 | **dead** | none | REMOVE |
| T11 | `_chunkTerrainY` 1149-1154 | `max(0, o1*50 + o2*10 + o3)`; o1 = n(wx/200), o2 = n(wx/50), o3 = n(wx/5), each ±1 | `buildChunk` 2560 only | REPLACE (voxel height fn that returns 0.4-top flat inside arena; reuse as amplitude source) |
| T12 | `_INST_TRUNK_GEO/_INST_CANOPY_A/B_GEO/_INST_LEAF_MATS/_DUMMY_OBJ` 1157-1161 | shared tree geometries for chunk InstancedMeshes | buildChunk 2667-2686 | REMOVE |
| T13 | `makeTree` 1164-1174 | per-tree Group (new geometries + new `leafMat` material per tree!) | home-grid forest tiles 2319 | REMOVE (trees become voxels) |
| T14 | `envGroup` 2296-2297, `BASE_GEO` 2298 | holder of home-grid cells + mid fortress | `getGroundY` 3398, `_shotRay` 4241, `getGhostPlacementPos` 4494 | REMOVE **but see trap T16** |
| T15 | home-grid loop 2300-2340 | 140 cell Groups: base boxes (`BASE_GEO` top y=0.4), water (bed box y∈[-0.275,0.275] + plane 0.32), forest trees 2-4 per tile (2317-2323, seeded `col*100+row*7+42`, pushed to `destructibles` 2322), mountain cone+snow cone (2325-2331, seeded `col*13+row*97`, top at ~0.4+2.0·sc, sc 0.9-1.3), HQ 2332-2337 | — | REPLACE |
| **T16 TRAP** | 2332-2337 `T.HQ` branch calls **`spawnTower(fm,wx,wz,1)`** — this creates the P1 HQ tower (with HP bar + `towers[]` entry) and is the *only* place it is created. 2346 `envGroup.add(fort)` puts the mid fortress (collidable registered in makeFortress 1213) into envGroup. If the loop is deleted or `envGroup` removed from the scene, **the HQ tower and the mid fortress vanish**. Re-create them explicitly: `spawnTower(BMAT.flagP1,1.5,1.5,1)` and add the fortress to `scene`. | | HOOK/REPLACE |
| T17 | `chunks = new Map()` 2289, `_lastCX/_lastCZ` 2290 | streamed chunk groups keyed `"cx,cz"` | getGroundY, shot ray, ghost ray, updateChunks | REPLACE |
| T18 | `CHUNK_CELLS=16`, `CHUNK_W=48` 2493 | legacy chunk (16 cells × 3) | updateChunks 2694-2695 | REPLACE (16 blocks = 16 units, see §0.7) |
| T19 | `BIOME`, `getBiome(col,row)` 2496-2516 | evaluated at the cell centre `wx=col*3+1.5`; h=0.68·elev+0.32·detail; MOUNTAIN h>0.78, DESERT h>0.62&moist<0.36, FOREST h>0.5&moist>0.6, PLAIN h>0.42, RIVER h>0.30, else WATER; `snow = h>0.78&&moist<0.48`, `dense = moist>0.72` | buildChunk 2561 only. NOTE **biome is independent of `_chunkTerrainY`** (water biome sits on top of hill noise columns; RIVER/WATER cells have no height) | REPLACE (or reuse noise layers to colour surface blocks) |
| T20 | `makeBoulder` 2519-2528, `makeFallenLog` 2531-2537 | destructible props | buildChunk | REMOVE (→ voxel boulders/logs if wanted) |
| T21 | `buildChunk(cx,cz)` 2539-2691 | per 3×3 cell: skips home-grid cells (2556); `terrainY=_chunkTerrainY` (2560); `colH=max(0.4,terrainY+0.4)` (2564) → box from y=0 to colH, so **plain top = terrainY+0.4**; per biome: WATER 2569-2573 (bed+0.32 plane), RIVER 2575-2579 (0.30 bed, 0.16 plane), DESERT 2581-2586 (sand box, 18 % boulder), MOUNTAIN 2588-2615 (rock box + cone peak `peakH=max(2sc,terrainY*0.8)` radius 0.85·sc·max(1,terrainY/8) + snow cone if `snow||terrainY>20` + 1-2 boulders + cave-entrance dark hemisphere when chunkFeature==='cave' 35 %), FOREST 2617-2634 (grass or `dense` box; 14-28 instanced trees per cell, 22-40 if thick; 45 % fallen log if thick), PLAIN 2636-2640; ruins feature 2643-2654 (24 % of cells: stone wall box + 40 % column, both pushed to `destructibles`); second pass 2660-2687 builds **InstancedMeshes** (trunk, canopyA, canopyB × 5 leaf colours = up to 15 per chunk, `castShadow=true`); `g.userData.destructibles = chunkDst` 2689. Chunk features rolled once per chunk from `rand()` seeded `cx*73856093 ^ cz*19349663+1` (2542): ruins 12 %, cave 10 %, thick_forest 10 %, none 68 % (2546-2548). | — | REPLACE |
| T22 | `updateChunks()` 2693-2715 (+ initial call 2716, per-frame call 5485) | builds missing chunks in a 5×5 square synchronously, early-outs unless camera crossed a chunk border; unloads |dx|>3 or |dz|>3; purges that chunk's `destructibles` (2706-2711); **never disposes geometries/materials** (leak) | uses `camera.position` (local when possessing → trap §0.5) | REPLACE (use world eye position; stream by view distance; dispose) |
| T23 | `getGroundY(x,z)` 3395-3405 (+`_terrainRay` 3392, `_downDir` 3393) | see §0.3 | 3415, 3423 (tickGhost), 3459 (exitPossession) | REPLACE with `MC.groundY` |
| T24 | `tickGhost(dt)` 3407-3435 | flat-walk, WASD only, `camera.position.y=yAfter+1.6`; slope-climb HP drain 3426-3434: `rise>0.08` → `playerHP -= 0.6*slopeMul*dt`, "Steep climb" chat spam — **would trigger on every one-block step** | animate 5486 | REPLACE with voxel player controller (gravity, jump, sprint, sneak, swim, fly) and REMOVE slope drain |
| T25 | `tickPossess` Y/clamp 3490-3494 | clamp ±300, `y=0.4`, selRing y 0.42 | animate 5487 | SNAP/REPLACE (see G39) |
| T26 | ranger forest-stealth 3030-3032 | `tileAt(col,row)===T.FOREST` for the **home grid only** | tickSpecialUnits | REPLACE with `MC.isForestAt(x,z)` (forest biome / leaves nearby) or KEEP using RAW_MAP |
| T27 | combat-audio acoustic fog 3073-3078 | midpoint in `T.MOUNTAIN` tile (home grid only) → halves audio ref distance | tickCombatAudio | KEEP / REPLACE with voxel line-of-sight sample (optional) |
| T28 | `parseCommand` HQ targets 3101-3102 (`p1HQ=(1.5,0,1.5)`, **`p2HQ=(CS*12+1.5,0,CS*9+1.5)=(37.5,0,28.5)`**) and 3226-3228 | P2 "retreat" destination is a mirrored corner **inside the P1 home grid**, not the enemy base (pre-existing bug) | all-retreat / retreat verb | KEEP (or fix to enemy base) |
| T29 | build command guard 3141: `nearHQ` = within 5·CS=15 of (1.5,1.5) using `camera.position` | uses local pos if possessing a Builder (then `hasBuilder` true anyway) | KEEP |
| T30 | train unit menu 5231-5232: `round(camera.position/CS)` clamped to home grid → `spawnUnit(1,col,row)` at cell centre, y=0.4 | uses `camera.position` | REPLACE clamp (any ground), SNAP y |
| T31 | auto-train 4556-4557: `tx=1..3, tz=1..5` → cells (4.5..10.5, 4.5..16.5) | flat arena | KEEP |
| T32 | sky dome 966-970: `SphereGeometry(185)` at origin, `fog:false`, **never follows the camera**; camera far = 200 (736); ghost camera unbounded → sky vanishes beyond ~15 units from origin if the sphere radius is exceeded (camera leaves the sphere at |pos|>185) | animate | REPLACE: new sky must be re-centred each frame on the eye |
| T33 | lighting 936-948 + shadows 922-923, 941-943: single `sun` at (30,60,20), shadow ortho ±80, 2048², **does not follow camera**; `tickDayNight` 5007-5019 only changes intensity (`sun.intensity=3.8*(1-n)`), fog density 0.025→0.103, ambient, background; `scene.fog = FogExp2(…, 0.018)` 733 | ambient/sun used by `MeshStandardMaterial`/Lambert; baked vertex-colour terrain will not react unless material is lit or you tint with day factor | HOOK: sun/shadow follow camera (texel snapped); chunk meshes `receiveShadow=false`, `castShadow=false` |
| T34 | `renderer.toneMapping=ReinhardToneMapping`, exposure 1.18 (924-925) | affects NearestFilter pixel-art colours (washes out vertex colours) | consider `NoToneMapping` or material `toneMapped:false` for the voxel material |
| T35 | `PointLight`s: blacksmith 2000 (range 8), mine 2047, medic aura 1659 | extra lights cost per Standard-material fragment | KEEP |

Sub-consumers of `getBiome`/`_chunkTerrainY`: **buildChunk only** (confirmed by grep). `generateHeight` none. `BIOME.*` used only 2569-2643.

---------------------------------------------------------------------------------------------------
## 3. `destructibles`, `collidables`, explosions

### 3.1 Producers / consumers

`destructibles` (651) entries `{obj}` where `obj` is a THREE.Object3D that gets `obj.parent.remove(obj)` on blast:
| Producer | Line | What |
|---|---|---|
| home-grid forest trees | 2322 | `tree` Group (child of `cell` group in envGroup) |
| `addDst` closure in buildChunk (2567: pushes to both global `destructibles` and `chunkDst`) | desert boulder 2585, mountain boulders 2607, fallen log 2633, ruins wall 2647, ruins column 2652 |
| **NOT producers:** chunk forest trees (InstancedMesh, indestructible), mountains cones/peaks, buildings, home-grid mountain cones |

Consumers: **only** `explode()` 4083-4093 (removes any entry whose *world* XZ is within BLAST_R=15 of the TNT; also drops entries with no parent) and `updateChunks` purge 2706-2711. Nothing else (arrows, boulders, fireballs, mana bolts never touch destructibles).

`collidables` (1099) entries `{wx,wz,radius}`: producers makeCastleTower 1192 (r1.2), makeFortress 1213 (r=0.72·W=1.77), makeArcherFort 1233 (r1.3), makeWall 1248 (r0.6), makeBarracks 1261 (r1.5), gatehouse 2141-2142 (2× r1.1), blacksmith 2406 (r1.5), mine 2416 (r1.8). **Not registered:** mega castles (`spawnCastle` 1403), houses, tents, bell, catapults, trees. **Consumer: none** (`checkBuildingCollision` 1102-1108 is never called). → In voxel world either REMOVE or wire as the XZ-circle collision pushed into the player controller / unit step (HOOK: `MC.collideBuildings(pos)`).

### 3.2 How each damage source interacts with terrain/destructibles today

| Source | Code | XZ/3D | Terrain interaction | Destructibles | Crater | Recommendation |
|---|---|---|---|---|---|---|
| **Mana bolt** (player click) | `spawnPlayerShot` 4154-4162; `tickPlayerShots` 4171-4253; speed 36, maxDist 80, `_shotRay.far=step+0.15` | 3D ray per frame | terrain ray vs `[envGroup,...chunks]` recursive 4241 → spark at hit point, bolt removed; before that tests units (4184), castles (4208-4220: traverse every castle mesh each shot each frame), towers (4225-4237) | none | none | REPLACE terrain test with `MC.raycast(prevPos, dir, step)` DDA; HOOK optional: bolt breaks nothing (or weak crack); keep spark |
| **Arrows** (forts, possessed fort) | `spawnArrow` 3964-3970, `tickArrows` 3971-4008; speed 22, maxDist 50 | castle test XZ radius 8 (any Y!) 3981-3982; unit test 3D r=0.8 3994-3996 | **none** (flies through hills) | none | none | HOOK: stop at `MC.isSolid(x,y,z)` per step (cheap) |
| **Unit shots** | `spawnUnitShot` 4303-4312, `tickUnitShots` 4384-4455; speed 18, maxDist 14 | ray vs enemy unit meshes only 4392-4397; castle XZ r8 (4427), tower XZ r3 (4441) | **none** | none | none | HOOK same as arrows |
| **Wizard fireball** | `spawnFireball` 2863-2868 (speed 18, maxDist 30); `tickFireballs` 2869-2888 | first enemy within 2·CS=6 XZ triggers AoE 6 XZ, 12 dmg (2879-2882); no castle/tower damage | **none** (passes through terrain; detonates only near units) | none | none; `spawnShockwave(fb pos)` | HOOK: detonate on solid voxel (3D) + carve r≈2 |
| **Catapult boulder** | `tickCatapults` 1794-1826 (cooldown 6-9 s, range 70, targets castles/towers only), `tickBoulders` 1828-1858 | parabola arc +14 above lerp; impact at `dest` (target ±1.25 XZ, y 0.5); AoE 4 units XZ (1851, `<16`) 30 dmg; castle −55 / tower −65 | none (arc ignores terrain) | none | none; `spawnShockwave` | HOOK: on impact carve small crater `MC.explode(imp, r≈2.5, {drop:false})` |
| **TNT** | `tickTNT` 4057-4071 (3 s fuse; possessed TNT lights it with E 3637-3641; AI TNT never lights), `explode` 4074-4117 | kills EVERY unit within `BLAST_R=5*CS=15` XZ (4078-4081; includes friendlies, ignores Y); removes destructibles in 15 XZ (4084-4093); one-shot destroys castles within 10 XZ (4096-4103); scorched crater disc radius 15 at y 0.44 (4106-4114); `spawnShockwave(pos)` 4116 | the unit's own mesh is killed because it is in `units` | yes (4084) | yes `craters.push` (never read; never removed → unbounded growth, no dispose) | REPLACE crater with voxel scorch (see 3.3); replace destructibles loop with `MC.explode`; keep kill radius |
| Castle/tower destruction | `destroyCastle` 1412-1423, `destroyTower` 1461-1477 | swap mesh for rubble group at (wx,0.4,wz); `spawnShockwave` y 3 / 4 | none | none | none | KEEP (optionally carve at ruins) |
| `BLAST_R` | 2293 `5 * CS` = 15 | used by explode 4080/4089/4109 and `tickShockwaves` 4131 (disc radius) | | | | KEEP as unit-damage radius; add separate `MC_TNT_R` for voxels |

### 3.3 Recommended voxel explosion model
* New `MC.explode(x,y,z, r, opts)`: iterate integer voxels in the sphere; remove if `hardness < rngThreshold(r - dist)` (Minecraft-like: skip bedrock/obsidian-equivalent, probabilistic at the rim); collect drops (up to cap), spawn particles, batch **one remesh per dirty chunk** (≤ 9 chunks for r=5). Carve radius **4-6 blocks** for the TNT unit (a literal r=15 sphere is ≈14 000 voxels + ~16 chunks of remesh in one frame → hitch).
* Keep `BLAST_R=15` for unit/castle damage (gameplay), and replace the 15-radius flat crater disc by a **surface scorch**: for each (x,z) column within 15 convert the top block to a "scorched/coarse dirt" id (≈700 columns, remesh ≤ 4-16 chunks, or only r≤8) — this is the voxel replacement for `craters` (4106-4114, 663).
* 3D damage falloff for units can use the same distance; optionally add a Y band (units further than ~8 vertically are spared) — today `explode` ignores Y.
* Trees/boulders/logs/ruins become blocks → the whole `destructibles` array + 4083-4093 + 2706-2711 + `addDst` (2567) + `userData.destructibles` (2689) are REMOVED; "tree destroyed by TNT" is automatic.
* Explosion in **unloaded** chunks (catapult/TNT beyond view) must edit the diff map, not the mesh — see §0.7.
* Arena protection: decide whether the flat arena (bedrock-like "protected" ids for foundation under castles) can be dug; castles are meshes sitting at y=0.4, so digging under them leaves them floating (castle bases are 14×14 boxes: `makeMegaCastle` 1306 base 2.5 high). Recommend either `protect` flag on the footprint rectangles (castle 14×14 each, towers ~3×3, walls) or accept floating.

---------------------------------------------------------------------------------------------------
## 4. Minimap, fog of war, intel, terrain reveal

* **Minimap canvas** `#minimap` 120×120 (573-576, JS 4763-4764), view `MINI_VIEW=220` world units across (110 each side), camera-centred (`_w2m` 4793-4798, `camX=camera.position.x` 4835 — local pos bug when possessing, §0.5). Circular clip 4832.
* **What colours the terrain cells:** NOT biome, NOT RAW_MAP, NOT meshes. `drawMiniMap` 4838-4852 loops reveal-cells in view (≈23×23 = 529 per frame), tests `_revealedCells.has(\`${gcx},${gcz}\`)` (4844 — a template-string allocation per cell per frame), and fills `cellPx` squares with a colour chosen **only from world X**: `ex=wx/(ENEMY_BASE_X+50)` (4849); `ex>0.88` (wx>116) `#5a2a2a`, `ex>0.15` (wx>19.8) `#2e4a35`, else `#3a6a3a` (4850). Everything else (water, mountains, forests) is invisible on the map. Castles always drawn (4898-4916), enemy `?` intel (4856-4864), delayed P1 dots (4867-4892).
* **Reveal data:** `REVEAL_CELL=10` world units, `REVEAL_R=3` (4718-4719). `_revealAt` 4721-4727 adds a disc of radius ~3 cells (≈37 keys) around the camera + every P1 unit **every frame** (`tickTerrainReveal` 4729-4732, called 5480). `_revealedCells` is a `Set` of `"cx,cz"` strings (declared 703, created 713). It is persisted: `saveWorld` writes `revealed:[..._revealedCells]` (5403) into each of ≤5 slots + legacy slot (localStorage); `tsLoadSlot` re-adds (5356-5358). With an infinite voxel world and unbounded exploration this array can reach 10⁴-10⁵ strings → **localStorage quota risk** (quota ~5 MB, 6 copies saved).
* **Feeding it from voxel data (recommendation):** replace the 3-way x-based ternary by `MC.mapColor(wx+5, wz+5)` returning a CSS colour for the surface block at the cell centre (grass green, sand yellow, stone grey, snow white, water blue (top of water column), tree-leaf dark green; shade ± by height difference) and **cache it per reveal-cell key** (`Map<string,string>` invalidated when a chunk containing that cell is edited or regenerated); also switch the key from template string to integer (`(gcx+32768)*65536+gcz+32768`) for perf. Optionally keep a tint for the enemy x>116 zone.
* **Fog of war** `tickFogOfWar` 4668-4681: visibility = XZ distance ≤ `FOG_RANGE=20` (4667) of the camera (`camera.position`, local bug when possessing) or any P1 unit; toggles `u.mesh.visible`. No line-of-sight, no terrain, no Y → KEEP (optional voxel LOS later).
* **Intel** `tickIntel` 4687-4712 (`INTEL_MEMORY=45`): same XZ range test, positions stored x/z only → KEEP.
* Unit dot snapshots `tickMiniSnap` 4773-4787 x/z only → KEEP.
* Minimap click-drag → `dest=(camX+fx*220, 0, camZ+fz*220)` (4819-4821) world XZ only → KEEP (dest y ignored).

---------------------------------------------------------------------------------------------------
## 5. Ghost blueprints / builders / auto-train / cauldrons / spike traps / catapult

* **Target position** `getGhostPlacementPos()` 4491-4500: allocates a new `THREE.Raycaster` per call (4492), casts from screen centre `(0,0)` through `camera` (uses `camera.matrixWorld`, so it is correct while possessing a Builder), intersects `[envGroup,...chunks.values()]` recursively and returns the first hit point **of any mesh** (water plane, tree canopy, boulder, mountain cone, the mid-fortress roof because it is in envGroup, …); no hit (aiming at sky) → fallback `camera.position + dir*12` with `y=0.4` (4498; uses local position when possessing). Called only from `parseCommand` build branch (3147), i.e. on chat/voice command, not per frame.
* **Placement** `placeGhost(type,pos)` 4502-4516: deducts `BLDG_COST` (676: tower 80, wall 30, barracks 100, cauldron 50, spike 20, catapult 150), builds `makeGhostMesh` (4470-4488; ghost geometry local y = 1.0 above group origin, **independent of real building height**), positions at `(pos.x, 0.4, pos.z)` — `pos.y` is ignored (4511, 4513). No snap-to-grid, no overlap test, no flatness test, no water test, no rotation (walls always axis-aligned along X, 3 long), no distance limit except the command guard (builder possessed or within 15 of HQ; 3141-3146).
* **Construction** `tickBuilders` 4566-4618: only P1 `isBuilder` units; each walks (`u.dest=nearest.pos.clone()`, XZ only) until XZ distance ≤ `BUILD_RANGE=CS*1.8=5.4` (4461), progress += dt·#builders·(1+craftsmanBonus) up to `BUILD_TIME=10`; ghost opacity updated; then `completeBuilding` 4518-4546 places the real building at `(p.x, 0.4, p.z)` (tower via `spawnTower` 1451-1459; wall 1238; barracks 1252; cauldron mesh + `oilCauldrons` entry (4526-4529); spike trap (4531-4536, trigger radius CS*0.85=2.55 XZ); catapult via `spawnCatapult` 1786 which sets `cat.wx/wz`).
* **Oil cauldron** `triggerOilCauldron` 4620-4631: flat disc `CircleGeometry(radius=CS*2.2=6.6)` at y=0.43 (4628); damage 20/s to P2 units within radius XZ (4642). On sloped/stepped ground a flat 6.6-radius disc floats/clips.
* **Auto-train** 4549-4564: random cell in cols 1-3, rows 1-5 (x 4.5-10.5, z 4.5-16.5), y=0.4 via `spawnUnit` — all inside flat arena (KEEP; y covered by snap).
* **What breaks on non-flat ground:**
  1. Ghost/real building placed at y=0.4 on a hill → buried; on a cliff/lake edge → floats or stands in water.
  2. `getGhostPlacementPos` can return the canopy/leaf block top or a far-away point in a hole; 3D DDA needed. In voxel world the crosshair may also look *under* ground (cave) etc.
  3. Footprints are never validated: wall (3×0.55), barracks (2.7×2.7), tower (r≈1), catapult (2.4×1.05 + wheels) — need `MC.levelFoundation(cx,cz,w,d,y)` (flatten/fill blocks beneath, clear above) or a "slope ≤ N / no water" check with red ghost tint.
  4. Builders path in straight lines (no pathfinding); on voxel terrain they will walk through blocks; with SNAP-only they climb cliffs.
  5. Catapult: absolute launch/impact heights 1811/1814 (G47/G48).
  6. Walls placed by the player don't register as collidable obstacles (`makeWall` pushes a r=0.6 circle; consumer-less).
* Recommended: new `MC.groundY`-based placement: ray DDA → hit voxel top face centre `(x,z)` → snap to integer block grid (so buildings align with blocks) → ghost y = top-of-hit-voxel; store `pos.y` and use it at 4511/4513/4526/4532/4543 (and add `y` param to `spawnTower`/`spawnCatapult`).

---------------------------------------------------------------------------------------------------
## 6. Every `THREE.Raycaster` and per-frame terrain-related cost

| # | Instance | Line | Targets | Called | Cost / note | Action |
|---|---|---|---|---|---|---|
| R1 | `_terrainRay` (via `getGroundY`) | 3392, 3396-3399 | `[envGroup, ...chunks.values()]`, **recursive** | 2× per frame in ghost mode (3415, 3423) + once at exitPossession 3459; builds a new `Vector3` + new target array each call; far = ∞ | visits ≈ (140 + 25·~256 = **6 400 cell Groups, ~8-9 k meshes**) + every InstancedMesh instance (r128 `InstancedMesh.raycast` loops over *all* instances, no bounding sphere) | REPLACE with `MC.groundY` (heightmap lookup) |
| R2 | `raycaster` (global) | 3855; used 3629-3634 (E key) and 3871-3876 (click) | unit meshes (`units.flatMap(traverse)` built each time), fort meshes | per key/click only | no terrain, so possess-click ignores walls/hills in front of the target | KEEP; optional HOOK: reject hit if `MC.raycast` hits solid closer than the unit |
| R3 | `_shotRay` | 4146; used 4180-4246 | (a) all unit meshes — rebuilt via `flatMap(traverse)` **per shot per frame** (4184); (b) every castle's meshes via `traverse` each shot/frame (4208-4211) and each tower (4225-4228); (c) **terrain `[envGroup,...chunks.values()]` recursive** (4241) with `far=step+0.15` | per living mana bolt per frame (mana 100, cost 10 → ≤10 live bolts, maxDist 80 @36 u/s ≈ 2.2 s) | up to 10 × full-scene recursive raycast per frame | REPLACE (c) with `MC.raycast` DDA (≈ 1-3 voxel steps per frame); (a)/(b) KEEP |
| R4 | `_unitShotRay` | 4273; used 4392-4397 | enemy unit meshes only | per unit shot per frame | no terrain | KEEP; HOOK solid-stop |
| R5 | local `_r` in `getGhostPlacementPos` | 4492-4494 | `[envGroup,...chunks.values()]` recursive | per build command | allocates a Raycaster per call | REPLACE with `MC.raycast` |

Other terrain-related per-frame costs:
* **Frustum culling of ~13 k scene objects** every frame (6 260 Groups + ~7 200 meshes in the initial 5×5 chunk set + 140 home cells), plus the shadow pass (sun shadow camera ±80 around origin; chunk bases mostly `receiveShadow` only, but desert/mountain bases, peaks, boulders and all InstancedMesh trees `castShadow=true`). Merged per-chunk meshes eliminate this.
* `updateChunks()` per frame (5485) is O(1) unless the border is crossed; when crossed it builds up to 5 chunks (≈1 280 cells) **synchronously** in one frame → hitch.
* `drawMiniMap` 529 template-string `Set.has` per frame (4844).
* `tickHPBars/tickStaminaBars` lookAt per unit — unrelated.
* No geometry/material disposal anywhere for removed chunks (2712), craters (4114), shots (materials disposed, geometries shared), tower rubble (1466-1472 new material + 4 geometries per destroyed tower) → GPU memory leak with exploration.

---------------------------------------------------------------------------------------------------
## 7. World placement coordinates — flat rectangle

### 7.1 Placement table (centre x,z; y=0.4 for all)

| Object | Source (line) | x,z | Extent |
|---|---|---|---|
| Home grid | 709/735 | x 0..42, z 0..30 (14×10 tiles of 3) | |
| P1 mega castle | 2447 `spawnCastle(1,-5,-5)` | (-5,-5) | base 14×14 (1306) → x,z −12..+2; corner towers at ±5.5 radius 2.4 → **−12.9..+2.9**; keep radius 5 ring |
| P1 HQ tower | 2335 (via RAW_MAP loop) | (1.5,1.5) | inside the castle footprint corner |
| P2 mega castle | 2449 `spawnCastle(2,84,12)` | (84,12) | x 76.1..91.9, z 4.1..19.9 |
| Village walls | 2114-2144 | rect x −1.5..16.5 (+ last south seg centre 17.5), z −1.5..15.5; N wall z=−1.5 x centres 0,3,…,15; W wall x=−1.5 z centres 3,6,9,12; E wall x=16.5 z centres 3,6,9,12; S wall z=15.5 x centres 0,3,6 and 11.5,14.5,17.5 | thickness 0.55-0.72, height 2.5 + merlons 3.2 |
| Gatehouse | 2139, `_gateWx/_gateWz` 2067-2068 | (7.5,15.5) | towers at x 5.1 & 9.9 (collidables 2141-2142); arch lintel 4.8 wide |
| Mid fortress P1 | 2343-2347 | (7.5,13.5) | W=2.46 |
| Archer forts P1 | 2350 | (7.5,7.5) **(same cell as the blacksmith)** and (7.5,25.5) **(same cell as tent #4)** | 2×2 base, par 2.5 |
| Blacksmith | 2402 | (7.5,7.5) | 2.4×2.0, rot −45° |
| Houses | 2386 | (1.5,4.5), (7.5,1.5), (10.5,1.5) | 1.35 |
| Bell | 2395 | (4.5,1.5) | |
| Mine | 2410 `mineX=6*3+1.5-3` | (16.5,1.5), rot −90° | ±1.4 |
| P1 tents | 2425 | (7.5,19.5), (10.5,22.5), (4.5,22.5), (7.5,25.5), (10.5,25.5) | r1 |
| Enemy keep tower | 2364 | (82,15) | |
| Enemy fortress | 2366-2367 | (91,18) | |
| Enemy archer forts | 2369-2376 | (70,15), (97,21) | |
| Enemy walls | 2378-2380 | x 79,82,85,88 at z=6 | 3 long |
| Enemy tents | 2436 | (79,24), (85,24), (88,21), (82,27), (76,21) | |
| Villager waypoints | 2279-2283 | WHEAT_A (1.5,10.5), WHEAT_B (7.5,10.5), GRANARY (1.5,7.5), FORGE_WP (10.5,16.5) (**outside** the south wall z=15.5), KEEP_POS (1.5,1.5) | |
| Villager spawns | 3311-3319 | (1.5,10.5),(7.5,10.5),(2.0,7.5) farmers; (10.5,16.5),(9.6,17.2) craftsmen; commoners (7.5,1.5),(10.5,1.5),(1.5,5.1),(5.0,2.3); commoner wander box x 1.5..10.5, z 1.5..13.5 (5145-5147) | |
| P1 unit spawns | 3284/3288-3305 (+cols/rows → `col*3+1.5`) | soldiers (4.5,7.5),(7.5,10.5),(4.5,13.5),(10.5,16.5),(4.5,19.5); TNT (10.5,10.5),(7.5,22.5); wizard (4.5,4.5); cook (4.5,25.5); spy (10.5,4.5); ranger (10.5,7.5); assassin (13.5,4.5); funny (13.5,25.5); cavalry (13.5,10.5); builders (7.5,16.5),(10.5,19.5); shield (7.5,4.5); medic (4.5,10.5) | x 4.5-13.5, z 4.5-25.5 |
| P2 unit spawns | 3286-3309 (E=82,EZ=15) | soldiers (82,9),(85,15),(82,18),(88,12),(79,21); TNT (85,21),(91,21); wizard (85,6); cook (79,21); spy (88,12); ranger (88,18); assassin (76,9); funny (91,15); cavalry (88,18); builders (79,24),(82,24); shield (82,12); medic (85,21) | x 76-91, z 6-24 |
| Enemy waves | 1875-1878 | uniform `E ± 7.5`, `EZ ± 7.5` → x 74.5-89.5, z 7.5-22.5 | |
| Enemy patrol/leash | 4354-4363 | home (82,15); returns when > 15 away; patrol points up to 4+4·CS=16 radius → x 66-98, z −1..31 | |
| P1 retreat/P2 "retreat" targets | 3101-3102, 3227-3228 | P1 (1.5,1.5); **P2 (37.5,28.5)** (inside home grid) | |
| Catapult spawn | `completeBuilding` 4538 | wherever the player builds (any x,z); range 70 | |
| Camera start | 735-738 | (21, 1.6, 29) | facing −Z |
| Wizard teleport clamp | 3658-3659 | x 0.5..41.5, z 0.5..29.5 | |

### 7.2 RAW_MAP tile world positions (tile (c,r) spans x∈[3c,3c+3), z∈[3r,3r+3))
* WATER (22): (3,1) (4,1) (8,1) (9,1) (3,2) (4,2) (5,2) (8,2) (9,2) (10,2) (1,3) (12,3) (5,4) (6,4) (7,4) (8,4) (2,5) (11,5) (5,7) (8,7) (6,8) (7,8)
* MOUNTAIN (11): (6,0) (7,0) (6,2) (7,2) (10,3) (0,4) (13,4) (0,5) (13,5) (6,9) (7,9)
* FOREST (12): (1,1) (11,1) (4,3) (7,3) (3,4) (9,4) (4,5) (9,5) (3,6) (10,6) (1,7) (12,7)
* HQ (1): (0,0). PLAIN: remaining 94.
* Conflicts with fixed structures (see §0.6): gatehouse/S-wall on WATER (2,5); E-wall segments touch WATER (5,2),(5,4); S-wall seg (0,15.5) on MOUNTAIN (0,5); tent (4.5,22.5) on FOREST (1,7); camera start (21,29) in MOUNTAIN (7,9); villager waypoint (10.5,16.5) is fine (plain). Also the lake tiles (3..5,1..2) and the mountain tiles (6..7,0) sit right next to the mine/houses.

### 7.3 The union rectangle that must stay flat at y=0.4
Computed from every structure/spawn/leash above (hull script verified):
* **Tight hull:** **x ∈ [−12.9, 98.3], z ∈ [−12.9, 31.0]** (home grid 0..42 × 0..30 included; enemy base z-range is only −1..31).
* **Recommended flat rectangle with safety margin (≥8):** **x ∈ [−21, 108], z ∈ [−21, 40]**.
* **Chunk-aligned (16) version:** chunks cx −2..6, cz −2..2 (x −32..112, z −32..48) = 9×5 = 45 chunks; or minimum aligned cover cx −1..6 (x −16..112), cz −1..2 (z −16..48) = 8×4 = 32 chunks pinned resident.
* Biggest outliers: **P1 castle SW corner tower (−12.9,−12.9)** (defines min x and min z); **enemy east archer fort (97,21) / patrol leash 98** (max x); **patrol leash z=31 and enemy tent (82,27)** (max z — still ≤ the home grid's z=30 +1); camera spawn (21,29) near the south edge; the P2 retreat target (37.5,28.5) and wizard-teleport clamp are inside the grid.
* **Corridor:** units/projectiles travel between the bases (x 42..70) roughly along z 6..27 (catapult/fort ranges 36-70). Keep flat x ∈ [42,70] × z ∈ [−1,31] at least. NOTE legacy corridor is **not** land: from the offline biome map, tiles x 42..69, z 10..25 are RIVER/WATER (rows 10..25, cols 14..22, `R`/`W`) and x 54..72, z −17..8 are FOREST — in the legacy game the units float over river planes (y 0.4 vs bed top 0.15) and the east fort (70,15) sits on a RIVER tile. "Stay flat" removes that lake; if a lake/river is wanted there it must be decorative (water at y<0.4 beside the path) not blocking.
* West/north of the arena the legacy ground is 17-27 high (noise); transition from the flat plateau (y=0.4) to hills must be blended (smoothstep over ≥16-24 blocks) outside the rectangle so the new terrain does not make a cliff wall at x=−21.

---------------------------------------------------------------------------------------------------
## 8. Startup-time costs & first-frame spawn

**Load order** (all synchronous in the one script): materials/textures 989-1096 (7 canvas textures, 256² ×5) → noise → building factories → globals 2285-2293 → **home grid 2300-2340** → fortress/forts/enemy base/town/tents/castles 2343-2449 → villager helper 2470 → chunk system 2493-2715 → **`updateChunks()` at 2716** → unit builders → **units spawned 3288-3319** → HUD/input handlers → `animate()` 5493 (renders title screen background each frame: `gameState==='TITLE'` 5421-5426 with `tickDayNight` + flags only).
* Home grid ≈ 140 Groups, 118 base meshes (shared `BASE_GEO`), 22 water cells × 2 meshes (new geometries), 12 forest tiles × 2-4 trees × 3 meshes (each tree creates 3 geometries + a new material), 11 mountains × 2 meshes → **≈ 300-400 meshes**.
* **Initial 5×5 chunks** (camera chunk (0,0) → cx,cz −2..2): 6 260 cells (25·256 − 140 home cells). Offline biome count with the real noise: **PLAIN 4 632, RIVER 946, FOREST 593, DESERT 53, WATER 36, MOUNTAIN 0**. → ≈ 6 260 Groups + ≈ 7 200 meshes (river/water cells have 2 each, all with their *own* `BoxGeometry`/`PlaneGeometry`, i.e. ≈ 7 k unshared geometries) + up to ~75 InstancedMeshes holding ≈ 12-18 k tree instances (14-28 per forest cell, 22-40 thick) + boulders/logs. This all happens before the title screen is shown; it is the dominant load cost. Moving across a legacy chunk border (every 48 units) builds ≤ 5 chunks (≈ 1 280 cells) synchronously.
* Material/shader cost: terrain uses `MeshStandardMaterial` with normal maps (grass, mountain) + env map + a sun shadow map; replace by one `MeshBasicMaterial`/`MeshLambertMaterial({vertexColors,map})` with NearestFilter atlas.
* **First-frame spawn needs:**
  * chunks/world data around (21,29) generated **before** the first `animate()` render and before units are placed, because spawn/placement functions call `MC.groundY` (or at minimum the arena rectangle must be pre-generated: 32 chunks).
  * camera: `(21, MC.groundY(21,29)+1.6, 29)`; in the naive RAW_MAP conversion (7,9) is rock — pick a clear spot (e.g. (21,29) after flattening, or (22.5, 33) south of the grid) and ensure headroom (2 free blocks above ground).
  * camera yaw: set `_camYaw = 0` (face −Z toward the map; see §0.8) and `_camPitch = 0`, then `camera.quaternion.setFromEuler(new THREE.Euler(_camPitch,_camYaw,0,'YXZ'))`.
  * `ghostLocked` becomes true immediately on `_doStartPlaying` (5364-5384, no-lock fallback) → `tickGhost` starts at once; the voxel player must be positioned *before* that or the first frame falls from y=0.
  * Sun/sky/clouds must follow the eye (T32/T33).
  * `scene.fog` far visibility ≈ 80 u by day (density 0.025 → exp(-(0.025·80)²)=0.02) and ≈ 25 u at night (0.103) → render distance 4-5 voxel chunks (64-80 u) is sufficient; but **simulation** distances (enemy base 61 away, catapult 70) exceed it → heightmap must not depend on loaded meshes.
* Save/load (`saveWorld` 5387-5410, `tsLoadSlot` 5323-5362): saves gold, HP, per-unit x/z/hp/type, revealed cells; **does not save camera pos, buildings, ghosts, or any terrain**. Voxel edits (block diffs per chunk, world seed, inventory, mode) need new save fields; unit restore sets y=0.4 (5354) → SNAP.

---------------------------------------------------------------------------------------------------
## 9. Other world-geometry coupling worth noting

* **Camera modes & world position:** ghost: `camera` is a scene child; possess: child of unit mesh (3445); fort: child of fort mesh (3946); `scene.attach(camera)` on exit (3456, 3953). Everything that reads `camera.position` for a *world* position is wrong in possess/fort mode (updateChunks, minimap, fog, intel, reveal, wind, "follow me" 3193, execCmdMenu 5209/5231, guard 1561/3126/5224, build guard 3141).
* **`getGroundY` returns water-surface and tree-top heights** so the commander "walks on water" and gets lifted onto canopies/rocks today (an emergent quirk the voxel version replaces with swimming/jumping).
* **No world bounds for the commander** (only possessed units are clamped to ±300, 3490-3491): define world generation limits (±(WORLD_BOUND+margin)) or generate infinitely.
* **Light/shadow:** `sun` fixed (30,60,20) with ±80 ortho shadow box at the origin → unit/building shadows disappear beyond ~80 u from origin (the enemy base at x=82 is at the edge). "No terrain shadows" is a good fit: set voxel mesh `castShadow=receiveShadow=false`, but make the shadow camera follow the player for unit shadows.
* **`FogExp2` colour tracks `scene.background` in `tickDayNight` (5018)**; new sky/clouds/stars/sun-moon quads should use `fog:false` (like `_skyDome` 968) so they are not fogged out.
* **Audio**: `playAt` anchors (883-891) at absolute positions; no ground dependency.
* **flagMeshes / HP bars**: absolute heights (31, 11.5) — fine on the flat arena.
* **Overlaps in existing layout** (pre-existing; harmless with flat ground): HQ tower (1.5,1.5) inside P1 castle footprint; archer fort #1 and blacksmith both at (7.5,7.5); archer fort #2 and tent #4 both at (7.5,25.5); cavalry/ranger P2 spawn both at (88,18); mine entrance next to mountain tiles.
* **Home-grid specific gameplay**: `BLAST_R` (15) = 5 home tiles; `FOG_RANGE` 20; `MEDIC_HEAL_RANGE` 6.6; `BUILD_RANGE` 5.4 — all XZ and unrelated to block size; no change needed.

---------------------------------------------------------------------------------------------------
## 10. Consolidated patch-site list (distinct sites, with action)

Numbering below is the count returned as `patchSiteCount`. (Ground-Y sites G1-G60 from §1.2 are counted individually where the action is not KEEP/READ-ONLY info; the T/D/M/B/R/L tables are listed in their own sections.)

| ID range | Section | Count | Actions |
|---|---|---|---|
| G1-G60 | §1.2 | 60 | SNAP ×~38, KEEP ×~17, REPLACE/REMOVE/HOOK ×~5 |
| T1-T35 (+T16 trap) | §2 | 36 | REPLACE ×~17, REMOVE ×~10, KEEP ×~9 |
| D1-D12 | §3 (destructibles producers 6 sites: 2322, 2585, 2607, 2633, 2647, 2652; consumers 2: 4084-4093, 2706-2711; collidables producers 8; craters 2: 663/4106-4114; explosion `BLAST_R` 2293; `tickShockwaves` 4127-4136) | 12 grouped | REMOVE/REPLACE/HOOK |
| M1-M8 | §4 minimap/reveal/fog/intel/save-revealed (4838-4852, 4721-4732, 4844 key, 5403/5356, 4835 camera pos, 4668, 4687, 4819) | 8 | REPLACE ×3, KEEP ×5 |
| B1-B8 | §5 (4491-4500, 4502-4516, 4518-4546, 4620-4631, 4549-4564, 4566-4618, 1811-1815, 1834/1854) | 8 | SNAP/HOOK |
| R1-R5 | §6 | 5 | REPLACE ×3, KEEP ×2 |
| W/L1-L10 | §7-8 (flat rectangle; spawn/camera 735-738, 2716, 3388, 3288-3319, 5364-5384; sun/sky 966-970, 941-943; save 5387-5410; wizard clamp 3658; train clamp 5231; P2 retreat 3102/3228) | 10 | HOOK/REPLACE/KEEP |

**Total distinct sites: 139** (60 + 36 + 12 + 8 + 8 + 5 + 10).

---------------------------------------------------------------------------------------------------
## 11. Suggested `MC` API contract implied by this audit

* `MC.groundY(x,z) -> number` — world Y of the top face of the highest *solid, non-leaf* block (0.4 for layer 0); **works for unloaded chunks** (pure worldgen + diff map); `MC.surfaceY(x,z,{water:true})` variant returning water surface; `MC.isSolid(x,y,z)`; `MC.raycast(origin,dir,maxDist) -> {hit,pos,normal,block}`; `MC.explode(x,y,z,r,opts)`; `MC.levelFoundation(cx,cz,w,d)`; `MC.mapColor(wx,wz)`; `MC.eyeWorld()` (world eye pos incl. possession/fort); `MC.snapMovers(dt)`; `MC.isForestAt(x,z)`; `MC.arenaRect = {x0:-21,x1:108,z0:-21,z1:40}`.
* Legacy symbols that other modules still reference and must survive in some form: `envGroup` (3398, 4241, 4494 — if removed those lines must be edited), `chunks` (same), `getGroundY` (3415/3423/3459 — can be redefined as a thin wrapper of `MC.groundY` to minimise patches), `destructibles` (4084, 2706 — can stay as an empty array), `craters` (can stay empty), `collidables` (can stay empty), `tileAt/T/RAW_MAP/COLS/ROWS` (3031, 3077, 5232, 3658).
