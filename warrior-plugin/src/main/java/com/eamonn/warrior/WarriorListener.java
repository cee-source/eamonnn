package com.eamonn.warrior;

import org.bukkit.NamespacedKey;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Monster;
import org.bukkit.entity.Player;
import org.bukkit.entity.Villager;
import org.bukkit.entity.Zombie;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.event.entity.EntityDeathEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerInteractEntityEvent;
import org.bukkit.event.player.PlayerItemConsumeEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.persistence.PersistentDataType;

public class WarriorListener implements Listener {
    private final WarriorPlugin plugin;
    private final NamespacedKey npcKey;

    public WarriorListener(WarriorPlugin plugin) {
        this.plugin = plugin;
        this.npcKey = WarriorCommand.npcKey(plugin);
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent e) {
        Player p = e.getPlayer();
        boolean first = !plugin.players().isKnown(p.getUniqueId());
        plugin.players().get(p.getUniqueId());
        if (first) {
            p.sendMessage(Items.color("&6Dear Diary, I woke up with empty pockets. Nothing but my own two hands."));
            p.sendMessage(Items.color("&7Try /quest, /stats and /abilities."));
        }
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent e) {
        plugin.players().save();
    }

    @EventHandler
    public void onKill(EntityDeathEvent e) {
        Player p = e.getEntity().getKiller();
        if (p == null) return;
        Players.Data d = plugin.players().get(p.getUniqueId());

        if (e.getEntity() instanceof Monster) {
            d.kills++;
            levelUp(p, plugin.players().addXp(p.getUniqueId(), 10));
        }

        Quests q = plugin.quests();
        if (q.allDone(d.questIndex)) return;
        Quests.Quest quest = q.get(d.questIndex);
        if (e.getEntityType() != quest.target) return;

        d.progress++;
        if (d.progress < quest.amount) {
            p.sendMessage(Items.color("&e" + quest.name + ": " + d.progress + "/" + quest.amount));
            return;
        }
        d.questIndex++;
        d.progress = 0;
        ItemStack reward = plugin.items().create(quest.rewardItem);
        p.getInventory().addItem(reward);
        p.sendMessage(Items.color("&aQuest complete: " + quest.name + "!"));
        p.sendMessage(Items.color("&aReward: " + reward.getItemMeta().getDisplayName()));
        levelUp(p, plugin.players().addXp(p.getUniqueId(), quest.xp));
        if (q.allDone(d.questIndex)) {
            p.sendMessage(Items.color("&6Dear Diary, the village is safe. I think I'm a real warrior now."));
        }
        plugin.players().save();
    }

    private void levelUp(Player p, int gained) {
        if (gained <= 0) return;
        int lvl = plugin.players().get(p.getUniqueId()).level;
        p.sendMessage(Items.color("&6Level up! You are now level " + lvl + "."));
        p.setHealth(p.getMaxHealth());
    }

    @EventHandler
    public void onScreenClick(InventoryClickEvent e) {
        if (!(e.getView().getTopInventory().getHolder() instanceof Screen)) return;
        e.setCancelled(true);
        Screen screen = (Screen) e.getView().getTopInventory().getHolder();
        if (!screen.type.equals("abilities") || e.getClickedInventory() != e.getView().getTopInventory()) return;
        if (!(e.getWhoClicked() instanceof Player)) return;
        Player p = (Player) e.getWhoClicked();
        for (int i = 0; i < Screen.ABILITY_SLOTS.length; i++) {
            if (Screen.ABILITY_SLOTS[i] == e.getSlot()) {
                p.closeInventory();
                plugin.abilities().use(p, Abilities.ALL.get(i));
                return;
            }
        }
    }

    @EventHandler
    public void onScreenDrag(InventoryDragEvent e) {
        if (e.getView().getTopInventory().getHolder() instanceof Screen) e.setCancelled(true);
    }

    @EventHandler
    public void onNpcClick(PlayerInteractEntityEvent e) {
        Entity en = e.getRightClicked();
        if (!(en instanceof Villager)) return;
        if (!en.getPersistentDataContainer().has(npcKey, PersistentDataType.BYTE)) return;
        e.setCancelled(true);
        WarriorCommand.showQuest(plugin, e.getPlayer());
    }

    @EventHandler
    public void onEat(PlayerItemConsumeEvent e) {
        if (!"healing_berry".equals(plugin.items().idOf(e.getItem()))) return;
        Player p = e.getPlayer();
        p.setHealth(p.getMaxHealth());
        p.setFoodLevel(20);
        p.sendMessage(Items.color("&dYou feel much better."));
    }

    @EventHandler
    public void onDamage(EntityDamageByEntityEvent e) {
        if (!(e.getDamager() instanceof Player)) return;
        if (!(e.getEntity() instanceof Zombie)) return;
        Player p = (Player) e.getDamager();
        if ("zombie_bane".equals(plugin.items().idOf(p.getInventory().getItemInMainHand()))) {
            e.setDamage(e.getDamage() * 2);
        }
    }
}
