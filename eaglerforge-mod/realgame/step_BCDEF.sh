cd /home/user/eamonnn/eaglerforge-mod/realgame
./fullrun2.sh B realm.js build "/realm build 8" "/realm size off"
./fullrun2.sh C realm.js build "/realm build 8"
INJECT=redsteel.js ./fullrun2.sh D realm.js build "/realm build 8"
./fullrun2.sh E redsteel.js idle 30
./fullrun2.sh F realm.js idle 30 "/realm off"
echo ALLDONE
