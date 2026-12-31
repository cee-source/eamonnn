#!/bin/bash
# Makes the Pi Zero create its own Wi-Fi network (a hotspot) so you can watch
# the video anywhere, with no router. Run once:  sudo ./hotspot.sh
# Then join Wi-Fi "PlaneCam" on your phone and open http://10.42.0.1:8000
#
#   sudo ./hotspot.sh          turn hotspot ON (and keep it on after reboot)
#   sudo ./hotspot.sh off      go back to normal home Wi-Fi
# Needs Raspberry Pi OS Bookworm (it uses NetworkManager / nmcli).
set -e
SSID="PlaneCam"
PASS="${PLANECAM_PASS:-flywings123}"   # change me: PLANECAM_PASS=mysecret sudo -E ./hotspot.sh
[ "$(id -u)" = 0 ] || { echo "Run with sudo"; exit 1; }

if [ "$1" = "off" ]; then
  nmcli connection modify Hotspot connection.autoconnect no 2>/dev/null || true
  nmcli connection down Hotspot 2>/dev/null || true
  echo "Hotspot off. Reboot or reconnect to your home Wi-Fi."
  exit 0
fi

nmcli connection delete Hotspot 2>/dev/null || true
nmcli device wifi hotspot ifname wlan0 con-name Hotspot ssid "$SSID" password "$PASS"
nmcli connection modify Hotspot connection.autoconnect yes connection.autoconnect-priority 100
echo "Hotspot '$SSID' is on. Join it, then open http://10.42.0.1:8000"
echo "WARNING: while the hotspot is on, the Pi is not on your home Wi-Fi (SSH over it won't work;"
echo "connect to the hotspot and ssh pi@10.42.0.1 instead)."
