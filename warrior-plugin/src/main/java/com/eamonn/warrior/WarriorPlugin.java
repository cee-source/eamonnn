package com.eamonn.warrior;

import org.bukkit.plugin.java.JavaPlugin;

public class WarriorPlugin extends JavaPlugin {
    private Players players;
    private Items items;
    private Quests quests;

    @Override
    public void onEnable() {
        players = new Players(this);
        items = new Items(this);
        quests = new Quests(items);
        getServer().getPluginManager().registerEvents(new WarriorListener(this), this);
        WarriorCommand cmd = new WarriorCommand(this);
        getCommand("warrior").setExecutor(cmd);
        getCommand("quest").setExecutor(cmd);
        getLogger().info("Warrior Diary enabled.");
    }

    @Override
    public void onDisable() {
        if (players != null) players.save();
    }

    public Players players() { return players; }
    public Items items() { return items; }
    public Quests quests() { return quests; }
}
