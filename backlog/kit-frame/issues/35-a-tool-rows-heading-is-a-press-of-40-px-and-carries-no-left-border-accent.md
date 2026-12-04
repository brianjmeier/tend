ID: FRAME-35
Status: needs-triage
Status was: todo
Type: improvement
Created: 2026-12-02
Project: kit-frame
Spec: [The app drawn from the kit](../spec.md)

# A tool row's heading is a press of 40 px and carries no left-border accent

**Why**

Seen 2 Dec in the pictures of the lane for a garden on another machine
(AFTER-196): at 390 px wide with touch, the heading that folds a failed
tool row is 24 px tall, and the row is marked by an accent on its left
border. The owner's rulings: a press is at least 40 px on touch, and no
left-border accent. Both were on main before that lane.

**What**

The fold heading of a tool row is at least 40 px tall on touch, and a
failed row is told apart without a left-border accent.

**How**

In the kit's tool row. The failed state takes the kit's own way of
saying "failed" (words and glyph).

**How it is proved**

Pictures at 390 with touch and 1440, measured: the heading's height, and
no border on one side only.
