#!/bin/bash
# usage: [INJECT=redsteel.js] fullrun2.sh <name> "<mods comma list or empty>" <run.js args...>
# fresh browser profile (fresh localStorage + IndexedDB) -> boot game and create a world (retried: ~1 boot in 3 hangs forever on "Downloading terrain") -> run.js
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
NAME=$1; MODS=$2; shift 2
for try in 1 2 3 4; do
  ./startbrowser.sh /tmp/prof_$NAME >/dev/null
  timeout 700 node boot.js "$MODS" > /tmp/boot_${NAME}_$try.log 2>&1; OUT=$(grep -E 'world after|wait world fail' /tmp/boot_${NAME}_$try.log)
  echo "boot try $try: $OUT"
  if echo "$OUT" | grep -q 'world after' && ! echo "$OUT" | grep -q 'wait world fail'; then break; fi
done
node run.js "$NAME" "$@"
