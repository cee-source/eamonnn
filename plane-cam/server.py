#!/usr/bin/env python3
"""Plane camera: serves a live MJPEG video page from the Pi Zero itself.

Open  http://<pi-zero-ip>:8000  (or http://planecam.local:8000) in any browser
on the same Wi-Fi: live video AND flight controls (see control.py).

Needs Raspberry Pi OS (Bookworm) with:  sudo apt install -y python3-picamera2
"""
import io
import json
import os
import logging
import socketserver
from http import server
from threading import Condition

from control import Link
from picamera2 import Picamera2
from picamera2.encoders import MJPEGEncoder
from picamera2.outputs import FileOutput

PORT = 8000
SIZE = (640, 480)   # small = low delay on a Pi Zero. Try (800, 600) if smooth.
FPS = 24

PAGE = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "page.html"), "rb").read()
link = Link()


class StreamingOutput(io.BufferedIOBase):
    """Holds the newest JPEG frame and wakes every viewer when a new one lands."""

    def __init__(self):
        self.frame = None
        self.condition = Condition()

    def write(self, buf):
        with self.condition:
            self.frame = buf
            self.condition.notify_all()
        return len(buf)


output = StreamingOutput()


class Handler(server.BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/control":
            self.send_error(404)
            return
        try:
            n = min(int(self.headers.get("Content-Length", 0)), 400)
            data = json.loads(self.rfile.read(n) or b"{}")
            if not isinstance(data, dict):
                data = {}
            link.update(data)
        except Exception:
            self.send_error(400)
            return
        body = json.dumps(link.status()).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(PAGE)))
            self.end_headers()
            self.wfile.write(PAGE)
        elif self.path == "/stream.mjpg":
            self.send_response(200)
            self.send_header("Age", "0")
            self.send_header("Cache-Control", "no-cache, private")
            self.send_header("Pragma", "no-cache")
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=FRAME")
            self.end_headers()
            try:
                while True:
                    with output.condition:
                        output.condition.wait()
                        frame = output.frame
                    self.wfile.write(b"--FRAME\r\n")
                    self.send_header("Content-Type", "image/jpeg")
                    self.send_header("Content-Length", str(len(frame)))
                    self.end_headers()
                    self.wfile.write(frame)
                    self.wfile.write(b"\r\n")
            except Exception as e:  # viewer closed the tab: normal
                logging.info("Viewer left: %s", e)
        else:
            self.send_error(404)
            self.end_headers()


class Server(socketserver.ThreadingMixIn, server.HTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    logging.basicConfig(level=logging.INFO)
    link.start()
    cam = Picamera2()
    cam.configure(cam.create_video_configuration(
        main={"size": SIZE}, controls={"FrameRate": FPS}))
    cam.start_recording(MJPEGEncoder(), FileOutput(output))
    try:
        logging.info("Streaming on port %d", PORT)
        Server(("", PORT), Handler).serve_forever()
    finally:
        cam.stop_recording()


if __name__ == "__main__":
    main()
