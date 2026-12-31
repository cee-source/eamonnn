#!/bin/bash
# fresh browser, boot a world with URL mods (retry on the "Downloading terrain" hang)
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
for try in 1 2 3 4; do ./startbrowser.sh /tmp/prof_brew >/dev/null; timeout 600 node bootu.js "$1" > /tmp/bootu_$try.log 2>&1; grep -q 'in world after' /tmp/bootu_$try.log && ! grep -q 'wait world fail' /tmp/bootu_$try.log && break; done; echo BOOTED $try
