package com.eamonn.warrior;

import java.util.HashMap;
import java.util.Map;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.Sound;
import org.bukkit.block.Block;
import org.bukkit.block.BrewingStand;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.inventory.BrewEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.inventory.BrewerInventory;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.PotionMeta;
import org.bukkit.persistence.PersistentDataContainer;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.potion.PotionData;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;
import org.bukkit.potion.PotionType;
import org.bukkit.scheduler.BukkitRunnable;

/**
 * Unlimited-upgrade brewing. Vanilla refuses to brew redstone/glowstone onto an
 * already-upgraded potion, so this runs its own brew timer on the stand.
 * Engine limits: effect level 256 (amplifier 255), duration Integer.MAX_VALUE ticks.
 */
public class Alchemy implements Listener {
    public static final int MAX_LEVEL = 256;
    private static final int REDSTONE_TICKS = 60 * 20;
    private static final int BREW_TICKS = 380;

    private static class State {
        PotionEffectType type;
        int level;
        long ticks;
        State(PotionEffectType type, int level, long ticks) {
            this.type = type;
            this.level = level;
            this.ticks = ticks;
        }
    }

    private final WarriorPlugin plugin;
    private final NamespacedKey kType, kLevel, kTicks;
    private final Map<String, BukkitRunnable> active = new HashMap<>();

    public Alchemy(WarriorPlugin plugin) {
        this.plugin = plugin;
        this.kType = new NamespacedKey(plugin, "pot_type");
        this.kLevel = new NamespacedKey(plugin, "pot_level");
        this.kTicks = new NamespacedKey(plugin, "pot_ticks");
    }

    private static boolean isPotion(Material m) {
        return m == Material.POTION || m == Material.SPLASH_POTION || m == Material.LINGERING_POTION;
    }

    private State read(ItemStack it) {
        if (it == null || !isPotion(it.getType()) || !it.hasItemMeta()) return null;
        PotionMeta m = (PotionMeta) it.getItemMeta();
        PersistentDataContainer pdc = m.getPersistentDataContainer();
        String t = pdc.get(kType, PersistentDataType.STRING);
        if (t != null) {
            PotionEffectType type = PotionEffectType.getByKey(NamespacedKey.minecraft(t));
            if (type == null) return null;
            return new State(type,
                pdc.getOrDefault(kLevel, PersistentDataType.INTEGER, 1),
                pdc.getOrDefault(kTicks, PersistentDataType.INTEGER, 0));
        }
        PotionData d = m.getBasePotionData();
        PotionEffectType type = d.getType().getEffectType();
        if (type == null) return null;
        int level = d.isUpgraded() ? 2 : 1;
        long ticks = d.isExtended() ? 9600 : d.isUpgraded() ? 1800 : 3600;
        return new State(type, level, ticks);
    }

    private void write(ItemStack it, State s) {
        PotionMeta m = (PotionMeta) it.getItemMeta();
        s.level = Math.max(1, Math.min(MAX_LEVEL, s.level));
        s.ticks = Math.max(0, Math.min(Integer.MAX_VALUE, s.ticks));
        m.clearCustomEffects();
        m.setBasePotionData(new PotionData(PotionType.UNCRAFTABLE));
        int dur = s.type.isInstant() ? 1 : (int) s.ticks;
        m.addCustomEffect(new PotionEffect(s.type, dur, s.level - 1), true);
        m.setColor(s.type.getColor());
        String name = "&dPotion of " + pretty(s.type) + " " + roman(s.level);
        if (!s.type.isInstant()) name += " &7(" + time(s.ticks) + ")";
        m.setDisplayName(Items.color(name));
        PersistentDataContainer pdc = m.getPersistentDataContainer();
        pdc.set(kType, PersistentDataType.STRING, s.type.getKey().getKey());
        pdc.set(kLevel, PersistentDataType.INTEGER, s.level);
        pdc.set(kTicks, PersistentDataType.INTEGER, (int) s.ticks);
        it.setItemMeta(m);
    }

    /** Builds a potion directly (used by /warrior potion). Returns null for unknown effects. */
    public ItemStack create(String effectName, int level, long minutes) {
        PotionEffectType type = PotionEffectType.getByKey(NamespacedKey.minecraft(effectName.toLowerCase()));
        if (type == null) return null;
        ItemStack it = new ItemStack(Material.POTION);
        write(it, new State(type, level, minutes * 60L * 20L));
        return it;
    }

    private boolean canUpgrade(State s, Material ing) {
        if (s == null) return false;
        if (ing == Material.REDSTONE) return !s.type.isInstant() && s.ticks < Integer.MAX_VALUE;
        if (ing == Material.GLOWSTONE_DUST) return s.level < MAX_LEVEL;
        return false;
    }

    private void upgrade(State s, Material ing) {
        if (ing == Material.REDSTONE) s.ticks += REDSTONE_TICKS;
        else s.level++;
    }

    private boolean anyUpgradable(BrewerInventory inv) {
        ItemStack ing = inv.getIngredient();
        if (ing == null) return false;
        for (int i = 0; i < 3; i++) {
            if (canUpgrade(read(inv.getItem(i)), ing.getType())) return true;
        }
        return false;
    }

    @EventHandler
    public void onBrew(BrewEvent e) {
        if (anyUpgradable(e.getContents())) e.setCancelled(true);
    }

    @EventHandler
    public void onClick(InventoryClickEvent e) {
        if (e.getView().getTopInventory() instanceof BrewerInventory) {
            BrewerInventory bi = (BrewerInventory) e.getView().getTopInventory();
            plugin.getServer().getScheduler().runTask(plugin, () -> tryStart(bi));
        }
    }

    @EventHandler
    public void onDrag(InventoryDragEvent e) {
        if (e.getView().getTopInventory() instanceof BrewerInventory) {
            BrewerInventory bi = (BrewerInventory) e.getView().getTopInventory();
            plugin.getServer().getScheduler().runTask(plugin, () -> tryStart(bi));
        }
    }

    private void tryStart(BrewerInventory bi) {
        Location loc = bi.getLocation();
        if (loc == null || loc.getWorld() == null) return;
        final String key = loc.getWorld().getName() + ":" + loc.getBlockX() + ":" + loc.getBlockY() + ":" + loc.getBlockZ();
        if (active.containsKey(key) || !anyUpgradable(bi)) return;
        final Block block = loc.getBlock();
        BukkitRunnable task = new BukkitRunnable() {
            int t = 0;

            @Override
            public void run() {
                t += 10;
                if (!(block.getState() instanceof BrewingStand)) { stop(); return; }
                BrewerInventory inv = ((BrewingStand) block.getState()).getInventory();
                if (!anyUpgradable(inv)) { stop(); return; }
                if (t >= BREW_TICKS) {
                    finish(inv, block.getLocation());
                    stop();
                }
            }

            private void stop() {
                cancel();
                active.remove(key);
            }
        };
        active.put(key, task);
        task.runTaskTimer(plugin, 10L, 10L);
    }

    private void finish(BrewerInventory inv, Location loc) {
        ItemStack ing = inv.getIngredient();
        if (ing == null) return;
        boolean did = false;
        for (int i = 0; i < 3; i++) {
            ItemStack it = inv.getItem(i);
            State s = read(it);
            if (canUpgrade(s, ing.getType())) {
                upgrade(s, ing.getType());
                write(it, s);
                inv.setItem(i, it);
                did = true;
            }
        }
        if (!did) return;
        ing.setAmount(ing.getAmount() - 1);
        inv.setIngredient(ing.getAmount() <= 0 ? null : ing);
        loc.getWorld().playSound(loc, Sound.BLOCK_BREWING_STAND_BREW, 1f, 1f);
    }

    private static String pretty(PotionEffectType t) {
        StringBuilder sb = new StringBuilder();
        for (String w : t.getKey().getKey().split("_")) {
            if (sb.length() > 0) sb.append(' ');
            sb.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
        }
        return sb.toString();
    }

    private static String roman(int n) {
        int[] v = {100, 90, 50, 40, 10, 9, 5, 4, 1};
        String[] r = {"C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"};
        if (n >= 200) return "C" + roman(n - 100);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < v.length; i++) {
            while (n >= v[i]) { sb.append(r[i]); n -= v[i]; }
        }
        return sb.toString();
    }

    private static String time(long ticks) {
        long s = ticks / 20;
        if (s >= 3600) return (s / 3600) + "h " + ((s % 3600) / 60) + "m";
        return (s / 60) + ":" + String.format("%02d", s % 60);
    }
}
