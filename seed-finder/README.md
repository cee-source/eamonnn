# Seed finder for "Villagetown" (Minecraft 1.8 plains)

We want a world with a **huge flat plains** around where you spawn, so a mod can build a big walled village there.
This tool tries millions of random world seeds and checks the land around spawn, using the open-source
[Cubiomes](https://github.com/Cubitect/cubiomes) library (set to Minecraft 1.8 world generation).

## Honest result

* **The strict rule found nothing.** In 20 minutes (17.6 million seeds, 4 threads) no seed had a 300 x 300 block
  square of 100% plains around spawn. That is just very rare in 1.8.
* **So I ran a clearly-labelled looser search** (10 minutes, 8.0 million seeds): core square at least 95% plains,
  700 x 700 at least 60% plains, no ocean/river. Only 3 seeds passed, and they are only so-so (about 61-63% plains, not 70%).

| # | Seed (type this NUMBER) | Spawn x,z (estimate) | Plains % (700x700) | Nearest village x,z (distance) |
|---|---|---|---|---|
| 1 | `-746734549962951972` | 212, 256 | 60.7 | 48, 336 (182 blocks) |
| 2 | `1250863901513790135` | 192, 256 | 62.7 | none within 400 |
| 3 | `-8826032999207518890` | -16, 228 | 61.0 | none within 400 |

Only 3 seeds exist, not 10. Core is 95%+ plains, not 100%, so a few trees/hills may poke in.

## How to use a seed
1. New world -> **More World Options**.
2. Type the **number** (with the minus sign if it has one) into the seed box. Do **not** type words: words get turned into a number by Java `String.hashCode`, and the number is exact.
3. Leave world type on Default and keep **Generate Structures** on.

## How to check it in game (do this!)
1. Create the world with the seed. 2. Press **F3** and read `XYZ`. You should start near the spawn above (the spawn is an *estimate*, you may be some blocks off).
3. Walk to the village x,z in the table (look at XYZ as you go). If you find a village there, the seed works.

## UNVERIFIED (nobody has checked these in Eaglercraft yet)
* That Eaglercraft 1.8 makes the **same world** as Java 1.8.8 for the same seed.
* That the spawn is where we predict (the library's spawn is an estimate; the real spawn depends on grass blocks).
* That the village really appears at the predicted spot.
* What I did check: the build matches the Cubiomes README example (1.18 seed 262 has a mushroom biome at 0,0), and for 4 seeds in 1.8 mode, single-block biome lookups agree with area generation. I did **not** find independent 1.8 reference results to compare against.

## Rebuild it
```
./build.sh                       # downloads Cubiomes (not committed) and builds ./find and ./sanity
./find 20 4 results.txt          # minutes, threads, output file  (strict rule)
./find 10 4 loose.txt 0.95       # optional 4th number = loosened core fraction
```
Files: `find.c` (search), `sanity.c` (checks), `results.txt` (raw output), `build.sh`.
