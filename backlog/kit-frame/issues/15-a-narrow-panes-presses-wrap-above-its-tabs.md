ID: FRAME-15
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The app drawn from the kit](../spec.md)

# A narrow pane's presses wrap onto a row above its tabs

**Why**: Seen in the walk through of 27 November: with a split at 1440 and three tabs in one pane, "Split right", "Open in its own window" and "Close pane" no longer fit beside the tabs and take a row of their own above them, so the two panes' tab rows sit at different heights.

**What**: Keep one row in a narrow pane: decide whether the presses fold into one menu, lose their words, or the tabs scroll.

**How it is proved**: A shot of a split at 1440 with three tabs in one pane, both tab rows at one height.

**Ref**: `tmp/frame-shots/walk-17-split-two-gardens-1440.png`; the pane's strip in `apps/app/src/shell/shell.tsx`.

## Comments
2026-11-28: built on brian/night-waits: a pane's strip is one row; the tabs scroll sideways and the presses stay whole beside them, and where even that does not fit the strip itself scrolls sideways.
