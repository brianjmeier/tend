"""
An app nobody allowed, in one colour that nothing else has: flood.py, then lines of X Y WIDTH HEIGHT to lie there, on top.
It says "there true" when it does, or "there false" on a desktop without a compositor.
"""
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

window = Gtk.Window(title="Flood")
window.set_decorated(False)
window.set_keep_above(True)
window.set_accept_focus(False)
area = Gtk.DrawingArea()
area.connect("draw", lambda _, context: context.set_source_rgb(254 / 255, 1 / 255, 211 / 255) or context.paint())
window.add(area)
window.set_default_size(100, 100)
window.show_all()


def lies(source, _):
    line = source.readline()
    if not line:
        Gtk.main_quit()
        return False
    x, y, wide, high = map(int, line.split())
    window.move(x, y)
    window.resize(wide, high)
    window.present()
    GLib.timeout_add(250, lambda: print("there", str(window.get_screen().is_composited()).lower(), flush=True))
    return True


GLib.io_add_watch(sys.stdin, GLib.IO_IN | GLib.IO_HUP, lies)
Gtk.main()
