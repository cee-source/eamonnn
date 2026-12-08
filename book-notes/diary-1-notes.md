# Diary of an 8-Bit Warrior, book 1: notes for a mod

Source: the fan wiki page "Diary of an 8-Bit Warrior (book)" on aetherian.fandom.com, plus its linked
character and place pages (Runt, Stump, Max, Razberry, Steve, Mike, The Mayor, Urf, Leaf, Brio, Jello,
Villagetown, series page). All text below is paraphrased; nothing is copied from the novel.

## What the page is (and is not)

- **There is NO chapter list.** The wiki page is a stub. It has only: an official blurb, a three-paragraph
  summary, an appearances list, trivia and image galleries. So the "sections" below are those summary beats,
  labelled as such. Nothing is invented beyond what the wiki lists.
- **Book number.** The page says this paperback is the first book of the series and is a compilation of the
  first four original Wimpy Villager e-books (WV1-WV4). So the user's "book 1" is the paperback
  *Diary of an 8-Bit Warrior* (2016), which is e-books 1-4 combined, not a single e-book.
- The page says the book spans 46 days.
- Wiki limits: the summary is short and covers only part of the story; the wiki also mixes in facts from later books
  (see "Later-book spoilers" at the end), which I keep out of the beats.

---

## Section 1: Official description (wiki blurb)

**Paraphrase:** Runt, a 12-year-old villager, must pick a vocation (farmer, crafter or miner) at the
Minecraftia school, but he wants to be a warrior like Steve. The five best students of the year get warrior training.

- **Characters:** Runt, Steve
- **Places:** Minecraftia school (Villagetown)
- **Creatures/mobs:** none listed
- **Items/gear:** none listed
- **Rules or mechanics:** vocation choice (farmer / crafter / miner); only the top 5 students may train as warriors
- **Mod ideas:**
  - Start screen (HTML) where the player picks a vocation; warrior is locked until rank 5 or better.
  - Chat intro text with the premise.

## Section 2: Summary beat A - the diary starts, school begins, early tests go badly

**Paraphrase:** Runt begins his diary, introduces his best friend Stump and the rest of the cast, turns twelve, and
starts school the next day. The class then fails its first few tests badly. (Trivia on the page names a
trading test and a mining test; see below.)

- **Characters:** Runt, Stump, Max, Razberry (Max's best friend)
- **Places:** Villagetown, the school
- **Creatures/mobs:** none listed
- **Items/gear:** 1 iron ingot Runt is saving for a sword (trivia); a diamond pickaxe with Efficiency II
- **Rules or mechanics:**
  - School tests are scored and ranked; top 5 become warriors.
  - Trading test: Runt and Stump gain about 50 iron ingots by outwitting the blacksmith Leaf (per trivia).
  - Mining test: Max and Razberry sabotage Runt by planting a diamond pickaxe in his inventory (Razberry page).
- **Mod ideas:**
  - **Level system = school ranking.** Points for each test; show a rank board (HTML screen) with Runt, Stump, Max, Razberry.
  - **Trading test quest:** talk to Leaf (named villager), reach an emerald/iron target, get a reward.
    `/summon Villager ~ ~ ~ {CustomName:"Leaf"}` (46 chars). Reward: `/give @p iron_ingot 50`.
  - **Mining test quest:** mine N stone/iron within a time limit; the script counts blocks.
  - Rival Max: chat taunts when the player's rank drops.

## Section 3: Summary beat B - Steve and Mike are raided and become combat teachers

**Paraphrase:** Steve and Mike are raided; Steve is killed by mobs and respawns, then both come to the village.
Runt persuades the Mayor and Elders to hire them as combat teachers, because elder Urf is a hopeless fighter.

- **Characters:** Steve, Mike, The Mayor, the Elders, Urf, Runt
- **Places:** Villagetown town hall / school (combat class)
- **Creatures/mobs:** raiding mobs (zombies, per wiki's general descriptions); not named in the summary
- **Items/gear:** a stick (Urf "almost" killed a zombie with one); wooden sword (Steve later fights well with a wooden sword and leather tunic)
- **Rules or mechanics:**
  - Combat score (Urf's is only 7, per his page).
  - Steve respawns at his bed with no items or levels.
  - The Mayor announces the top 5 students may become warriors, in answer to mob raids.
- **Mod ideas:**
  - **Combat class quest:** teacher NPC "Steve" gives a stick/wooden sword; defeat 5 zombies to pass.
    `/summon Villager ~ ~ ~ {CustomName:"Steve"}` and `/give @p wooden_sword 1`.
  - **Urf as a joke trainer:** chat dialogue only, plus a single weak zombie via `/summon Zombie ~2 ~ ~` .
  - **Respawn story beat:** on death, chat line "Steve respawned without his stuff"; apply `/effect @p resistance 5 1`.

## Section 4: Summary beat C - Steve and Mike quit, the iron golem, the Monster Box

**Paraphrase:** Steve and Mike quit teaching to craft Earth food. Steve, discouraged, programs an iron golem to craft
food, but it does nothing because it has no crafting score. Runt builds a "Monster Box" to spawn mobs for class;
the summary ends with a noise coming from it.

- **Characters:** Steve, Mike, Runt, (Jello, the slime pet born from the box, per its page)
- **Places:** Runt's house (the Monster Box is built against it); Steve's and Mike's houses
- **Creatures/mobs:** iron golem, slime (Jello)
- **Items/gear:** Monster Box (mob spawner-style box), Earth food (e.g. cake/pizza idea)
- **Rules or mechanics:** crafting score (a skill number gating what a character can craft); trap houses (Mike's has a dispenser that pours lava)
- **Mod ideas:**
  - **Monster Box:** build a 5x5 glass-and-stone box with `/fill` (e.g. `/fill ~ ~ ~ ~4 ~3 ~4 stone` then hollow with air);
    a key press spawns a mob inside (`/summon Slime ~2 ~1 ~2`). Practice-arena feature.
  - **Jello quest:** the small slime is hostile-looking but friendly; spare it, then give a reward. Spawn with
    `/summon Slime ~ ~ ~ {CustomName:"Jello",Size:0}` (49 chars).
  - **Crafting score:** a number in the level system; below 10 you cannot "craft" a quest reward.
  - **Food quest:** give `/give @p cake 1` once the player turns in the right items.

## Section 5: Appearances list (wiki)

- **Characters listed:** Runt, Stump, Max, Razberry, Steve, Mike, the Elders (mentioned): the Mayor, Urf.
- **Other people on linked pages (appear in the era, not in the summary):** Leaf (blacksmith). Brio, Jello, and
  Pebble are named on pages as appearing later or in other books; do not assume they are in book 1.
- **Mod ideas:** use this as the cast list for named villagers.

## Section 6: Trivia (wiki)

- Runt is poor and has one iron ingot; the trading test brings 50 ingots; the wiki wonders why he did not forge a sword (the school may keep the winnings).
- Book 1 spans 46 days.
- **Rules or mechanics idea:** a 46-day calendar. **Mod ideas:** a day counter in chat; story events fire on set days.

---

## Reference data from linked pages (for names and flavour)

- **Villagetown:** large walled village, many shops; Steve helped build the wall; trades are hard to scam.
- **Runt:** age 12, villager, green eyes, brown monobrow, wants to be a warrior.
- **Stump:** best friend, from a baker family, likes heavy gear; keeps a journal.
- **Max:** bookish rival, glasses, white robe; later joins Runt's team.
- **Razberry:** Max's best friend; helps with scores later.
- **Mike:** human from Earth, trapped a farmer in a hole in a trade dispute, was jailed, then taught combat for his release.
- **The Mayor:** head Elder, red robe, strict but fair.

## Later-book spoilers on the same pages (NOT book 1; do not build first)

Brio (headmaster, elf in disguise), Pebble, Herobrine, Urf's betrayal, battles of Villagetown, rocket potion,
classes and abilities such as Analyze Monster. They come from later books.

---

## Suggested build order (easiest first)

1. **Story text in chat** - intro, diary entries by day (46-day counter). Pure print code.
2. **Level / school rank system** - score, rank 1-5 for warrior eligibility, rank board HTML screen with key shortcut.
3. **Named villager cast** - `/summon` Steve, Mike, Leaf, Urf, Max, Stump with custom names.
4. **Trading test quest** - talk to Leaf, reach target, reward with `/give`.
5. **Combat class quest** - Steve gives a wooden sword; defeat zombies; level up.
6. **Monster Box** - small `/fill` arena and a key press that spawns practice mobs.
7. **Mining test quest** - block-count challenge with Max's sabotage twist (extra item or `/effect @p mining_fatigue 20`).
8. **Jello pet quest** - spare a tiny slime and unlock a reward; optional ending cliffhanger "noise from the box".
