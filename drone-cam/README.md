# Drone Cam (Pi Zero 2 W)

The Pi Zero serves its own live video page. No other computer needed.

## Setup (one time)
1. Flash **Raspberry Pi OS Lite (64-bit, Bookworm)** with Raspberry Pi Imager.
   In the settings: hostname `dronecam`, your Wi-Fi, enable SSH, set a user (`pi`).
2. Plug in the camera (Zero uses the narrow ribbon cable), boot, then:
   ```
   ssh pi@dronecam.local
   sudo apt update && sudo apt install -y python3-picamera2
   mkdir -p ~/drone-cam   # copy server.py into it (scp or git clone)
   rpicam-hello --list-cameras     # should list your camera
   python3 ~/drone-cam/server.py
   ```
3. On a phone or laptop on the same Wi-Fi open **http://dronecam.local:8000**
   (or `http://<its-ip>:8000`; find the IP with `hostname -I`).

## Start on boot
```
sudo cp ~/drone-cam/dronecam.service /etc/systemd/system/
sudo systemctl enable --now dronecam
```
(Edit the `User=` and path in the file if you did not use `pi`.)

## Tuning
In `server.py`: `SIZE` and `FPS`. Lower = less delay. Expect roughly 0.2-0.5 s
of delay, so fly by eye and use the video to watch and record, not to steer.

## Not tested yet
Written without a Pi to test on: if it errors, paste the message and we will fix it.
