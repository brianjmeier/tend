"""Keeps the whole keyboard for itself for some seconds, as a password dialog does."""
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.set_default_size(40, 40)
window.move(0, 700)
window.show()


def hold():
    held = window.get_display().get_default_seat().grab(window.get_window(), Gdk.SeatCapabilities.KEYBOARD, False, None, None, None, None)
    if held != Gdk.GrabStatus.SUCCESS:
        return True
    print("held", flush=True)
    return False


GLib.timeout_add(50, hold)
GLib.timeout_add(int(float(sys.argv[1]) * 1000), Gtk.main_quit)
Gtk.main()
