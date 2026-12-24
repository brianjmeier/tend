ID: COMP-15
Status: backlog
Type: bug
Created: 2026-12-24
Project: companion

# The keyboard comes back a moment late when an app in the background opens a window

**Why**: An act of a Tendy in an app in the background can make that app open a
window, such as a new window from a menu. Chrome comes to the front for it. The driver
then gives the keyboard back to the app the person uses, a moment after the window
opened. A letter typed in that moment does not reach the person's app.

Nobody can tell before an act whether it will open a window, so Tend cannot refuse
such an act beforehand. The driver is what notices it and gives the keyboard back.

**What**: ask the person first whether this is to be taken up with the makers of
cua-driver. Until then, look at each new version of the driver for a change there.

**When to take it up**: with the next change of the driver's version.

**How to verify**: on GitHub's Macs, type in one app while a Tendy opens a window in
another, from a menu, by a shortcut and by a button of a page. Every letter arrives, in
Chrome as in TextEdit.
