"""The Qt probe: the same things as gtk.py."""
import json, os, sys, time
from PyQt6.QtCore import QEvent, QObject, QPoint, Qt, QTimer
from PyQt6.QtWidgets import (QApplication, QFileDialog, QLabel, QLineEdit, QDialog, QMainWindow, QMessageBox, QPlainTextEdit, QPushButton, QScrollArea,
                             QSlider, QSpinBox, QVBoxLayout, QWidget)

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
for name in ("Name", "Notes", "Password"):
    entry = fields[name] = QLineEdit()
    entry.setAccessibleName(name)
    entry.setPlaceholderText(name)
    if name == "Password":
        entry.setEchoMode(QLineEdit.EchoMode.Password)
    entry.textChanged.connect(lambda value, name=name: log("changed", field=name, value=value))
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
    held = Second()
    lines = QVBoxLayout(held)
    for name in ("Other", "Pin"):
        entry = QLineEdit()
        entry.setAccessibleName(name)
        if name == "Pin":
            entry.setEchoMode(QLineEdit.EchoMode.Password)
        entry.textChanged.connect(lambda value, name=name: log("changed", field=name, value=value))
        lines.addWidget(entry)
    lines.addStretch()
    other.setCentralWidget(held)
    other.show()
    return other


def does():
    try:
        word = open(DO).read().strip()
    except OSError:
        return
    if word == over["word"]:
        return
    over["word"] = word
    # The app puts its own cursor in a field, as many do after a click or a while.
    if word.startswith("at "):
        one = word.split()[1]
        fields[one].setFocus()
        log("cursor", field=window.focusWidget().accessibleName())
        return
    menu.close()
    for one in over["windows"]:
        one.close()
    opens = {"dialog": about, "tooltip": tooltip, "second": second}.get(word)
    over["windows"] = [opens()] if opens else []
    if word == "menu":
        menu.popup(window.mapToGlobal(QPoint(60, 60)))


timer = QTimer()
timer.timeout.connect(does)
timer.start(50)
window.show()
log("shown")
app.exec()
