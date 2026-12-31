# Brewing+ in the real game (brewing.js v2 and a fixed copy)

Tested in the real EaglercraftX 1.8.8 u53 + EaglerForgeInjector (same setup as `REPORT.md`), creative world, cheats on, mod loaded by the Mod Manager loader before joining the world.
The server part runs in the singleplayer worker; I attached to it with CDP (`bw.js`: `Runtime.evaluate` inside the worker, worker console captured).

## Short answer

* **brewing.js v2 does nothing past the game's own level II in the real game** (reproduced: leaping I 8203 + 3 dust -> 8235 after 20 s, then nothing for 80+ s, 2 dust left).
* **Two bugs, both about how the worker's ModAPI hands out objects. With both fixed (copy: `brewing-proposal.js`, version "v2-proposal") it works:** leaping I + 3 dust -> II (game) -> III -> IV (mod), dust 3 -> 2 -> 1 -> 0.
* The hook itself is fine: `nmt_TileEntityBrewingStand_update` is found, hooked and called 20 times a second.

## The two bugs (exact messages from `/brewcheck`)

1. `last problem: reading the stand: stack.getUnlocalizedName is not a function`
   `ModAPI.util.wrap(x)` on something that is **already wrapped** returns an object without the methods. `stand.getStackInSlot(i)`, `list.get(i)` ... already return wrapped objects, and the mod's `wrap(...)` wrapped them again (`slot()`, line 98).
   Measured in the worker: `typeof stack.getUnlocalizedName` = function, `typeof ModAPI.util.wrap(stack).getUnlocalizedName` = **undefined**.
   Fix: `function wrap(o){ if (o && typeof o.getRef === "function") return o; return ModAPI.util.wrap(o) || o; }` (wrapped objects have `getRef`, raw TeaVM objects do not).
2. `reading a potion's effects: no way to read a potion's effects (PotionHelper.getPotionEffects(meta, 0): e.getPotionID is not a function | ItemPotion.getEffects1(meta): getEffects1 is missing | ItemPotion.getEffects(meta): getEffects is missing)`
   TeaVM removed the unused method `PotionEffect.getPotionID()` from the build; the effect's fields are readable: `e.potionID`, `e.amplifier`, `e.duration` (`getAmplifier()` and `getDuration()` exist). Fix: use the field when the method is missing.
   `PotionHelper.getPotionEffects(meta, 0)` itself works (`ModAPI.reflect.getClassById("net.minecraft.potion.PotionHelper").staticMethods.getPotionEffects.method(8203, 0)` -> a list of 1 effect, id 8, amplifier 0, duration 3600).

After the fixes `/brewcheck` says: `effects read via PotionHelper.getPotionEffects(meta, 0); items recognised by unlocalized names`, `update calls 38584 (stands seen 17), rounds 9, potions raised 9`, `last round: slot 0 now level 4`.

## Which hooks exist / are called (worker, `Object.keys(ModAPI.hooks.methods)`)

Keys containing `BrewingStand` (TileEntity part): `nmt_TileEntityBrewingStand_` + getName, hasCustomName, getSizeInventory, **update**, **canBrew**, **getPotionResult**, readFromNBT, writeToNBT, getStackInSlot, decrStackSize, setInventorySlotContents, getInventoryStackLimit, isUseableByPlayer, openInventory, closeInventory, isItemValidForSlot, getSlotsForFace, canInsertItem, canExtractItem, getGuiID, createContainer, getField, setField, getFieldCount, clear.
**There is NO `brewPotions` key** (the game's private brewPotions was inlined into update, so v1's hook on it could never have worked; `canBrew` exists but private/inlined calls bypass the table). Also `nmb_BlockBrewingStand_*`, `nmi_ContainerBrewingStand_*`, `nmi_ContainerBrewingStand$Potion_*`, `nmp_PotionHelper_{checkFlag,calcPotionLiquidColor,func_77904_a,countSetFlags,parsePotionEffects,getPotionEffects,brewBitOperations}`, `nmi_ItemPotion_{getEffects,getEffects0,...,addInformation,...}`.
`update` is called 100 times per 5 s (20/s) per stand (I wrapped it with a counter and captured `$this`).

Other API facts (worker): `ModAPI.items.potion` is **undefined**; the item is `ModAPI.items.potionitem`; `ModAPI.items.glowstone_dust` exists (the mod recognises items by unlocalized names `item.potion` / `item.yellowDust`, which works). `ModAPI.items.potionitem` has no `getEffects*` keys. Stack wrappers have `getTagCompound`, `getItemDamage`, `stackSize`, `getUnlocalizedName`; `stand.getField(0)` works (brewTime 372 -> 0 over 20 s); `stand.getPos()`.
`ModAPI.server.worldServers[0].loadedTileEntityList` is a Set-like object without `size()`: to reach a stand, wrap the update hook and keep `$this`.

## Proof with brewing-proposal.js (`results/brew_proof2.json`, `brew_proof3.json`, `brew_proof4.json`)

| case | result |
|---|---|
| leaping I (8203) + 3 dust | 20 s: 8235 (game, dust 3 -> 2); 40 s: Level 3, `CustomPotionEffects:[{Id:8,Amplifier:2,Duration:1800}]`, lore `Level 3` (dust 1); 60 s: **Level 4**, Amplifier 3, lore `Level 4` (dust 0) |
| water bottle + 1 dust | 32 (game's thick potion), dust used by the game |
| awkward (16) + 1 dust | unchanged, dust kept (vanilla also does nothing) |
| regeneration 8193 + redstone | 8257 (game's extended) |
| fire resistance 8195 + 2 dust (the game cannot raise it) | **mod**: 8227 (= +32), Level 2 (Amplifier 1, Id 12, Duration 3600), then Level 3; dust 2 -> 1 -> 0 |
| splash regeneration 16385 + 2 dust | game: 16417; then **mod**: Level 3 (Amplifier 2, Id 10, Duration 338); dust used |
| 3 leaping bottles + 1 dust | all three 8235, exactly ONE dust used |
| custom potion Amplifier 127 (damage 33) + 1 dust | nothing, dust kept |
| drinking a Level 5 potion (`/give @p potion 1 8235 {CustomPotionEffects:[{Id:8,Amplifier:4,Duration:1800}]}`, held, right mouse button 3 s) | player gets the real effect: `activePotionsMap` -> potionID 8, amplifier 4, duration 1532 left |
Dust never lost or duplicated in any case. (A custom potion with damage 1 at Amplifier 127: the game's own brewing changed it to 33 and used the dust; that is vanilla, not the mod.)

## Tooltip numerals

* **Client**, `ModAPI.hooks.methods.nmu_StatCollector_translateToLocal(str("potion.potency.N"))`: 1 -> II, 2 -> III, 3 -> IV, **4 -> V, 5 -> VI, 6 -> VII, 7 -> VIII**: the mod's hook works (key `nmu_StatCollector_translateToLocal`).
* **Worker** (not hooked by design): 1-3 -> II, III, IV; 4+ return the raw key `potion.potency.4`.
* Not verified: the rendered tooltip in the inventory (`ItemStack.getTooltip` is not exposed to the wrapper: "s.getTooltip is not a function"). The lore line `Level N` is in the item NBT (seen above).

## Things to know about testing

* **Chat commands are cut at 100 characters** (the long `/blockdata` from the brief arrives with "Data tag parsing failed: Unbalanced quotation"). Use numeric ids (`id:373` potion, `id:348` glowstone dust, `id:331` redstone) or `/replaceitem block X Y Z slot.container.N potion 1 <damage> {tag}` (names, not numbers, there), and relative coordinates (`~ ~ ~`) with the player standing at the stand.
* Server-side chat replies (`/brewcheck`, command feedback) are not passed to `ModAPI.displayToChat`; read them from `ModAPI.mc.ingameGUI.persistantChatGUI.chatLines`.
* The worker console shows no `[Brewing+]` lines (the mod prints nothing there); the green "Brewing+ vN loaded" box was not found in the DOM by my text search (not verified visually).

## Exact commands / scripts

`./bootb.sh realgame/brewing-proposal.js` (fresh browser + world with that mod; use `brewing.js` for the original), `node b1.js` (chat, `/brewing`, `/brewcheck`, hook keys), `b3.js` (single stand dump), `b7.js` `b9.js` (API probes), `b8.js 130` (8 stands in parallel), `b10.js` `b11.js` `b12.js` `b13.js` (cases 7-8, numerals, drinking). `bw.js` = CDP helper for the worker. Raw data: `results/brew_proof*.json`.
