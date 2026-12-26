"""Lies over a place of the screen, as a notification does: cover.py X Y"""
import sys

import gi

gi.require_version("Gtk", "3.0")
from gi.repository import GLib, Gtk

window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.add(Gtk.Label(label="A notification"))
window.set_default_size(500, 200)
window.move(int(sys.argv[1]), int(sys.argv[2]))
window.show_all()
GLib.timeout_add(300, lambda: print("shown", flush=True))
GLib.timeout_add(15000, Gtk.main_quit)
Gtk.main()
