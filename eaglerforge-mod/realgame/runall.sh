#!/bin/bash
# Runs A-F from scratch (fresh browser profile each). ~1 hour in this sandbox. Needs the patched game at /tmp/patched/processed.html served on :8000
# (cd /tmp/patched && python3 -m http.server 8000).  A and cmdA need no mods:  ./fullrun2.sh A "" idle 30 ; then  node cmdtest.js cmdA
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
./fullrun2.sh A "" idle 30 && node cmdtest.js cmdA
./fullrun2.sh B realm.js build "/realm build 8" "/realm size off"
./fullrun2.sh C realm.js build "/realm build 8"
INJECT=redsteel.js ./fullrun2.sh D realm.js build "/realm build 8"      # realm.js from the loader, redsteel.js injected into the running page
node verify.js > results/verify.log 2>&1                                # step 6 (needs both mods in the page)
./fullrun2.sh E redsteel.js idle 30
./fullrun2.sh F realm.js idle 30 "/realm off"
echo ALLDONE
