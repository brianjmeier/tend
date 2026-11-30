ID: AFTER-60
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The sidebar's waits-on-you dot shows as soon as the ask opens

**Why**: A garden's red dot in the sidebar was missing right after its Tendy asked and appeared about a minute later. Seen on 27 Nov and on both looks of 29 Nov: the dot comes and goes between loads.

**What**: The dot is there from the moment the ask is in the data the page draws from, on the Tendy's row and on every garden above it, and stays until the ask is answered or dismissed.

**How it is proved**: A test through the sidebar on the fake: an ask arrives, the dot is drawn in the same render; a reload keeps it.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK2-REPORT.md`, row 17c; `/Users/brianmeier/dev/tend-worktrees/scratch-RUN-REPORT.md`, "Worker Caraway".

## Comments
2026-11-29: filed from the second look by eye at the canvas line on a scratch daemon.
2026-11-29: looked into on the canvas line: not a timing defect. The dot is drawn in the same render as the ask arrives and a reload keeps it (the sidebar reads the same data as the board). It seemed to come and go because the sidebar by design leaves the dot off the garden in view, off a row whose parent is in view, and off a row on the path: in each cited shot the row without a dot is one of those. Nothing changed. What is left is his to say: whether the dot should also show on the garden in view or its parent. The lead's lean is to leave it, since the garden in view shows the ask itself.
2026-11-29: Brian picked "No dot on the garden in view", which is what is built. Nothing to change; closed.
