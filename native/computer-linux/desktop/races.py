"""A window of an app nobody allowed that comes up over a place and goes again, and logs each press it gets: races.py X Y LOG LEAST MOST, in milliseconds"""
import json, random, sys, time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

x, y, log, least, most = int(sys.argv[1]), int(sys.argv[2]), open(sys.argv[3], "a", buffering=1), int(sys.argv[4]), int(sys.argv[5])
window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.set_default_size(60, 60)
window.move(x - 30, y - 30)
window.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.SCROLL_MASK | Gdk.EventMask.SMOOTH_SCROLL_MASK)


def got(what):
    return lambda *_: log.write(json.dumps({"what": what, "at": time.time()}) + "\n")


window.connect("button-press-event", got("press"))
window.connect("scroll-event", got("scroll"))


def turn():
    window.hide() if window.is_visible() else window.show_all()
    GLib.timeout_add(random.randint(least, most), turn)
    return False


turn()
GLib.timeout_add(300000, Gtk.main_quit)
Gtk.main()
