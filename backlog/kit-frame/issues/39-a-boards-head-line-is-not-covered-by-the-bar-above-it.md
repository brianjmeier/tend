ID: FRAME-39
Status: needs-triage
Status was: todo
Type: bug
Created: 2026-11-28
Project: kit-frame
Blocked by: nothing
Spec: [The app drawn from the kit](../spec.md)

# A board's head line is not covered by the bar above it

**Why**: On a lead's board at phone width, scrolling puts the line "Idle · 3h · 4 Tendies" half under the bar that holds Out and Home.

**What**: The head's line is either wholly under the bar or wholly below it at every scroll position.

**How it is proved**: A look by eye at 380 px with a board longer than the window, and a page test of the head's offset if one can see it.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye4-REPORT.md`, "Other things that looked wrong", shots 67 and 68.

## Comments
