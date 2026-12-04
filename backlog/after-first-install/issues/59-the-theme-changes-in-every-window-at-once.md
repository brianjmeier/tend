ID: AFTER-59
Status: done
Landed: 088ace864c
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The theme changes in every window at once, and a reload reopens the garden in view

**Why**: Switching to dark in one window left a second window (a phone context) light until it was reloaded. After the reload it opened on Home, not on the garden it had been showing.

**What**: A change of theme reaches every window and device of the person live, as other kept settings do. A reload reopens the pane on what it was showing. Find first whether each is so on main today; they were seen on the canvas line.

**How it is proved**: A test with two windows on the fake: the theme changed in one is read in the other without a reload. A test that a reload restores the garden in view.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK2-REPORT.md`, new finding 13.

## Comments
2026-11-29: filed from the second look by eye at the canvas line on a scratch daemon.
2026-11-29: looked into on the canvas line. **The reload** is already so: a window with panes reopens on the garden it showed (a test proves it); the look's phone opened on its list because a phone always opens there (ruling F22 of 23 Nov), which stands. **The theme** needs a change on the wire: kept settings that travel live are parts of the data the page draws from (automations, repositories), while the theme is read only at start and when the window is shown again. What is needed: the appearance per machine as such a part. Not taken: a second place to keep the theme. What is left of this ticket is the theme alone.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 088ace864c; with 2376b90b81. The reload half already worked.
