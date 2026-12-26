"""The GTK 4 probe: what gtk.py has of a main window, a second one and one of parts. GTK 4 tells nobody where its windows are."""
import json, os, time
import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Gdk", "4.0")
from gi.repository import Gdk, Gio, GLib, Gtk

# Opened from the desktop it is told neither.
os.environ.setdefault("PROBE_NAME", "opened")
os.environ.setdefault("PROBE_LOG", "/tmp/log/opened.jsonl")
NAME = os.environ["PROBE_NAME"]
EMPTY = "/tmp/empty"
os.makedirs(EMPTY, exist_ok=True)
LOG = open(os.environ["PROBE_LOG"], "a", buffering=1)


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": NAME, "what": what, **facts}) + "\n")


GLib.set_prgname(f"probe-{NAME}")
Gtk.init()
fields = {}


def calls(one, name):
    one.update_property([Gtk.AccessibleProperty.LABEL], [name])


def named(one, name):
    calls(one, name)
    fields[name] = one
    return one


def opened(title, wide, high, which):
    """A window with a column in it, that logs each key it gets."""
    one = Gtk.Window(title=title, default_width=wide, default_height=high)
    column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    one.set_child(column)
    keys = Gtk.EventControllerKey(propagation_phase=Gtk.PropagationPhase.CAPTURE)
    # Gives nothing back, which lets the key go on.
    keys.connect("key-pressed", lambda _, key, code, held: log("key", key=Gdk.keyval_name(key), held=int(held) & 0x4D, **which))
    one.add_controller(keys)
    return one, column


# What a field does to itself once something is typed into it: "counts" its letters in its name, or "hides" what it holds.
turns = {"field": None, "to": None}


def changed(name, one, which):
    log("changed", field=name, value=one.get_text(), **which)
    if turns["field"] == name and turns["to"] == "counts":
        calls(one, f"{name}, {len(one.get_text())} letters")
    elif turns["field"] == name:
        one.set_visibility(False)


def entry(name, secret, column, **which):
    one = named(Gtk.Entry(visibility=not secret), name)
    one.connect("changed", lambda one: changed(name, one, which))
    one.connect("activate", lambda _: log("entered", field=name))
    column.append(one)
    return one


def button(name, column, **which):
    one = named(Gtk.Button(label=name), name)
    one.connect("clicked", lambda _: log("clicked", button=name, **which))
    column.append(one)


def slider(name, column):
    one = named(Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1), name)
    one.connect("value-changed", lambda one: log("changed", field=name, value=one.get_value()))
    column.append(one)


window, box = opened(f"Probe {NAME}", 520, 560, {})
does_it = Gio.SimpleActionGroup()
items = Gio.Menu()
for label, action in (("Save Note", "save"), ("Choose File", "choose"), ("About", "about")):
    items.append(label, f"probe.{action}")
menus = Gio.Menu()
menus.append_submenu("File", items)
window.insert_action_group("probe", does_it)
bar = Gtk.PopoverMenuBar.new_from_model(menus)
box.append(bar)
button("Add", box)
entry("Name", False, box)
entry("Notes", False, box)
# The one GTK 4 has for passwords. "Dots" is a plain field that only shows dots, as in apps that came over from GTK 3.
password = named(Gtk.PasswordEntry(), "Password")
password.connect("changed", lambda one: log("changed", field="Password", value=one.get_text()))
box.append(password)
slider("Volume", box)
entry("Dots", True, box)
rows = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
for number in range(60):
    rows.append(Gtk.Label(label=f"Row {number}", xalign=0))
scrolled = named(Gtk.ScrolledWindow(child=rows, vexpand=True), "Rows")
scrolled.get_vadjustment().connect("value-changed", lambda one: log("scrolled", to=one.get_value()))
box.append(scrolled)
menu = Gtk.PopoverMenu.new_from_model(items)
menu.set_parent(bar)

DO = os.environ["PROBE_LOG"].replace(".jsonl", ".do")
over = {"word": "", "windows": []}


def dialog(title, file):
    if file:
        one = Gtk.FileChooserDialog(title=title, transient_for=window, action=Gtk.FileChooserAction.OPEN)
        one.set_current_folder(Gio.File.new_for_path(EMPTY))
        one.add_button("Cancel", Gtk.ResponseType.CANCEL)
        one.connect("response", lambda one, _: one.destroy())
    else:
        one = Gtk.Window(title=title, transient_for=window, default_width=200, default_height=100)
        one.set_child(Gtk.Label(label="A probe"))
    one.present()
    return one


def second():
    other, column = opened(f"Probe {NAME} two", 300, 300, {"window": "two"})
    # Nothing lies where the first window has its button.
    column.set_margin_top(90)
    entry("Other", False, column)
    entry("Pin", True, column)
    button("Keep", column, window="two")
    press = Gtk.GestureClick()
    press.connect("pressed", lambda *_: log("press", window="two"))
    other.add_controller(press)
    other.present()
    return other


def late():
    """A window that comes up by itself, with its keyboard in a field."""
    other, column = opened(f"Probe {NAME} late", 200, 60, {"window": "late"})
    entry("Late", False, column)
    other.present()
    return other


def parts():
    other, column = opened(f"Probe {NAME} parts", 300, 300, {"window": "parts"})
    choices = named(Gtk.ListBox(), "Choices")
    for number in range(8):
        choices.append(Gtk.Label(label=f"Choice {number}"))
    choices.connect("row-selected", lambda _, row: row and log("chose", row=row.get_index()))
    column.append(choices)
    tick = named(Gtk.CheckButton(label="Tick"), "Tick")
    tick.connect("toggled", lambda one: log("ticked", to=one.get_active()))
    opens, comes = named(Gtk.Button(label="Opens"), "Opens"), named(Gtk.Button(label="Comes"), "Comes")
    opens.connect("clicked", lambda _: over["windows"].append(late()))
    comes.connect("clicked", lambda _: other.present())
    for one in (tick, opens, comes):
        column.append(one)
    fruit = named(Gtk.DropDown.new_from_strings(["Apple", "Fern", "Moss"]), "Fruit")
    fruit.connect("notify::selected-item", lambda one, _: log("chose", field="Fruit", value=one.get_selected_item().get_string()))
    column.append(fruit)
    entry("Nickname", False, column)
    code = named(Gtk.PasswordEntry(), "Code")
    code.connect("changed", lambda one: log("changed", field="Code", value=one.get_text()))
    column.append(code)
    slider("Low", column)
    slider("High", column)
    other.present()
    return other



def crowded():
    """A window in which a banner of its own lies over a button, and another button can change places with the one under it."""
    other, column = opened(f"Probe {NAME} crowded", 300, 260, {"window": "crowded"})
    ground = Gtk.Fixed()
    layers = Gtk.Overlay(child=ground)
    column.append(layers)
    for name, y in (("Under", 40), ("Wanders", 120), ("Stands", 180)):
        ground.put(named(Gtk.Button(label=name, width_request=160, height_request=36), name), 40, y)
    layers.add_overlay(named(Gtk.Button(label="Banner", halign=Gtk.Align.START, valign=Gtk.Align.START, margin_start=20, margin_top=20, width_request=220, height_request=80), "Banner"))
    for name in ("Under", "Wanders", "Stands", "Banner"):
        fields[name].connect("clicked", lambda _, name=name: log("clicked", button=name))
    other.present()
    return other


def leaves(name):
    """Takes one of its things away and leaves the place empty, so that nothing moves and the next one takes its number."""
    one = fields.pop(name)
    column = one.get_parent()
    gap = Gtk.Box()
    gap.set_size_request(-1, one.get_height())
    column.insert_child_after(gap, one)
    column.remove(one)
    log("gone", field=name)


for name, opens in (
    ("save", lambda *_: log("menu", item="Save Note")),
    ("choose", lambda *_: over["windows"].append(dialog("Fern", True))),
    ("about", lambda *_: over["windows"].append(dialog("Moss", False))),
):
    action = Gio.SimpleAction.new(name, None)
    action.connect("activate", opens)
    does_it.add_action(action)


def does():
    try:
        word = open(DO).read().strip()
    except OSError:
        return True
    if word == over["word"]:
        return True
    over["word"] = word
    if word.startswith(("counts ", "hides ")):
        was = turns["field"]
        turns["to"], turns["field"], _ = word.split()
        if was in fields:
            calls(fields[was], was)
            fields[was].set_visibility(True)
        log("ready")
        return True
    if word.startswith("wanders "):
        for name, y in (("Wanders", 180), ("Stands", 120)):
            fields[name].get_parent().move(fields[name], 40, y)
        log("wandered")
        return True
    if word.startswith("gone "):
        leaves(word.split()[1])
        return True
    # Leaves its other windows as they are.
    if word == "file":
        over["windows"].append(dialog("Fern", True))
        return True
    if word.startswith("fill "):
        _, name, value, _ = word.split()
        fields[name].set_text("" if value == "nothing" else value)
        log("filled", field=name)
        return True
    if word.startswith("at "):
        name = word.split()[1]
        fields[name].grab_focus()
        has = fields[name].get_root().get_focus()
        log("cursor", field=name if has is not None and (has == fields[name] or has.is_ancestor(fields[name])) else "elsewhere")
        return True
    menu.popdown()
    for one in over["windows"]:
        one.destroy()
    opens = {"dialog": lambda: dialog("Moss", False), "second": second, "parts": parts, "crowded": crowded}.get(word)
    over["windows"] = [opens()] if opens else []
    if word == "menu":
        menu.popup()
    return True


GLib.timeout_add(10, does)
window.connect("notify::is-active", lambda *_: log("active", active=window.is_active()))
window.present()
log("shown")
GLib.MainLoop().run()
