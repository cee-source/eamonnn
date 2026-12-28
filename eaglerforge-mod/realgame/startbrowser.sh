#!/bin/bash
# usage: startbrowser.sh <profiledir>   -> starts headless chromium with software WebGL on CDP port 9222 (kills an old one)
pkill -f 'remote-debugging-port=9222' 2>/dev/null; sleep 1
rm -rf "$1"; mkdir -p "$1"
EXE=$(NODE_PATH=$(npm root -g) node -e "console.log(require('playwright').chromium.executablePath())")
nohup "$EXE" --headless=new --no-sandbox --remote-debugging-port=9222 --user-data-dir="$1" --window-size=800,450 \
  --use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist --enable-webgl --use-gl=angle \
  --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows \
  about:blank >/tmp/chrome.log 2>&1 &
sleep 3; curl -s localhost:9222/json/version | head -3
