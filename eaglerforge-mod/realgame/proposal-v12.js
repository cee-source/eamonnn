/* PROPOSAL for brewing.js (NOT applied; brewing.js is untouched). Found in the real game (report 3, check 3):
   a drunk Strength potion with AmplifierBig 999999 really gives the SERVER player an active effect with amplifier 999999 (hook works),
   but the player's attack damage stays at 2048, because the game's attribute generic.attackDamage is a RangedAttribute with maximumValue 2048.0
   (read in the worker: `ra.$maximumValue` = 2048, `getAttributeValue()` = 2048, one hit on a zombie = 2048).
   With the cap lifted the SAME potion gives attribute value 2600002 and a real hit of 2600002 (2 base + 2.6 per level x 1,000,000).
   Tested live: setting `$maximumValue = 1e300` on the attribute object in the worker, then drinking: 2600002 at once (no further call needed;
   an effect that was already running needs `getEntityAttribute(attr).setBaseValue(base)` once to recompute).
   Where: inside brewServerMain (the server part), call liftCaps() once in attempt() (it can be called again, it is cheap and harmless).
   Other attributes have caps too (maxHealth 1024, movementSpeed 1024 in vanilla): the same loop covers them, NOT tested here. */
function liftCaps() {
  var S = ModAPI.reflect.getClassById("net.minecraft.entity.SharedMonsterAttributes"), names = ["attackDamage", "maxHealth", "movementSpeed"], i, a, ra, lifted = [];
  for (i = 0; i < names.length; i++) {
    try {
      a = S.staticVariables[names[i]]; if (!a) continue;
      ra = a.getRef ? a.getRef() : a;
      if (typeof ra.$maximumValue === "number" && ra.$maximumValue < 1e300) { ra.$maximumValue = 1e300; lifted.push(names[i]); }
    } catch (e) { /* this attribute keeps its cap */ }
  }
  return lifted;       /* only attackDamage was verified live */
}
