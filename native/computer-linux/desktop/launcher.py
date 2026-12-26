"""A bare window that takes the keyboard for itself, as a launcher does that no window manager looks after. It says "ready" once it has it, and stays."""
import ctypes, time

x = ctypes.CDLL("libX11.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
x.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x.XDefaultRootWindow.restype = ctypes.c_ulong
x.XCreateSimpleWindow.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_int] * 2 + [ctypes.c_uint] * 3 + [ctypes.c_ulong] * 2
x.XCreateSimpleWindow.restype = ctypes.c_ulong
x.XChangeWindowAttributes.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_void_p]
x.XMapRaised.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
x.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]
x.XSetInputFocus.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
x.XGetInputFocus.argtypes = [ctypes.c_void_p, ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_int)]


class Attributes(ctypes.Structure):
    _fields_ = [("pixmap", ctypes.c_ulong), ("pixel", ctypes.c_ulong), ("border_pixmap", ctypes.c_ulong), ("border", ctypes.c_ulong), ("bit", ctypes.c_int), ("win", ctypes.c_int),
                ("store", ctypes.c_int), ("planes", ctypes.c_ulong), ("backing", ctypes.c_ulong), ("under", ctypes.c_int), ("events", ctypes.c_long), ("stop", ctypes.c_long), ("override", ctypes.c_int),
                ("colormap", ctypes.c_ulong), ("cursor", ctypes.c_ulong)]


display = x.XOpenDisplay(None)
window = x.XCreateSimpleWindow(display, x.XDefaultRootWindow(display), 1000, 700, 200, 40, 0, 0, 0x336633)
OVERRIDE_REDIRECT = 1 << 9
x.XChangeWindowAttributes(display, window, OVERRIDE_REDIRECT, ctypes.byref(Attributes(override=1)))
x.XMapRaised(display, window)
x.XSync(display, 0)
time.sleep(0.05)
x.XSetInputFocus(display, window, 2, 0)
x.XSync(display, 0)
time.sleep(0.2)
has, to = ctypes.c_ulong(), ctypes.c_int()
x.XGetInputFocus(display, ctypes.byref(has), ctypes.byref(to))
print("ready" if has.value == window else f"lost it to {has.value}", flush=True)
time.sleep(60)
