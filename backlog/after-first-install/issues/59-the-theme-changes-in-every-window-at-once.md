ID: AFTER-59
Status: ready-for-agent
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
