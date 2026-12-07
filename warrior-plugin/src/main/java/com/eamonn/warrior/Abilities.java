package com.eamonn.warrior;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.bukkit.Material;
import org.bukkit.entity.Entity;
import org.bukkit.entity.LivingEntity;
import org.bukkit.entity.Player;
import org.bukkit.potion.PotionEffect;
import org.bukkit.potion.PotionEffectType;
import org.bukkit.util.Vector;

public class Abilities {
    public static class Ability {
        public final String id, name, desc;
        public final int level, cooldownSec;
        public final Material icon;

        Ability(String id, String name, String desc, int level, int cooldownSec, Material icon) {
            this.id = id;
            this.name = name;
            this.desc = desc;
            this.level = level;
            this.cooldownSec = cooldownSec;
            this.icon = icon;
        }
    }

    public static final List<Ability> ALL = List.of(
        new Ability("dash", "Dash", "Lunge forward.", 2, 8, Material.FEATHER),
        new Ability("heal", "Heal Pulse", "Restore 8 health.", 3, 30, Material.GOLDEN_APPLE),
        new Ability("slam", "Ground Slam", "Damage and launch nearby mobs.", 5, 25, Material.ANVIL),
        new Ability("rage", "Warrior Rage", "Strength and speed for 10 seconds.", 8, 60, Material.BLAZE_POWDER)
    );

    private final Players players;
    private final Map<UUID, Map<String, Long>> cooldowns = new HashMap<>();

    public Abilities(Players players) {
        this.players = players;
    }

    public static Ability find(String id) {
        for (Ability a : ALL) if (a.id.equalsIgnoreCase(id)) return a;
        return null;
    }

    public long remainingSec(Player p, Ability a) {
        Long end = cooldowns.getOrDefault(p.getUniqueId(), Map.of()).get(a.id);
        if (end == null) return 0;
        return Math.max(0, (end - System.currentTimeMillis() + 999) / 1000);
    }

    public void use(Player p, Ability a) {
        int lvl = players.get(p.getUniqueId()).level;
        if (lvl < a.level) {
            p.sendMessage(Items.color("&c" + a.name + " unlocks at level " + a.level + "."));
            return;
        }
        long left = remainingSec(p, a);
        if (left > 0) {
            p.sendMessage(Items.color("&c" + a.name + " is recharging: " + left + "s."));
            return;
        }
        switch (a.id) {
            case "dash": {
                Vector v = p.getLocation().getDirection().multiply(1.8);
                v.setY(Math.max(v.getY(), 0.3));
                p.setVelocity(v);
                break;
            }
            case "heal":
                p.setHealth(Math.min(p.getMaxHealth(), p.getHealth() + 8));
                break;
            case "slam":
                for (Entity e : p.getNearbyEntities(5, 3, 5)) {
                    if (e instanceof LivingEntity && !(e instanceof Player)) {
                        ((LivingEntity) e).damage(8, p);
                        e.setVelocity(new Vector(0, 0.7, 0));
                    }
                }
                break;
            case "rage":
                p.addPotionEffect(new PotionEffect(PotionEffectType.INCREASE_DAMAGE, 200, 1));
                p.addPotionEffect(new PotionEffect(PotionEffectType.SPEED, 200, 1));
                break;
            default:
                return;
        }
        cooldowns.computeIfAbsent(p.getUniqueId(), k -> new HashMap<>())
            .put(a.id, System.currentTimeMillis() + a.cooldownSec * 1000L);
        p.sendMessage(Items.color("&6" + a.name + "!"));
    }
}
