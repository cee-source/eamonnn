package com.eamonn.warrior;

import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import org.bukkit.configuration.file.YamlConfiguration;

public class Players {
    public static class Data {
        public int level = 1;
        public int xp = 0;
        public int questIndex = 0;
        public int progress = 0;
        public int kills = 0;
    }

    private final WarriorPlugin plugin;
    private final File file;
    private final YamlConfiguration yaml;
    private final Map<UUID, Data> cache = new HashMap<>();

    public Players(WarriorPlugin plugin) {
        this.plugin = plugin;
        plugin.getDataFolder().mkdirs();
        this.file = new File(plugin.getDataFolder(), "players.yml");
        this.yaml = YamlConfiguration.loadConfiguration(file);
    }

    public boolean isKnown(UUID id) {
        return cache.containsKey(id) || yaml.contains(id.toString());
    }

    public Data get(UUID id) {
        return cache.computeIfAbsent(id, k -> {
            Data d = new Data();
            String p = k.toString() + ".";
            d.level = yaml.getInt(p + "level", 1);
            d.xp = yaml.getInt(p + "xp", 0);
            d.questIndex = yaml.getInt(p + "quest", 0);
            d.progress = yaml.getInt(p + "progress", 0);
            d.kills = yaml.getInt(p + "kills", 0);
            return d;
        });
    }

    public static int xpNeeded(int level) {
        return 50 * level;
    }

    /** Adds xp and returns how many levels were gained. */
    public int addXp(UUID id, int amount) {
        Data d = get(id);
        d.xp += amount;
        int gained = 0;
        while (d.xp >= xpNeeded(d.level)) {
            d.xp -= xpNeeded(d.level);
            d.level++;
            gained++;
        }
        return gained;
    }

    public void save() {
        for (Map.Entry<UUID, Data> e : cache.entrySet()) {
            String p = e.getKey().toString() + ".";
            yaml.set(p + "level", e.getValue().level);
            yaml.set(p + "xp", e.getValue().xp);
            yaml.set(p + "quest", e.getValue().questIndex);
            yaml.set(p + "progress", e.getValue().progress);
            yaml.set(p + "kills", e.getValue().kills);
        }
        try {
            yaml.save(file);
        } catch (IOException ex) {
            plugin.getLogger().warning("Could not save players.yml: " + ex.getMessage());
        }
    }
}
