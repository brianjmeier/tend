ID: AFTER-235
Status: done
Landed: cc8cf0cdb4
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The sidebar's movement blinks and stutters

**Why**

The owner, 2 Dec, with a recording of the installed app: "these
animatinos are not that smooth and there are blinks". Frame by
frame: the peek's veil over the whole window comes and goes in one
frame; keeping the sidebar open and folding it lay the window out
again every frame, so rows reflow, the canvas refits mid-way and the
chat bubble is cut for some frames; the peek starts again the
instant a fold ends.

**What**

The sidebar slides and its veil fades; nothing inside it reflows
while it moves; the canvas keeps its zoom through the move and fits
once at the end; the bubble never leaves the pane; after a fold the
peek waits for the pointer to leave the edge; under reduced motion
nothing moves.

**How**

By the movement skills kept beside the worktrees. Movement by
transform and opacity, not by width; one fit of the canvas when the
pane's width has settled. No new dependency.

**How it is proved**

Each of the four moves measured frame by frame in the browser
harness, before and after: frames taken, the sidebar's edge, the
veil's strength, the canvas zoom, the bubble's edge, layouts run.
Tests for the rules that need no timing.

- 2 Dec, 16:22 (FD-R456): started on `brian/sidebar-motion`.
- 2 Dec, 17:33 (FD-R457, FD-R458): landed on main through cc8cf0cdb4. The peek has no veil; under reduced motion the peek and the fold fade in place. Not checked in the app's own window.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: cc8cf0cdb4.
