"""The GTK probe: one window with one of each thing a Tendy uses, that logs what arrived."""
import json, os, time
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

NAME = os.environ["PROBE_NAME"]
EMPTY = "/tmp/empty"
os.makedirs(EMPTY, exist_ok=True)
LOG = open(os.environ["PROBE_LOG"], "a", buffering=1)


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": NAME, "what": what, **facts}) + "\n")


GLib.set_prgname(f"probe-{NAME}")
Gdk.set_program_class(f"probe-{NAME}")
window = Gtk.Window(title=f"Probe {NAME}")
window.set_default_size(520, 560)
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=6)
window.add(box)

bar = Gtk.MenuBar()
file = Gtk.MenuItem(label="File")
menu = Gtk.Menu()
save = Gtk.MenuItem(label="Save Note")
save.connect("activate", lambda *_: log("menu", item="Save Note"))
menu.append(save)


def shows(dialog):
    dialog.connect("response", lambda one, _: one.destroy())
    dialog.show_all()


def choose(_):
    cancel = ("Cancel", Gtk.ResponseType.CANCEL)
    dialog = Gtk.FileChooserDialog(title="Fern", transient_for=window, action=Gtk.FileChooserAction.OPEN, buttons=cancel)
    dialog.set_current_folder(EMPTY)
    shows(dialog)


def writes(_):
    dialog = Gtk.Dialog(title="Sorrel", transient_for=window)
    area = Gtk.TextView()
    area.get_accessible().set_name("Letter")
    area.set_size_request(300, 120)
    held = area.get_buffer()
    held.connect("changed", lambda one: log("changed", field="Letter", value=one.get_text(*one.get_bounds(), True)))
    dialog.get_content_area().add(area)
    shows(dialog)


# Titles say nothing of what a dialog is, as in an app that names its own.
for label, opens in (
    ("Choose File", choose),
    ("Write", writes),
    ("About", lambda _: shows(Gtk.MessageDialog(title="Moss", transient_for=window, text="A probe", buttons=Gtk.ButtonsType.CLOSE))),
):
    item = Gtk.MenuItem(label=label)
    item.connect("activate", opens)
    menu.append(item)
file.set_submenu(menu)
bar.append(file)
box.pack_start(bar, False, False, 0)



def added():
    log("clicked", button="Add")
    first.set_text(f"Added {name.get_text()[-12:]}")


add = Gtk.Button(label="Add")
add.connect("clicked", lambda *_: added())
box.pack_start(add, False, False, 0)


def field(name, secret):
    entry = Gtk.Entry()
    entry.set_visibility(not secret)
    if secret:
        entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
    entry.get_accessible().set_name(name)
    entry.set_placeholder_text(name)
    entry.connect("changed", lambda one: log("changed", field=name, value=one.get_text()))
    box.pack_start(entry, False, False, 0)
    return entry


name = field("Name", False)
field("Notes", False)
field("Password", True)
amount = Gtk.SpinButton.new_with_range(0, 100, 1)
amount.get_accessible().set_name("Amount")
amount.connect("value-changed", lambda one: log("changed", field="Amount", value=one.get_value()))
box.pack_start(amount, False, False, 0)
volume = Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)
volume.get_accessible().set_name("Volume")
volume.connect("value-changed", lambda one: log("changed", field="Volume", value=one.get_value()))
box.pack_start(volume, False, False, 0)

rows = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
first = Gtk.Label(label="Row 0", xalign=0)
rows.pack_start(first, False, False, 0)
for number in range(1, 60):
    rows.pack_start(Gtk.Label(label=f"Row {number}", xalign=0), False, False, 0)
scrolled = Gtk.ScrolledWindow()
scrolled.add(rows)
scrolled.get_accessible().set_name("Rows")
scrolled.get_vadjustment().connect("value-changed", lambda one: log("scrolled", to=one.get_value()))
box.pack_start(scrolled, True, True, 0)

canvas = Gtk.DrawingArea()
canvas.set_size_request(-1, 120)
canvas.add_events(Gdk.EventMask.BUTTON_PRESS_MASK | Gdk.EventMask.BUTTON_RELEASE_MASK | Gdk.EventMask.BUTTON_MOTION_MASK)
canvas.connect("button-press-event", lambda _, e: log("press", x=e.x, y=e.y, button=e.button))
canvas.connect("button-release-event", lambda _, e: log("release", x=e.x, y=e.y, button=e.button))
canvas.connect("draw", lambda _, c: c.set_source_rgb(0.75, 0.87, 0.8) or c.paint())
box.pack_start(canvas, False, False, 0)

window.connect("key-press-event", lambda _, e: log("key", key=Gdk.keyval_name(e.keyval), held=int(e.state) & 0x4D))
window.connect("notify::is-active", lambda *_: log("active", active=window.is_active()))
window.connect("destroy", Gtk.main_quit)
window.show_all()
add.grab_focus()
log("shown")
Gtk.main()
