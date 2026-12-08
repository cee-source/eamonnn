package com.eamonn.warrior;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import org.bukkit.attribute.Attribute;
import org.bukkit.attribute.AttributeModifier;
import org.bukkit.inventory.EquipmentSlot;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.enchantments.Enchantment;
import org.bukkit.inventory.ItemFlag;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.persistence.PersistentDataType;

public class Items {
    private final NamespacedKey key;
    private final Map<String, ItemStack> defs = new LinkedHashMap<>();

    public Items(WarriorPlugin plugin) {
        this.key = new NamespacedKey(plugin, "item_id");

        add("noob_blade", Material.WOODEN_SWORD, "&6Noob Blade",
            "Every warrior starts somewhere.", "sharpness:1");
        add("warrior_sword", Material.IRON_SWORD, "&bWarrior's Edge",
            "Earned by defending the village.", "sharpness:3");
        add("zombie_bane", Material.STONE_AXE, "&2Zombie Bane",
            "Deals double damage to zombies.", "sharpness:2");
        add("hero_pickaxe", Material.IRON_PICKAXE, "&eHero's Pickaxe",
            "Digs fast and never breaks.", "efficiency:4");
        add("village_shield", Material.SHIELD, "&9Village Shield",
            "Made to protect the village.");
        add("speed_boots", Material.LEATHER_BOOTS, "&aQuick Boots",
            "Light on your feet.", "feather_falling:4", "protection:2");
        add("healing_berry", Material.SWEET_BERRIES, "&dHealing Berry",
            "Eat it to heal fully.");
        add("redsteel_sword", Material.IRON_SWORD, "&cRedsteel Sword",
            "Forged from redsteel. 15 damage.", m -> {
                m.addAttributeModifier(Attribute.GENERIC_ATTACK_DAMAGE, new AttributeModifier(
                    UUID.nameUUIDFromBytes("warrior:redsteel_sword:damage".getBytes()),
                    "generic.attack_damage", 14.0, AttributeModifier.Operation.ADD_NUMBER, EquipmentSlot.HAND));
                m.addAttributeModifier(Attribute.GENERIC_ATTACK_SPEED, new AttributeModifier(
                    UUID.nameUUIDFromBytes("warrior:redsteel_sword:speed".getBytes()),
                    "generic.attack_speed", -2.4, AttributeModifier.Operation.ADD_NUMBER, EquipmentSlot.HAND));
                m.addItemFlags(ItemFlag.HIDE_ATTRIBUTES);
            });
    }

    private void add(String id, Material mat, String name, String lore, String... enchants) {
        add(id, mat, name, lore, null, enchants);
    }

    private void add(String id, Material mat, String name, String lore, Consumer<ItemMeta> extra, String... enchants) {
        ItemStack it = new ItemStack(mat);
        ItemMeta m = it.getItemMeta();
        m.setDisplayName(color(name));
        List<String> l = new ArrayList<>();
        l.add(color("&7" + lore));
        m.setLore(l);
        if (mat != Material.SWEET_BERRIES) m.setUnbreakable(true);
        m.addItemFlags(ItemFlag.HIDE_UNBREAKABLE);
        for (String e : enchants) {
            String[] p = e.split(":");
            Enchantment en = Enchantment.getByKey(NamespacedKey.minecraft(p[0]));
            if (en != null) m.addEnchant(en, Integer.parseInt(p[1]), true);
        }
        if (extra != null) extra.accept(m);
        m.getPersistentDataContainer().set(key, PersistentDataType.STRING, id);
        it.setItemMeta(m);
        defs.put(id, it);
    }

    public ItemStack create(String id) {
        ItemStack it = defs.get(id);
        return it == null ? null : it.clone();
    }

    public List<String> ids() {
        return Arrays.asList(defs.keySet().toArray(new String[0]));
    }

    public String idOf(ItemStack it) {
        if (it == null || !it.hasItemMeta()) return null;
        return it.getItemMeta().getPersistentDataContainer().get(key, PersistentDataType.STRING);
    }

    public static String color(String s) {
        return s.replace('&', '§');
    }
}
