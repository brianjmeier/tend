"""
Asks again and again whether a program holds the keyboard, in the way Tend's helper does once before each key: the server is held,
the keyboard is asked for with its events stopped, and both are let go, all sent together, and the answer is read after that. It
stands in for the helper, which asks far less often and stops as soon as the person types. Says how often it asked when it is ended.
"""
import ctypes, signal, sys, time

x = ctypes.CDLL("libxcb.so.1")
free = ctypes.CDLL(None).free
free.argtypes = [ctypes.c_void_p]


class Cookie(ctypes.Structure):
    _fields_ = [("sequence", ctypes.c_uint)]


class Screens(ctypes.Structure):
    _fields_ = [("data", ctypes.POINTER(ctypes.c_uint32)), ("rem", ctypes.c_int), ("index", ctypes.c_int)]


LINE, BYTE, WORD = ctypes.c_void_p, ctypes.c_uint8, ctypes.c_uint32
for name, takes, gives in (
    ("xcb_connect", [ctypes.c_char_p, LINE], LINE),
    ("xcb_get_setup", [LINE], LINE),
    ("xcb_setup_roots_iterator", [LINE], Screens),
    ("xcb_grab_server", [LINE], Cookie),
    ("xcb_ungrab_server", [LINE], Cookie),
    ("xcb_grab_keyboard", [LINE, BYTE, WORD, WORD, BYTE, BYTE], Cookie),
    ("xcb_ungrab_keyboard", [LINE, WORD], Cookie),
    ("xcb_flush", [LINE], ctypes.c_int),
    ("xcb_grab_keyboard_reply", [LINE, Cookie, LINE], LINE),
):
    getattr(x, name).argtypes, getattr(x, name).restype = takes, gives
SYNC, ASYNC, NOW = 0, 1, 0

line = x.xcb_connect(None, None)
# A screen begins with the number of its root window.
root = x.xcb_setup_roots_iterator(x.xcb_get_setup(line)).data[0]
asked = 0


def ends(*_):
    print(asked, flush=True)
    sys.exit()


signal.signal(signal.SIGTERM, ends)
while True:
    x.xcb_grab_server(line)
    question = x.xcb_grab_keyboard(line, 0, root, NOW, ASYNC, SYNC)
    x.xcb_ungrab_keyboard(line, NOW)
    x.xcb_ungrab_server(line)
    x.xcb_flush(line)
    answer = x.xcb_grab_keyboard_reply(line, question, None)
    if not answer:
        sys.exit("the server did not answer")
    free(answer)
    asked += 1
    time.sleep(0.002)
