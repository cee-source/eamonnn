#!/bin/sh
# Runs every villagetown.js test and the redsteel.js test. Each one is a plain node script that throws or prints FAILED when something breaks.
cd "$(dirname "$0")" || exit 1
fail=0
for t in villagers housesim hallsim2 reloadtest ratetest radiustest autotest worldsim worldsim2 sentineltest realapitest gamesim redsteeltest dupes ground pack warriordiary damage pigmen probe banners brewing realm; do
  out=$(node "$t.js" 2>&1) && echo "ok      $t" || { echo "FAILED  $t"; echo "$out" | tail -8; fail=1; }
done
exit $fail
