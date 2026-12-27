"""The Qt probe: the same things as gtk.py."""
import json, os, sys, time
from PyQt6.QtCore import QEvent, QObject, QPoint, Qt, QTimer
from PyQt6.QtWidgets import (QApplication, QCheckBox, QComboBox, QFileDialog, QLabel, QLineEdit, QListWidget, QDialog, QMainWindow, QMessageBox, QPlainTextEdit, QPushButton, QScrollArea,
                             QSlider, QSpinBox, QVBoxLayout, QWidget)

# Opened from the desktop it is told neither.
os.environ.setdefault("PROBE_NAME", "opened")
os.environ.setdefault("PROBE_LOG", "/tmp/log/opened.jsonl")
NAME = os.environ["PROBE_NAME"]
EMPTY = "/tmp/empty"
os.makedirs(EMPTY, exist_ok=True)
LOG = open(os.environ["PROBE_LOG"], "a", buffering=1)


def log(what, **facts):
    LOG.write(json.dumps({"at": time.time(), "app": NAME, "what": what, **facts}) + "\n")


class Canvas(QWidget):
    def mousePressEvent(self, e):
        log("press", x=e.position().x(), y=e.position().y(), button=e.button().value)

    def mouseReleaseEvent(self, e):
        log("release", x=e.position().x(), y=e.position().y(), button=e.button().value)


class Second(QWidget):
    def mousePressEvent(self, e):
        log("press", window="two")


class Keys(QObject):
    def eventFilter(self, target, event):
        # A window nobody has clicked in has no widget with the keyboard, and gets its keys itself.
        if event.type() == QEvent.Type.KeyPress and isinstance(target, QWidget) and target is (target.window().focusWidget() or target.window()):
            where = {} if target.window() is window else {"window": "two"}
            log("key", key=event.text() or str(event.key()), held=event.modifiers().value, **where)
        return False


app = QApplication(sys.argv[:1])
app.setApplicationName(f"probe-{NAME}")
app.setDesktopFileName(f"probe-{NAME}")
window = QMainWindow()
window.setWindowTitle(f"Probe {NAME}")
window.resize(520, 560)
menu = window.menuBar().addMenu("File")
menu.addAction("Save Note").triggered.connect(lambda: log("menu", item="Save Note"))


def choose():
    dialog = QFileDialog(window, "Fern", EMPTY)
    dialog.setOption(QFileDialog.Option.DontUseNativeDialog)
    dialog.open()


def writes():
    dialog = QDialog(window)
    dialog.setWindowTitle("Sorrel")
    area = QPlainTextEdit()
    area.setAccessibleName("Letter")
    area.textChanged.connect(lambda: log("changed", field="Letter", value=area.toPlainText()))
    QVBoxLayout(dialog).addWidget(area)
    dialog.open()


menu.addAction("Write").triggered.connect(writes)
# Titles say nothing of what a dialog is, as in an app that names its own.
menu.addAction("Choose File").triggered.connect(choose)
menu.addAction("About").triggered.connect(lambda: QMessageBox(QMessageBox.Icon.NoIcon, "Moss", "A probe", parent=window).open())
body = QWidget()
box = QVBoxLayout(body)
add = QPushButton("Add")
add.clicked.connect(lambda: log("clicked", button="Add"))
box.addWidget(add)
fields = {}
# Where the cursor is to jump once something is typed, and how many ms after it.
jump = {"to": None, "after": 0}


def jumps(to):
    fields[to].setFocus()
    log("cursor", field=to)


# What a field does to itself once something is typed into it: "counts" its letters in its name, or "hides" what it holds.
turns = {"field": None, "to": None}


def changed(name, value):
    log("changed", field=name, value=value)
    if turns["field"] == name and turns["to"] == "counts":
        fields[name].setAccessibleName(f"{name}, {len(value)} letters")
    elif turns["field"] == name:
        fields[name].setEchoMode(QLineEdit.EchoMode.Password)
    to = jump["to"]
    if to in (None, name) or value == "":
        return
    jump["to"] = None
    jumps(to) if jump["after"] == 0 else QTimer.singleShot(jump["after"], lambda: jumps(to))


for name in ("Name", "Notes", "Password"):
    entry = fields[name] = QLineEdit()
    entry.setAccessibleName(name)
    entry.setPlaceholderText(name)
    if name == "Password":
        entry.setEchoMode(QLineEdit.EchoMode.Password)
    entry.textChanged.connect(lambda value, name=name: changed(name, value))
    entry.returnPressed.connect(lambda name=name: log("entered", field=name))
    box.addWidget(entry)
amount = QSpinBox()
amount.setAccessibleName("Amount")
amount.valueChanged.connect(lambda value: log("changed", field="Amount", value=value))
box.addWidget(amount)
volume = QSlider(Qt.Orientation.Horizontal)
volume.setAccessibleName("Volume")
volume.valueChanged.connect(lambda value: log("changed", field="Volume", value=value))
box.addWidget(volume)
rows = QLabel("\n".join(f"Row {number}" for number in range(60)))
scrolled = QScrollArea()
scrolled.setAccessibleName("Rows")
scrolled.setWidget(rows)
scrolled.verticalScrollBar().valueChanged.connect(lambda to: log("scrolled", to=to))
box.addWidget(scrolled)
canvas = Canvas()
canvas.setAccessibleName("Canvas")
canvas.setMinimumHeight(120)
canvas.setStyleSheet("background: #bfdecc")
box.addWidget(canvas)
window.setCentralWidget(body)
keys = Keys()
app.installEventFilter(keys)
app.focusWindowChanged.connect(lambda one: log("active", active=one is not None))
# What lies over its own window, opened by a word in a file, so that no pointer and no tool is needed for it.
DO = os.environ["PROBE_LOG"].replace(".jsonl", ".do")
over = {"word": "", "windows": []}


def about():
    dialog = QMessageBox(QMessageBox.Icon.NoIcon, "Moss", "A probe", parent=window)
    dialog.open()
    return dialog


def tooltip():
    # Qt takes one of its own away as soon as the pointer moves.
    tip = QLabel("A tip", window, Qt.WindowType.ToolTip)
    tip.setGeometry(window.x() + 180, window.y() + 260, 160, 40)
    tip.show()
    return tip


def second():
    other = QMainWindow()
    other.setWindowTitle(f"Probe {NAME} two")
    other.resize(300, 300)
    # The same menu as the first window has.
    other.menuBar().addMenu("File").addAction("Save Note").triggered.connect(lambda: log("menu", item="Save Note", window="two"))
    held = Second()
    lines = QVBoxLayout(held)
    # Nothing lies where the first window has its button.
    lines.addSpacing(90)
    for name in ("Other", "Pin"):
        entry = QLineEdit()
        entry.setAccessibleName(name)
        if name == "Pin":
            entry.setEchoMode(QLineEdit.EchoMode.Password)
        entry.textChanged.connect(lambda value, name=name: log("changed", field=name, value=value))
        lines.addWidget(entry)
    keep = QPushButton("Keep")
    keep.clicked.connect(lambda: log("clicked", button="Keep", window="two"))
    lines.addWidget(keep)
    lines.addStretch()
    other.setCentralWidget(held)
    other.show()
    return other


def late():
    """A window that comes up by itself, with its keyboard in a field."""
    other = QMainWindow()
    other.setWindowTitle(f"Probe {NAME} late")
    entry = QLineEdit()
    entry.setAccessibleName("Late")
    entry.textChanged.connect(lambda value: log("changed", field="Late", value=value))
    other.setCentralWidget(entry)
    other.show()
    return other


def parts():
    """A window of a list, a button and plain text, and of a closed list with two fields after it, that can go away."""
    other = QMainWindow()
    other.setWindowTitle(f"Probe {NAME} parts")
    other.resize(300, 300)
    choices = QListWidget()
    choices.setAccessibleName("Choices")
    choices.addItems([f"Choice {number}" for number in range(8)])
    choices.currentRowChanged.connect(lambda row: log("chose", row=row))
    press = QPushButton("Press")
    press.setAccessibleName("Press")
    press.clicked.connect(lambda: log("clicked", button="Press"))
    tick, opens, comes = QCheckBox("Tick"), QPushButton("Opens"), QPushButton("Comes")
    tick.toggled.connect(lambda to: log("ticked", to=to))
    opens.clicked.connect(lambda: over["windows"].append(late()))
    comes.clicked.connect(lambda: (other.raise_(), other.activateWindow()))
    text = QLabel("Plain words")
    text.setAccessibleName("Words")
    text.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse | Qt.TextInteractionFlag.TextSelectableByKeyboard)
    held = QWidget()
    lines = QVBoxLayout(held)
    fruit = QComboBox()
    fruit.setAccessibleName("Fruit")
    fruit.addItems(["Apple", "Fern", "Moss"])
    fruit.currentTextChanged.connect(lambda value: log("chose", field="Fruit", value=value))
    plain, secret = QLineEdit(), QLineEdit()
    secret.setEchoMode(QLineEdit.EchoMode.Password)
    for name, entry in (("Nickname", plain), ("Code", secret)):
        entry.setAccessibleName(name)
        entry.textChanged.connect(lambda value, name=name: log("changed", field=name, value=value))
    sliders = [(name, QSlider(Qt.Orientation.Horizontal)) for name in ("Low", "High")]
    for name, one in sliders:
        one.setAccessibleName(name)
        one.valueChanged.connect(lambda value, name=name: log("changed", field=name, value=value))
    for name, one in (("Choices", choices), ("Press", press), ("Tick", tick), ("Opens", opens), ("Comes", comes), ("Words", text), ("Fruit", fruit), ("Nickname", plain), ("Code", secret), *sliders):
        fields[name] = one
        lines.addWidget(one)
    other.setCentralWidget(held)
    other.show()
    return other



def crowded():
    """A window in which a banner of its own lies over a button, and another button can change places with the one under it."""
    other = QMainWindow()
    other.setWindowTitle(f"Probe {NAME} crowded")
    other.resize(300, 260)
    ground = QWidget()
    other.setCentralWidget(ground)
    # The last one lies over those before it.
    for name, x, y, wide, high in (("Under", 40, 40, 160, 36), ("Wanders", 40, 120, 160, 36), ("Stands", 40, 180, 160, 36), ("Banner", 20, 20, 220, 80)):
        one = fields[name] = QPushButton(name, ground)
        one.setGeometry(x, y, wide, high)
        one.clicked.connect(lambda _, name=name: log("clicked", button=name))
    other.show()
    return other


def leaves(name):
    """Takes one of its things away and leaves the place empty, so that nothing moves and the next one takes its number."""
    one = fields.pop(name)
    gap = QWidget()
    gap.setFixedHeight(one.height())
    one.parentWidget().layout().replaceWidget(one, gap)
    one.setParent(None)
    one.deleteLater()
    log("gone", field=name)


def does():
    try:
        word = open(DO).read().strip()
    except OSError:
        return
    if word == over["word"]:
        return
    over["word"] = word
    # The app puts its own cursor in a field, as many do after a click or a while.
    if word.startswith("jump "):
        _, jump["to"], after, _ = word.split()
        jump["to"] = None if jump["to"] == "nowhere" else jump["to"]
        jump["after"] = int(after)
        log("ready")
        return
    # Leaves its other windows as they are.
    if word == "file":
        choose()
        return
    if word.startswith(("counts ", "hides ")):
        was = turns["field"]
        turns["to"], turns["field"], _ = word.split()
        if was in fields:
            fields[was].setAccessibleName(was)
            fields[was].setEchoMode(QLineEdit.EchoMode.Normal)
        log("ready")
        return
    if word.startswith("wanders "):
        for name, y in (("Wanders", 180), ("Stands", 120)):
            fields[name].move(40, y)
        log("wandered")
        return
    if word.startswith("gone "):
        leaves(word.split()[1])
        return
    if word.startswith("at "):
        one = word.split()[1]
        # With the cursor in nothing the window gets the keys itself, as when an app draws its own fields and tells of none.
        if one == "nothing":
            if window.focusWidget():
                window.focusWidget().clearFocus()
        else:
            fields[one].setFocus()
        if one == "Choices":
            fields[one].setCurrentRow(0)
        has = window.focusWidget() is None if one == "nothing" else fields[one].window().focusWidget() is fields[one]
        log("cursor", field=one if has else "elsewhere")
        return
    menu.close()
    for one in over["windows"]:
        one.close()
    opens = {"dialog": about, "tooltip": tooltip, "second": second, "parts": parts, "crowded": crowded}.get(word)
    over["windows"] = [opens()] if opens else []
    if word == "menu":
        menu.popup(window.mapToGlobal(QPoint(60, 60)))


def shown():
    # After layout, in client pixels. Fonts and themes change the height of the menu and button.
    centre = add.mapTo(window, add.rect().center())
    scale = window.devicePixelRatioF()
    log("shown", addX=round(centre.x() * scale), addY=round(centre.y() * scale))


timer = QTimer()
timer.timeout.connect(does)
timer.start(10)
window.show()
QTimer.singleShot(0, shown)
app.exec()
