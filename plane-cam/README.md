# Plane Cam + Web Control (Pi Zero 2 W)

The Pi Zero serves its own page with live video and the flight controls.

## The plane (twin-motor, with wings, flown from this web page)
- **Airframe:** foam-board or foam trainer wing with **two motors** (one per wing), about 500 g or less ready to fly.
- **Flight controller (FC):** a fixed-wing one running **INAV** (it can take "MSP" radio input). It still does the flying: stabilising, mixing the two motors, moving the servos.
- **No radio transmitter or receiver.** Your computer's keyboard, through this page, is the remote.
- **Two ESCs** (one per motor) on a power board from one LiPo; a 5V BEC feeds the Pi Zero.
- **Pi Zero 2 W** in the nose with the camera: it serves the page and passes your keys to the FC.
- You must stay inside the Pi's Wi-Fi range (about 30-50 m), so use hotspot mode and join it with your computer.

## Wiring the Pi to the flight controller
Pi Zero GPIO 14 (TX) -> FC UART **RX**, Pi GPIO 15 (RX) -> FC UART **TX**, Pi GND -> FC GND. Do **not** connect the Pi's 5V to the FC.
On the Pi: `sudo raspi-config` -> Interface Options -> Serial Port -> login shell **No**, serial hardware **Yes**, reboot.
Then `sudo apt install -y python3-serial`. The port used is `/dev/serial0` (change in `control.py` if needed).

## Flight controller settings (INAV Configurator)
1. Ports tab: on the UART you wired, turn on **MSP**. Receiver tab: Receiver type = **MSP**.
2. Modes tab: **ARM** on AUX1 (range 1800-2100). Pick flight modes on AUX2 (e.g. ANGLE/stabilised in the middle, MANUAL on the low end).
3. **Failsafe tab (important):** the page stops sending the instant the link drops (0.5 s), so set the failsafe to **Return to home or Landing/glide**, with a short delay. Test it on the bench.
4. Check on the bench, props OFF, that each stick direction moves the right control surface; use the "invert pitch" box and INAV's reversing if one is backwards.

## How the page flies it
Open `http://10.42.0.1:8000` (hotspot) on your computer, click the page, press **Enter** to arm (throttle must be zero), **W/S** throttle, arrows pitch/roll, **A/D** rudder, **Space** = instant stop. Switching to another tab, or losing Wi-Fi, stops all control and the FC's failsafe takes over. After any dropout you must press Space then Enter again to arm.

## Setup (one time)
1. Flash **Raspberry Pi OS Lite (64-bit, Bookworm)** with Raspberry Pi Imager.
   In the settings: hostname `planecam`, your Wi-Fi, enable SSH, set a user (`pi`).
2. Plug in the camera (Zero uses the narrow ribbon cable), boot, then:
   ```
   ssh pi@planecam.local
   sudo apt update && sudo apt install -y python3-picamera2
   mkdir -p ~/plane-cam   # copy server.py into it (scp or git clone)
   rpicam-hello --list-cameras     # should list your camera
   python3 ~/plane-cam/server.py
   ```
3. On a phone or laptop on the same Wi-Fi open **http://planecam.local:8000**
   (or `http://<its-ip>:8000`; find the IP with `hostname -I`).

## Practice first (no plane needed)
Open `practice.html` in any browser (double-click it, works offline). It uses the same keys as the real page, with rings to fly through, a runway to land on, and a Wi-Fi-dropout drill (press L).

## Hotspot mode (fly anywhere, no router)
```
cd ~/plane-cam
sudo ./hotspot.sh          # creates Wi-Fi "PlaneCam" (password flywings123: change it!)
```
Join "PlaneCam" on your phone, then open **http://10.42.0.1:8000**. It stays on after
reboot. `sudo ./hotspot.sh off` goes back to home Wi-Fi. Range is about 30-50 m in the open.
Do the hotspot step with a monitor or while on the bench: once it is on the Pi leaves your home Wi-Fi.

## Start on boot
```
sudo cp ~/plane-cam/planecam.service /etc/systemd/system/
sudo systemctl enable --now planecam
```
(Edit the `User=` and path in the file if you did not use `pi`.)

## Tuning
In `server.py`: `SIZE` and `FPS`. Lower = less delay. Expect roughly 0.2-0.5 s
of delay, so fly by eye and use the video to watch and record, not to steer.

## Not tested yet
Written without a Pi to test on: if it errors, paste the message and we will fix it.
