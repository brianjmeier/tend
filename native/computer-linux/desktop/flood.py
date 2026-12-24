"""
An app nobody allowed, in one colour that nothing else has: flood.py [alone], then lines of X Y WIDTH HEIGHT, one or more of
them, where its windows are to lie, on top. It says "there true" when they do, or "there false" on a desktop without a compositor.
"""
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

# i3 gives every window of its own the keyboard, which would close a menu under this one.
IS_ALONE = "alone" in sys.argv


def opens():
    window = Gtk.Window(title="Flood", type=Gtk.WindowType.POPUP if IS_ALONE else Gtk.WindowType.TOPLEVEL)
    window.set_decorated(False)
    window.set_keep_above(True)
    window.set_accept_focus(False)
    area = Gtk.DrawingArea()
    area.connect("draw", lambda _, context: context.set_source_rgb(254 / 255, 1 / 255, 211 / 255) or context.paint())
    window.add(area)
    window.set_default_size(10, 10)
    window.show_all()
    return window


windows = [opens()]


def lies(source, _):
    line = source.readline()
    if not line:
        Gtk.main_quit()
        return False
    numbers = list(map(int, line.split()))
    places = [numbers[at : at + 4] for at in range(0, len(numbers), 4)]
    while len(windows) < len(places):
        windows.append(opens())
    while len(windows) > len(places):
        windows.pop().destroy()
    for window, (x, y, wide, high) in zip(windows, places):
        window.move(x, y)
        window.resize(wide, high)
        window.get_window().raise_()
        if not IS_ALONE:
            window.present()
    GLib.timeout_add(250, lambda: print("there", str(windows[0].get_screen().is_composited()).lower(), flush=True))
    return True


GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, lies)
Gtk.main()
