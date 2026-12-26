"""The GTK probe: one window with one of each thing a Tendy uses, that logs what arrived."""
import json, os, time
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

# Opened from the desktop it is told neither.
os.environ.setdefault("PROBE_NAME", "opened")
os.environ.setdefault("PROBE_LOG", "/tmp/log/opened.jsonl")
NAME = os.environ["PROBE_NAME"]
EMPTY = "/tmp/empty"
os.makedirs(EMPTY, exist_ok=True)
LOG = open(os.environ["PROBE_LOG"], "a", buffering=1)


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": NAME, "what": what, **facts}) + "\n")


if "PROBE_PROCESS" in os.environ:
    with open("/proc/self/comm", "w") as process:
        process.write(os.environ["PROBE_PROCESS"])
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


# Where the cursor is to jump once something is typed, and how many ms after it.
jump = {"to": None, "after": 0}


def jumps(to):
    fields[to].grab_focus()
    log("cursor", field=to)


# What a field does to itself once something is typed into it: "counts" its letters in its name, or "hides" what it holds.
turns = {"field": None, "to": None}


def changed(name, value):
    log("changed", field=name, value=value)
    if turns["field"] == name and turns["to"] == "counts":
        fields[name].get_accessible().set_name(f"{name}, {len(value)} letters")
    elif turns["field"] == name:
        fields[name].set_visibility(False)
    to = jump["to"]
    if to in (None, name) or value == "":
        return
    jump["to"] = None
    jumps(to) if jump["after"] == 0 else GLib.timeout_add(jump["after"], jumps, to)


def field(name, secret):
    entry = Gtk.Entry()
    entry.set_visibility(not secret)
    if secret:
        entry.set_input_purpose(Gtk.InputPurpose.PASSWORD)
    entry.get_accessible().set_name(name)
    entry.set_placeholder_text(name)
    entry.connect("changed", lambda one: changed(name, one.get_text()))
    entry.connect("activate", lambda _: log("entered", field=name))
    box.pack_start(entry, False, False, 0)
    return entry


fields = {one: field(one, one == "Password") for one in ("Name", "Notes", "Password")}
name = fields["Name"]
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

# What lies over its own window, opened by a word in a file, so that no pointer and no tool is needed for it.
DO = os.environ["PROBE_LOG"].replace(".jsonl", ".do")
over = {"word": "", "windows": []}


def tooltip():
    tip = Gtk.Window(type=Gtk.WindowType.POPUP)
    tip.set_type_hint(Gdk.WindowTypeHint.TOOLTIP)
    tip.set_transient_for(window)
    tip.add(Gtk.Label(label="A tip"))
    tip.set_default_size(160, 40)
    x, y = window.get_position()
    tip.move(x + 180, y + 260)
    tip.show_all()
    return tip


def second():
    other = Gtk.Window(title=f"Probe {NAME} two")
    other.set_default_size(300, 300)
    # The same menu as the first window has.
    file, items, save = Gtk.MenuItem(label="File"), Gtk.Menu(), Gtk.MenuItem(label="Save Note")
    save.connect("activate", lambda *_: log("menu", item="Save Note", window="two"))
    items.append(save)
    file.set_submenu(items)
    bar = Gtk.MenuBar()
    bar.append(file)
    column = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    column.add(bar)
    # Nothing lies where the first window has its button.
    held = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, margin_top=90)
    column.add(held)
    for name in ("Other", "Pin"):
        entry = Gtk.Entry(visibility=name != "Pin")
        entry.get_accessible().set_name(name)
        entry.connect("changed", lambda one, name=name: log("changed", field=name, value=one.get_text()))
        held.add(entry)
    keep = Gtk.Button(label="Keep")
    keep.connect("clicked", lambda _: log("clicked", button="Keep", window="two"))
    held.add(keep)
    other.connect("key-press-event", lambda _, e: log("key", key=Gdk.keyval_name(e.keyval), window="two"))
    other.add_events(Gdk.EventMask.BUTTON_PRESS_MASK)
    other.connect("button-press-event", lambda *_: log("press", window="two"))
    other.add(column)
    other.show_all()
    return other


def late():
    """A window that comes up by itself, with its keyboard in a field."""
    other = Gtk.Window(title=f"Probe {NAME} late")
    entry = Gtk.Entry()
    entry.get_accessible().set_name("Late")
    entry.connect("changed", lambda one: log("changed", field="Late", value=one.get_text()))
    other.add(entry)
    other.show_all()
    return other


def parts():
    """A window of a list, a button and plain text, and of a closed list with two fields after it, that can go away."""
    other = Gtk.Window(title=f"Probe {NAME} parts")
    other.set_default_size(300, 300)
    choices = Gtk.ListBox()
    choices.get_accessible().set_name("Choices")
    for number in range(8):
        choices.add(Gtk.Label(label=f"Choice {number}"))
    choices.connect("row-selected", lambda _, row: row and log("chose", row=row.get_index()))
    press = Gtk.Button(label="Press")
    press.connect("clicked", lambda _: log("clicked", button="Press"))
    tick, opens, comes = Gtk.CheckButton(label="Tick"), Gtk.Button(label="Opens"), Gtk.Button(label="Comes")
    tick.connect("toggled", lambda one: log("ticked", to=one.get_active()))
    opens.connect("clicked", lambda _: over["windows"].append(late()))
    comes.connect("clicked", lambda _: other.present())
    text = Gtk.Label(label="Plain words", selectable=True)
    fruit = Gtk.ComboBoxText()
    fruit.get_accessible().set_name("Fruit")
    for one in ("Apple", "Fern", "Moss"):
        fruit.append_text(one)
    fruit.set_active(0)
    fruit.connect("changed", lambda one: log("chose", field="Fruit", value=one.get_active_text()))
    plain, secret = Gtk.Entry(), Gtk.Entry(visibility=False, input_purpose=Gtk.InputPurpose.PASSWORD)
    for name, entry in (("Nickname", plain), ("Code", secret)):
        entry.get_accessible().set_name(name)
        entry.connect("changed", lambda one, name=name: log("changed", field=name, value=one.get_text()))
    sliders = [(name, Gtk.Scale.new_with_range(Gtk.Orientation.HORIZONTAL, 0, 100, 1)) for name in ("Low", "High")]
    for name, one in sliders:
        one.get_accessible().set_name(name)
        one.connect("value-changed", lambda one, name=name: log("changed", field=name, value=one.get_value()))
    held = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
    for name, one in (("Choices", choices), ("Press", press), ("Tick", tick), ("Opens", opens), ("Comes", comes), ("Words", text), ("Fruit", fruit), ("Nickname", plain), ("Code", secret), *sliders):
        fields[name] = one
        held.add(one)
    other.connect("key-press-event", lambda _, e: log("key", key=Gdk.keyval_name(e.keyval), window="parts"))
    other.add(held)
    other.show_all()
    return other



def crowded():
    """A window in which a banner of its own lies over a button, and another button can change places with the one under it."""
    other = Gtk.Window(title=f"Probe {NAME} crowded")
    other.set_default_size(300, 260)
    ground, layers = Gtk.Fixed(), Gtk.Overlay()
    layers.add(ground)
    layers.add_overlay(Gtk.Button(label="Banner", halign=Gtk.Align.START, valign=Gtk.Align.START, margin_start=20, margin_top=20, width_request=220, height_request=80))
    for name, y in (("Under", 40), ("Wanders", 120), ("Stands", 180)):
        fields[name] = Gtk.Button(label=name, width_request=160, height_request=36)
        ground.put(fields[name], 40, y)
    for one in (*ground.get_children(), layers.get_children()[-1]):
        one.connect("clicked", lambda one: log("clicked", button=one.get_label()))
    fields["ground"] = ground
    other.add(layers)
    other.show_all()
    return other


def leaves(name):
    """Takes one of its things away and leaves the place empty, so that nothing moves and the next one takes its number."""
    one = fields.pop(name)
    held = one.get_parent()
    gap = Gtk.DrawingArea()
    gap.set_size_request(-1, one.get_allocated_height())
    at = held.get_children().index(one)
    one.destroy()
    held.add(gap)
    held.reorder_child(gap, at)
    gap.show()
    log("gone", field=name)


def modal():
    """Asks for a password, and GTK hands it every key that comes to any window of the app."""
    asks = Gtk.Dialog(title="Willow", transient_for=window, modal=True)
    entry = Gtk.Entry(visibility=False, input_purpose=Gtk.InputPurpose.PASSWORD)
    entry.get_accessible().set_name("Passphrase")
    entry.connect("changed", lambda one: log("changed", field="Passphrase", value=one.get_text()))
    asks.get_content_area().add(entry)
    asks.show_all()
    entry.grab_focus()
    return asks


def about():
    dialog = Gtk.MessageDialog(title="Moss", transient_for=window, text="A probe", buttons=Gtk.ButtonsType.CLOSE)
    dialog.show_all()
    return dialog


def does():
    try:
        word = open(DO).read().strip()
    except OSError:
        return True
    if word == over["word"]:
        return True
    over["word"] = word
    # The app puts its own cursor in a field, as many do after a click or a while.
    if word.startswith("jump "):
        _, jump["to"], after, _ = word.split()
        jump["to"] = None if jump["to"] == "nowhere" else jump["to"]
        jump["after"] = int(after)
        log("ready")
        return True
    # Leaves its other windows as they are.
    if word == "file":
        choose(None)
        return True
    if word.startswith(("counts ", "hides ")):
        was = turns["field"]
        turns["to"], turns["field"], _ = word.split()
        if was in fields:
            fields[was].get_accessible().set_name(was)
            fields[was].set_visibility(True)
        log("ready")
        return True
    if word.startswith("wanders "):
        for name, y in (("Wanders", 180), ("Stands", 120)):
            fields["ground"].move(fields[name], 40, y)
        log("wandered")
        return True
    if word.startswith("gone "):
        leaves(word.split()[1])
        return True
    if word.startswith("at "):
        one = word.split()[1]
        # With the cursor in nothing the window gets the keys itself, as when an app draws its own fields and tells of none.
        if one == "nothing":
            window.set_focus(None)
        elif one == "Choices":
            fields[one].select_row(fields[one].get_row_at_index(0))
            fields[one].get_row_at_index(0).grab_focus()
        else:
            fields[one].grab_focus()
        has = (window if one == "nothing" else fields[one].get_toplevel()).get_focus()
        is_there = has is None if one == "nothing" else has is not None and (has == fields[one] or has.is_ancestor(fields[one]))
        log("cursor", field=one if is_there else "elsewhere")
        return True
    menu.popdown()
    # A menu that no press opened keeps the keyboard when it closes.
    Gdk.Display.get_default().get_default_seat().ungrab()
    for one in over["windows"]:
        one.destroy()
    opens = {"dialog": about, "tooltip": tooltip, "second": second, "modal": modal, "parts": parts, "crowded": crowded}.get(word)
    over["windows"] = [opens()] if opens else []
    if word == "menu":
        menu.popup_at_widget(file, Gdk.Gravity.SOUTH_WEST, Gdk.Gravity.NORTH_WEST, None)
    return True


GLib.timeout_add(10, does)
window.show_all()
add.grab_focus()
log("shown")
Gtk.main()
