# Diary of an 8-Bit Warrior, book 2 (From Seeds to Swords): notes for a mod

Source: fan wiki pages on aetherian.fandom.com: "Diary of an 8-Bit Warrior: From Seeds to Swords", the series page
"Diary of an 8-Bit Warrior", and the linked pages for Jello, Breeze, Pebble, Drill, Emerald, Ophelia, Urkk Doomwhip and
the Wimpy Villager page. Everything below is paraphrased in my own words; nothing is copied from the novel or the wiki.
This is about the real novels, not the graphic novel.

## What the page is (and is not)

- **Which page is book 2.** The wiki page "Diary of an 8-Bit Warrior: From Seeds to Swords" says it is **"the second book"** of
  the series. The series page lists the books in order and puts *From Seeds to Swords* at **#2**, right after the first
  paperback and before *Crafting Alliances* (#3). The book page's own infobox also names the first paperback as "previous" and
  *Crafting Alliances* as "next". I used this page as book 2. The Drill page agrees, citing it as "8bw2".
- **Which e-books it covers.** The page says the paperback (published 16 Aug 2016, illustrated by Saboten) is a compilation of
  **the 4th, 5th and 6th Wimpy Villager e-books (WV4, WV5, WV6)**.
- **Numbering inconsistency to know about.** My book 1 notes (diary-1-notes.md, taken from the book 1 wiki page) say book 1
  covers WV1-WV4. This book 2 page says it starts at WV4. So the wiki gives WV4 to both books. The WV4 text on the book 2 page
  picks up right after the "squeak" cliffhanger that ended book 1, so I treat WV4's opening as the hand-over point and take
  the wiki's word that book 2 owns WV4. I did not re-open the book 1 page this session, so I cannot say what it claims now.
  The series page also says 9 books exist and that the e-book saga has 16.5 numbered parts.
- **There is NO chapter list.** The page has no chapter titles or numbers. What it actually has: a character list, a synopsis
  in three collapsible blocks (one per e-book: WV4, WV5, WV6), and two trivia lines. WV5 and WV6 are long single paragraphs, so
  I split them into "beats" in the order the wiki tells them. The beat labels (A, B...) are mine; the events are the wiki's.
  Nothing is invented beyond them.
- The paperback is the shortest of the series (about 180 pages, per the trivia).
- Wiki limits: the synopsis is fan-written and uneven (names are spelled several ways, e.g. Urk / Urkk, Doomwhip / Doomwhipp;
  "Emerald" appears in the WV6 text but not in the page's character list). Later-book facts on the linked pages are kept out of
  the beats and listed at the end.

**Character list the page gives:** Runt, Stump, Max, Pebble, Razberry, Breeze, Ophelia, Jello, Rock, Donkey, Sap. The synopsis
never mentions Ophelia, Rock, Donkey, Sap or Razberry, so I give them no beats.

---

## Section 1: Wimpy Villager 4 (WV4) - the squeak and the baby slime

**Paraphrase:** Runt explains he stopped the last book because he dropped his quill when he heard a squeak. He digs through the
wall and finds a tiny baby slime that just shivers instead of attacking. He thinks of killing it, then keeps it as a pet and calls it Jello.

- **Characters:** Runt, Jello
- **Places:** Runt's house / the Monster Box built against it
- **Creatures/mobs:** a tiny slime (Jello)
- **Items/gear:** Monster Box (from book 1); Jello's name comes from an Earth food Steve mentioned (Jello page)
- **Rules or mechanics:** a mob that does not attack can be spared and kept as a pet
- **Mod ideas:**
  - Re-use book 1 Jello quest as the opener: `/summon Slime ~ ~ ~ {CustomName:"Jello",Size:0}`; spare it, pet follows.
    Reuses: Jello, Monster Box, chat story text.
  - Chat intro text recapping the cliffhanger and "naming" Jello.

## Section 2: Wimpy Villager 5 (WV5) - beats in the wiki's order

### 2A. Pebble's gang gets worse; Runt and Max team up
**Paraphrase:** Pebble's crew bully harder: tearing record books and beating up Runt, Max, Stump and anyone who will not show
respect. They nearly reach Runt's diary until Urf happens by. Runt and Max plan to get rid of them and earn enough emeralds for a new record book.

- **Characters:** Runt, Max, Stump, Pebble (and his crew), Urf
- **Places:** school
- **Creatures/mobs:** none listed
- **Items/gear:** record book; Runt's diary
- **Rules or mechanics:** bullying hurts a student's standing; record books are needed for school records
- **Mod ideas:**
  - Rival-gang chat events: a "Pebble" villager `/summon Villager ~ ~ ~ {CustomName:"Pebble"}` who taunts the player when rank drops.
  - Quest: earn a set number of emeralds to "buy a record book" (`/give @p book 1`). Reuses: rank board, named cast, trading.

### 2B. The Enderman rumor and the bottle stand
**Paraphrase:** Max starts a rumor about a swimming-mad Enderman who will pay 500 emeralds for a stack of water-resistance
potions. While Runt gathers sand at the park, a blue-haired girl, Breeze, asks to hang out; he says no and she runs off upset. The
boys sell bottles at 7 emeralds a stack, until Pebble opens a rival stand and undercuts them down to free.

- **Characters:** Runt, Max, Stump, Breeze, Pebble
- **Places:** the local park, the boys' stand, Pebble's stand
- **Creatures/mobs:** the rumored Enderman (a rumor, not a real visitor)
- **Items/gear:** sand, glass bottles, potion of water resistance (fake demand)
- **Rules or mechanics:** rumors drive demand; price war; undercutting
- **Mod ideas:**
  - **Bottle-stand trading mini-game:** player sells bottles to villagers at a price; a rival price drops each minute; chat shows
    profit. `/give @p glass_bottle 8`, rewards `/give @p emerald 7`. Reuses: Leaf trading test, level points.
  - Breeze cameo: a villager "Breeze" in the park offers a friendly chat; choosing "no" costs a small friendship score.

### 2C. The Brew-off and the Rocket Potion
**Paraphrase:** Runt challenges Pebble to a Brew-off over potions of leaping. Stump fetches glowstone to cheat, but Jello eats
some and turns it into "fermented glowstone". The resulting potion launches the drinker over 70 blocks into the air. Runt drinks it,
sees what looks like a large mob in the forest through the clouds, and lands in the town well. Their stock sells out and they have 21 emeralds spare.

- **Characters:** Runt, Stump, Pebble, Jello
- **Places:** Runt's house, the town well, the forest seen from the air
- **Creatures/mobs:** Jello; a large unseen crowd of mobs
- **Items/gear:** glowstone, fermented glowstone, Rocket Potion, potion of leaping
- **Rules or mechanics:** feeding Jello glowstone makes fermented glowstone; the potion lifts you 70+ blocks
- **Mod ideas:**
  - **Rocket potion item:** `/give @p potion 1` as a prop, then on a key press run a high `jump_boost` plus `resistance` to survive the
    landing (e.g. `/effect @p jump_boost 4 20`, `/effect @p resistance 15 4`; amplifier and fall damage must be tested in 1.8).
    Cannot add a new potion type; the key press fakes it.
  - **Feed Jello glowstone:** poll the inventory for glowstone_dust and Jello nearby; consume and give "Fermented Glowstone"
    (`/give @p glowstone_dust 1 0 {display:{Name:"Fermented Glowstone"}}`). Reuses: Jello, Monster Box, vocation (crafter) perks.
  - **Brew-off contest:** timed quest to hold N potions; wins points on the rank board.

### 2D. Brio questions Runt
**Paraphrase:** Next day, men in black robes and sunglasses shadow Runt at school and bring him to an interrogation room. Their
leader, Brio, grills him on how he brewed the potion down to which hand and the weather. Runt tells what he saw in the woods and Brio waves it off.

- **Characters:** Runt, Brio (and his men in black)
- **Places:** school, interrogation room
- **Creatures/mobs:** none
- **Items/gear:** Rocket Potion (subject of the questions)
- **Rules or mechanics:** adults treat the potion as important; Runt keeps quiet or shares information
- **Mod ideas:**
  - **Interrogation screen (HTML):** a multiple-choice quiz of questions about the potion; answers affect a "trust" score.
  - Brio as a one-word villager `/summon Villager ~ ~ ~ {CustomName:"Brio"}`. Reuses: named cast, level system.

### 2E. Steve quits; Drill arrives; four dreams
**Paraphrase:** Steve quits as combat teacher because of Urf's constant bullying, and instead of rehiring Urf the school gets Drill, who runs a
harsh regimen of laps, push-ups and dummy-hitting in pairs and has rage outbursts. That night Runt has four dreams: Steve shows a vending machine; a wither skeleton on a lava island begs for help and Runt refuses;
three messengers (Skyler, Kadie, Ben) from Notch warn that "they" are coming out of the trees; and a Steve-like man with glowing white eyes says he'll come for him.

- **Characters:** Steve, Urf, Drill, Runt, Skyler, Kadie, Ben, a Steve-lookalike
- **Places:** the combat field, Runt's dreams (a house, a lava island)
- **Creatures/mobs:** wither skeleton (dream)
- **Items/gear:** the "vending machine" (Steve's invention)
- **Rules or mechanics:** Drill's training in pairs; Notch's messengers send warnings through dreams
- **Mod ideas:**
  - **Drill's boot camp** as an upgrade of the book 1 combat class: laps (reach a coordinate line twice), 500 swings counted via
    attack events or a kill target, finishing with pushups = a short `/effect @p slowness 5 1` penalty. Reuses: Steve's class, level system.
  - **Vending machine:** a small `/setblock` machine (dispenser/chest) with a key press that spends emeralds for a `/give` item.
  - **Dream sequence:** chat-only cutscene, four short lines at night; optional `/effect @p nausea 5` for effect.

### 2F. Sneaking out to the forest
**Paraphrase:** Runt tells Max his dreams. Max suggests investigating the forest. They use invisibility potions to slip out of the village, find that
mobs built the new forest, and are chased back by a huge mob that comes out.

- **Characters:** Runt, Max
- **Places:** Villagetown wall, the forest
- **Creatures/mobs:** a large mob group
- **Items/gear:** potions of invisibility
- **Rules or mechanics:** invisibility lets you pass the wall unseen
- **Mod ideas:**
  - **Sneak mission:** `/effect @p invisibility 60 1`, walk N blocks outside the wall while the script polls nearby entities; on
    contact, spawn a few zombies behind the player (`/summon Zombie ~5 ~ ~`) and print "run back".
  - Reuses: named cast (Max companion), Monster Box for the mob wave.

## Section 3: Wimpy Villager 6 (WV6) - beats in the wiki's order

### 3A. The library and "Legendary Mobs of Minecraftia"
**Paraphrase:** Runt and Max read a green dusty book of boss monsters (Obsidian Golem damaged only by diamond pickaxe; Screaming Cow whose
scream gives wither). They find Urkk Doomwhip: a huge zombie pigman in wither-skeleton-bone armor with a fishing rod and the ability to throw creepers, nicknamed the Creeper Express. Stump doubts it is what they saw.

- **Characters:** Runt, Max, Stump, Urkk Doomwhip
- **Places:** the library
- **Creatures/mobs:** Obsidian Golem, Screaming Cow, Urkk (zombie pigman boss)
- **Items/gear:** the book "Legendary Mobs of Minecraftia"; Urkk's fishing rod (Sharpness VII, Pulling II)
- **Rules or mechanics:** boss weaknesses (Obsidian Golem: diamond pickaxe only; Screaming Cow: wither effect)
- **Mod ideas:**
  - **Bestiary screen (HTML):** a "Legendary Mobs" page listing bosses and their tips; unlocks entries as the player meets mobs.
  - Reuses: HTML screens, key shortcut (like the B rank board).

### 3B. The first attack on the village
**Paraphrase:** An explosion starts the first major attack. The mobs wear leather helmets so they do not burn in daylight and use "creeper
sandwich" and "zombie shuffle" tactics. Runt, Stump and Max kill their first mobs; Pebble slays many; Emerald and Pebble get Hero Shroud cloaks with Fire Protection II.

- **Characters:** Runt, Stump, Max, Pebble, Emerald, Drill (commander per Drill's page)
- **Places:** Villagetown
- **Creatures/mobs:** zombies, skeletons, creepers wearing leather helmets
- **Items/gear:** leather helmets, Hero Shroud cloaks (Fire Protection II)
- **Rules or mechanics:** helmeted mobs do not burn; formations: creeper sandwich, zombie shuffle
- **Mod ideas:**
  - **Wave defence:** 3 waves with `/summon Zombie ~4 ~ ~ {Equipment:[{},{},{},{},{id:"leather_helmet",Count:1}]}` (1.8 uses Equipment, slot 5 = head; about 80 chars, test in game). Count kills with the entity poll. Reuses: Monster Box, combat class, level system.
  - **Hero Shroud reward:** `/give @p leather_chestplate 1 0 {display:{Name:"Hero Shroud"},ench:[{id:1,lvl:2}]}`
    (a chestplate stands in for the cloak; no new item models).

### 3C. Combat unit and the second attack on Urkk
**Paraphrase:** Drill puts Runt in a unit with Emerald, Urf and Breeze. In the second attack Urkk targets Runt and almost kills him;
Breeze shoots him and is then hooked and punched far away. Jello arrives and distracts Urkk, and Runt plants a brown mushroom, uses bone meal to lift Urkk 5 blocks (he fears heights),
and blows him up with TNT. Runt is left with half a heart and faints.

- **Characters:** Runt, Emerald, Urf, Breeze, Drill, Jello, Urkk
- **Places:** Villagetown, the school (the unit defends it)
- **Creatures/mobs:** Urkk (boss), Jello; thrown creepers
- **Items/gear:** brown mushroom, bone meal, TNT, bow (Breeze), blue fireworks (Drill gives Emerald, per Drill's page)
- **Rules or mechanics:** Urkk fears heights of 5 blocks or more; boss hook and creeper throws; combat units of four
- **Mod ideas:**
  - **Urkk boss fight (the big one):** `/summon PigZombie ~ ~ ~ {CustomName:"Urkk"}`; give a fishing rod, bow and TNT as the arena kit.
    Finisher: poll Urkk's health, on a key press `/summon PrimedTNT ~ ~ ~ {Fuse:40}`. Cannot change his AI, so Urkk will not really fear heights;
    the script only narrates and rewards. Reuses: named cast, Monster Box, Jello, combat class.
  - **Four-person unit:** `/cast` named villagers Breeze, Emerald, Urf; chat lines as they "fight".
  - **Half a heart:** after the win, chat "half a heart" and a short `/effect @p regeneration 10 2`.

### 3D. Aftermath and the school ranking surprise
**Paraphrase:** Runt survives, mostly thanks to Breeze, and decides she isn't so bad. She shows her record book: she has been the top
student all along at level 98. The village agrees there can be no more wall breaches; the crazier the mobs, the crazier the defences.

- **Characters:** Runt, Breeze
- **Places:** Villagetown (the wall)
- **Creatures/mobs:** none
- **Items/gear:** Breeze's record book
- **Rules or mechanics:** levels shown in record books; Breeze is level 98; the village raises defences after each attack
- **Mod ideas:**
  - **Rank board twist:** add a hidden "Breeze" row at level 98 above everyone; the player's level climbs toward it. Reuses: school rank board.
  - **Wall upgrade quest:** build/repair a wall segment with `/fill` as the reward for winning.

## Section 4: Trivia (wiki)

- The paperback is just over 180 pages, the shortest of the series.
- It is the first book to show female villagers with hair and smaller noses, because the e-book screenshots only used a custom skin mod from WV4.
- **Mod ideas:** none needed (cosmetic).

---

## Later-book spoilers on the linked pages (NOT book 2; keep out of the first build)

Brio is really an elf in disguise (Ezael Stormblood) and Breeze is a Dusk Elf (Alyss Nightcrest) with Brio as father figure;
Urf betrays the village to Herobrine and slips a confusion potion to Pebble, who is later exiled and meets S; Herobrine; Emerald's bard
class; Ophelia leading Team All Girls and dating Stump; classes and abilities (Analyze Monster, Dash and others); Jello knowing Ancient Tongue
and Batwing; the village's destruction; Drill's later appearances; other books' places (Owl's Reach, Aetheria).

---

## Suggested build order (easiest first, 8 features)

1. **Story text in chat** - WV4 hook, WV5 and WV6 beats printed by day; Jello intro. Pure print code (reuse book 1 diary).
2. **Breeze at level 98 on the rank board** - add one hidden top row to the existing rank board. Reuses: rank board.
3. **Named cast refresh** - `/cast` more one-word villagers: Breeze, Drill, Brio, Pebble, Emerald, Urf. Reuses: `/cast`.
4. **Legendary Mobs bestiary** - HTML screen on a key press listing the bosses, unlocked as met.
5. **Rocket Potion** - give a bottle, fermented glowstone from Jello's quest, and a key-press jump boost with fall protection.
6. **Bottle-stand trading game** - rival undercuts price; reuses the Leaf trading test.
7. **Drill's boot camp + first attack wave** - extends the combat class with laps, a kill target and leather-helmet zombies; Hero Shroud reward.
8. **Urkk boss fight** - named PigZombie, a 4-person unit, TNT finisher and "half a heart" ending.
