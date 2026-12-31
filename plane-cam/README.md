# Plane Cam (Pi Zero 2 W)

The Pi Zero serves its own live video page. No other computer needed.

## The plane (twin-motor, with wings)
- **Airframe:** a foam-board or foam trainer wing with **two motors** (one on each wing, forward-facing), around 500 g or less ready to fly. Pushing prop planes like a flying wing hold the camera well; the camera looks forward from the nose.
- **Flight controller:** one that supports fixed wing (INAV or ArduPilot), not a quad-only one. It mixes the two motors and moves the control surfaces (ailerons/elevator, or elevons on a flying wing) with small servos.
- **Radio:** ELRS transmitter + receiver, same as before. Two ESCs, one per motor, share a LiPo through a power distribution board.
- **Pi Zero:** powered by a 5V BEC, mounted in the nose with the camera. It only does video, never flying.
- Plane tips: hand-launch into the wind, keep a big open field, glide-test with no power first, put the balance point where the plans say.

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
