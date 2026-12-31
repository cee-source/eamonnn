"""Web-page flight control: turns browser input into MSP "RC override" frames
for the flight controller (INAV/ArduPilot-MSP style) over a serial port.

The flight controller still does the flying (stabilising, motor mixing). This
file only plays the part of the radio receiver. SAFETY RULES BUILT IN:
  * If no fresh input arrives for `timeout` seconds we STOP SENDING. The flight
    controller sees "receiver lost" and runs ITS failsafe (set it to RTH/glide).
  * After a lost link the plane is disarmed in software and must be armed again.
  * Arming needs a fresh request (arm off, then on) and throttle at zero.
"""
import struct
import threading
import time

MSP_SET_RAW_RC = 200
CHANNELS = 8


def clamp(v, lo, hi):
    try:
        v = float(v)
    except (TypeError, ValueError):
        v = 0.0
    if v != v:  # NaN
        v = 0.0
    return max(lo, min(hi, v))


def msp_frame(channels):
    """MSP v1 request frame: $M< size cmd payload checksum."""
    payload = struct.pack("<%dH" % len(channels), *channels)
    head = bytes([len(payload), MSP_SET_RAW_RC])
    ck = 0
    for b in head + payload:
        ck ^= b
    return b"$M<" + head + payload + bytes([ck])


def to_channels(roll, pitch, throttle, yaw, armed, mode):
    """Inputs: roll/pitch/yaw -1..1, throttle 0..1, armed bool, mode 0/1/2.
    Channel order AETR (roll, pitch, throttle, yaw), then AUX1=arm, AUX2=mode."""
    r = clamp(roll, -1, 1); p = clamp(pitch, -1, 1); y = clamp(yaw, -1, 1)
    t = clamp(throttle, 0, 1)
    m = int(clamp(mode, 0, 2))
    return [
        int(1500 + 500 * r), int(1500 + 500 * p), int(1000 + 1000 * t), int(1500 + 500 * y),
        2000 if armed else 1000, (1000, 1500, 2000)[m], 1500, 1500,
    ][:CHANNELS]


class Link:
    def __init__(self, port="/dev/serial0", baud=115200, rate=25, timeout=0.5, opener=None, clock=time.monotonic):
        self.rate, self.timeout, self.clock = rate, timeout, clock
        self.lock = threading.Lock()
        self.in_ = {"roll": 0, "pitch": 0, "throttle": 0, "yaw": 0, "mode": 1}
        self.armed = False
        self.prev_want = False
        self.last_rx = None
        self.sending = False
        self.error = ""
        self.port = None
        self.sent = 0
        try:
            if opener is None:
                import serial  # apt install python3-serial
                opener = lambda: serial.Serial(port, baud, timeout=0, write_timeout=0.1)
            self.port = opener()
        except Exception as e:  # keep the video running without a flight controller
            self.error = "No flight-controller link: %s" % e

    def update(self, data):
        """Called for every browser message. Returns the armed state."""
        now = self.clock()
        with self.lock:
            fresh = self.last_rx is not None and now - self.last_rx <= self.timeout
            if not fresh:
                self.armed = False  # link was lost: must re-arm
            self.last_rx = now
            for k in ("roll", "pitch", "yaw"):
                self.in_[k] = clamp(data.get(k, 0), -1, 1)
            self.in_["throttle"] = clamp(data.get("throttle", 0), 0, 1)
            self.in_["mode"] = int(clamp(data.get("mode", 1), 0, 2))
            want = bool(data.get("arm"))
            if not want:
                self.armed = False
            elif not self.armed and not self.prev_want and self.in_["throttle"] <= 0.05:
                self.armed = True  # only on a fresh arm request, and only with throttle at zero
            self.prev_want = want
            return self.armed

    def snapshot(self):
        """Channels to send now, or None if the link is stale (then we send nothing)."""
        now = self.clock()
        with self.lock:
            if self.last_rx is None or now - self.last_rx > self.timeout:
                self.armed = False
                return None
            i = self.in_
            return to_channels(i["roll"], i["pitch"], i["throttle"], i["yaw"], self.armed, i["mode"])

    def tick(self):
        ch = self.snapshot()
        self.sending = ch is not None and self.port is not None
        if self.sending:
            try:
                self.port.write(msp_frame(ch))
                self.sent += 1
            except Exception as e:
                self.error = "Serial write failed: %s" % e
                self.sending = False
        return ch

    def run(self):
        while True:
            self.tick()
            time.sleep(1.0 / self.rate)

    def start(self):
        threading.Thread(target=self.run, daemon=True).start()

    def status(self):
        return {"sending": self.sending, "armed": self.armed, "error": self.error}
