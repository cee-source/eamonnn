package com.eamonn.warrior;

import java.util.List;
import org.bukkit.entity.EntityType;

public class Quests {
    public static class Quest {
        public final String name, story, rewardItem;
        public final EntityType target;
        public final int amount, xp;

        Quest(String name, String story, EntityType target, int amount, String rewardItem, int xp) {
            this.name = name;
            this.story = story;
            this.target = target;
            this.amount = amount;
            this.rewardItem = rewardItem;
            this.xp = xp;
        }
    }

    private final List<Quest> list = List.of(
        new Quest("Defend the Village",
            "Zombies are shuffling toward the houses. Stop them before sunrise!",
            EntityType.ZOMBIE, 5, "warrior_sword", 60),
        new Quest("Bone Collector",
            "Skeletons are firing arrows from the hills. Take them down.",
            EntityType.SKELETON, 5, "village_shield", 80),
        new Quest("Spider Trouble",
            "Giant spiders are crawling over the roofs. Clear them out.",
            EntityType.SPIDER, 5, "zombie_bane", 100),
        new Quest("Creeper Menace",
            "Something is hissing near the farm. Handle the creepers, carefully.",
            EntityType.CREEPER, 3, "speed_boots", 120)
    );

    public Quests(Items items) {
        for (Quest q : list) {
            if (items.create(q.rewardItem) == null) {
                throw new IllegalStateException("Unknown reward item " + q.rewardItem);
            }
        }
    }

    public int count() { return list.size(); }
    public Quest get(int i) { return list.get(i); }
    public boolean allDone(int i) { return i >= list.size(); }
}
