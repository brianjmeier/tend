"""The person's own hand: hand.py move X Y | click X Y | hold X Y SECONDS | key KEYSYM | type TEXT | wait SECONDS ...

It speaks VNC to Xvnc, whose mouse and keyboard are devices of the X server and not XTEST.
"""
import socket
import struct
import sys
import time


class Vnc:
    def __init__(self):
        self.line = socket.create_connection(("127.0.0.1", 5901))
        self.read(12)
        self.line.sendall(b"RFB 003.008\n")
        self.read(self.read(1)[0])
        self.line.sendall(b"\x01")
        self.read(4)
        self.line.sendall(b"\x01")
        self.read(20)
        self.read(struct.unpack(">I", self.read(4))[0])

    def read(self, count):
        held = b""
        while len(held) < count:
            held += self.line.recv(count - len(held))
        return held

    def pointer(self, x, y, pressed):
        self.line.sendall(struct.pack(">BBHH", 5, int(pressed), x, y))
        time.sleep(0.03)

    def key(self, sym):
        for down in (1, 0):
            self.line.sendall(struct.pack(">BBHI", 4, down, 0, sym))
            time.sleep(0.03)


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
    elif word == "hold":
        x, y = int(words.pop(0)), int(words.pop(0))
        hand.pointer(x, y, True)
        time.sleep(float(words.pop(0)))
        hand.pointer(x, y, False)
    elif word == "key":
        hand.key(int(words.pop(0), 0))
    elif word == "type":
        for letter in words.pop(0):
            hand.key(ord(letter))
    elif word == "wait":
        time.sleep(float(words.pop(0)))
time.sleep(0.2)
