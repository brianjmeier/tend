"""A password prompt that holds the whole keyboard, as pinentry, polkit's dialog and rofi do, until it is ended. Logs what it gets."""
import json, time

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

LOG = open("/tmp/log/prompt.jsonl", "a", buffering=1)


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": "prompt", "what": what, **facts}) + "\n")


window = Gtk.Window(type=Gtk.WindowType.POPUP)
window.move(0, 640)
entry = Gtk.Entry(visibility=False)
entry.connect("changed", lambda one: log("changed", field="Prompt", value=one.get_text()))
window.connect("key-press-event", lambda _, e: log("key", key=Gdk.keyval_name(e.keyval)))
window.add(entry)
window.show_all()
entry.grab_focus()


def hold():
    held = window.get_display().get_default_seat().grab(window.get_window(), Gdk.SeatCapabilities.KEYBOARD, True, None, None, None, None)
    if held != Gdk.GrabStatus.SUCCESS:
        return True
    print("held", flush=True)
    return False


GLib.timeout_add(50, hold)
Gtk.main()
