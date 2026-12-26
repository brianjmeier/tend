"""The person's own mouse, pen, finger and keyboard on a whole X server: hands.py mouse X Y | pen X Y | finger X Y | move X Y | type TEXT

It speaks to the devices of the driver "inputtest", which are hardware to the server, as in images/touch.conf. Each of them takes one
connection ever. So "hands.py serve" keeps those, and every other call asks it to do something. hand.py does the same for Xvnc, which
knows no finger.
"""
import os
import socket
import struct
import sys
import time

FOLDER = "/tmp/hands"
WIDE, HIGH = (int(one) for one in os.environ.get("SIZE", "1280x800").split("x"))
# The numbers of xf86-input-inputtest-protocol.h.
WHOLE = 0xFFFF
MOTION, NEAR, BUTTON, KEY, TOUCH = 2, 3, 4, 5, 6
BEGINS, ENDS = 18, 20
CODES = {letter: first + at for first, row in ((24, "qwertyuiop"), (38, "asdfghjkl"), (52, "zxcvbnm")) for at, letter in enumerate(row)}


class Device:
    def __init__(self, name):
        self.line = socket.socket(socket.AF_UNIX)
        self.line.connect(f"{FOLDER}/{name}")
        self.line.sendall(struct.pack("=IIHH", 12, 0, 1, 1))
        self.line.recv(12)

    def sends(self, kind, body, at=None):
        if at is not None:
            body += b"\0" * (-(8 + len(body)) % 8)
            place = ((at[0] + 0.5) * WHOLE / WIDE, (at[1] + 0.5) * WHOLE / HIGH)
            body += struct.pack("=I8sI", 0, b"\3" + b"\0" * 7, 0) + struct.pack("=2d", *place) + b"\0" * (126 * 8)
        self.line.sendall(struct.pack("=II", 8 + len(body), kind) + body)
        time.sleep(0.03)


def does(devices, what, *rest):
    if what == "type":
        for letter in rest[0]:
            for down in (1, 0):
                devices["keyboard"].sends(KEY, struct.pack("=iI", CODES[letter], down))
        return
    at = tuple(map(int, rest))
    if what == "finger":
        for kind in (BEGINS, ENDS):
            devices["touch"].sends(TOUCH, struct.pack("=II", 1, kind), at)
        return
    one = devices["pen" if what == "pen" else "mouse"]
    if what == "pen":
        one.sends(NEAR, struct.pack("=I", 1), at)
    one.sends(MOTION, struct.pack("=I", 1), at)
    for down in (1, 0) if what != "move" else ():
        one.sends(BUTTON, struct.pack("=iiI", 1, 1, down), at)
    if what == "pen":
        one.sends(NEAR, struct.pack("=I", 0), at)


if sys.argv[1] == "serve":
    devices = {name: Device(name) for name in ("mouse", "pen", "touch", "keyboard")}
    asked = socket.socket(socket.AF_UNIX)
    asked.bind(f"{FOLDER}/all")
    os.chmod(f"{FOLDER}/all", 0o777)
    asked.listen(8)
    while True:
        one, _ = asked.accept()
        does(devices, *one.recv(4096).decode().split())
        one.sendall(b"done")
        one.close()
line = socket.socket(socket.AF_UNIX)
line.connect(f"{FOLDER}/all")
line.sendall(" ".join(sys.argv[1:]).encode())
line.recv(4)
