ID: COMP-14
Status: backlog
Type: feature
Created: 2026-12-24
Project: companion

# Choose a menu by name from behind when two windows of an app are scaled

**Why**: On Linux the driver finds a window among those of its app by its place
and size. An app that draws at another scale tells both in pixels of its own, so
with two windows open the driver knows neither and looks for a menu in both. Of
two entries with the same path, such as Save in each of two documents, it takes
the first it finds, whichever window was meant. So `computer.menu` is refused
then, and the answer says to take over and click the menu by its row. Two windows
at the same place and of the same size are refused for the same reason, at any
scale.

**What**: Tend's own helper chooses the entry, as it already sets a value and
scrolls by a row (`native/computer-linux/src/focus.rs`). It takes:

- The menu bar of the one window that the app's own process was proven to tell
  of, and the path from there by name. A group without a name is passed through.
  Two entries of one name, one that is switched off and one that only opens
  another menu are refused.
- The entry's own action while its menu stays closed. GTK 3 and Qt tell the
  entries of a closed menu. An app that tells them only once the menu is open, or
  declines the action before that, stays refused, since an open menu takes the
  person's keyboard.
- The keyboard given back when the entry brings a window of the app to the front.
  The driver does that today.
- The checks every other action has: the app is still allowed, no file dialog is
  up, and the window is still that app's right before.

Then decide whether the helper does it for every window, so that there is one way
and not two.

**When to take it up**: when people who use a scaled screen are asked for a
takeover because of a menu.

**How to verify**: open two windows of a GTK 3 app and of a Qt app at scale 2
that share one menu entry and each have one of their own, and bring another app
to the front. `computer.menu` chooses the shared entry in the window that was
meant, and an entry that only the other one has is refused. The app in front
keeps the keyboard, also when the entry opens a dialog. The same holds for two
windows at one place at scale 1.
