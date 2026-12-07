# VOXEL ENGINE CONTRACT (binding for all engine modules; pure logic, Node-testable)

Product context: single-file Three.js r128 game; the engine will be inlined into the game's one classic <script> (strict mode,
no import/export) by /home/user/eamonnn/gow/build.mjs from /home/user/eamonnn/gow/src/NN-name.js (sorted by filename).
Every engine file is a script FRAGMENT: it attaches to the single global object `MC` and wraps private helpers in an IIFE.
No new top-level names except `MC`. `MC` is created by 00-mc-core.js (`const MC = {...}` at top level of the fragment).
Fragments must only touch other modules through MC.* at CALL time (never at load time) except where a file explicitly lists
a dependency on an earlier-numbered file. Pure modules must not touch THREE, document, window, canvas, performance at load time.
Real three.js r128 cannot be run here; do not use THREE in pure modules at all (adapters come later).

## Files and owners (do not edit files you do not own)
- 00-mc-core.js, 01-mc-blocks.js, 02-mc-atlas.js   (task FOUNDATION)
- 10-mc-noise.js, 11-mc-worldgen.js                 (task WORLDGEN)
- 20-mc-mesher.js                                    (task MESHER)
- 30-mc-world.js                                     (task WORLD)
- 40-mc-body.js                                      (task PHYSICS)
Tests live in /home/user/eamonnn/gow/test/*.test.mjs (node:test, run: node --test /home/user/eamonnn/gow/test).
Shared Node loader: /home/user/eamonnn/gow/test/load.mjs exports loadMC(files=[...]) which concatenates the named src files
(default: all gow/src/*.js in order) into a fresh node:vm context and returns that context's MC object. FOUNDATION writes it.
Previews/tools: /home/user/eamonnn/gow/tools/ (each task may add its own tool file there).

## Coordinates (exact)
- Block coords are integers (bx,by,bz). by in [YMIN=-32, YMAX=95], HEIGHT=128. CHUNK=16 (x and z).
- cx = bx >> 4, lx = bx & 15 (same for z). ly = by - YMIN. These bit ops are correct for negative numbers; never use % or trunc.
- Chunk block array: Uint8Array(16*16*128), index i = ((lx*16) + lz)*HEIGHT + ly  (y fastest, so columns are contiguous).
- Block (bx,by,bz) occupies world x:[bx,bx+1), z:[bz,bz+1), y:[by+Y_OFF, by+1+Y_OFF) with Y_OFF = -0.6. Therefore the TOP face of
  block layer by=0 is at world y = 0.4 (legacy ground height). Helpers (in 00-mc-core.js): MC.wy(by)=by+Y_OFF ; MC.by(wy)=Math.floor(wy-Y_OFF).
- SEA = 0: water fills air cells with by <= 0 in columns whose solid top is lower. Water top face is lowered by 0.125 (7/8 block) like Minecraft.
- MC.CFG: {CHUNK:16, HEIGHT:128, YMIN:-32, YMAX:95, SEA:0, Y_OFF:-0.6, TILE_PX:16, ATLAS_TILES:16, REACH:5, RENDER_RADIUS:6, GEN_MARGIN:1}.

## Block ids (FIXED numbering; names are MC.B.<NAME>; ids 0..39 below are reserved, 40+ free for additions by FOUNDATION)
 0 AIR      1 GRASS_BLOCK   2 DIRT        3 STONE       4 COBBLESTONE  5 SAND        6 GRAVEL      7 BEDROCK
 8 OAK_LOG  9 OAK_LEAVES   10 OAK_PLANKS 11 WATER      12 SNOW_BLOCK  13 SNOWY_GRASS(grass block with snow cap/side) 14 SANDSTONE
15 COAL_ORE 16 IRON_ORE    17 GOLD_ORE   18 DIAMOND_ORE 19 GLASS      20 BRICKS     21 TNT        22 CRAFTING_TABLE
23 CACTUS   24 TALL_GRASS(cross)  25 DANDELION(cross)  26 POPPY(cross)  27 DEAD_BUSH(cross)
28 BIRCH_LOG 29 BIRCH_LEAVES 30 SPRUCE_LOG 31 SPRUCE_LEAVES 32 ICE 33 STONE_BRICKS 34 MOSSY_COBBLESTONE 35 FURNACE 36 TORCH(cross-ish, light) 37 RED_WOOL 38 BLUE_WOOL 39 YELLOW_WOOL
Block registry entry MC.BLOCKS[id] = { id, name, shape:'cube'|'cross'|'liquid'|'none', solid (collides), opaque (occludes neighbours + light),
 cutout (alpha-tested texture), cullSame (hide faces touching same id: leaves, glass, ice, water), tiles:{top,bottom,side} (atlas tile indexes; a single number is
 allowed and expanded), hardness (seconds-ish like MC: dirt .5, stone 1.5, log 2, leaves .2, bedrock -1 = unbreakable), tool:'pickaxe'|'axe'|'shovel'|null,
 minTier (0 hand,1 wood,2 stone,3 iron,4 diamond), drops:(rng)=>[{id,count}] (ids >= 256 are ITEM ids, see below), sound:'stone'|'grass'|'wood'|'sand'|'gravel'|'snow'|'glass'|'cloth'|'water'|'none',
 color:[r,g,b] 0..255 (minimap + particles), replaceable (placing into it is allowed: air, water, tall grass), placeable (can be placed from inventory), light (0..15 emitted) }.
 Item ids start at 256 (tools, food, materials) and are defined by a later task; leave MC.ITEMS = {} placeholder in 01-mc-blocks.js.

## 02-mc-atlas.js (FOUNDATION)
Procedural pixel-art atlas, 16x16 tiles of 16px = 256x256 canvas (only touches document lazily inside MC.atlas.build()).
MC.atlas.TILE = {name -> index} map; MC.atlas.build() -> {canvas, tilesPerRow:16}; MC.atlas.uvRect(tileIndex) -> [u0,v0,u1,v1] with v increasing UPWARD
(THREE CanvasTexture default flipY=true), inset by half a texel to prevent bleeding. MC.atlas.drawTile(ctx, tileIndex, x, y, scale) for HUD icons.
Texture quality goal: unmistakably Minecraft-like 16px pixel art (grass top green speckle, dirt brown speckle, stone grey speckle, cobblestone pattern, sand, gravel, log bark vs rings,
leaves with transparent holes, planks lines, water translucent blue, snow, ores = stone with coloured specks, glass frame, bricks, TNT label, crafting table, cactus with spikes, plants as crosses, ...).
Also provide MC.atlas.blockIcon(ctx2d, blockId, size) drawing an isometric cube icon (top + 2 sides with side shading) from the atlas for the hotbar, and a flat icon for cross blocks.
Tile for face of block: MC.BLOCKS[id].tiles.top/bottom/side.

## 10/11 WORLDGEN (pure, deterministic; no Math.random)
MC.gen.configure({ seed:int, arenas:[{x0,x1,z0,z1}] (inclusive block rects forced flat at by=0 grass),
  home:{ originX, originZ, cs:3, cols:14, rows:10, map:[[tile types]], T:{PLAIN:0,FOREST:1,WATER:2,MOUNTAIN:3,HQ:4} },  // legacy RAW_MAP conversion
  blend:24 })  // blocks over which terrain blends from flat arena to natural
MC.gen.generateChunk(cx, cz, out /*Uint8Array(16*16*128), pre-zeroed*/) -> { heights:Int16Array(256) }  heights[lx*16+lz] = highest block y that is solid-or-liquid-not-air? NO:
  heights = highest OPAQUE-OR-SOLID block y (not water, not cross plants, leaves count as solid for this map? NO: leaves do not count). Document exactly in the file header.
MC.gen.surfaceHeight(bx,bz) -> int (cheap, no decoration), MC.gen.biomeAt(bx,bz) -> 'plains'|'forest'|'desert'|'mountain'|'snow'|'ocean'|'river'|'beach'.
Trees (oak/birch/spruce), cacti, tall grass, flowers, ores, caves (3D noise), lakes/rivers, beaches, snow caps, bedrock floor, stone/dirt strata; features crossing chunk borders
must be deterministic from block coordinates so neighbours agree (generate decoration for the chunk using origins from a 1-chunk margin, writing only cells inside this chunk).
Arena rule: inside arenas every column is bedrock..stone..dirt, grass at by=0 and AIR above (except explicit home-grid features); legacy tile types convert to: PLAIN grass flat;
FOREST grass + 2..4 oak trees per tile (kept >=2 blocks from tile edges so structures fit); WATER lake: sand bed at by=-3, water up to by=0 (3 blocks deep); MOUNTAIN: stone cone/hill 5..8 high with snow cap; HQ plain.
Natural terrain: plains/forests slightly above sea (surface by about +1..+6), hills, mountains up to about +45 with snow above ~+28, deserts, lakes/rivers below 0 with sand/gravel beds,
caves below the surface (never opening inside arenas), ores by depth (coal common, iron mid, gold rare, diamond deep). Performance: <= 12 ms per chunk in Node.

## 20 MESHER (pure)
Input = padded chunk view built from up to 9 chunks: blocks Uint8Array(18*18*128) with index ((px*18)+pz)*HEIGHT + py (px=lx+1, pz=lz+1, py=ly), plus heights Int16Array(18*18) (top
OPAQUE block y per column, same convention as gen heights, used for cheap skylight). Missing neighbour chunk => treat as OPAQUE solid (no border faces).
MC.mesher.fillPadded(padded, chunkAt /*(cx,cz)=>chunk|null with .blocks/.heights*/, cx, cz); MC.mesher.meshChunk(padded) ->
 { solid:{position:Float32Array, uv:Float32Array, color:Float32Array, index:Uint16Array|Uint32Array, vertexCount, indexCount},
   water:{same fields} }.   Arrays are exact-size copies. Positions are chunk-local: x,z in [0,16], y = world y (by+Y_OFF applied) so a THREE mesh at (cx*16, 0, cz*16) is correct.
Faces: order +X,-X,+Y,-Y,+Z,-Z; 4 vertices CCW seen from OUTSIDE; indices [0,1,2, 0,2,3] or the flipped diagonal [1,2,3, 1,3,0] chosen by AO (0fps rule). UVs: side faces have the texture's up = world +Y;
top face texture up = -Z (north); bottom face texture up = +Z. Colour attribute: 3 floats per vertex (r=g=b=light), light = faceShade(top 1.0, +/-Z 0.8, +/-X 0.6, bottom 0.5) * ao[0.45,0.65,0.82,1.0 for 0..3 occluders... (0fps: 3 - sides/corner count)]
 * sky (1.0 when the face's outside cell is at/above its column height+1, else max(0.18, 1 - 0.11*(columnTop - y)) ). Culling: opaque cube hides faces of any neighbour cube; cutout blocks (leaves/glass) draw
 faces against non-opaque neighbours except same-id when cullSame; liquid draws only faces towards non-liquid non-opaque cells, top lowered by 0.125, no bottom faces, goes to the water geometry;
 cross shapes emit 4 quads (two diagonal planes, both sides) into solid geometry. Never emit degenerate or duplicate faces. Cost <= 6 ms per chunk typical in Node.

## 30 WORLD (pure)
class MC.World({seed, gen=MC.gen}) with: chunks Map<"cx,cz",Chunk>; Chunk = {cx,cz,blocks:Uint8Array,heights:Int16Array,edits:Map<int,id>|null,version:int,meshVersion:int,dirty:bool,generated:true};
getChunk(cx,cz,generate=true); peek(cx,cz)->Chunk|null; getBlock(bx,by,bz) (out of Y range => AIR above, BEDROCK below; unloaded chunk => generated on demand);
setBlock(bx,by,bz,id,{noEvent}) records a persistent edit, updates heights, bumps versions, marks this chunk and any bordering neighbour chunk dirty, emits events;
columnTop(bx,bz) (top solid-or-liquid y), surfaceY(bx,bz) top SOLID y; groundWorldY(x,z) = wy(surfaceY)+1 i.e. world height of the walkable surface (water bed counts, callers handle water separately);
raycast(ox,oy,oz,dx,dy,dz,maxDist,{liquids=false,plants=true}) in WORLD coords (Amanatides-Woo DDA, entry face normal, converts y via Y_OFF) -> {bx,by,bz,nx,ny,nz,dist,x,y,z,id}|null;
on(event,fn) events 'block' {bx,by,bz,old,new} ; takeDirty(max) -> chunk list needing remesh ; unload(cx,cz) keeps edits in this.editStore (Map chunkKey->Map) so reload re-applies them;
exportEdits() -> plain JSON-able {version:1,seed,edits:[[bx,by,bz,id],...]} ; importEdits(json); explode(x,y,z,radius,{rng,drop}) -> removes blocks (not bedrock) in a rough sphere with noise, returns removed [{bx,by,bz,id}].
Chunk streaming policy helpers (pure): MC.World.ring(cx,cz,r) generator ordering chunks nearest-first.

## 40 BODY (pure physics)
MC.Body = class {pos:{x,y,z} feet in WORLD coords, vel, onGround, inWater, headInWater, flying, sneaking, sprinting, width 0.6, height 1.8 (sneak 1.5), eye 1.62 (sneak 1.27)}
step(world, input, dt) where input={fwd:-1..1, strafe:-1..1, jump:bool, sneak:bool, sprint:bool, flyUp:bool, flyDown:bool, yaw:radians}; yaw 0 faces -Z, positive yaw turns left (THREE Y rotation).
Constants (tunable via MC.CFG.phys): gravity 32 u/s^2, terminal -78, jump v0 = sqrt(2*32*1.25), walk 5.4, sprint 7.2, sneak 1.7, fly 12 (x2 when sprint), swim 3.2 + buoyancy, water drag; sub-step so no more than 0.4 blocks of travel per sub-step (no tunnelling);
axis-separated collision against solid blocks via world.getBlock + MC.BLOCKS[id].solid; sneak never walks off an edge while on ground; step-up is NOT automatic (jump needed). Events: body.onLand(fallDistance) callback, body.onSplash.
Pure, deterministic, fixed-point-free; also provides MC.Body.aabbOverlapsSolid(world, aabb) and MC.collideAABB for entities (mobs) with the same rules.

## Tests required for every module (node:test). Visual/preview tools required for blocks/atlas (sheet.png), worldgen (top-down map png + side cross-section png via a pure-JS PNG writer using node:zlib), mesher (WebGL preview of a 5x5 chunk area from several camera positions using Playwright Chromium + SwiftShader; see /home/user/eamonnn/gow/harness once built, or write a tiny standalone html+webgl viewer; save PNGs and LOOK at them with the Read tool).
