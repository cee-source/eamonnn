#!/bin/bash
# Fix USB audio dropouts on Raspberry Pi
# Run once: sudo bash install_usb_audio_fix.sh

# 1. Tell kernel USB audio driver to use 1 packet per transfer (more reliable)
echo 'options snd-usb-audio nrpacks=1' > /etc/modprobe.d/snd-usb-audio.conf

# 2. Disable USB autosuspend permanently via udev
cat > /etc/udev/rules.d/99-usb-audio-nosuspend.rules << 'EOF'
SUBSYSTEM=="usb", ATTRS{idVendor}=="*", DRIVER=="snd-usb-audio", ACTION=="add", TEST=="power/autosuspend", ATTR{power/autosuspend}="-1"
SUBSYSTEM=="usb", ATTR{idVendor}=="*", ATTR{bInterfaceClass}=="01", ATTR{power/autosuspend}="-1"
EOF

# 3. Install the updated service file
cp /home/fussykitten12/eamonnn/bluefish.service /etc/systemd/system/bluefish.service
systemctl daemon-reload

echo "Done. Reboot for nrpacks=1 to take effect."
echo "The service already disables autosuspend at start without rebooting."
