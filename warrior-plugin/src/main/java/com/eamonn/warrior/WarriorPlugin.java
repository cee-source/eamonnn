package com.eamonn.warrior;

import org.bukkit.plugin.java.JavaPlugin;

public class WarriorPlugin extends JavaPlugin {
    private Players players;
    private Items items;
    private Quests quests;
    private Abilities abilities;
    private Alchemy alchemy;

    @Override
    public void onEnable() {
        players = new Players(this);
        items = new Items(this);
        quests = new Quests(items);
        abilities = new Abilities(players);
        getServer().getPluginManager().registerEvents((alchemy = new Alchemy(this)), this);
        getServer().getPluginManager().registerEvents(new WarriorListener(this), this);
        WarriorCommand cmd = new WarriorCommand(this);
        getCommand("warrior").setExecutor(cmd);
        getCommand("quest").setExecutor(cmd);
        getCommand("stats").setExecutor(cmd);
        getCommand("abilities").setExecutor(cmd);
        getCommand("ability").setExecutor(cmd);
        getLogger().info("Warrior Diary enabled.");
    }

    @Override
    public void onDisable() {
        if (players != null) players.save();
    }

    public Players players() { return players; }
    public Items items() { return items; }
    public Quests quests() { return quests; }
    public Abilities abilities() { return abilities; }
    public Alchemy alchemy() { return alchemy; }
}
