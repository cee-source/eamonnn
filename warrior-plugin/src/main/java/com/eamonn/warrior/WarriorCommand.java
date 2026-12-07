package com.eamonn.warrior;

import org.bukkit.NamespacedKey;
import org.bukkit.command.Command;
import org.bukkit.command.CommandExecutor;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.entity.Villager;
import org.bukkit.inventory.ItemStack;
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
                p.sendMessage("Usage: /warrior [stats|quest|items|give <id>|npc]");
                return true;
        }
    }
}
