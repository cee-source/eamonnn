#!/bin/bash
# fresh session with realm.js (loader) + redsteel.js (injected), then verify.js (first pass) and verify2.js (second pass)
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
for try in 1 2 3 4; do ./startbrowser.sh /tmp/prof_s6 >/dev/null; timeout 700 node boot.js realm.js > /tmp/boot_s6_$try.log 2>&1; grep -q 'world after' /tmp/boot_s6_$try.log && ! grep -q 'wait world fail' /tmp/boot_s6_$try.log && break; done
node inject.js redsteel.js; sleep 8
node verify.js > results/verify.log 2>&1
node verify2.js > results/verify2.log 2>&1
echo S6DONE
