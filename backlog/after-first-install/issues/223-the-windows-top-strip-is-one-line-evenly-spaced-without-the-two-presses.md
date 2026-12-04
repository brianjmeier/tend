ID: AFTER-223
Status: done
Landed: 1829b1d3a8
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The window's top strip is one line, evenly spaced, without the two presses

**Why**

The owner, 2 Dec, on a picture of the strip with the sidebar folded:
"these elements should be vertically alinged and better spaced". And on
"Split right" and "Open in its own window" at its right end: "these
buttons should go. We can already do both by just dragging tabs".

**What**

The window buttons, the two arrows and the tabs share one centre line in
every state of the strip, with one gap between the three groups and a
tighter equal one between the arrows. The two presses are gone; dragging
a tab still does both, and every other existing way stays.

**How**

Brief: `~/dev/tend-worktrees/top-line-BUILD.md`. Measured in his
picture: buttons' centre 22.5 px down, arrows 24, tabs 29.5. The lead's
lean: the buttons and arrows move to the tabs' centre, because the
selected tab stands on the pane's line.

**How it is proved**

Tests on what places each group; pictures with a ruler line and
measures. The window buttons are drawn by macOS, so the real window is
looked at after the install.
- 2 Dec, 13:30 (FD-R437): landed on main in the same suite; the native window test passes. The lift of 1.5 px for the window buttons is a guess until the real window is seen after the install.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 1829b1d3a8.
