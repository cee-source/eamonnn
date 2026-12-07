# A2 - INPUT, HUD/UI, TITLE SCREEN, SETTINGS, SAVE/LOAD, CHAT (audit of /home/user/eamonnn/index.html, 5514 lines)

All line numbers are exact for the current file. Layout rectangles in section 2 were MEASURED with headless Chrome on the real CSS/HTML (script stripped, all HUD forced visible) at 1280x720 and 1920x1080, so they are facts, not estimates.

File map: CSS `<style>` 6-447; `<body>` 449; title screen HTML 454-546; HUD HTML 549-625; three.js r128 `<script src>` 627; main `<script>` 628-5501 (`'use strict'` at 629); mobile control HTML AFTER the script 5504-5512.

---------------------------------------------------------------------
## 0. TOP TRAPS (read first)

1. **Single global `keydown` listener (3576-3690) on `document`, no `gameState` guard.** At the title screen, pressing F calls `_requestLock()` (3621) -> `pointerlockchange` sets `ghostLocked=true` (3554) while `gameState==='TITLE'`. Every new key handler must start with `if(gameState!=='PLAYING') return;`.
2. **Ctrl+S = save (3580) collides with Ctrl=sprint + S=back.** `saveWorld()` fires whenever Ctrl is held and S pressed, and each call `unshift`s a new slot and truncates to 5 (5406), so spamming S while sprint-backpedalling evicts all real saves. Also Ctrl+W (sprint+forward) closes the tab in browsers and cannot be prevented -> sprint needs a second trigger (double-tap W).
3. **`#radio-hud` and `#cmd-menu` are permanently invisible today (latent bug).** `_initMenuState` (5262-5276) sets inline `style.display='none'` on both (list at 5264-5266). `_setHUDVisible` (5278-5284) does NOT include them in its list, so the inline `none` is never removed. `#radio-hud.active{display:block}` (125) loses to inline style, and `#cmd-menu` uses `.cmd-visible` (opacity/visibility) which cannot override `display:none`. Result: `/` toggles `_cmdVisible` and 1-4 execute, but the panel is never drawn; the radio banner is never drawn. Same for `#medic-supply-wrap` (it sets `style.display` itself every frame at 1724-1731, so it works) and `#possess-hint` (set by possessUnit/exitPossession, works). `#crosshair` is shown by `_doStartPlaying` (5379) / `pointerlockchange` (3555) only. FIX when touching: add `'radio-hud','cmd-menu'` to the 5279 list (restores to `''` = CSS default), or drop them from 5264-5266.
4. **Stuck keys.** `ghostKeys[e.code]=true` is set first thing (3577) for EVERY keydown, cleared only by keyup (3692). `chatIn` swallows keyup (3273) so: hold W -> focus chat -> release W = W stays true forever. No `window.blur`/`visibilitychange` handler clears `ghostKeys` (alt-tab = runaway walking). Add `blur` clear and clear on chat focus.
5. **Chat input likely stays focused after use.** `chatIn` keydown Enter (3264-3271) sends but never `blur()`s. The canvas `mousedown` handler (3815-3820) calls `e.preventDefault()` for ALL buttons, which per the DOM spec suppresses the default focus change/blur, so clicking the canvas to re-capture the mouse probably leaves `chatIn` focused -> every game key is then swallowed by 3274 (`stopPropagation`). (Very likely, per spec; not browser-tested.) Fix: `chatIn.blur()` after Enter and on Escape, and `document.activeElement.blur()` in the new mousedown handler.
6. **Pointer-unlock side effects.** `pointerlockchange` unlock branch (3560-3564) calls `exitPossession()`/`exitFortPossession()`, forces `cameraMode='ghost'`, `hideCmdMenu()`, overwrites the HUD text. Any UI that releases the lock (inventory, chat via T, F3 etc.) will silently drop the player out of possession. For the inventory use a flag (`_uiOpen`) set BEFORE `document.exitPointerLock()` and make the 3552 handler return early (like `_noLock` does) while the flag is set; re-lock with `_requestLock()` on close.
7. **`_noLock` dance.** `_doStartPlaying` (5380-5381) sets `_noLock=true; ghostLocked=true;` and THEN calls `_requestLock()` whose first line (3526) resets `_noLock=false`. So real pointer lock is attempted; only `pointerlockerror` (3569) flips to fallback. In fallback `F` does NOT unlock (3624), Escape does nothing, and LMB/RMB DRAG looks around (3832-3837) - this collides with hold-LMB-to-break.
8. **`#game-canvas` has `cursor:none` (109) always**; the title-screen/overlays have their own cursor, but a new inventory overlay must set `cursor:default` itself.
9. **No `<meta name="viewport">`** in `<head>` (lines 3-5 only charset + title). On phones `innerWidth` is 980 -> all `vmin`/`vw` mobile sizing and HUD pixel sizes are off. Add one.
10. **Game-over holds the pointer lock** (`triggerGameOver` callers: 695 commander HP, 1422 all P1 castles ruined). `#game-over` (z 200) is unclickable while locked; "RESTART" is `location.reload()` (596) = loses everything unsaved. No respawn path exists.
11. **Save writes can throw** (`localStorage.setItem` quota, 5407-5408) inside a keydown handler -> uncaught, no chat message. Voxel edits will blow the 5 MB quota quickly (see section 4).
12. **Mouse-look sensitivity constants are duplicated** in 4 places (3841-3842 ghost, 3847-3848 possess = 0.002 rad/px; 3770 touch = 0.003, plus touch pitch/yaw copies 3771-3781). A "mouse sensitivity" setting must patch all.
13. **Slope drain** (3426-3434): while WASD moving uphill (rise>0.08 per frame) the commander loses HP (`playerHP -= 0.6*slopeMul*dt`, floor 1). On voxel terrain every step-up/jump arc will register as a "rise" -> constant HP loss. Must be deleted/neutralised when voxel physics takes over `tickGhost`.
14. `animate()` for `_gameOver` renders only (5428) - all sim (mobs, physics) freezes. A survival "You died -> Respawn" must NOT reuse `_gameOver`.
15. `tickGhost`/`tickPossess` early-return when `!ghostLocked` (3408, 3472) -> gravity would also stop when the mouse is released (e.g. inventory open mid-air). Voxel physics must step independently of `ghostLocked`; only INPUT should be gated.
16. In **touch mode the crosshair is never shown** (`_doStartPlaying` touch branch 5372-5375 skips line 5379; pointerlockchange never fires). Needed for block targeting.
17. `updateChunks()` is only called in the PLAYING branch of `animate` (5485); the TITLE branch (5421-5426) renders the scene (blurred) without it. Chunk streaming/generation for the menu background must be ticked there, or the title background must not use the voxel scene.
18. Title buttons use inline `onclick="tsNav(...)"`; only `tsNav`, `tsPickControl`, `tsLoadWorld` are re-exported to `window` (5498-5500). Top-level `function` declarations are global anyway in a classic script, but `let/const` are not - any new onclick target must be a `function` declaration or be added to the 5498 block (or use addEventListener).

---------------------------------------------------------------------
## 1. INPUT

### 1.1 Global state variables (line)
`cameraMode` 3371 ('ghost'|'possess'|'fort'), `ghostLocked` 3372, `possessedUnit` 3373, `isPossessing` 3374, `possessPitch` 3375, `possessedFort` 3376, `ghostKeys` 3381 (object keyed by `e.code`), `GHOST_SPD=8` 3382, `_camYaw/_camPitch` 3388-3389 (camera yaw/pitch are PERSISTENT scalars; camera quaternion is rebuilt from them each mousemove), `_lockTime` 3522, `_noLock` 3550, `controlMode` 3697, `_drag/_dragX/_dragY/_dragMoved` 3814, `raycaster` 3855, `screenCentre` 3856, `_cmdVisible/_cmdHover` 5169-5170, `_voiceActive` 4932, `gameState` 5259, `_gameOver` 685.

### 1.2 Keyboard (single `document.addEventListener('keydown')` 3576-3690; keyup 3691-3694)
Order of evaluation inside the keydown handler (matters for patching):
1. 3577 `ghostKeys[e.code]=true` (always, even when a menu consumes the key; so W/S in the command menu still walk).
2. 3580 Ctrl/Meta+S -> `preventDefault(); saveWorld(); return;` (no mode guard other than saveWorld's own `gameState==='PLAYING'` at 5388).
3. 3583-3596 Command-menu intercept, ONLY while `_cmdVisible`:
   - Escape or Slash -> `hideCmdMenu()`
   - ArrowUp / KeyW -> hover-1 (min 1); ArrowDown / KeyS -> hover+1 (max 4)
   - Enter -> `execCmdMenu(_cmdHover)`
   - `parseInt(e.code.replace('Digit','').replace('Numpad',''))` 1..4 -> `execCmdMenu(n)`. (Digits 5-9 fall through; everything else falls through to the rest of the handler.)
4. 3599-3603 `Slash` && `ghostLocked` && `cameraMode==='ghost'` && `activeElement!==chatIn` -> `showCmdMenu()` (opens only if not visible). NOT available while possessing or in fort mode.
5. 3604 `Escape` && `ghostLocked` -> `hideCmdMenu()` (Escape also natively releases the pointer lock; there is no JS Escape handler for that).
6. 3606-3618 `Space`: `e.preventDefault()` ALWAYS; if `ghostLocked && cameraMode==='ghost' && activeElement!==chatIn`: nearest visible villager within `CS*1.8`=5.4 units -> `_talkToVillager(v)` (5059), else `_voiceStart()` (4977, hold-to-talk; speech recognition). keyup Space -> `_voiceStop()` (3693). No `e.repeat` check (guarded by `_voiceActive`).
7. 3620-3626 `KeyF`: `!ghostLocked` -> `_requestLock()`; else possess -> `exitPossession()`; fort -> `exitFortPossession()`; else if `!_noLock` -> `document.exitPointerLock()`. (No repeat guard: holding F flaps the lock.)
8. 3628-3636 `KeyE` && ghost && ghostLocked: raycast from screen centre against ALL unit meshes (any player!) -> `possessUnit(unitRef)`; else against `forts` -> `possessFort(fortRef)` (any player, unlimited range, `raycaster.far` = Infinity).
9. 3637-3641 `KeyE` && possessing TNT (not fuse active) -> light 3 s fuse.
10. 3642-3652 `KeyE` && possessing Wizard -> fireball (cooldown 3 s).
11. 3653-3663 `ShiftLeft/ShiftRight` && possessing Wizard -> teleport 10*CS forward (cooldown 8 s; clamps to home grid COLS*CS x ROWS*CS).
12. 3665-3671 `Digit4` && possessing Ranger -> stealth + OHK (cooldown 30 s).
13. 3673-3676 `KeyE` && possessing Medic -> HUD message only; the heal aura itself polls `ghostKeys['KeyE']` in tickMedics (1656) (HOLD semantics).
14. 3678-3689 `KeyE` && possessing Funny Man -> confusion aura (cooldown 20 s).
Other `ghostKeys` readers: WASD in tickGhost 3416-3421, tickPossess 3474-3488, assassin backstab 3497, medic 1656. Possessed units: UNIT_SPD=5 (3438), speed multipliers 3483, y forced to 0.4 every frame (3492).

Keys with NO binding today: Q, R, T, V, B, G, C, X, Z, Tab, all F-keys, Digit1-3 / 5-9 (outside menu), Ctrl (alone), Alt, arrows (outside menu), Backquote, Enter (outside menu/chat).

### 1.3 Mouse
| Event | Target | Line | Behaviour |
|---|---|---|---|
| `contextmenu` | canvas | 3378 | `preventDefault` |
| `mousedown` | canvas | 3815-3820 | buttons 0/2: `_drag=true; _dragMoved=false; _dragX/Y=client`. `preventDefault()` for ALL buttons (no middle-button handling; kills focus change, see trap 5) |
| `mouseup` | document | 3821 | buttons 0/2 -> `_drag=false` |
| `mousemove` | document | 3823-3852 | needs `ghostLocked`. If `document.pointerLockElement`: ignore first 150 ms after lock (`_lockTime`), clamp `movementX/Y` to +-50, use as delta. Else if `_drag`: use client delta, set `_dragMoved` when |dx|+|dy|>6. Ghost/fort: `_camYaw -= mx*0.002; _camPitch -= my*0.002` clamp +-(pi/2-0.01), `camera.quaternion.setFromEuler(Euler(pitch,yaw,0,'YXZ'))`. Possess: `mesh.rotation.y -= mx*0.002`, `possessPitch` clamp +-pi/3, `camera.rotation.x = possessPitch` |
| `click` | canvas | 3858-3888 | `_dragMoved` -> swallow. `!ghostLocked` -> `_requestLock()` and return. Ghost: ray from screen centre (pointer-locked) or from cursor (fallback) vs unit meshes -> if P1 unit: `possessUnit`; vs forts -> if P1: `possessFort`; else `spawnPlayerShot()` if `playerMana>=SHOT_COST(10)` else `setHUD('Out of mana!')`. Fort mode: fire arrow from fort. Possess mode: LMB does nothing |
| `mousedown/mouseup/mouseleave` | `#minimap` | 4800-4826 | drag a P1 unit dot to a map location -> `unit.dest`. Only reachable with a free cursor (fallback/no-lock/touch-less); `gameState==='PLAYING'` guard |
| wheel / auxclick / middle / RMB action | - | none | **no wheel listener exists; RMB has no gameplay action** (only look-drag in fallback) |

Pointer-lock logic: `_requestLock` 3524-3530 (`renderer.domElement.requestPointerLock()`, `_noLock=false` first), `pointerlockchange` 3552-3566, `pointerlockerror` 3569-3573 (`_noLock=true; ghostLocked=true;` + HUD text), fullscreen button IIFE 3532-3547 (`#fullscreen-btn` click -> `documentElement.requestFullscreen()` then `setTimeout(_requestLock,120)`; `fullscreenchange` toggles glyph to X / enter-fullscreen glyph), fullscreen button HTML 553, CSS 17-23 (z 600). Artifact-iframe fallback = `_noLock` + `_drag` look. In fallback, `ghostLocked` is forced true, so the whole game runs with a visible free cursor over `cursor:none` canvas (invisible cursor!), crosshair shown at screen centre.

### 1.4 Touch (controlMode==='touch'): `_initMobileControls` 3716-3809
Shows `#mobile-joy-wrap`, `#mobile-radio-btn`, `#mobile-look-area` (3717-3719; HTML 5504-5512 after `</script>`), sets `ghostLocked=true`.
- Joystick (`#mjoy-outer`): touchstart/move/end -> `_applyJoy` writes `ghostKeys.KeyW/S/A/D` with dead zone 0.28 (3704-3714). Touch end clears the four keys (3751).
- Look area (right 55% of screen, z 100): single-finger drag -> same yaw/pitch maths at 0.003 rad/px (3757-3789).
- Radio button: touchstart -> villager talk or `_voiceStart()`, touchend -> `_voiceStop()` (3792-3808), only when `cameraMode==='ghost'`.
- There is NO jump/place/break/hotbar/inventory touch UI; taps on the left 45% outside joystick fire synthesized mouse events -> canvas click -> possess/shot. Touch crosshair missing (trap 16).

### 1.5 Voice / radio push-to-talk
`_speechInit` 4946 (Web Speech API, `lang en-US`, non-continuous), `_voiceStart` 4977-4989 (HUD text `'TRANSMITTING... release Space to send'` at 4987), `_voiceStop` 4991-4998, bars animation 4937-4944, `#radio-hud` banner (CSS 112-132, HTML 555-559; invisible due to trap 3). `rec.onend` resets HUD text (4967-4973). `_talkToVillager` 5059-5072 (chat line + sad/happy sound).

### 1.6 Chat input
- DOM: `#chat-wrap` 562-565 (`#chat-log` + `#chat-in`, placeholder `/Aldric move north`), JS refs at 632-633 (declared before everything because `chatPrint` is called from startup IIFEs).
- `chatPrint(msg, cls='sys')` 3084-3088 (appends `<div class=cls>` using `textContent`, auto-scrolls; classes `cmd`/`sys` coloured in CSS 52-53; log has `max-height:90px; overflow-y:auto; pointer-events:none`; **nothing ever removes old lines** -> unbounded growth; no fade).
- Enter handler 3264-3271 -> `chatPrint(raw,'cmd'); parseCommand(raw)` (parser 3095-3262: all retreat, bell, gates, shield me, `build|construct|place|erect <tower|wall|barracks|cauldron|spike|catapult|siege>`, unit resolution by "unit N" / "/Name" / bare name, verbs move/follow/stop/attack/retreat/scout/pour). NOTE: `/Name ...` chat syntax means `/` typed INSIDE the box; the document-level `/` (command menu) never fires there because of the guard below.
- Guard against game keys: 3273 `keyup` -> `stopPropagation`; 3274 `keydown` -> `stopPropagation` unless `code==='Enter'` (Enter itself bubbles to document, harmless: only the cmd menu reads Enter and only when visible). Extra belt-and-braces: `activeElement!==chatIn` in the Slash (3599) and Space (3608) branches.
- Nothing focuses the chat from the keyboard: there is no T/Enter binding; the user must click the input, which requires the mouse to be free (fallback mode or after Esc). Keyboard-driven chat (T) is a natural addition (`chatIn.focus()`), but see traps 4, 5, 6.
- `chatPrint` is called ~51 times (voice results, errors, kills, saves). Keep the function; add line cap (e.g. keep last 50) and optional auto-fade after ~10 s unless chat is focused (MC style).

### 1.7 CONFLICT TABLE (desired Minecraft binding vs existing) and proposal
| Desired MC binding | Existing behaviour at that input | Conflict | Proposed resolution (minimal gameplay change) |
|---|---|---|---|
| Digit1-9 = hotbar slot | Digits 1-4 consumed by command menu ONLY while `_cmdVisible` (3594-3595); Digit4 = Ranger stealth while possessing a Ranger (3665) | Overlap 1-4 | Priority order in the new keydown: (a) cmd menu open -> existing menu logic wins (menu is modal, closes with `/` or Esc); (b) possessing/fort -> digits go to unit abilities (Digit4 Ranger keeps working), hotbar ignores digits and is hidden (see 2.4 `body.possessing`); (c) otherwise ghost mode -> select hotbar slot. Digits 5-9 never conflict |
| Mouse wheel = scroll hotbar | no wheel listener | none | Add `document.addEventListener('wheel',..,{passive:false})`; act only when `gameState==='PLAYING' && ghostLocked && cameraMode==='ghost' && !_uiOpen && !_cmdVisible`; `preventDefault()` (also kills Ctrl+wheel page zoom) |
| LMB = break block / attack | LMB `click`: possess P1 unit/fort under crosshair (3874,3877) else fire magic shot costing 10 mana (3878); LMB drag = look in fallback mode (3832) | 3-way: possession, magic shot, fallback look-drag | Move to `mousedown`/`mouseup` (hold-to-mine needs both; keep `click` only for non-hold actions). Order on LMB: raycast entity vs voxel hit, take the nearer. Friendly P1 unit/fort -> possess (old behaviour kept, friendly units are never attacked anyway); enemy/mob within reach -> melee; else voxel -> start mining; nothing in reach and a "wand" item selected -> `spawnPlayerShot()` (magic missile becomes an item, e.g. hotbar slot 9). In fallback `_noLock` mode: left-drag still looks, but a stationary press (|dx|+|dy|<=6 px) held > ~250 ms mines; tap (< 250 ms) = single hit; RMB drag looks, RMB tap places. HUD text at 3572 already says "Right-drag: look" |
| RMB = place / interact | RMB: only look-drag (fallback); `contextmenu` suppressed 3378 | none in lock mode | RMB -> (a) entity in reach: friendly unit/fort -> interact/possess, villager -> `_talkToVillager`, mob -> interact; (b) voxel in reach -> place selected block on the adjacent face (reject if overlaps player AABB). The new inventory overlay must also `preventDefault` contextmenu itself |
| Space = jump | Space = hold-to-talk radio (3606-3618) AND villager talk; `preventDefault` always | **Direct conflict** | Jump takes Space (double-tap = toggle creative fly). Radio push-to-talk moves to hold **V** (free key; "Voice"); villager talk: RMB on villager (primary) + V when a villager is within 5.4 units (old rule). Patch: 3606 branch, keyup 3693, HUD text 4987 and 5373-ish, settings row 535 ("Space (hold)"), possess-hint none. Mobile radio button unchanged. Keep `e.preventDefault()` on Space (prevents page scroll / button activation), guard jump on `!e.repeat` is NOT needed (hold-to-bunnyhop in MC is allowed) |
| Shift = sneak | ShiftLeft/Right = Wizard teleport but ONLY while possessing a Wizard (3653) | none if gated | Sneak applies only when `cameraMode==='ghost' && !isPossessing`; wizard branch unchanged. In creative flight Shift = descend |
| Ctrl = sprint | Ctrl+S = save (3580); Ctrl alone unused | **Direct conflict** (S while sprinting); also browser-reserved Ctrl+W/T/N/Tab | Sprint = ControlLeft held while moving forward OR double-tap W (within 300 ms) - works in browsers where Ctrl+W can't be prevented. Change save: when `document.pointerLockElement`/`ghostLocked` is true require **Ctrl+Shift+S** or new **F6**; keep plain Ctrl+S when not locked (title-adjacent/unlocked). Add `e.preventDefault()` for any other Ctrl/Meta combo while locked (Ctrl+D, Ctrl+R, Ctrl+P, Ctrl+A...) |
| E = inventory | E = possess looked-at unit/fort (any player) in ghost mode (3628); E = unit ability while possessing (TNT 3637, Wizard 3642, Medic 3673/1656, Funny 3678) | **Direct conflict in ghost mode only** | In ghost mode E toggles the inventory (and closes it; `e.repeat` ignored). Possession by keyboard moves to **G** ("Grab command"): exact copy of 3629-3635 including enemy units/forts. Mouse paths: LMB/RMB on friendly entity possess (above). While possessing, E keeps its ability meaning (inventory not reachable from a possessed unit; Tab can be an alias for inventory in ghost mode only if desired). Update texts: 3451, settings row 534 |
| Q = drop item | unbound | none | New. Guard ghost mode, `!e.repeat` |
| F3 = debug | unbound; browser default (Firefox find, Chrome none) | needs `preventDefault` | New: toggle `#mc-debug`; preventDefault |
| F5 = camera view | unbound; browser default = RELOAD | needs `preventDefault` or you lose the session | New: cycle first/back/front person (only in ghost mode; camera offset along -look vector with voxel ray clamp). preventDefault also for F1/F3/F11? (leave F11 to browser fullscreen; the page also has its own fullscreen button 553) |
| F = unlock / exit possession | F: lock toggle, exit possession/fort (3620-3626); also F at TITLE locks pointer (trap 1) | none with MC defaults (MC F = swap offhand, unused here) | Keep unchanged but add `gameState==='PLAYING'` guard and `!e.repeat` |
| T / Enter = chat | not bound | none | New: T (or Enter) when no UI open -> `chatIn.focus()` (keep pointer lock; the input receives typing because focus is on it); Escape in chat -> `chatIn.blur()`; Enter sends then `chatIn.blur()` (also resolves trap 5). Clear `ghostKeys` on focus |
| `/` | opens command menu in ghost mode (3599) | MC uses `/` to open chat with slash | Keep command menu on `/` (strategy feature). Optional: Shift+/ or T then typing `/` for chat commands, as today |
| Escape | native pointer-lock release; closes cmd menu | closes inventory too | In the new handler: Escape closes inventory/chat first (and must NOT leave the lock logic confused - see trap 6) |
| Left/Right-click on HUD (minimap drag) | 4800-4826 | none | Unchanged (works only with a free cursor) |
| Number row while chat focused | stopped by 3274 | none | unchanged |

Key-repeat note: no existing handler checks `e.repeat`; new one-shot actions (inventory, drop, F-keys, hotbar) must.

Reach/hit numbers for entity vs voxel: `raycaster.far` is Infinity (default) in the old code; MC reach = 4.5 blocks (survival 4.5 for mining/placing, 3 for melee in vanilla; creative 5). Use explicit `far`.

---------------------------------------------------------------------
## 2. HUD / OVERLAY DOM

### 2.1 Inventory of elements (id | CSS lines | HTML line | measured rect @1280x720 -> rect @1920x1080 | z | updated by | visibility control)
| id | CSS | HTML | rect 1280x720 (x..x, y..y) | z | JS updater | shown/hidden |
|---|---|---|---|---|---|---|
| `#hud` (message pill) | 10-15 | 552 | 330..950 x 14..43 (top centre, 621x29 for default text) | 10 | `setHUD(msg)` 4924 (`textContent`), ~29 call sites (3451,3452,3468,3516,3558,3564,3572,3640,3650,3651,3661,3662,3669,3670,3674,3675,3687,3688,3879,3950,3960,4067,4971,4987,5192,5199,5374,5382) | in 5264 init list (hidden), 5279 list (shown on play); font monospace 13px |
| `#fullscreen-btn` | 17-23 | 553 | 1238..1270 x 10..39 (top:10 right:10) | **600** (above title screen) | IIFE 3532-3547 | always visible. **Overlaps minimap label/top** |
| `#crosshair` | 25-33 | 554 | 0x0 box at screen centre (640,317 @1280x720; 960,497 @1920x1080); bars drawn by ::before/::after: 2x18 and 18x2, white 85% | 10 | `display` set at 3555 (pointerlockchange), 5379 (_doStartPlaying keyboard) | init-hidden 5264; never restored by `_setHUDVisible`; NOT shown in touch mode |
| `#radio-hud` | 112-132 | 555-559 | 0 (display:none) when idle; centred, `translate(-50%,-58px)` from 50%/50% | 20 | `_radioHUD.classList.add('active')` 4985 | **permanently hidden (trap 3)** |
| `#possess-hint` | 35-41 | 560 | 387..893 x 585..615 (bottom:18, centred, 507 wide) | 10 | `style.display` at 3450, 3464, 3949, 3957 | on while possessing/fort |
| `#chat-wrap` (`#chat-log`,`#chat-in`) | 43-59 | 562-565 | 14..314 x 536..619 (bottom:14,left:14,w300; log 53 tall w/ 3 lines + input 26) | 10 | `chatPrint` 3084 | 5264/5279 lists |
| `#ammo-wrap` (mana: `#ammo-label`,`#ammo-track>#ammo-fill`,`#ammo-num`) | 61-75 | 567-571 | 1059..1262 x 587..615 (bottom:18,right:18) | 10 | `updateAmmoBar` 4148 (called every frame 5442); `playerMana`,`MAX_MANA`,`SHOT_COST` 4139-4142 | 5264/5279 lists |
| `#minimap-wrap` (`#minimap-label` + `<canvas id=minimap 120x120>`) | 77-85 | 573-576 | 1146..1266 x 14..147 (canvas 120x120 at y 27..147) | 10 | `drawMiniMap` 4828 each frame (`_miniCtx` 4763; draws a circle; bold 9px monospace labels at 4856/4906) | 5264/5279 lists; canvas is `pointer-events:auto; cursor:crosshair` |
| `#gold-wrap` (`#gold-label`,`#gold-num`) | 87-96 | 578-581 | 1161..1262 x 50..77 (top:50,right:18) | 10 | `updateGoldHUD` 680 | 5264/5279. **Sits on top of the minimap (y 50..77 inside 27..147), later in DOM so it covers it. Pre-existing overlap** |
| `#build-status` | 98-106 | 582 | 556..724 x 48..71 (top:48 centred; display:none until constructing) | 10 | `_buildStatusEl` 4462 | 5264/5279 |
| `#player-hp-wrap` (`#php-label`,`#php-track>#php-fill`,`#php-num`) | 201-216 | 585-589 | 902..1120 x 587..615 (bottom:18,right:160) | 10 | `updatePlayerHPBar` 686-690 (every frame at 5445, plus damage/heal paths 3431, 5336) | 5264/5279 |
| `#medic-supply-wrap` (`#msp-*`) | 279-289 | 611-615 | 888..1120 x 555..583 (bottom:50,right:160) | 10 | tickMedics 1724-1731 (`style.display='flex'/'none'`) | init-hidden 5265 (not restored, but self-managed) |
| `#cmd-menu` | 154-199 | 618-625 | 14..196 x 365..509 (bottom:124,left:14, 182x144) | 20 | `showCmdMenu` 5185 / `hideCmdMenu` 5195 toggle `.cmd-visible` | **permanently `display:none` inline (trap 3)** |
| `#vignette` | 135-142 | 549 | full-screen radial gradient, black 45% at 68% -> 82% at 100% | 5 | static | always |
| `#grain-overlay` (`<canvas 256x256>`, scaled to full screen, `mix-blend-mode:overlay; opacity:.055; image-rendering:pixelated`) | 143-148 | 550 | full-screen | 4 | `_updateGrain` 5245-5254 (called each frame at 5490, repaints 256x256 ImageData every 5th frame) | always |
| `#game-over` | 218-246 | 592-598 | full-screen, `backdrop-filter: blur(8px)`, hidden unless `.go-active` | 200 | `triggerGameOver` 697-700 (only adds class) | RESTART = `location.reload()` |
| `#victory` (+`#v-stats`) | 248-277 | 601-608 | same | 200 | `triggerVictory` 1424-1435 | PLAY AGAIN = `location.reload()` |
| `#title-screen` | 291-409 | 454-546 | full-screen flex | 500 | `tsNav`... | `_doStartPlaying` adds `.ts-fade-out` (opacity 0.65 s) then `display:none` after 700 ms |
| `#mobile-look-area` | 443-446 | 5512 | right 55%, full height | 100 | touch handlers | `_initMobileControls` |
| `#mobile-joy-wrap` / `#mjoy-outer` / `#mjoy-inner` | 411-427 | 5504-5508 | bottom 8vh left 4vw, 22vmin (100..140px) | 200 | touch | touch mode |
| `#mobile-radio-btn` | 428-442 | 5510 | bottom 8vh right 4vw, 16vmin | 200 | touch | touch mode |

Shared z-index rule 150-152: `#hud, #crosshair, #possess-hint, #chat-wrap, #ammo-wrap, #minimap-wrap { position: fixed; z-index: 10; }`.
Free z-index bands for new UI: 11-19 (HUD), 21-99, 101-199 (dialogs below game-over 200), 201-499.

### 2.2 Hide/show machinery
- `_initMenuState` IIFE 5262-5276 (runs at script load): adds `menu-blur` to `#game-canvas` (5263), for each id in the 12-id list (5264-5266: hud, crosshair, radio-hud, possess-hint, chat-wrap, ammo-wrap, minimap-wrap, gold-wrap, build-status, player-hp-wrap, medic-supply-wrap, cmd-menu) stores `dataset.origDisplay=el.style.display||''` then sets inline `display:none`; enables `#ts-load-btn` if `gow_saves` or `gow_save` exist.
- `_setHUDVisible(visible)` 5278-5284: list is 7 ids (hud, chat-wrap, ammo-wrap, minimap-wrap, gold-wrap, build-status, player-hp-wrap); sets `display = visible ? (origDisplay||'') : 'none'`. Called ONLY with `true` from `_doStartPlaying` 5369. Never called with false (no return-to-title).
- Therefore EVERY new HUD element (hotbar, hearts, hunger, xp, debug, tooltip) must either (a) default to `display:none` and be shown by `_doStartPlaying`, or (b) be appended to BOTH lists 5264 and 5279 (the 5279 list is the one that restores). Simplest: put all MC HUD inside ONE wrapper `<div id="mc-hud">` (display:none in CSS; `_doStartPlaying` sets `display:block`) so the two lists don't need to grow.
- Fonts used in HUD: `body{font-family:monospace}` (8); `'Courier New', monospace` for radio-hud (118), cmd-menu (162), game-over/victory (229,235,240,259,264,269), title UI (322,336,350,361,367,372,392,395,405); logo `'Palatino Linotype','Book Antiqua',serif` (307, 325). Emoji glyphs are used in labels (`⚡ MANA`, `❤ CMD HP`, `⚜ GOLD`, `✚ SUPPLIES`, `🎙`). Canvas fonts: minimap `bold 9px monospace` (4856), `bold 8px monospace` (4906). No webfont, no image assets anywhere.
- Rounded-corner/glow styling to flatten for a pixel look: 27 `border-radius` declarations and 15 `box-shadow/text-shadow/backdrop-filter` in the CSS (lines 6-447).

### 2.3 Commander HP bar
`#php-fill` width % = `playerHP/PLAYER_MAX_HP*100` (687-688), number = `Math.max(0,Math.floor(playerHP))` (689). Mana bar `#ammo-fill` = `playerMana/MAX_MANA` (4149-4151). Both rewritten every frame (cheap, but a hearts DOM must cache last value).

### 2.4 Where the Minecraft HUD fits (coordinates in CSS px relative to viewport W x H; GUI scale 2 -> slot 40 px; use 1x scale (20 px slots) if H < 560 or touch)
All bottom-centre things are centred on `left:50%`; half-width 182 px (364 px wide hotbar = 9 slots x 40 + 4 px frame).
| New element | Proposed rect | Collides with existing? |
|---|---|---|
| Hotbar (9 slots, 364x44) | x [W/2-182, W/2+182], y [H-50, H-6] i.e. `bottom:6px` | `#possess-hint` (y [H-135,H-105] at 720 = bottom 18..48 centred 507 wide) -> hide hotbar while possessing (class `body.possessing`) so no move needed; `#chat-wrap` ends at x=314, hotbar starts at W/2-182 -> clear for W>=1000 (for W<1000 shrink chat to 240px or scale GUI to 1x); `#player-hp-wrap` x [W-378,W-160] clear for W>=1010 (hide it anyway) |
| XP bar (364x10) | y [H-66, H-56], same x as hotbar | none |
| Hearts row (10 hearts x 18 px = 180 px, 9 px apart if overlapped like MC) | left edge x = W/2-182, y [H-88, H-70] (`bottom:70px`) | none (hide `#player-hp-wrap`) |
| Hunger row (10 drumsticks) | right edge x = W/2+182, same y band | none |
| Air bubbles (shown underwater) | right-aligned, y [H-108, H-90] | none |
| Armor row (optional) | left-aligned above hearts, y [H-108, H-90] | none |
| Held-item name tooltip (fades after 2 s) | centred, y [H-122, H-100] | `#cmd-menu` only at x<=196 -> clear |
| Crosshair | keep `#crosshair` at centre; change to MC style 16 px "+" 2 px thick with `mix-blend-mode:difference` | n/a |
| Inventory screen | 352x332 centred panel (`left:calc(50% - 176px); top:calc(50% - 166px)`, 2x of MC's 176x166) with dim backdrop; z-index **150** (below `#game-over` 200, below title 500, above HUD 10-20, above mobile look 100); needs `cursor:default` and `pointer-events:auto`; `contextmenu` preventDefault | covers HUD; if H<360 scale to 1x |
| F3 debug panel | top-left `left:8px; top:8px` (2 columns; right column `right:150px` to avoid the minimap column x [W-134,W-14]) z 12 | none (chat is bottom-left) |
| Action/overlay messages | keep `#hud` top centre (y 14..43) but restyle; ~29 setHUD strings mention E/F/Space/click and need rewording (list in 2.2) | build-status at y 48..71 is just below, fine |
| Mana bar (`#ammo-wrap`) | keep bottom-right (x [W-221, W-18]); show only while the wand item is selected | clear of hotbar for W>=800 |
| Gold (`#gold-wrap`) | relocate to `top:152px; right:14px` (below minimap bottom y=147) - fixes the existing overlap | fullscreen btn (z600) overlap with minimap: shift minimap to `top:48px` or move fullscreen button to `left:10px` |
| Command menu | unchanged position (bottom:124, left:14) | clear of hearts since x<=196 and hotbar x>=W/2-182 for W>=760 |

### 2.5 Existing elements to restyle / hide for the Minecraft look
- **Hide**: `#player-hp-wrap` (replaced by hearts; keep updating `#php-*` or stop calling), `#vignette` and `#grain-overlay` (both purely cinematic; grain also burns CPU: 256x256 ImageData every 5th frame at 5249-5253; remove the `_updateGrain()` call at 5490 or no-op it), `#hud` long instruction pill (keep as small action-bar text).
- **Restyle to flat MC GUI** (no radius/glow, bevelled grey 2 px borders, shadowed text): `#hud`, `#chat-*` (MC: translucent black bg, white text with 1-px shadow, no border), `#ammo-wrap`, `#gold-wrap`, `#minimap` frame, `#build-status`, `#cmd-menu`, `#game-over`/`#victory` (death screen = red tint `rgba(80,0,0,.6)` + white "You died!" + two buttons), all `.ts-*` title controls, `#fullscreen-btn`.
- **Keep as-is functionally**: minimap (it is the strategy intel layer; add `image-rendering:pixelated` to `#minimap`), medic supply bar, radio banner (after fixing trap 3).

---------------------------------------------------------------------
## 3. TITLE SCREEN STATE MACHINE

- `gameState` 5259: `'TITLE'|'PLAYING'` (only two states; comment at 452 mentions WORLD_SELECT but not implemented). Sub-screens are CSS-only: `.ts-section` (354) `display:none`, `.ts-active` (355) `display:flex`; `tsNav(id)` 5286-5289 removes `ts-active` from all `.ts-section` and adds it to `#id`.
- Sections (HTML 454-546): `ts-main` 457-467 (title "GAME OF WAR" `.ts-title` 74 px Palatino gold glow; subtitle "CONQUER . COMMAND . CONTROL"; buttons Singleplayer -> `ts-world`, Multiplayer -> `ts-multi`, Settings -> `ts-settings`), `ts-world` 470-477 ("Create New World" -> `ts-ctrl-pick`; "Load Past World" `#ts-load-btn` (474; class `ts-disabled` until saves exist) -> `tsLoadWorld()`), `ts-ctrl-pick` 480-495 (two `.ts-ctrl-card`s: Keyboard / Touch Screen -> `tsPickControl('keyboard'|'touch')`), `ts-load-list` 498-504 (`#ts-save-list` filled by `tsLoadWorld`), `ts-multi` 507-524 (fake server list + disabled Connect, "UNDER CONSTRUCTION" badges), `ts-settings` 527-544.
- Flow: Singleplayer -> World -> Create New World -> Controls card -> `tsPickControl(mode)` 5292-5295 (`controlMode=mode; _doStartPlaying()`). Load path: `tsLoadWorld()` 5298-5321 builds the list from `gow_saves` plus a synthetic "Legacy Save" row whenever `gow_save` exists (always true after any save because `saveWorld` mirrors the newest slot into `gow_save` -> **duplicate newest entry**), `tsLoadSlot(slot)` 5323-5362 applies the save then `_doStartPlaying()`.
- `_doStartPlaying` 5364-5384: `gameState='PLAYING'`, fade title (class + `display:none` after 700 ms), remove `menu-blur`, `_setHUDVisible(true)`, resume audio, touch -> `_initMobileControls()` else crosshair on, `_noLock=true; ghostLocked=true; _requestLock();` and HUD text 5382. **There is no way back to the title** (no "Save and Quit"); `animate` has the menu branch 5421-5426 only for the initial state.
- Title CSS 291-409: `#title-screen` (297-302) `background: rgba(4,7,16,0.78)` over the blurred (8 px, `#game-canvas.menu-blur` 295) live WebGL canvas, z 500; `.ts-panel` (329) min-width 300, `.ts-btn` (333-347) 13 px Courier letter-spaced uppercase gold on translucent gold; `.ts-back` (348), `.ts-divider` (356), `.ts-badge` (357), `.ts-server-item` (363), `.ts-ctrl-row` (370), cards (378-397), save rows (400-409).
- Settings section content (527-544): static text only - header "CONTROLS" + 8 `.ts-ctrl-row` rows (WASD move, Mouse look, F lock/unlock, E possess/use ability, Space(hold) voice radio, Click unit select/possess, `/` command menu, Ctrl+S save), divider, header "AUDIO" with one line "Procedural Web Audio API - no external files required." **No interactive setting exists; nothing persisted** (no `gow_settings`).

### Where to add things
1. **Game Mode toggle / seed / render distance**: insert a new `<div class="ts-section" id="ts-newworld">` between `ts-world` and `ts-ctrl-pick`, and change `ts-world`'s Create button (473) to `tsNav('ts-newworld')`. Contents: cycling button "Game Mode: Survival/Creative" (`onclick` toggles `MC.cfg.mode`), `<input id="ts-seed">` (blank = random), slider/cycler "Render Distance: 4..12 chunks", then "Create New World" -> `tsNav('ts-ctrl-pick')` (controls card then starts). Alternative with fewer clicks: put the cards' choice in the same screen and call `tsPickControl` from the Create button. Globals referenced by `onclick` must be `function` declarations or exported next to 5498-5500.
2. **Settings screen**: replace/extend 529-541 with real controls: render distance, FOV (camera is `PerspectiveCamera(70)` 736; changing needs `camera.fov=..; updateProjectionMatrix()`), mouse sensitivity (see trap 12), GUI scale, show clouds, music/sfx volume (`playUI` gain 0.9 at 896; positional via `audioListener`). Persist as `localStorage['gow_settings']` (try/catch). Update the CONTROLS rows to the new bindings (hotbar 1-9, wheel, LMB/RMB, Space jump, Shift sneak, Ctrl sprint, E inventory, Q drop, F3, F5, V radio, G possess, F lock, `/` command menu, F6/Ctrl+Shift+S save).
3. **Dirt-texture background + MC button styling**: `#title-screen` background (299) -> `background-image: url(<data URI or JS-generated canvas.toDataURL of a 16x16 dirt tile>); background-size: 64px 64px; image-rendering: pixelated;` darkened with `background-blend-mode:multiply` or a `::before` overlay `rgba(0,0,0,.45)`; this also lets you STOP rendering the 3D scene in menu state (5421-5426 -> `return` before `renderer.render`) and drop `menu-blur` (the 8 px CSS blur of a full-screen WebGL canvas every frame is expensive). Buttons: `.ts-btn` (333) -> 300x40 (or `min-width:300px`), `background:#8b8b8b; border:2px solid; border-color:#fff #373737 #373737 #fff; color:#e0e0e0; text-shadow:2px 2px #3f3f3f; text-transform:none; letter-spacing:0; border-radius:0`; `:hover` -> `background:#6f6f8f; color:#ffffa0`; `.ts-disabled` -> `color:#a0a0a0; background:#707070`. Logo `.ts-title` (306-315): replace Palatino glow with blocky pixel font + 4-px offset shadow (and optional yellow rotating splash text). Title `.ts-title-sm` (324) similarly. `.ts-back` -> a normal MC "Done" button.
4. `_initMenuState` (5262) is the single place to initialise defaults; load saved settings there.

---------------------------------------------------------------------
## 4. SAVE / LOAD

### 4.1 Storage keys
Only two localStorage keys exist (grep `localStorage`, lines 5271, 5304, 5306, 5326, 5328, 5405-5408):
- `gow_saves`: JSON array of up to 5 `saveData` objects, newest first (`unshift` + `slice(0,5)`, 5405-5407).
- `gow_save`: the newest `saveData` again ("legacy compat", 5408). Both are written non-atomically and without try/catch.
No `gow_settings`, no autosave key, no per-slot keys.

### 4.2 Exact JSON written by `saveWorld()` 5387-5410
```
{ slot:'slot_'+Date.now(), name:'World', date: toLocaleDateString()+' '+toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}),
  controlMode,                       // 'keyboard'|'touch'
  gold: playerGold, playerHP,
  units: units.map(u=>({player:u.player, x:u.mesh.position.x, z:u.mesh.position.z, hp:u.hp, maxHp:u.maxHp,
         type: 'normal'|'tnt'|'wizard'|'cook'|'spy'|'ranger'|'assassin'|'funnyMan'|'builder'|'shieldMan'|'medic'})),
  revealed:[ ..._revealedCells ] }   // strings "cx,cz", REVEAL_CELL=10 world units per cell (4718-4727), ~29 cells added per unit per tick -> can reach tens of thousands of entries on big maps
```
Guard: `gameState!=='PLAYING'` returns silently (5388). Callers: only Ctrl+S (3580). **There is NO autosave anywhere** (grep for setInterval finds only the radio bars at 4939; no beforeunload/visibilitychange).

### 4.3 What `tsLoadSlot(slot)` restores (5323-5362)
`gold` -> `playerGold` + `updateGoldHUD()`; `playerHP` -> `playerHP` + `updatePlayerHPBar()`; units matched BY ORDER within `"player:type"` pools (5337-5355; position `set(s.x, 0.4, s.z)` - **hard-coded y=0.4**; `hp = clamp(s.hp, 1, u.maxHp)`); `revealed` -> `_revealedCells`; `controlMode = save.controlMode||'keyboard'` (note: set AFTER everything but BEFORE `_doStartPlaying()`, correct). Not saved/restored: camera position/rotation, `_dayT`, wave state (`_waveTimer/_waveNumber`), castles/towers HP and ruin state, tents/houses/buildings/ghosts/catapults, villager positions, mana, trained/dead units (the world is rebuilt from scratch on page load, so dead units respawn, trained units vanish), possession state. Everything runs in a try/catch that only logs.

Load only works from the title screen (no in-game load).

### 4.4 Backwards-compatible extension plan
Add a version field and a nested `mc` object; every old save simply lacks both, so the loader does `const mc = save.mc || null` and falls back to defaults (home-area is flat 0.4, so old unit coordinates remain valid).
```
saveData.ver = 2;
saveData.mc = {
  seed,                         // number/string; REQUIRED before world generation
  mode: 'survival'|'creative',
  pos:[x,y,z], yaw:_camYaw, pitch:_camPitch, onGround, flying,
  hp: playerHP (keep top-level playerHP too), hunger, saturation, xp:{lvl,pts},
  inv: { sel:0, slots:[{id,n,dmg?}|null x 36] },          // 0-8 hotbar, 9-35 main
  dayT: _dayT,                  // 0..120 (DAY_LENGTH 2271-2272)
  mcTime / weather if added,
  edits: <see below>
};
```
- **Voxel edits**: store only differences from the deterministic generator, as per-chunk sparse lists `{ "cx,cz": [[localIndex, blockId], ...] }` flattened to a base64 Uint16/Int32 blob or run-length encoded; keep per-chunk delta logs (cap, compact on save). Because the generator output is a pure function of `(seed, x, z)`, no un-edited data is saved.
- **Quota**: do NOT put big `edits` inside `gow_saves` (each setItem rewrites all 5 slots AND `gow_save` doubles it). Recommended: keep `gow_saves` as slim metadata + small state, store the edits blob under `gow_vox_<slot>` (and a separate `gow_autosave` metadata+blob), delete `gow_vox_*` of slots evicted by `slice(0,5)` (5406), wrap all setItem in try/catch with a chat warning on `QuotaExceededError`; optionally move edits to IndexedDB. Stop writing the duplicated `gow_save` copy (keep READING it as the legacy fallback in 5306/5326; this also removes the duplicate "Legacy Save" row).
- **Load order**: read `save.mc.seed/mode` FIRST, run world generation with that seed (this implies generation must be deferred until after the title choice - today the terrain is built at script load), apply `edits`, then position the camera and inventory, then `_doStartPlaying()`. Unit positions: replace the literal `0.4` at 5354 with a ground-height lookup (units are loaded before chunks around them may exist).
- **Autosave**: add `autoSave()` using a dedicated slot id (`'autosave'`, replace in place, never `unshift`) so it cannot evict manual saves; triggers: interval 60 s, `visibilitychange` -> hidden, `pointerlockchange` when unlocked, on entering inventory is NOT needed; guard `gameState==='PLAYING' && !_gameOver && !dead`. List it first in `tsLoadWorld` with a distinct label (`name`).
- Slot names are always 'World'; `item.innerHTML` (5315) interpolates `save.name` unescaped (fine today; if names become user text use `textContent`). Show mode/seed/date in the load list (5315).
- Ctrl+S: see conflict table (save key change).

---------------------------------------------------------------------
## 5. GAME OVER / RESPAWN / PLAYER HP

- State: `playerHP=100` (683), `PLAYER_MAX_HP=100` (684), `_gameOver` (685). `updatePlayerHPBar` 686. `damagePlayer(amt)` 691-696: returns if `_gameOver`, clamps at 0, calls `triggerGameOver()` at <=0. `triggerGameOver` 697-700: `_gameOver=true; #game-over.classList.add('go-active')`.
- **Only ONE `damagePlayer` caller** (line 4417, inside the unit-shot tick): when a P2 projectile hits a P1 unit that is within 2 units of the camera and there is no friendly Shield Man within 2*CS of the camera, the commander takes the shot's `dmg` (UNIT_ATTACK_DMG=8, x1.75 for cavalry; halved by a nearby shield man's front). TNT blasts, fireballs, catapults, falls do NOT damage the commander today.
- Other `playerHP` writers: slope drain 3430 (floor 1, must go), medic aura heal 1682-1683 (`MEDIC_HEAL_RATE*0.5` per tick, HP/s = 10), load 5336, regen 5444: `playerHP += 1*dt` unconditionally every frame while `playerHP<100` (so 100 s to full; vanilla natural regen with full hunger is ~0.5 half-heart/s = 1.25 HP/s in the mapping below, very close).
- **Second game-over path**: all P1 castles ruined -> `triggerGameOver()` (1422; "THE WAR IS LOST" scenario). Victory path: all P2 castles ruined -> `triggerVictory` 1424 (sets `_gameOver` too). Both are strategy end states and should remain `_gameOver` (frozen) screens.
- `#game-over` HTML 592-598 text "THE COMMANDER HAS FALLEN / THE WAR IS LOST." with `RESTART` = `location.reload()`. Pointer lock is not released, `animate` freezes (5428) and key handlers still run (Space radio, F etc. still active under the overlay).

### Hearts mapping
10 hearts = 100 HP, so 1 heart = 10 HP, 1 half-heart = 5 HP; draw `Math.ceil(playerHP/5)` half-heart units (0..20). Vanilla damage (in half-hearts) x5 = HP: zombie 3 -> 15, skeleton arrow ~3-5 -> 15-25, creeper (normal) up to 22 -> 110 (kill at close range), fall 1/block over 3 -> 5 HP per extra block, drowning 2 -> 10, lava, cactus 1 -> 5, void 4 -> 20. Existing enemy unit shot = 8 HP (1.6 hearts). Cache the last half-heart count; only touch the DOM when it changes (updatePlayerHPBar is called every frame at 5445). Flash hearts white/shake when `playerHP<=20`, blink on damage (vanilla invulnerability frames 0.5 s). Hunger: 20 half-drumsticks, drains with sprint/jump/mining/regen; natural regen only at hunger >= 18 (replace 5444), starvation damage 1 half-heart (5 HP) per 4 s at 0. Creative mode: `damagePlayer` returns early; hearts/hunger hidden.

### Respawn flow (proposal)
- Add `playerDead` flag separate from `_gameOver`. `damagePlayer` -> at <=0 in survival call `triggerDeath()`: `playerDead=true`, drop/scatter inventory (or keep with a setting), `document.exitPointerLock()` (set `_uiOpen` first so trap 6 doesn't re-enter), show restyled `#game-over` with "You died!" + "Respawn" (hp=100, hunger=20, teleport to bed/world spawn at home area y above ground, clear `playerDead`, re-lock) and "Title Screen" (save + reload or return to title). Simulation keeps running (do not use `_gameOver`).
- Keep `triggerGameOver()` (1422) for "all castles lost"; its RESTART may stay `location.reload()` (or reuse respawn).
- Inputs while dead must be ignored (add `if(playerDead) return;` to the new key/mouse paths).

---------------------------------------------------------------------
## 6. PIXEL-ART STYLING FACTS (DOM/CSS)

- Canvas filter: `#game-canvas { filter: saturate(0.72) contrast(1.07) hue-rotate(-8deg); display:block; cursor:none; }` (109) and `#game-canvas { transition: filter .5s }` (294) and `#game-canvas.menu-blur { filter: blur(8px) }` (295; wins on specificity while the class is present). The grade desaturates and hue-shifts blocks (grass goes bluish) and costs a full-screen compositing pass; replace with `filter:none` (keep only the transition for menu fade or drop it). `cursor:none` should stay while pointer-locked but see trap 8 for inventory.
- The WebGL canvas gets `renderer.setPixelRatio(devicePixelRatio)` (920) -> on retina the pixel-art texels are sub-pixel; consider capping or using CSS `image-rendering: pixelated` only matters for canvas upscale (not applicable to WebGL at native res).
- `image-rendering:pixelated` currently only on `#grain-overlay` (147). Add it to `#minimap`, any hotbar/heart icon canvases or background-image PNG data URIs, and set `-webkit-font-smoothing:none; font-smooth:never` on the HUD for crisp text.
- Fonts: no pixel font. A single-file page can embed one as a base64 `@font-face` (a subset of "Press Start 2P"/"VT323"/Silkscreen-style, ~10-25 KB woff2) or fall back to `font-family:'Courier New',monospace; text-shadow:2px 2px #3f3f3f` (what MC uses for shadow). External Google Fonts would break "standalone" - avoid. Replace font-family at the 30 places listed in 2.2 via a CSS variable `--mc-font` on `:root`.
- Inline styles that also set fonts/colours: `ts-multi` input 512-514; `tsLoadWorld` empty-state div 5310; `ts-settings` headers 530, 540-541, panel 529; `ts-save-list` 500.
- Missing `<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">` (head 3-5).
- Overlays that fight pixel art: `#vignette` 135-142, `#grain-overlay` 143-148 (mix-blend overlay noise), `backdrop-filter: blur(8px)` on `#game-over` (223) and `#victory` (253).
- Tab icon / title: `<title>Game of War</title>` (5); no favicon.

---------------------------------------------------------------------
## 7. INTEGRATION CHECKLIST (concrete additions that touch the input/UI layer)

1. New input module `MC.input` with state `{keys, mouseL, mouseR, hotbarSel, uiOpen, chatOpen, dead}`; reuse `ghostKeys` (the strategy code reads it: 1656, 3416-3421, 3474-3497) so that WASD semantics stay shared; add `ControlLeft/ShiftLeft/Space/KeyQ/KeyE` reads in the physics step instead of keydown side effects.
2. Replace the keydown prologue to add, in this order: `gameState` guard; chat-focus guard; cmd-menu intercept (unchanged); UI-open intercept (Escape/E close inventory; swallow others); dead guard; then MC keys (digits, Q, F3, F5, F6, E inventory, V radio, G possess, T chat, sprint double-tap bookkeeping); then the legacy branches (Space talk removed, E branches restricted to `isPossessing`).
3. Replace mousedown/up/click with the unified action dispatcher described in 1.7 (keep the `_dragMoved` logic only for fallback look).
4. Add `blur` / `visibilitychange` handlers clearing `ghostKeys`, `mouse` states and stopping `_voiceStop()`.
5. Add the MC HUD container, move `#gold-wrap`, hide `#player-hp-wrap`, apply `body.possessing` class in `possessUnit` (3440), `exitPossession` (3455), `possessFort` (3943), `exitFortPossession` (3952).
6. Add hidden 'ts-newworld' section and real settings; persist `gow_settings`.
7. Extend save format (section 4.4) and add autosave + safe `setItem`.
8. Respawn flow (section 5).
9. Fix trap 3 (cmd-menu/radio-hud invisible) while editing `_setHUDVisible`.

---------------------------------------------------------------------
## 8. DISTINCT PATCH SITES (44)
1. 4: add viewport meta.
2. 109 (+294-295): `#game-canvas` filter/cursor/menu-blur.
3. 135-148: vignette/grain CSS + 549-550 HTML + 5243-5254 `_updateGrain` + 5490 call.
4. 150-152: shared z-index rule (add new HUD ids / wrapper).
5. 10-15 / 552: `#hud` pill restyle.
6. 17-23 / 553 / 3532-3547: fullscreen button position (overlaps minimap).
7. 25-33 / 554: crosshair restyle; show in touch mode (5372-5375).
8. 35-41 / 560: possess-hint (+ `body.possessing`).
9. 43-59 / 562-565: chat restyle + cap/fade.
10. 61-75 / 567-571 / 4148-4152: mana bar restyle / conditional show.
11. 77-85 / 573-576: minimap frame; `image-rendering`.
12. 87-96 / 578-581 / 680: gold relocate.
13. 98-106 / 582 / 4462: build-status.
14. 201-216 / 585-589 / 686-696: hearts replace HP bar; `damagePlayer` creative/death.
15. 218-246 / 592-598 / 697-700: game-over -> death/respawn screen.
16. 248-277 / 601-608 / 1424-1435: victory restyle.
17. 279-289 / 611-615 / 1724-1731: medic supply (position vs hearts).
18. 154-199 / 618-625 / 5167-5240: command menu restyle; trap 3 display fix.
19. 111-132 / 555-559 / 4930-4998: radio HUD, PTT key change (Space -> V), 4987 text.
20. 291-409 / 454-546: title CSS/HTML restyle (dirt background, MC buttons, logo).
21. 473 + new `ts-newworld` section: game mode / seed / render distance.
22. 526-544: settings section content.
23. 411-446 / 5504-5512 / 3696-3809: mobile UI (hotbar/jump/place/break buttons, crosshair).
24. 3264-3274: chat handlers (blur on Enter/Escape, T focus, clear keys).
25. 3378: contextmenu (keep; add inventory overlay copy).
26. 3381-3435: `tickGhost` (replace by voxel physics; remove slope drain 3426-3434).
27. 3440-3469: possessUnit / exitPossession (`body.possessing`, ground y).
28. 3471-3519: `tickPossess` (y forced 0.4 at 3492).
29. 3524-3530: `_requestLock`.
30. 3552-3566: `pointerlockchange` (UI-open flag, unlock side effects).
31. 3569-3573: `pointerlockerror` fallback text/behaviour.
32. 3576-3690: keydown (largest site; sub-sites 3580, 3583-3596, 3599, 3604, 3606-3618, 3620-3626, 3628-3636, 3653-3663, 3665).
33. 3691-3694: keyup (Space -> V, clear on blur).
34. 3815-3821: mousedown/mouseup.
35. 3823-3852: mousemove (sensitivity setting, pitch limits).
36. 3858-3888: click (possess/shot -> dispatcher).
37. new `wheel` listener (hotbar scroll).
38. 3943-3961: possessFort/exit (hint, class).
39. 4154-4162: `spawnPlayerShot` (wand item gating).
40. 4924: `setHUD` + the ~29 call-site strings rewording (list in 2.1).
41. 5259-5284: `gameState`, `_initMenuState` list 5264-5266, `_setHUDVisible` list 5279.
42. 5286-5384: `tsNav`/`tsPickControl`/`tsLoadWorld`/`tsLoadSlot`/`_doStartPlaying` (new-world config, seed-before-generation, ground y at 5354, return-to-title).
43. 5387-5410: `saveWorld` (+ autosave, quota, ver/mc).
44. 5415-5445 + 5498-5500: `animate` (menu branch 5421, gameOver branch 5428, regen 5444, grain call 5490, remove `_gameOver` coupling) and window exports.
