#!/bin/sh
# Start the Paper server. Run from inside the server folder: sh start.sh
# Needs Java 17 or newer (EaglerXServer README). Check with: java -version
cd "$(dirname "$0")" || exit 1
set -- paper-1.20.4-*.jar
if [ ! -f "$1" ]; then
  echo "No paper-1.20.4-*.jar found in this folder. See SETUP.md step 3."
  exit 1
fi
exec java -Xmx2G -jar "$1" nogui
