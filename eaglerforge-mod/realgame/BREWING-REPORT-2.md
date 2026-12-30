# Brewing+ v9 in the real game (report 2, work in progress)

Setup: EaglercraftX 1.8.8 u53 (sha256 37b7a696...a41dcb) patched with EaglerForgeInjector, headless Chromium, creative world with cheats, the three mods loaded (redsteel v20, realm v12, brewing v9). Same harness as REPORT.md / BREWING-REPORT.md (bootb.sh, bw.js). Mods in the repo were NOT edited.

## Priority 1: Fermented Glowstone "does nothing" -- NOT reproduced

Leaping I (`/give @p potion 1 8203`, `/replaceitem block ~2 ~ ~ slot.container.0 potion 1 8203`) + 3 Fermented Glowstone, one round (20 s):
`{id:item.potion, dmg 8235, tag:{display:{Lore:["Level 49"]},CustomPotionEffects:[{Amplifier:48b,Duration:3600,Ambient:0b,Id:8b}]}}`, ingredient slot empty (3 used). Brewing arrow (getField(0)) counted 381 -> 0 over 20 s.
Works the same: ingredient put in with real mouse clicks in the real brewing-stand GUI; put in with a worker call; sugar first then potion; potion first then sugar.
`/brewcheck` after: 
1. `Brewing+ server check: hooked nmt_TileEntityBrewingStand_update`
2. `update calls 5272 (stands seen 1), rounds 2 (2 fermented), potions raised 2, potions at the top in the last scan 0; enchanting table: hooked (0 enchantings seen, 0 enchantments raised); big levels: hooked (0 attacks seen, 0 with a big bonus); Fermented Glowstone +16 each (6 used); limits ON; stacking ON: hooked (0 enchanted items offered, 0 merges)`
3. `effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names`
4. `last scan: bottles 8203:8/0 | empty | empty; last round: slot 0 now level 49 (fermented glowstone: 3 used, +48)`

NBT of the three ways (identical tag):
* crafted in a real crafting table (slimeball in one corner, dust in another): `item.sugar x1 dmg0 {display:{Name:"§eFermented Glowstone"},FermentedGlowstone:1b}`
* `/forge fermented` (chat: "Fermented Glowstone ready (A). creative-packet path ..."): same NBT.
* `/give @p sugar 3 0 {display:{Name:"Fermented Glowstone"},FermentedGlowstone:1b}`: same but no §e.
Crafted piece in a stand with Leaping I: Level 17 (Amplifier 16), 1 piece used (+16).

Found along the way (real, probably relevant):
* `/give @p 353 3 0 {...}` FAILS in the real game: `There is no such item with name minecraft:353`. Numeric item ids are not accepted; use `sugar`. (The brief's example command gives nothing.)
* Chat commands are cut at 100 chars: `/replaceitem block ~2 ~ ~ slot.container.3 sugar 3 0 {display:{Name:"Fermented Glowstone"},FermentedGlowstone:1b}` fails with "Data tag parsing failed: Unbalanced brackets".
* Mods load ALPHABETICALLY (loader: `getMods()` = `.toSorted()`), not in the order added; here brewing.js, realm.js, redsteel.js.
* A stand placed with the player's `rightClickMouse()` is hard to aim; the GUI was opened with `player.displayGUIChest(stand)` in the worker, slots clicked with Playwright mouse clicks (`windowClick` is not exposed on playerController).
* Worker-side: `window` is undefined (use `globalThis`); `ModAPI.server.serverConfigManager.playerEntityList.get(0)` returns an already wrapped player.

Conclusion so far: with a fresh Leaping I and fermented glowstone v9 works in this setup. What could still differ for the user: not tested yet (see unknowns).

## Controls (same stand, step 16 unless said)

| case | result after the wait (stand dump) |
|---|---|
| Leaping I + 3 plain glowstone dust, 22 s | game's own level II first: dmg 8235, no tag, dust 3 -> 2; then the mod's 400-tick arrow runs (bt 368). `/brewcheck` line 4: `bottles 8235:8/1`. Works as designed |
| Leaping I + 3 Fermented Redstone (`/give @p sugar 3 0 {FermentedRedstone:1b}`), 22 s | `{display:{Lore:["Level 1"]},CustomPotionEffects:[{Amplifier:0b,Duration:2147483647,Id:8b}]}`, dmg 8235, **1 piece used (3 -> 2)**. `last round: slot 0 now level 1 (fermented redstone: longest duration)` |
| `/brewstep max` + Leaping I + 3 Fermented Glowstone | chat: "Each Fermented Glowstone adds 127 levels to a potion (a potion's level stops at 128)..."; after 22 s: Amplifier 127b, lore "Level 128", 1 piece used (2 left). `last round: ... level 128 (fermented glowstone: 1 used, +127)` |
| Leaping potion already at Amplifier 127 (`/give @p potion 1 8235 {CustomPotionEffects:[{Id:8,Amplifier:127,Duration:1800}]}`) + 3 Fermented Glowstone, 25 s | NOTHING: potion unchanged, 3 pieces stay, `/brewcheck`: `potions at the top in the last scan 1`, `bottles 8235:8/127`. By design |
| step 16, Leaping I + 9 pieces, 68 s | ONE round used 8 pieces (ceil(127/16)) -> Amplifier 127, Level 128, 1 piece left: with a whole stack the potion reaches the top in one round, so "3 rounds" only happen with fewer pieces (first run: 3 pieces -> round 1: Level 49 and ingredient slot empty) |

## Item names in /give (priority d)
* `/give @p 267 1 0 {...}`, `/give @p minecraft:267 1`, `/give @p 351 1 4`: all fail: `There is no such item with name minecraft:267` / `minecraft:351`. **Numeric ids never work in /give in this build.** redsteel.js "fallback path B" (giveCommand, line ~207: `"/give @p " + id + " " + count ...` with ITEM_IDS numbers) therefore cannot work; realm.js line 281 `/give @p quartz` is a name and is fine.
* Names work: `/give @p iron_sword 1 0 {display:{Name:"x"}}`, `/give @p dye 1 4 {display:{Name:"Fermented Lapis"},FermentedLapis:1b}` -> "Given [Fermented Lapis] * 1", inventory: `item.dyePowder.blue x1 dmg4 {display:{Name:"Fermented Lapis"},FermentedLapis:1b}`, `sugar` with tag works.

## Priority 2: stacking in the enchanting table (v8) -- WORKS

Hook table keys (worker AND page: the two lists are identical, 43 keys each match; full list): `nmi_ItemStack_getTooltipImpl`, `nmi_ItemStack_isItemEnchantable`, `nme_EnchantmentHelper_{getEnchantmentLevel,getEnchantments,setEnchantments,getMaxEnchantmentLevel,applyEnchantmentModifier,applyEnchantmentModifierArray,func_152377_a,applyThornEnchantments,applyArthropodEnchantments,getKnockbackModifier,getFireAspectModifier,getRespiration,getDepthStriderModifier,getSilkTouchModifier,getFortuneModifier,getLureModifier,addRandomEnchantment,buildEnchantmentList}`, `nme_EnchantmentHelper$ModifierDamage_calculateModifier`, `$ModifierLiving_`, `$HurtIterator_`, `$DamageIterator_`, `nmcg_GuiEnchantment_{drawGuiContainerForegroundLayer,updateScreen,mouseClicked,drawGuiContainerBackgroundLayer,drawScreen}`, `nmi_ContainerEnchantment_{onCraftGuiOpened,detectAndSendChanges,updateProgressBar,onCraftMatrixChanged,enchantItem,func_178148_a,getLapisAmount,onContainerClosed,canInteractWith,transferStackInSlot}`, `nmi_ContainerEnchantment$1_{getInventoryStackLimit,markDirty}`, `$2_{isItemValid,getSlotStackLimit}`, `$3_isItemValid`.
`ItemStack_isItemEnchantable` exists as a key (the mod does not use it; it hooks `onCraftMatrixChanged`). `ItemStack_getTooltipImpl` exists on the page (and in the worker).

Test (creative, real enchanting table GUI, mouse clicks): `/give @p iron_sword 1 0 {display:{Name:"Keep"},ench:[{id:16,lvl:2}]}` + 64 lapis (`/give @p dye 64 4`) into the table:
* the table screen shows 3 enchant offers for the already enchanted sword (screenshots/brew2_enchant_offers.png; vanilla shows none). Tooltip: "Keep / Sharpness II".
* item NBT read in the server container while it is in the table slot, after the offers were worked out: `{display:{Name:"Keep"},ench:[0:{lvl:2,id:16}]}` = unchanged (even the int type of lvl/id kept).
* click offer 1: `ench:[{lvl:3s,id:16s},{lvl:1s,id:34s}]` (Sharpness 2 -> 3, new Unbreaking I), name kept.
* click offer 1 again: `ench:[{lvl:3s,id:16s},{lvl:1s,id:34s},{lvl:1s,id:18s}]` (Bane of Arthropods I added), name kept.
* `/brewcheck` line 2 afterwards: `enchanting table: hooked (2 enchantings seen, 0 enchantments raised); ... stacking ON: hooked (10 enchanted items offered, 1 merges)` (note: 2 enchantings produced changes but only 1 merge is counted).
* `/brewing`: `Stacking in the enchanting table screen: hooked nmi_ContainerEnchantment_onCraftMatrixChanged (used 16x).`
* Could not read `container.enchantLevels` from JS (`Cannot convert a Symbol value to a string` on Array.from / empty by index) so the offers' numbers were not read; the screenshot shows 3 buttons with costs. Closing the table with the 'e' key DROPS the items on the floor (vanilla), my inventory read was empty: so "NBT intact after only open/close" was verified only while in the table slot, not after pickup.

## Priority 3: big Sharpness (v7) -- WORKS (hook, damage, tooltip)
* Hook key in the worker: `nme_EnchantmentHelper_func_152377_a` (no key ends in `_getModifierForCreature`). It is called by the game on real attacks (`big levels: hooked (7 attacks seen, 2 with a big bonus)` after 7 hits).
* `ModAPI.reflect.getClassById("net.minecraft.enchantment.Enchantment")`: `staticMethods.getEnchantmentById` exists. `calcDamageByCreature` is NOT listed in `instanceMethods` but is callable on the wrapped enchantment object (the mod's bonus is computed, so it works).
* Hook called directly (`H.nme_EnchantmentHelper_func_152377_a(stack, EnumCreatureAttribute.UNDEFINED)`), `{ench:[{id:16s,...}]}` iron sword: Sharpness 5 -> 6.25; lvl 32767s -> 40958.75; lvl 32767s + `LvlBig:2147483647` -> **2684354558.75**; Smite (id 17) with LvlBig on UNDEFINED -> 0 (correct, only undead).
* Real attack (left click on a zombie), damage seen at `EntityLivingBase.attackEntityFrom` / `damageEntity`: **2684354565.75** with the big sword.
* Client tooltip (inventory, hover): `Iron Sword / Sharpness 2147483647 / +40964.75 Attack Damage` (screenshots/brew2_bigsharp_tooltip.png): the big number is shown; the attack-damage line does NOT include the big bonus (cosmetic).

## UNKNOWNS
* Why the user sees nothing: not reproduced. Not tested: the mods loaded by URL (`web@https://...?v=9`) instead of from IndexedDB; the user's real browser; a world that was saved with older Brewing+ versions; their exact commands (the `/give ... 353` example fails here, so they must have typed something else or crafted it). If they still see nothing: ask for the four `/brewcheck` lines.
* enchantLevels numbers; NBT after pickup of the dropped item; multi-stand / hopper cases; drinking the Level 49 potion.

## World re-entry without a page reload (asked by the parent) -- works, but not through rearmServer()

Sequence: world 1 (Brewing+ round OK) -> Esc, "Save and Quit to Title" -> Singleplayer, Create New World (world 2) -> Esc, Save and Quit -> Singleplayer, select world 1, Play Selected. No page reload.
* **World 2:** `/brewcheck` answered (4 lines, no "Unknown command"): `update calls 10038 (stands seen 1) ...`; `/brewing`: `Server part: queued (42416 chars) for the server worker. Level numerals: hooked nmu_StatCollector_translateToLocal (used 128x).` (no "queued again"). A new stand with Leaping I + 3 Fermented Glowstone: 24 s later Level 49 (Amplifier 48b), `rounds 4 (4 fermented) ... stands seen 2`.
* **World 1 again:** `/brewcheck` answered (`stands seen 3`, counters continue), a round: Level 49 again.
* **Why it works:** the singleplayer WORKER IS NOT RESTARTED when you change worlds: a variable I set in the worker in world 1 (`globalThis.__cap`) was still there in world 2, and the mod's counters continued (10038 -> 10760 -> 11105 update calls). So the server code appended once stays in the worker for every world. Page side: `ModAPI.dedicatedServer._wasUsed` = true and `_data` = [] (the injector empties it at the launch) the whole time, and nothing is relaunched, so nothing needs re-queuing.
* **rearmServer() never runs, and is not needed:** on the title screen `ModAPI.player` and `ModAPI.world` stay TRUTHY (stale objects: `typeof ModAPI.player` = object, a plain value property, `mc.thePlayer` = null). So in brewing.js `inw = !!(ModAPI.player && ModAPI.world)` never becomes false, `!inw && wasIn` never fires, `info.rearm` stays 0. Side effect (cosmetic): `inw && !wasIn` never fires again either, so **the green/red "ready" line 5 s after joining appears only in the FIRST world** (in world 2 and in the re-entered world 1 the chat had only "[EaglercraftX] Use /eagskull ..." after 8 s). A better test of "in a world" would be `ModAPI.mc.thePlayer !== null` (or `ModAPI.mc.theWorld`), if the auto line should appear in every world.
* **Not tested:** a full page reload while the browser keeps the world; closing the tab; the user's mods loaded by URL. A world re-entry is therefore NOT the cause of the user's symptom in this build.
* Menu clicking note: the world list needs `mouse.move` + `down` + `up` (a plain `mouse.click` does not select an entry).

## A/B: the earlier v9 file (commit 045434f, has ONE dollar sign) vs the current file -- BOTH WORK

Both runs: fresh browser, page just loaded, FIRST world after the reload, three mods (alphabetical order), no hook of mine installed in run B. `realgame/brew-A-045434f.js` = `git show 045434f:eaglerforge-mod/brewing.js` (VERSION "v9"; the current file says "v9" too, not "v10"; the only diff is the `/brewstep` regex `/^[0-9]+$/` replaced by the loop `allDigits`).

**A (045434f, the user's file)**, Fermented Glowstone x3 CRAFTED in a real crafting table (shapeless: one slimeball + one glowstone dust, three crafts, shift-click on the result), `/give @p potion 1 8193` (Regeneration) in the left bottle slot:
* chat right after joining: `Redsteel: crafting recipes registered: no (client 54, server no answer)` / `Crafting may not work. /forge still builds everything with commands. /forge report shows why.` / `Redsteel server check: 54 recipes registered (ShapedRecipes + recipe list, list 373 -> 427, old recipes repaired 0, crash guard installed)` / `Brewing+ is ready: it watches every brewing stand.` (the green line, in the first world, came by itself).
* `/brewcheck` and `/brewing` before any stand: `Brewing+ server check: hooked nmt_TileEntityBrewingStand_update`; `update calls 0 (stands seen 0), rounds 0 ...`; `effects read via NOTHING YET; items recognised by nothing yet`; `no stand with glowstone in it seen yet`. `/brewing`: `Server part: queued (42065 chars) for the server worker. Level numerals: hooked nmu_StatCollector_translateToLocal.` (the current file: 42416 chars, same sentence).
* after 30 s: potion `{id:item.potion, dmg 8225, tag:{display:{Lore:["Level 49"]},CustomPotionEffects:[{Amplifier:48b,Duration:900,Ambient:0b,Id:10b}]}}`, ingredient slot empty (3 used). Stable for 40 more s. `/brewcheck`: `update calls 2317 (stands seen 1), rounds 1 (1 fermented), potions raised 1 ... Fermented Glowstone +16 each (3 used)`; `effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names`; `last scan: bottles 8193:10/0 | empty | empty; last round: slot 0 now level 49 (fermented glowstone: 3 used, +48)`.

**B (current file)**, same, crafted pieces, stand opened with the real mouse; no worker hook of mine:
* Regeneration 8193 + 3 crafted pieces, 70 s: tooltip in the stand GUI `Potion of Regeneration / Regeneration XLIX (0:45) / Level 49` (screenshots/brew2_regen_L49_tooltip.png). `/brewcheck`: `rounds 1 (1 fermented) ... (3 used)`, `bottles 8193:10/0 ... slot 0 now level 49 (fermented glowstone: 3 used, +48)`.
* Regeneration II (8225) + 3 pieces: `bottles 8225:10/1 ... slot 0 now level 50 (+48)` (1 + 48 = amplifier 49).
* Extended regeneration (8257) + 3 pieces: `bottles 8257:10/0 ... slot 0 now level 49`.
So the potion type does not matter (Leaping and the three regeneration variants all work).

**How the dollar sign could break the worker: it does not, in this build.** The injector builds the worker script by plain string concatenation: `bootstrap + ";" + globalThis.modapi_postinit + ";ModAPI.isServer=true;" + ModAPI.dedicatedServer._data.join(";")` (processed.html, both the "inline" and the "external integrated server" paths), no `String.replace`, so `$` / `$/` is not interpreted. And run A (with the `$`) works. Not ruled out: a replace-with-pattern somewhere else in a browser/loader path I did not run (for example the user's mods loaded by URL, or Safari/Firefox).

**Remaining differences between the user and my runs (all untested):** browser (mine is Chromium 159 headless: Safari/Firefox untested), mods loaded by URL (`web@...?v=9`, probably one request per mod) instead of from IndexedDB, real GPU, a user-made world instead of a fresh one, user mods loaded in another order than alphabetical (URL mods from the page's `?mod=` list come BEFORE the IndexedDB ones). First thing to ask the user: their four `/brewcheck` lines (is "hooked nmt_TileEntityBrewingStand_update" there, what do the counters say after the stand holds potion + pieces for 30 s?), plus the `/brewing` "Server part:" line and the browser name.
Odd but harmless: the first Redsteel line says `crafting recipes registered: no (client 54, server no answer)` and a moment later `54 recipes registered`; crafting works.
