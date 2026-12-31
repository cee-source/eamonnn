#!/bin/bash
# fresh browser, boot a world with the given mods (retry on hang)
export NODE_PATH=$(npm root -g); cd "$(dirname "$0")"
for try in 1 2 3 4; do ./startbrowser.sh /tmp/prof_brew >/dev/null; timeout 700 node boot.js "$1" > /tmp/boot_brew_$try.log 2>&1; grep -q 'world after' /tmp/boot_brew_$try.log && ! grep -q 'wait world fail' /tmp/boot_brew_$try.log && break; done; echo BOOTED
