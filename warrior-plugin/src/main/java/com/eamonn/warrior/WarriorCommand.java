package com.eamonn.warrior;

import org.bukkit.NamespacedKey;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.entity.Villager;
import org.bukkit.enchantments.Enchantment;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.EnchantmentStorageMeta;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.persistence.PersistentDataType;

public class WarriorCommand implements CommandExecutor {
    private final WarriorPlugin plugin;

    public WarriorCommand(WarriorPlugin plugin) {
        this.plugin = plugin;
    }

    public static NamespacedKey npcKey(WarriorPlugin plugin) {
        return new NamespacedKey(plugin, "quest_npc");
    }

    public static void showQuest(WarriorPlugin plugin, Player p) {
        Players.Data d = plugin.players().get(p.getUniqueId());
        if (plugin.quests().allDone(d.questIndex)) {
            p.sendMessage(Items.color("&6You finished every quest. More coming soon!"));
            return;
        }
        Quests.Quest q = plugin.quests().get(d.questIndex);
        p.sendMessage(Items.color("&6Quest: " + q.name));
        p.sendMessage(Items.color("&7" + q.story));
        p.sendMessage(Items.color("&eKill " + q.amount + " " + q.target.name().toLowerCase()
            + "s (" + d.progress + "/" + q.amount + ")"));
        p.sendMessage(Items.color("&7Reward: " + plugin.items().create(q.rewardItem).getItemMeta().getDisplayName()));
    }

    @Override
    public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
        if (!(sender instanceof Player)) {
            sender.sendMessage("Players only.");
            return true;
        }
        Player p = (Player) sender;
        if (cmd.getName().equalsIgnoreCase("quest")) {
            showQuest(plugin, p);
            return true;
        }
        String name = cmd.getName().toLowerCase();
        if (name.equals("stats")) { Screen.openStats(plugin, p); return true; }
        if (name.equals("abilities")) { Screen.openAbilities(plugin, p); return true; }
        if (name.equals("ability")) {
            Abilities.Ability a = args.length == 0 ? null : Abilities.find(args[0]);
            if (a == null) {
                p.sendMessage("Usage: /ability <dash|heal|slam|rage>");
                return true;
            }
            plugin.abilities().use(p, a);
            return true;
        }
        String sub = args.length == 0 ? "stats" : args[0].toLowerCase();
        switch (sub) {
            case "stats": {
                Players.Data d = plugin.players().get(p.getUniqueId());
                p.sendMessage(Items.color("&6Level " + d.level + " warrior  XP "
                    + d.xp + "/" + Players.xpNeeded(d.level)));
                return true;
            }
            case "quest":
                showQuest(plugin, p);
                return true;
            case "items":
                p.sendMessage(Items.color("&6Items: &7" + String.join(", ", plugin.items().ids())));
                return true;
            case "give": {
                if (!p.isOp()) { p.sendMessage("Ops only."); return true; }
                if (args.length < 2) { p.sendMessage("Usage: /warrior give <id>"); return true; }
                ItemStack it = plugin.items().create(args[1].toLowerCase());
                if (it == null) { p.sendMessage("Unknown item. Try /warrior items"); return true; }
                p.getInventory().addItem(it);
                return true;
            }
            case "enchant": {
                if (!p.isOp()) { p.sendMessage("Ops only."); return true; }
                if (args.length < 3) { p.sendMessage("Usage: /warrior enchant <name> <level 1-32767>"); return true; }
                Enchantment en = Enchantment.getByKey(NamespacedKey.minecraft(args[1].toLowerCase()));
                int lvl;
                try { lvl = Integer.parseInt(args[2]); } catch (NumberFormatException ex) { lvl = -1; }
                ItemStack held = p.getInventory().getItemInMainHand();
                if (en == null || lvl < 1 || lvl > 32767 || held.getType().isAir()) {
                    p.sendMessage("Hold an item and use a valid enchantment name and level 1-32767.");
                    return true;
                }
                ItemMeta meta = held.getItemMeta();
                if (meta instanceof EnchantmentStorageMeta) ((EnchantmentStorageMeta) meta).addStoredEnchant(en, lvl, true);
                else meta.addEnchant(en, lvl, true);
                held.setItemMeta(meta);
                p.sendMessage("Applied " + args[1] + " " + lvl + ".");
                return true;
            }
            case "potion": {
                if (!p.isOp()) { p.sendMessage("Ops only."); return true; }
                if (args.length < 4) { p.sendMessage("Usage: /warrior potion <effect> <level 1-256> <minutes>"); return true; }
                int lvl, mins;
                try { lvl = Integer.parseInt(args[2]); mins = Integer.parseInt(args[3]); }
                catch (NumberFormatException ex) { p.sendMessage("Level and minutes must be numbers."); return true; }
                if (lvl < 1 || lvl > Alchemy.MAX_LEVEL || mins < 1 || mins > 35000) {
                    p.sendMessage("Level 1-" + Alchemy.MAX_LEVEL + ", minutes 1-35000.");
                    return true;
                }
                ItemStack pot = plugin.alchemy().create(args[1], lvl, mins);
                if (pot == null) { p.sendMessage("Unknown effect (try regeneration, speed, strength)."); return true; }
                p.getInventory().addItem(pot);
                return true;
            }
            case "npc": {
                if (!p.isOp()) { p.sendMessage("Ops only."); return true; }
                Villager v = (Villager) p.getWorld().spawnEntity(p.getLocation(), org.bukkit.entity.EntityType.VILLAGER);
                v.setCustomName(Items.color("&6Quest Villager"));
                v.setCustomNameVisible(true);
                v.setAI(false);
                v.setInvulnerable(true);
                v.setPersistent(true);
                v.getPersistentDataContainer().set(npcKey(plugin), PersistentDataType.BYTE, (byte) 1);
                p.sendMessage("Quest villager spawned.");
                return true;
            }
            default:
                p.sendMessage("Usage: /warrior [stats|quest|items|give <id>|enchant|potion|npc]");
                return true;
        }
    }
}
