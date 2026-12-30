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
