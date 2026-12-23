"""Presses every button of the bar through the accessibility tree, as a program could."""
import gi

gi.require_version("Atspi", "2.0")
from gi.repository import Atspi

desk = Atspi.get_desktop(0)


def press(node):
    for at in range(node.get_child_count()):
        child = node.get_child_at_index(at)
        if child is None:
            continue
        if child.get_role() == Atspi.Role.PUSH_BUTTON:
            child.get_action_iface().do_action(0)
        press(child)


for at in range(desk.get_child_count()):
    app = desk.get_child_at_index(at)
    if app is not None and app.get_name() == "tend-computer":
        press(app)
