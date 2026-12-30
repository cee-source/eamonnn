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
