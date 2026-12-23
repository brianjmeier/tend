"""The Qt probe: the same things as gtk.py."""
import json, os, sys, time
from PyQt6.QtCore import QEvent, QObject, Qt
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


class Keys(QObject):
    def eventFilter(self, target, event):
        if event.type() == QEvent.Type.KeyPress and target is app.focusWidget():
            log("key", key=event.text() or str(event.key()), held=event.modifiers().value)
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
for name in ("Name", "Notes", "Password"):
    entry = QLineEdit()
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
window.show()
log("shown")
app.exec()
