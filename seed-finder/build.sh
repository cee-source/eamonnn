#!/bin/sh
# Fetches Cubiomes (MIT) into ./cubiomes and builds ./find and ./sanity. Needs curl + gcc.
set -e
cd "$(dirname "$0")"
B=https://raw.githubusercontent.com/Cubitect/cubiomes/master
mkdir -p cubiomes/tables
for f in biomes.h generator.h finders.h layers.h util.h noise.h biomenoise.h rng.h quadbase.h \
         biomes.c generator.c finders.c layers.c util.c noise.c biomenoise.c quadbase.c; do
  curl -sfL -o cubiomes/$f $B/$f
done
for t in btree18 btree19 btree192 btree20 btree21wd; do curl -sfL -o cubiomes/tables/$t.h $B/tables/$t.h; done
gcc -O3 -fwrapv -Icubiomes find.c cubiomes/*.c -o find -lm -pthread
gcc -O2 -fwrapv -Icubiomes sanity.c cubiomes/*.c -o sanity -lm -pthread
echo built
