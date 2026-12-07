# Game of War -> "more like Minecraft": ARCHITECT DECISIONS (binding unless you can show a concrete flaw)

Goal: the user said "make it more like minecraft". They run the single html file locally in a normal browser
(pointer lock + fullscreen work there) and also view it as a claude.ai artifact (sandboxed iframe, NO pointer lock:
the drag-to-look fallback already in the file must keep working). Deliverable = ONE standalone index.html,
real three.js r128 from the cdnjs <script> tag (we CANNOT run real three here; we test with our own shim).

## Scope tiers (each tier must leave a fully working game; ship tier 1 first)
TIER 1 (must): voxel terrain + pixel atlas + trees/water + chunk streaming; first-person voxel physics (gravity, jump,
sprint, sneak, swim, creative flight); DDA raycast, block outline, break (progress + crack overlay) / place, particles,
item drops + pickup; hotbar 1-9 + wheel, hearts, F3 debug, crosshair, held-item model; arena integration (home grid,
enemy base, corridor flat at y=0.4; RAW_MAP converted); units/villagers/movers snapped to voxel ground each frame;
TNT/catapult/explosions carve voxel craters; day/night tint of terrain; square sun/moon + clouds; save/load of block
edits + inventory + position + mode + seed; Survival/Creative selection on "Create New World"; render-distance setting.
TIER 2: blocky humanoid models for all units/villagers (+ skins), MC mobs (zombie, skeleton, creeper, pig, cow, sheep;
night spawns, drops, AI), survival rules (fall/drown damage, regen, hunger if cheap, death/respawn), inventory screen +
crafting (recipe list UI) + tools (break speed/tier), procedural sounds (break/place/step/hurt/explode), title screen
restyle (dirt background, MC buttons), caves + ores, flowers/tall grass.
Tier 3 (only if cheap): torches/light, doors, chests, furnace, farming.

## World model (fixed)
- 1 block = 1 world unit. Chunk = 16x16 columns, block y in [-32, 95] (HEIGHT=128). Block (bx,by,bz) occupies world
  x:[bx,bx+1], z:[bz,bz+1], y:[by+Y_OFF, by+1+Y_OFF] with Y_OFF=-0.6 so block layer 0 has its TOP at world y=0.4.
  SEA level = block layer 0: water fills air cells with by<=0 above lower terrain; shore land is at by=0 (top 0.4);
  water surface = 7/8 block (lowered 0.125) like Minecraft.
- Legacy home grid: tile (col,row) of 3x3 units covers blocks x 3col..3col+2, z 3row..3row+2. Flat arena rectangle(s)
  (derive exact bounds from audit A1) at ground by=0; RAW_MAP tile types become voxel features (PLAIN grass, FOREST trees,
  WATER lake with sand bed, MOUNTAIN rock cone with snow, HQ plain). Terrain blends smoothly to natural terrain outside.
- Natural terrain: lowlands/plains slightly ABOVE sea level (land dominates, lakes ~15-25%), hills, mountains up to ~+45 with
  snow caps, deserts, forests, beaches, rivers; stone/dirt layers, ores (coal/iron/gold/diamond), caves (3D noise), bedrock.
- Own seeded noise inside MC (do not depend on legacy _n2) so world generation is a PURE function testable in Node.
- Edits: per-chunk sparse diff Map applied after generation; survives chunk unload/reload and is what gets saved.

## Rendering (fixed)
- Terrain: one merged BufferGeometry per chunk, two draw calls max: (solid+cutout) MeshBasicMaterial{map: atlas,
  vertexColors:true, alphaTest:0.5}, and (water) transparent MeshBasicMaterial. Vertex colour = face shade (top 1.0,
  z-faces 0.8, x-faces 0.6, bottom 0.5) * per-vertex AO (0fps algorithm incl. quad flip) * cheap skylight (height map based
  darkening below the surface). Day/night = multiply material.color + scene fog/background (daylight factor from the legacy
  day/night tick). Terrain does NOT cast/receive shadows. renderer.shadowMap.enabled=false for MC mode, tone mapping off,
  remove/soften the CSS canvas filter, vignette and grain for a crisp vibrant look.
- Atlas: procedural canvas, 16x16 tiles of 16px (256x256), NearestFilter mag, NearestMipmapLinearFilter min,
  generateMipmaps true, UV inset to avoid bleeding. Cross-shaped plants (grass tufts, flowers) as 4 quads. Leaves cutout
  (leaf-leaf faces culled). Block icons for the HUD rendered from the atlas with canvas 2D (isometric cube).
- Index buffers: Uint32 via new THREE.BufferAttribute(new Uint32Array(n),1) when vertices > 65535 else Uint16.
- Chunk meshes: matrixAutoUpdate=false, explicit bounding sphere, frustumCulled true. Meshing budget <= 1-2 chunks/frame
  after the first 3x3 block which is built synchronously before the first frame; data generated for radius+1 so borders
  never mesh against missing neighbours; default render distance 6 chunks (96 blocks), setting 3..12.
- Fog stays (FogExp2); sky colour/horizon vibrant blue by day.

## Code organisation (fixed)
- New code lives in /home/user/eamonnn/gow/src/NN-name.js modules, concatenated in filename order into the game's single
  <script> by gow/build.mjs (template = current index.html + hook edits + a marker line). Everything under one namespace
  object `MC`; each module is an IIFE (or adds to MC) so no new top-level names collide with legacy code. All files obey
  'use strict'. Pure-logic modules (noise, worldgen, mesher, world data, raycast, physics, inventory, recipes) must not touch
  THREE/DOM at load so they are unit-testable in Node (node --test) -> THREE/DOM only in clearly separated adapter files
  or functions.
- Robustness: every per-frame MC subsystem runs inside MC.safe(tag, fn) which catches errors, de-duplicates them and shows
  a small on-screen error list (so a bug in one subsystem never freezes the game and the user can report it). MC.init() is
  attempted before legacy terrain build; if it throws, the legacy terrain build proceeds unchanged (MC.on=false).
- Hooks into legacy code are small, marked with `// MC:` comments, and guarded by MC.on.

## Testing (fixed)
- Pure modules: node:test unit tests in gow/test (determinism, face-count/AO/culling invariants, DDA raycast, physics
  collision/jump/swim, inventory/recipes, worldgen arena flatness, saves round trip).
- Integration: Playwright runner + THREE shim in gow/harness (see harness README): scenarios drive the real page; --gl
  gives low-fidelity screenshots. Visual checks by looking at PNGs.
- Static: gow/harness/lint.mjs (syntax + ESLint no-undef + TDZ-ish checks) must be clean on the built index.html.
- THREE r128 API discipline: only use API certain to exist in r128; no THREE.Geometry, no Math (MathUtils), setAttribute not
  addAttribute, vertexColors boolean, texture.encoding. Prefer BufferGeometry + typed arrays.

## Gameplay mapping (fixed)
- Left click: break (hold) / attack (sword) / fire staff (existing mana bolt, as an item); right click: place block /
  interact (right-click friendly unit = possess; legacy E also possesses). Number keys 1-9 + wheel = hotbar (command menu
  keys must not clash: resolve using audit A2). Space jump, Shift sneak, Ctrl (or double W) sprint, double-tap Space
  toggles flight in Creative, E opens inventory when not looking at a possessable target, Q drops, F3 debug.
- HP: legacy playerHP 0..100 shown as 10 hearts. Gold/economy/waves/fog-of-war/minimap/voice/possession/save keep working.
- Default game mode Survival with a starter kit; Creative selectable at world creation.
