"""Has the desktop's portal ask for a file, over a window or on its own: portal.py [WINDOW]"""
import sys
import time

from gi.repository import Gio, GLib

over = f"x11:{int(sys.argv[1]):x}" if len(sys.argv) > 1 else ""
asked = GLib.Variant("(osssa{sv})", ("/org/freedesktop/portal/desktop/request/tend/fern", "", over, "Fern", {"current_folder": GLib.Variant("ay", b"/tmp/empty\0")}))
bus = Gio.bus_get_sync(Gio.BusType.SESSION)
bus.call("org.freedesktop.impl.portal.desktop.gtk", "/org/freedesktop/portal/desktop",
         "org.freedesktop.impl.portal.FileChooser", "OpenFile", asked, None, Gio.DBusCallFlags.NONE, 60000, None, None)
bus.flush_sync()
time.sleep(1.5)
