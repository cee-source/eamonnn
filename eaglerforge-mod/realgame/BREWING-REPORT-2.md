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
