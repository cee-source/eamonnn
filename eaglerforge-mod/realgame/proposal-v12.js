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

/* PROPOSAL 2 (report 3, check 4): /brewing report says "(the chat could not be read here ...)" in the real game, because of chatLinesAll() (page part).
   `ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI)` is already usable: `gui.chatLines.size()` = 100 and `.get(i).getChatComponent()` work.
   But `gui.getCorrective()` returns the RAW (unwrapped) object: `cg.chatLines.size is not a function` -> the catch returns null.
   Fix: do not call getCorrective(); use the wrapper's own chatLines, and fall back to wrapping the raw one. Tested live below (returns the 16 newest lines). */
function chatLinesAll_fixed(max) {
  try {
    var gui = ModAPI.util.wrap(ModAPI.javaClient.$ingameGUI.$persistantChatGUI);
    var lines = gui.chatLines;
    if (!lines || typeof lines.size !== "function") {
      var cg = typeof gui.getCorrective === "function" ? gui.getCorrective() : gui;
      lines = ModAPI.util.wrap(cg && cg.chatLines);              /* the raw list, wrapped */
    }
    var n = lines.size(), out = [], i, cl, t;
    for (i = 0; i < n && i < max; i++) {
      cl = lines.get(i); t = "";
      try { t = compText(cl.getChatComponent()); } catch (e1) { t = ""; }
      out.push(t);
    }
    return out.reverse();
  } catch (e) { return null; }
}
