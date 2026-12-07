package com.eamonn.warrior;

import java.util.ArrayList;
import java.util.List;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.entity.Player;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;

/** Read-only GUI screen; clicks are cancelled by WarriorListener. */
public class Screen implements InventoryHolder {
    public final String type;
    private Inventory inv;

    private Screen(String type) {
        this.type = type;
    }

    @Override
    public Inventory getInventory() {
        return inv;
    }

    private static ItemStack icon(Material m, String name, String... lore) {
        ItemStack it = new ItemStack(m);
        ItemMeta meta = it.getItemMeta();
        meta.setDisplayName(Items.color(name));
        List<String> l = new ArrayList<>();
        for (String s : lore) l.add(Items.color(s));
        meta.setLore(l);
        it.setItemMeta(meta);
        return it;
    }

    public static void openStats(WarriorPlugin plugin, Player p) {
        Screen s = new Screen("stats");
        s.inv = Bukkit.createInventory(s, 27, "Warrior Stats");
        Players.Data d = plugin.players().get(p.getUniqueId());
        int need = Players.xpNeeded(d.level);
        int filled = Math.min(20, d.xp * 20 / need);
        String bar = "&a" + "|".repeat(filled) + "&8" + "|".repeat(20 - filled);
        s.inv.setItem(11, icon(Material.EXPERIENCE_BOTTLE, "&6Level " + d.level));
        s.inv.setItem(13, icon(Material.PAPER, "&eXP " + d.xp + "/" + need, bar));
        String quest = plugin.quests().allDone(d.questIndex) ? "All quests done" :
            plugin.quests().get(d.questIndex).name + " (" + d.progress + "/" + plugin.quests().get(d.questIndex).amount + ")";
        s.inv.setItem(15, icon(Material.WRITABLE_BOOK, "&bCurrent quest", "&7" + quest));
        s.inv.setItem(22, icon(Material.IRON_SWORD, "&cMonsters defeated", "&7" + d.kills));
        p.openInventory(s.inv);
    }

    public static final int[] ABILITY_SLOTS = {10, 12, 14, 16};

    public static void openAbilities(WarriorPlugin plugin, Player p) {
        Screen s = new Screen("abilities");
        s.inv = Bukkit.createInventory(s, 27, "Abilities (click to use)");
        int lvl = plugin.players().get(p.getUniqueId()).level;
        for (int i = 0; i < Abilities.ALL.size(); i++) {
            Abilities.Ability a = Abilities.ALL.get(i);
            if (lvl < a.level) {
                s.inv.setItem(ABILITY_SLOTS[i], icon(Material.BARRIER, "&c" + a.name,
                    "&7Unlocks at level " + a.level));
            } else {
                long cd = plugin.abilities().remainingSec(p, a);
                s.inv.setItem(ABILITY_SLOTS[i], icon(a.icon, "&a" + a.name, "&7" + a.desc,
                    "&7Cooldown: " + a.cooldownSec + "s", cd > 0 ? "&cRecharging: " + cd + "s" : "&aReady"));
            }
        }
        p.openInventory(s.inv);
    }
}
