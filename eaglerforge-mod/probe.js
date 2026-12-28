/*
 * Probe - an EaglerForge (Injector build) mod that only LOOKS. It changes nothing in the game, sends no commands, makes no network calls.
 * Type /probe in a world: a window opens with a text report of what THIS game offers (version flag, item and class names, the hook names the other mods
 * rely on). Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes the window.
 * It runs on EaglercraftX 1.8 and 1.12 alike; run it on both to compare them.
 */
(function () {
  "use strict";
  var VERSION = "v1";

  /** Each mod's box takes the next row down (8, 46, 84 ... px), so every mod's name and version can be read at once, and a mod that is loaded twice shows up twice. */
  function bannerTop() { try { if (typeof window === "undefined") return 8; var n = (window.__eamBanners || 0) + 1; window.__eamBanners = n; return 8 + (n - 1) * 38; } catch (e) { return 8; } }
  function banner(text, good, tries) {
    try {
      if (typeof document === "undefined") return;
      if (!document.body) { if ((tries || 0) < 20) setTimeout(function () { banner(text, good, (tries || 0) + 1); }, 500); return; }
      var d = document.createElement("div");
      d.textContent = text;
      d.style.cssText = "position:fixed;top:" + bannerTop() + "px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;font:14px monospace;color:#fff;" +
        "border:2px solid #000;max-width:90vw;pointer-events:none;background:" + (good ? "#2e7d32" : "#b71c1c");
      document.body.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, 12000);
    } catch (e) { /* ignore */ }
  }

  /* ---------------------------------------------------------------- the report (pure: takes the ModAPI object, so it can be tested) ---------- */
  function safe(fn, fallback) { try { var v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } }
  function keysOf(o) { return safe(function () { return Object.keys(o); }, []); }
  function matching(list, re, max) { var out = list.filter(function (k) { return re.test(k); }); return out.length ? out.slice(0, max || 30).join(", ") + (out.length > (max || 30) ? " ... (" + out.length + " in all)" : "") : "(none)"; }
  function yes(v) { return v ? "yes" : "NO"; }

  function buildReport(M) {
    M = M || {};
    var o = [], hooks = keysOf(safe(function () { return M.hooks.methods; }, {})), inWorld = !!(safe(function () { return M.player; }, null) && safe(function () { return M.world; }, null));
    o.push("PROBE REPORT " + VERSION + "  " + new Date().toISOString().slice(0, 19));
    o.push("");
    o.push("== ENVIRONMENT");
    o.push("flavour: " + String(M.flavour) + "   is_1_12: " + String(M.is_1_12) + "   in a world: " + yes(inWorld));
    ["reflect", "util", "hooks", "items", "blocks", "enchantments", "player", "world", "mc", "javaClient", "dedicatedServer", "network", "settings", "array"].forEach(function (k) {
      o.push("  ModAPI." + k + ": " + (M[k] === undefined ? "MISSING" : M[k] === null ? "null" : typeof M[k]));
    });
    o.push("ModAPI top-level names: " + keysOf(M).sort().join(", "));
    o.push("");
    o.push("== HOOK TABLE (ModAPI.hooks.methods): " + hooks.length + " functions");
    [["item drawing (RenderItem)", /_RenderItem_/], ["worn armour drawing", /_LayerArmorBase_|_LayerBipedArmor_/], ["colour of an item", /_Item(Armor)?_getColorFromItemStack/],
      ["uuid hash (crash guard)", /_EaglercraftUUID_hashCode|_UUID_hashCode/], ["item stack tooltip/effect", /_ItemStack_(getTooltip|hasEffect|isItemEnchanted|getAttributeModifiers)/],
      ["armour calculation", /_EntityLivingBase_(applyArmor|applyPotion|damageEntity|getCurrentArmor)/], ["chat", /_GuiNewChat_|_EntityPlayerSP_sendChatMessage/],
      ["horse", /_(AbstractHorse|EntityHorse)_(moveEntityWithHeading|travel|canBeSteered)/], ["pig zombie", /_EntityPigZombie_/]].forEach(function (p) {
      o.push("  " + p[0] + ": " + matching(hooks, p[1], 24));
    });
    o.push("");
    o.push("== REGISTRIES");
    var items = keysOf(M.items), blocks = keysOf(M.blocks), ench = keysOf(M.enchantments);
    o.push("items: " + items.length + "   blocks: " + blocks.length + "   enchantments: " + ench.length);
    ["golden_sword", "iron_sword", "iron_pickaxe", "iron_axe", "iron_shovel", "iron_hoe", "bow", "iron_helmet", "iron_chestplate", "iron_leggings", "iron_boots", "netherbrick",
      "nether_brick", "stick", "string", "saddle", "apple", "leather_helmet"].forEach(function (n) { o.push("  item " + n + ": " + yes(items.indexOf(n) >= 0)); });
    ["redstone_block", "iron_block", "command_block"].forEach(function (n) { o.push("  block " + n + ": " + yes(blocks.indexOf(n) >= 0)); });
    o.push("items that look like swords/bricks/horse gear: " + matching(items, /sword|brick|saddle|horse/, 20));
    o.push("enchantments: " + ench.join(", "));
    o.push("");
    o.push("== CLASSES (reflect.getClassById)");
    ["net.minecraft.util.BlockPos", "net.minecraft.util.math.BlockPos", "net.minecraft.item.ItemStack", "net.minecraft.nbt.NBTTagCompound", "net.minecraft.nbt.NBTTagList",
      "net.minecraft.item.crafting.CraftingManager", "net.minecraft.item.crafting.ShapedRecipes", "net.minecraft.item.crafting.Ingredient", "net.minecraft.entity.monster.EntityPigZombie",
      "net.minecraft.entity.passive.EntityHorse", "net.minecraft.entity.passive.AbstractHorse", "net.minecraft.client.renderer.entity.RenderItem",
      "net.minecraft.client.renderer.entity.layers.LayerArmorBase", "net.minecraft.item.ItemArmor", "net.minecraft.util.text.TextComponentString", "net.minecraft.util.ChatComponentText"].forEach(function (id) {
      var c = safe(function () { return M.reflect.getClassById(id); }, null);
      o.push("  " + id.replace("net.minecraft.", "") + ": " + (c ? "yes (" + (c.constructors ? c.constructors.map(function (f) { return f.length; }).join("/") : "?") + " ctor args)" : "no"));
    });
    var cm = safe(function () { return M.reflect.getClassById("net.minecraft.item.crafting.CraftingManager"); }, null);
    if (cm) o.push("  CraftingManager static methods: " + keysOf(cm.staticMethods).join(", ") + "   static variables: " + keysOf(cm.staticVariables).join(", "));
    var nbt = safe(function () { var ctor = M.reflect.getClassById("net.minecraft.nbt.NBTTagCompound").constructors.filter(function (f) { return f.length === 0; })[0]; return M.util.wrap(ctor()); }, null);
    o.push("  a fresh NBT compound has: " + (nbt ? ["setString", "setInteger", "setDouble", "setLong", "setTag", "getTagList", "hasKey"].map(function (m) { return m + "=" + yes(typeof nbt[m] === "function"); }).join(" ") : "(could not create one)"));
    o.push("");
    o.push("== PLAYER / WORLD " + (inWorld ? "" : "(join a world and type /probe again for this part)"));
    if (inWorld) {
      var p = M.player, w = M.world;
      o.push("  player: posX " + typeof safe(function () { return p.posX; }, undefined) + ", getUniqueID " + typeof safe(function () { return p.getUniqueID; }, undefined) + ", sendChatMessage " + typeof safe(function () { return p.sendChatMessage; }, undefined));
      o.push("  inventory.mainInventory: " + safe(function () { return typeof p.inventory.mainInventory + " length " + p.inventory.mainInventory.length; }, "MISSING") +
        "   armorInventory: " + safe(function () { return typeof p.inventory.armorInventory + " length " + p.inventory.armorInventory.length; }, "MISSING") + "   currentItem: " + safe(function () { return typeof p.inventory.currentItem; }, "MISSING"));
      o.push("  world: loadedEntityList " + safe(function () { return typeof w.loadedEntityList + " size " + w.loadedEntityList.size(); }, "MISSING") + ", getBlockState " + typeof safe(function () { return w.getBlockState; }, undefined) + ", getHeight " + typeof safe(function () { return w.getHeight; }, undefined));
      o.push("  render distance (mc.gameSettings.renderDistanceChunks): " + safe(function () { return String(M.mc.gameSettings.renderDistanceChunks); }, "unreadable"));
    }
    return o.join("\n");
  }

  var api = { buildReport: buildReport, VERSION: VERSION };
  if (typeof module === "object" && module && module.exports) module.exports = api;

  /* ---------------------------------------------------------------- the window and the command ---------- */
  if (typeof ModAPI === "undefined" || ModAPI.flavour !== "injector" || !ModAPI.util) {
    var why = typeof ModAPI === "undefined" ? "this game has no ModAPI" : "ModAPI found, flavour: " + String(ModAPI.flavour);
    if (typeof console !== "undefined") console.log("[Probe] needs an EaglerForgeInjector client; not started (" + why + ").");
    banner("Probe loaded but cannot run here: " + why, false);
    return;
  }
  try {
    try { ModAPI.meta.title("Probe"); ModAPI.meta.description("Prints what this game version offers. Type /probe."); ModAPI.meta.credits("Eamonn"); } catch (e) { /* optional */ }
    try { ModAPI.require("player"); } catch (e) { /* optional */ }
    try { ModAPI.require("world"); } catch (e) { /* optional */ }
    var S = String.fromCharCode(167), keyHooked = false;
    function say(t) { try { ModAPI.displayToChat(t); } catch (e) { /* not in a world */ } }
    function closeReport() { try { var e = document.getElementById("probe-report"); if (e && e.parentNode) e.parentNode.removeChild(e); } catch (x) { /* ignore */ } }
    function showReport(text) {
      try {
        closeReport();
        try { if (document.exitPointerLock) document.exitPointerLock(); } catch (e) { /* ignore */ }
        var ov = document.createElement("div"); ov.id = "probe-report";
        ov.style.cssText = "position:fixed;top:0;left:0;right:0;bottom:0;z-index:2147483647;background:rgba(0,0,0,.8);display:flex;align-items:center;justify-content:center;font:12px monospace;color:#eee";
        var box = document.createElement("div");
        box.style.cssText = "background:#222;border:3px solid #888;width:min(900px,95vw);max-height:92vh;overflow:auto;padding:12px";
        var head = document.createElement("div");
        head.textContent = "Probe report. Click the text, press Cmd+A then Cmd+C, and paste it to Claude. Esc closes this.";
        head.style.cssText = "color:#ffcc44;margin-bottom:6px";
        var pre = document.createElement("pre");
        pre.textContent = text; pre.style.cssText = "white-space:pre-wrap;word-break:break-all;user-select:text;-webkit-user-select:text;margin:6px 0;color:#eee";
        var btn = document.createElement("button"); btn.textContent = "Close"; btn.style.cssText = "font:inherit;padding:4px 12px;cursor:pointer";
        btn.addEventListener("click", closeReport);
        box.appendChild(head); box.appendChild(pre); box.appendChild(btn); ov.appendChild(box); document.body.appendChild(ov);
        if (!keyHooked) { keyHooked = true; window.addEventListener("keydown", function (e) { if (e.code === "Escape" && document.getElementById("probe-report")) { closeReport(); e.preventDefault(); e.stopPropagation(); } }, true); }
      } catch (err) { say(S + "cProbe: could not open the report window (" + err + ")"); }
    }
    ModAPI.addEventListener("sendchatmessage", function (ev) {
      try {
        var m = ev && ev.message;
        if (typeof m !== "string" || m.charAt(0) !== "/") return;
        var parts = m.slice(1).trim().split(/\s+/);
        if (parts[0].toLowerCase() !== "probe") return;
        ev.preventDefault = true;
        showReport(buildReport(ModAPI));
      } catch (e) { say(S + "cProbe error: " + e); }
    });
    banner("Probe " + VERSION + " loaded (" + (ModAPI.is_1_12 ? "this looks like a 1.12 game" : "this looks like a 1.8 game") + "). Join a world and type /probe", true);
  } catch (err) {
    if (typeof console !== "undefined") console.log("[Probe] failed to start", err);
    banner("Probe failed to start: " + err, false);
  }
})();
