# VERIFY-R128: Game of War voxel build against the real three.js r128

Branch: `claude/verify-r128-PDyZX` (HEAD is the commit that adds this file; see `git log -1`)

## Verdict
**It renders correctly with real r128.** The build loads `three.r128.min.js` (REVISION 128, from cdnjs), boots, and plays with no page errors, no console errors and no `THREE.*` warnings. The only console message in any run is Chromium's "GPU stall due to ReadPixels" from SwiftShader. Textures, face winding, atlas tiles, AO, water, sky, hand, crack overlay and the legacy units all look right (screenshots below). One real defect was found and fixed.

## Defects found / fixed
1. **Hand model washed out by clouds/sky quads** (`gow/src/50-mc-player.js`). The hand materials were opaque with `depthTest:false`. They were drawn in the opaque pass and wrote no depth, so the later transparent cloud/sky quads painted over them whenever a cloud lay behind the hand (visible when looking up). The hand materials (block, item and arm) are now `transparent:true` with renderOrder 999 for the held item and 998 for the arm, so they draw last. Verified in `verify-shots/13-noon-sun-hand-over-clouds.jpg`. Commit: "Hand meshes are transparent-pass ...".
2. **Test-only:** `mc-fallback` asserted `breakProgress > 0` after a 450 ms hold. On slow real-GL frames the block had already broken, which resets progress to 0. The assertion now also accepts "block already gone". Not an engine bug.

No other engine defects found. Everything in the "specifically check" list passed (below).

## What was checked (real r128, SwiftShader, 960x540, render distance 4-6, seed 12345)
Scenarios: `r128-look`, `r128-sky`, `r128-interact`, `r128-more`, `r128-input`, `r128-perf` in `gow/harness/scenarios/`. Run each with `--three gow/harness/vendor/three.r128.min.js --w 960 --h 540`. `gow/harness/vendor` is gitignored; download as described in the task.

- a. Atlas/faces: grass top/side/dirt, logs, leaves, sand, snow, sandstone, cacti, stone and water tiles are upright and unmirrored. There are no inside-out faces, no seams or bleeding at distance (mountain, 04), and no visible AO diagonal artifacts.
- b. Lighting: terrain is bright and Minecraft-like. Legacy units, castle walls and houses are lit sensibly by day (12) and dark but readable at night. Nothing is washed out.
- c. Fog/sky: horizon band blends with the sky colour. Sunset and dusk tints are good (07). The world edge is not visibly popping at render distance 5.
- d. First-person hand (block, tool, TNT, wand) is correct after fix 1. Crack overlay (10), block outline, and no z-fighting. The dropped-item entity was not clearly visible (see risks).
- e. Water: surface 7/8 height, transparency, DoubleSide and the underwater tint all look right from above (05) and below. There is no sorting problem against clouds.
- f. Sun and moon are square billboards with correct orientation (07, 08). Stars are visible at night (09). Clouds tile and drift with no clipping seen at y=70.
- g. Performance (`r128-perf`, flying 8 s at RD 6, 160 chunk meshes, ~295k triangles): CPU `renderer.render` mean 1.7 ms / max 5.6 ms, `MC.tick` mean 1.0 ms / p95 5 ms / max 8 ms. Frame time (~43 ms) is entirely SwiftShader GPU cost, so it says nothing about real GPUs. Streaming hitches are at most ~8 ms of JS.
- h. Input (headless Chromium, real `page.keyboard`/`page.mouse`, pointer lock granted): W moves toward -Z at yaw 0. D strafes to +X, S to +Z, and W follows the yaw at yaw 1/-2/3. Mouse right turns right and mouse down looks down. Space jumps. Digit keys and the wheel change the slot. LMB hold breaks and RMB places.
- Also run against real three: all `mc-*` scenarios (boot, walk, break-place, world, legacy, initfail, keys, save-load, title, fallback, inventory, regress, touch) and the original root `index.html` (`play`): all green. Mock-based smoke scenarios, lint (0 errors) and `node --test gow/test/*.test.mjs` (325/325) are unchanged.
- Inventory screen (E), F3 panel, title screen (01), TNT crater (11) and legacy `?legacy=1` all render as expected.

## Screenshots (`gow/verify-shots/`)
01-title, 02-spawn-forward, 03-spawn-back-clouds, 04-mountain, 05-water-surface, 06-snow, 07-sunset, 08-night-moon, 09-night-stars, 10-crack-overlay, 11-tnt-crater, 12-legacy-units, 13-noon-sun-hand-over-clouds (all `.jpg`).

## Remaining risks / not checked
- SwiftShader only: no real GPU, so real-GPU frame time, mip-sampling differences, and driver quirks are unverified. Mipmapped atlas seams were fine in SwiftShader.
- Cosmetic: at night the cloud layer is a fairly bright grey against the black sky; legacy unit health bars are large and show as coloured streaks when close to the camera (legacy behaviour).
- The inventory panel is small at 960x540. It scales with the viewport and was not tuned.
- Break particles and the dropped-item entity were exercised but not captured clearly in a screenshot (short-lived/small). Touch controls were only checked through `mc-touch` assertions, not visually.
- `mc-legacy` with real three takes a few minutes under SwiftShader (legacy shadows); it passes with a long timeout.
