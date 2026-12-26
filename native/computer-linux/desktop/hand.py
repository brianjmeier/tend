"""The person's own hand: hand.py move X Y | click X Y | hold X Y SECONDS | back X Y | drag X Y TO_X TO_Y | key KEYSYM | with KEYSYM KEYSYM | type TEXT | roll TEXT | shifts TEXT | wait SECONDS | screens WxH WxH ...

It speaks VNC to Xvnc, whose mouse and keyboard are devices of the X server and not XTEST. HAND_AT names another
place, such as a virtual machine's own screen, whose mouse and keyboard are its hardware. HAND_WHOLE is the size of the whole
desktop, as WxH, for when that screen shows a part of it, since the mouse reaches all of it.
"""
import os
import socket
import struct
import sys
import time


class Vnc:
    def __init__(self):
        at, port = os.environ.get("HAND_AT", "127.0.0.1:5901").split(":")
        self.line = socket.create_connection((at, int(port)))
        self.read(12)
        self.line.sendall(b"RFB 003.008\n")
        self.read(self.read(1)[0])
        self.line.sendall(b"\x01")
        self.read(4)
        self.line.sendall(b"\x01")
        size = self.read(20)
        self.read(struct.unpack(">I", self.read(4))[0])
        shown = struct.unpack(">HH", size[:4])
        whole = os.environ.get("HAND_WHOLE")
        whole = tuple(map(int, whole.split("x"))) if whole else shown
        self.share = (shown[0] / whole[0], shown[1] / whole[1])
        # QEMU takes places for places, and not for steps, only once it was told what its client can show.
        self.line.sendall(struct.pack(">BBHi", 2, 0, 1, 0))

    def read(self, count):
        held = b""
        while len(held) < count:
            held += self.line.recv(count - len(held))
        return held

    def pointer(self, x, y, pressed, button=1):
        self.line.sendall(struct.pack(">BBHH", 5, button if pressed else 0, round(x * self.share[0]), round(y * self.share[1])))
        time.sleep(0.03)

    def key(self, sym):
        for down in (1, 0):
            self.line.sendall(struct.pack(">BBHI", 4, down, 0, sym))
            time.sleep(0.03)

    def rolls(self, text):
        """Each key goes down before the last one is up, as in fast typing."""
        last = None
        for letter in text:
            self.line.sendall(struct.pack(">BBHI", 4, 1, 0, ord(letter)))
            time.sleep(0.03)
            if last is not None:
                self.line.sendall(struct.pack(">BBHI", 4, 0, 0, ord(last)))
            time.sleep(0.03)
            last = letter
        self.line.sendall(struct.pack(">BBHI", 4, 0, 0, ord(last)))
        time.sleep(0.03)

    def shifts(self, text):
        """Every other letter with Shift, which goes up right after it."""
        for number, letter in enumerate(text):
            if number % 2 == 0:
                self.line.sendall(struct.pack(">BBHI", 4, 1, 0, 0xFFE1))
                time.sleep(0.03)
                self.key(ord(letter.upper()))
                self.line.sendall(struct.pack(">BBHI", 4, 0, 0, 0xFFE1))
                time.sleep(0.03)
            else:
                self.key(ord(letter))

    def screens(self, sizes):
        """Plugs in screens of these sizes side by side, as far as the server lets its client do that."""
        self.line.sendall(struct.pack(">BBHi", 2, 0, 1, -308))
        self.line.sendall(struct.pack(">BBHHHH", 3, 0, 0, 0, 1, 1))
        time.sleep(0.5)
        held, x = b"", 0
        for number, (wide, high) in enumerate(sizes):
            held += struct.pack(">IHHHHI", number + 1, x, 0, wide, high, 0)
            x += wide
        self.line.sendall(struct.pack(">BBHHBB", 251, 0, x, max(high for _, high in sizes), len(sizes), 0) + held)
        time.sleep(0.5)


hand = Vnc()
words = sys.argv[1:]
while words:
    word = words.pop(0)
    if word in ("move", "click"):
        x, y = int(words.pop(0)), int(words.pop(0))
        hand.pointer(x - 3, y, False)
        hand.pointer(x, y, False)
        if word == "click":
            time.sleep(0.15)
            hand.pointer(x, y, True)
            hand.pointer(x, y, False)
    elif word == "back":
        # The button for going back. It tells that a hand was there, and nothing on these desktops does anything by it.
        x, y = int(words.pop(0)), int(words.pop(0))
        hand.pointer(x, y, False, 128)
        hand.pointer(x, y, True, 128)
        hand.pointer(x, y, False, 128)
    elif word == "hold":
        x, y = int(words.pop(0)), int(words.pop(0))
        hand.pointer(x, y, True)
        time.sleep(float(words.pop(0)))
        hand.pointer(x, y, False)
    elif word == "drag":
        x, y, to_x, to_y = (int(words.pop(0)) for _ in range(4))
        hand.pointer(x, y, False)
        hand.pointer(x, y, True)
        for step in range(1, 21):
            hand.pointer(x + (to_x - x) * step // 20, y + (to_y - y) * step // 20, True)
        time.sleep(0.2)
        hand.pointer(to_x, to_y, False)
    elif word == "key":
        hand.key(int(words.pop(0), 0))
    elif word == "with":
        held, sym = int(words.pop(0), 0), int(words.pop(0), 0)
        hand.line.sendall(struct.pack(">BBHI", 4, 1, 0, held))
        time.sleep(0.05)
        hand.key(sym)
        hand.line.sendall(struct.pack(">BBHI", 4, 0, 0, held))
        time.sleep(0.03)
    elif word == "roll":
        hand.rolls(words.pop(0))
    elif word == "shifts":
        hand.shifts(words.pop(0))
    elif word == "type":
        for letter in words.pop(0):
            hand.key(ord(letter))
    elif word == "screens":
        hand.screens([tuple(map(int, size.split("x"))) for size in words])
        words = []
    elif word == "wait":
        time.sleep(float(words.pop(0)))
time.sleep(0.2)
