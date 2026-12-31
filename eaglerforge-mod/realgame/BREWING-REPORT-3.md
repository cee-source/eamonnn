# Brewing+ v12 in the real game (report 3, work in progress)

Setup: EaglercraftX 1.8.8 u53 (sha256 37b7a696...a41dcb) patched with EaglerForgeInjector (fresh patch this session), headless Chromium 159, creative world with cheats, same harness as before (`startbrowser.sh`, `bw.js`, new: `bootu.js`/`bootu.sh` URL-mod boot, `h.js` helpers). mods NOT edited: brewing.js v12 (97434 bytes), realm.js v12, redsteel.js v21 (repo HEAD 90c658a).

## CHECK 1: mods loaded BY URL -- stand with crafted Fermented Glowstone WORKS (user's failure NOT reproduced)

How the Mod Manager stores a URL mod (read in the patched processed.html, `globalThis.addMod`): the string `"web@" + url` is pushed into `mods.txt` (IndexedDB `EF_MODS`, store `filesystem`), sorted. At start `modLoader()` does `fetch(url).text()` for a `web@` entry (`getMod(name)` for an uploaded one), then BOTH kinds are run the same way: `script.src = "data:text/javascript," + encodeURIComponent(text)` appended to the body (method A; method B = plain `script.src=url` only if the fetch throws). So **the code that reaches the page is the same for URL mods and uploaded mods** (only difference: my uploaded copies carried a `//# sourceURL` line). Entries are sorted with `modsArr.sort()`: `web@http://...brewing.js`, `...realm.js`, `...redsteel.js` = brewing, realm, redsteel.
Query strings (`?v=12`) are kept in the fetch only; nothing else uses them.

Run: `python3`-like static server (node CORS server, port 8001, serves `eaglerforge-mod/`, `Access-Control-Allow-Origin: *`, `Content-Type: text/plain; charset=utf-8` like raw.githubusercontent.com), three entries `web@http://127.0.0.1:8001/brewing.js?v=12`, `.../realm.js?v=12`, `.../redsteel.js?v=12` added with the page's own `addMod()`, fresh Chromium profile, reload, new creative world. (First attempt hung on "Downloading terrain": the known hang, second boot OK.) The server log showed one fetch of each file. I also checked `curl https://raw.githubusercontent.com/cee-source/eamonnn/claude/js-game-tutorial-CiqMU/eaglerforge-mod/brewing.js?v=12`: HTTP 200, 97434 bytes, byte-identical to the repo file.

Chat after joining (verbatim, newest first as the game lists them):
```
§aBrewing+ is ready: it watches every brewing stand.
Redsteel server check: 54 recipes registered (ShapedRecipes + recipe list, list 373 -> 427, old recipes repaired 0, crash guard installed)
§7Crafting may not work. /forge still builds everything with commands. /forge report shows why.
§cRedsteel: crafting recipes registered: no (client 54, server no answer)
[EaglercraftX] Use /eagskull to create custom skulls
```
Steps (all real GUI): `/give @p slime_ball 3`, `/give @p glowstone_dust 3`, crafting table placed at the player's feet+2 (`/setblock 9 71 -1 crafting_table`; tall grass in front had to be removed, grass takes the crosshair), real right-click on it -> "Crafting" GUI; slime stack into one grid cell, dust stack into another, shift-click on the result -> hotbar slot 9: `item.sugar x3 {display:{Name:"§eFermented Glowstone"},FermentedGlowstone:1b}` (the three crafted pieces). Then `/setblock 9 71 -1 brewing_stand` (replaces the table), `/give @p potion 1 8193` (Potion of Regeneration), real right-click -> Brewing Stand GUI, clicked the potion into the left bottle slot and the 3 pieces into the ingredient slot (tooltip "Fermented Glowstone" shown, screenshot /tmp/shots/s2b.png), Esc, waited 90 s.
After 90 s `/brewcheck` (the four lines, verbatim, in the order the game printed them, 4 -> 1):
```
Brewing+ server check: hooked nmt_TileEntityBrewingStand_update
update calls 2392 (stands seen 1), rounds 1 (1 fermented), potions raised 1, potions at the top in the last scan 0; enchanting table: hooked (0 enchantings seen, 0 enchantments raised); big levels: hooked (0 attacks seen, 0 with a big bonus); big potions: hooked (0 drunk, 0 raised); Fermented Glowstone +16 each (3 used); limits ON; stacking ON: hooked (0 enchanted items offered, 0 merges)
effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names
last scan: bottles 8193:10/0 | empty | empty; last round: slot 0 now level 49 (fermented glowstone: 3 used, +48); stand with our ingredient: a round is done: slot 0 now level 49 (fermented glowstone: 3 used, +48); other stand: the ingredient slot is empty
```
`/brewing` line: `Server part: queued (59791 chars) for the server worker. Level numerals: hooked nmu_StatCollector_translateToLocal.` Others: `Stacking in the enchanting table screen: hooked nmi_ContainerEnchantment_onCraftMatrixChanged.`, `Big enchantment numbers on the tooltip: hooked nmi_ItemStack_getTooltipImpl.`
Worker console: only the normal boot lines (`[ModAPI] Hooked into bootstrap...`, the server logs, two "Can't keep up" warnings at world start). No error, no Brewing+ line.
**Result: with URL mods the stand works exactly like with uploaded mods (3 pieces -> Level 49 after one round, ingredient slot empty, one round because 3 pieces give +48 in a single round: "3 rounds" only happen with fewer pieces per round).** I could NOT reproduce "the timer never starts". Nothing in the way URL mods are fetched/run differs from uploaded ones.
So what could still differ for the user (all untested): their browser (Chrome/Safari/Firefox on Mac, real GPU), a world that already existed (a stand block placed by an old version, a world saved with an older worker), the potion/pieces being put in by some other way than the GUI (hopper, /blockdata), the stand being in an unloaded/far chunk, mods loaded twice (the "loaded TWICE" banner), or their copy having an old brewing.js cached (the `?v=N` must change: raw.githubusercontent serves with `max-age=300`, a browser may reuse an older file for 5 minutes). Ask for their four /brewcheck lines AFTER 30 s with potion + pieces in the stand.

## CHECK 2: /brewlevel on swords -- WORKS (same world, URL mods)

Reaching the player: **`ev.sender.getHeldItem()` works in the worker** (the command found the held sword every time; the mod's `heldOf(ev.sender)`). To read the stack from outside I used `ModAPI.server.serverConfigManager.playerEntityList.get(0).inventory.getStackInSlot(i)` (a wrapped player; `.getTagCompound().toString()` then `ModAPI.util.unstr`).
* `/brewlevel` alone: usage text (yellow): `/brewlevel sets ANY level on what you hold: /brewlevel 1000 (a potion: every effect; an enchanted item: every enchantment), /brewlevel 1000 30 (a potion, lasting 30 minutes; max = as long as the game can count), /brewlevel sharpness 1000000000000 (one enchantment, added when it is not there). Enchantments: protection, fireprotection, featherfalling, blastprotection, projectileprotection, respiration, aquaaffinity, thorns, depthstrider, sharpness, smite, baneofarthropods, bane, knockback, fireaspect, looting, efficiency, silktouch, unbreaking, fortune, power, punch, flame, infinity, luckofthesea, luck, lure.`
* `/give @p iron_sword`, `/brewlevel sharpness 1000000000000` -> chat `sharpness on your item is now level 1000000000000.` Server stack NBT: `{ench:[0:{lvl:32767s,id:16s,LvlBig:1.0E12d}]}` (exactly as expected). The client's copy of the stack has the same NBT.
* Client tooltip (creative inventory, mouse over the sword in the hotbar row, screenshot /tmp/shots/s3_tooltip.png): `Iron Sword` / `Sharpness 1000000000000` / `+40964.75 Attack Damage`. The full number is shown; the attack-damage line does not include the big bonus (cosmetic, as in report 2).
* Real left click on a zombie (night, NoAI zombie 3 blocks away, hook on `EntityLivingBase.attackEntityFrom`, source damage type `player`): **amount 1250000000007** (= 1.25e12 + 7). So the damage is about 1.25e12 as expected.
* `/brewlevel 1000000` on a sword with `{ench:[{id:16,lvl:2},{id:34,lvl:3}]}`: chat `Every enchantment on your item (2) is now level 1000000. Sharpness, Smite and Bane of Arthropods use the whole number for their damage; every other enchantment works as level 32767 at most (the number is shown, not used).` NBT after: `{ench:[0:{lvl:32767s,id:16,LvlBig:1000000.0d},1:{lvl:32767s,id:34,LvlBig:1000000.0d}]}` (the pre-existing entries keep `id` as int; only new ones get `id:..s`).
* `/brewlevel knockback 1000` with limits ON: `knockback on your item is now level 20. Note: held back at 20 by the limits (/brewlimits off removes them; it can freeze the game). This enchantment works as level 20 at most (the number is shown, not used); only Sharpness, Smite and Bane of Arthropods use the whole number.` NBT `{ench:[0:{lvl:20s,id:19s}]}`.
* `/brewlimits off`: `Enchantment limits are OFF: the next enchanting gives EVERY enchantment 32767 (Sharpness, Smite and Bane of Arthropods 2147483647). Some of these can freeze the game (a Knockback of 32767 throws things across the world). Type /brewlimits on to put the limits back.` Again `/brewlevel knockback 1000`: `knockback on your item is now level 1000. This enchantment works as level 1000 at most ...`, NBT `{ench:[0:{lvl:1000s,id:19s}]}`. (`/brewlimits` with no word prints the current state, here "OFF"; `/brewlimits on` prints the ON text.)
* Errors: `/brewlevel foo 5` -> `Use /brewlevel <enchantment> <number>, for example /brewlevel sharpness 1000000000000. Enchantments: ...`; empty hand -> `Hold the potion or the item in your hand first (nothing is in your hand).`; `/brewlevel 5` on a plain sword -> `Your hand holds neither a potion nor an enchanted item. Name the enchantment instead: /brewlevel sharpness 5`.
* Harness notes (not mod bugs): `Escape` does not close the creative inventory here, use the 'e' key with a 150 ms hold (`keyboard.down/up`); while a screen is open `page.mouse.click` does nothing to the world. A zombie in daylight burns (fire damage 1 hits flood the hook), so test at night (`/time set 18000`).

## CHECK 3: big potions -- the server effect is 999999, but the game's own attribute cap (2048) stops the damage

* Hook: `/brewcheck` line 2 BEFORE drinking: `big potions: hooked (0 drunk, 0 raised)`; hook key present in the worker: `nmi_ItemPotion_onItemUseFinish`. After drinking: `big potions: hooked (1 drunk, 1 raised)`. No `last problem` text, no error in the worker console or the page console (no `error`/`warning` entries, no page errors) during the drink, a hit or jumping.
* `/give @p potion 1 8201` (Strength I) in hand, `/brewlevel 1000000` -> chat `Your potion is now level 1000000.`; stack (server AND client identical): `{display:{Lore:[0:"Level 1000000"]},CustomPotionEffects:[0:{Amplifier:127b,Duration:3600,Ambient:0b,Id:5b,AmplifierBig:999999}]}`, damage 8201 -> 8233.
* DRUNK with a real right-click hold of 2.3 s (creative: the potion is not used up): server player `activePotionsMap`: `[{id:5, amp:999999, dur:3555}]`. **The CLIENT player's effect shows `amp:127`** (not 63 as guessed: the client keeps the byte of the first packet; the later server re-add did not change it). Duration 3555/3555. The game did not crash, jumping works (y 71 -> 72.17 during the jump), no client error.
* **generic.attackDamage of the player = 2048, NOT 3,000,000+.** Read in the worker: attribute `getAttributeValue()` = 2048, `$maximumValue` = 2048, `$minimumValue` = 0. A real hit on a zombie with the empty hand while the 999999 effect runs: `EntityLivingBase.attackEntityFrom` amount **2048**. The game's attribute object is a RangedAttribute with a maximum of 2048. With the maximum raised in the worker (`ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes").staticVariables.attackDamage` -> `getRef().$maximumValue = 1e300`) the same effect gives `getAttributeValue()` **2600002** and a real hit of **2600002** (not 3,000,001: strength gives +2.6 per level in this build, base 2). Proposal in `realgame/proposal-v12.js` (`liftCaps()`), brewing.js untouched. Verified with the cap lifted BEFORE drinking a fresh potion: 2600002 at once.
* Jump boost `/give @p potion 1 8203`, `/brewlevel 1000`: `Your potion is now level 128. Note: haste, mining fatigue and jump boost stop at level 128: your screen works those out from one byte.` NBT `{display:{Lore:["Level 128"]},CustomPotionEffects:[{Amplifier:127b,Duration:3600,Ambient:0b,Id:8b}]}` (no AmplifierBig). Drunk: server and client both `amp:127`; one jump from y 71 reached y 331 within 1.2 s and 438 a bit later (the game did not crash; creative, no fall damage).
* Instant health `8197`, `/brewlevel 1000`: `Your potion is now level 29. Note: instant health and damage stop at level 29: above that the game's arithmetic gives 0.` NBT `Amplifier:28b,Duration:1,Id:6b`. (Not drunk.)
* Water bottle (`potion 1 0`): `That potion has no effects to raise (a water bottle or an awkward potion): use a potion with an effect.`
* Others: Regeneration 8193 `/brewlevel 1000 30` -> `Your potion is now level 1000, lasting 30 minute(s).` (`Duration:36000, AmplifierBig:999`). Splash strength 16393 `/brewlevel 1000` -> `Your potion is now level 128. Note: a thrown (splash) potion stops at level 128: drink a normal potion for more.` Speed 8194 `/brewlevel 5000 max` -> `...lasting as long as the game can count.` (`Duration:2147483647, AmplifierBig:4999`). Not drunk: the 2147483647-tick speed potion.
* The PotionEffect 3-argument constructor and `addPotionEffect` through the wrapper WORK (the amplifier 999999 got in); `/brewcheck` shows no `last problem`.
* Side effect seen: `big levels: hooked (3 attacks seen, 1 with a big bonus)` counts every attack of the test.

## CHECK 4: /brewing report -- the panel opens, but it CANNOT READ THE CHAT (bug found, fix proposed)

Typed `/brewing report`; chat: `Brewing+: asking the server and building the report: it opens in 2 seconds. Click inside it, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes it.` A panel with selectable monospace text (`<div id="bp-report">`, `<pre>`, user-select:text, a Close button) opened after about 2 s (screenshot `screenshots/brew3_report_panel.png`). Esc closed it (`#bp-report` gone). Panel text, verbatim (also in `results/brewing_report_panel_v12.txt`):
```
Brewing+ report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.
BREWING+ REPORT v12  2026-12-30T23:29:35
BROWSER: Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36
SERVER PART: queued (59791 chars) for the server worker
LEVEL NUMERALS: hooked nmu_StatCollector_translateToLocal (used 259x)
TOOLTIP: hooked nmi_ItemStack_getTooltipImpl (shown 259x)
STACKING SCREEN: hooked nmi_ContainerEnchantment_onCraftMatrixChanged (used 0x)
CHAT, oldest first (the server's answer to /brewcheck is the four lines that start at 'Brewing+ server check'):
  (the chat could not be read here: type /brewcheck and read line 4 to Claude)
Close
```
**The chat could NOT be read: no BREWING+ chat lines, not the four /brewcheck lines.** Cause (measured in the page): in `chatLinesAll()`, `gui = ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI)` is fine (`gui.chatLines.size()` = 100, `.get(i).getChatComponent()` and `getUnformattedText()` work), but `gui.getCorrective()` returns the RAW object: `cg.chatLines.size is not a function` -> the `catch` returns null -> the panel prints the "could not be read" line. Fix = use `gui.chatLines` directly (fall back to wrapping the raw list); with that the same code returns the 16 newest lines correctly (tested live, includes `Brewing+ server check: hooked nmt_TileEntityBrewingStand_update` and the three following lines). Code in `proposal-v12.js` (`chatLinesAll_fixed`). brewing.js untouched.
Also: opening the panel calls `document.exitPointerLock()`; the game answers with its pause screen ("Game menu") behind the panel, and it stays after Esc closed the panel (you must click "Back to Game"). Cosmetic.

## FINAL: what works, what fails, unknowns

**Works (real game, URL-loaded mods, v12):**
* Mods loaded by URL (`web@http://127.0.0.1:8001/x.js?v=12`): all three start; green line `Brewing+ is ready: it watches every brewing stand.`; stand + regeneration potion + 3 CRAFTED Fermented Glowstone -> Level 49 (Amplifier 48b) after one round, ingredient slot empty, `/brewcheck` correct (4 lines above).
* `/brewlevel`: usage text, one enchantment (`sharpness 1000000000000` -> `lvl:32767s,id:16s,LvlBig:1.0E12d`), all enchantments (`1000000` -> LvlBig 1000000.0d), limits (knockback held at 20, `/brewlimits off` lets 1000 through), error texts; `ev.sender.getHeldItem()` works in the worker; tooltip shows `Sharpness 1000000000000`; real hit = 1250000000007.
* Potions: `/brewlevel 1000000` on Strength I -> `Amplifier:127b, AmplifierBig:999999`; real drink -> hook runs (`1 drunk, 1 raised`), server effect amplifier 999999; jump boost capped at 128 (note shown), instant health at 29, water bottle message, splash cap note, `lasting N minutes` and `max` work; no error anywhere (worker, page).
* `/brewing report` opens a selectable panel and Esc closes it.

**Fails / differs from expectation (exact):**
1. **Strength 999999 does only 2048 damage**: the game's attribute `generic.attackDamage` has `$maximumValue` 2048. With the cap lifted in the worker: attribute 2600002, hit 2600002 (not 3,000,001; strength is +2.6 per level here). Fix proposed: `proposal-v12.js` `liftCaps()`.
2. **`/brewing report` cannot read the chat** (`cg.chatLines.size is not a function`, because `getCorrective()` returns an unwrapped object). Fix proposed: `chatLinesAll_fixed` in `proposal-v12.js`.
3. Client's own copy of the strength effect shows amplifier 127 (the byte), server has 999999: by design, the screen does not show the real level (the potion icon/tooltip on screen was not inspected).
4. Tooltip's `+40964.75 Attack Damage` line ignores the big Sharpness (cosmetic, same as report 2).
5. User's symptom (stand timer never starts) NOT reproduced, with URL mods or uploaded mods.

**UNKNOWNS:**
* Why the user's stand did nothing. Not tested: their browser (Safari/Firefox/Chrome on a Mac, real GPU), an old world, their exact way of putting items into the stand, the browser-cached `?v=` copy of the mod (raw.githubusercontent.com caches 5 min), the real fetch from raw.githubusercontent.com in the game (only the byte-identity of the file was checked; the game fetched it from 127.0.0.1 here).
* Whether other attribute caps (maxHealth 1024, movementSpeed 1024) are lifted by the same trick (only attackDamage verified).
* What the on-screen potion icon / inventory tooltip of a drunk 999999 effect looks like on the client (only the player's effect object was read).
* Drinking a Duration 2147483647 speed potion at level 5000 and splash potions were not tried. Regeneration level 1000 for 30 minutes was not drunk.
* The "Downloading terrain" hang appeared once in two boots here (known issue from REPORT.md).

Files added: `bootu.js`, `bootu.sh` (URL-mod boot), `h.js` (helpers), `s*.js` (the check scripts of this report), `proposal-v12.js`, `results/brewing_report_panel_v12.txt`, `screenshots/brew3_*.png`.
