"""Which of Shift, Control, Alt and the like the X server takes for held now, as one number"""
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, Gtk

Gtk.init([])
seat = Gdk.Display.get_default().get_default_seat()
_, _, _, held = Gdk.get_default_root_window().get_device_position(seat.get_pointer())
# Num Lock and Caps Lock stay on by themselves.
print(int(held) & 0b11101101)
