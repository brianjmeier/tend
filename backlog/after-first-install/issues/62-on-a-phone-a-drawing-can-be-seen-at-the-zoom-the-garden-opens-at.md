ID: AFTER-62
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# On a phone, a drawing counts as seen at the zoom the garden opens at

**Why**: A changed drawing keeps its outline until it is really in view, and "in view" asks for at least half size. On a phone a garden with wide cards opens fitted at less than that (44 % was seen), so nothing there ever counts as seen and every outline stays until the person zooms in.

**What**: Lean (the lead's, his to overrule): what counts as readable is measured against the zoom the garden opens at on that device, so a garden as it opens can be seen. The other way: a garden never opens below the floor, and a phone opens on the newest card at reading size.

**How it is proved**: A page test at a phone's size with a card wider than the screen: the garden opens, the changed card is in view, and a second later its outline is gone without a zoom.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOKFIX2-REPORT.md`, the questions it could not ask; the seen rule on the canvas line (FRAME-24).

## Comments
2026-11-29: filed from the fix round of the second look by eye at the canvas line; so before that round too.
2026-11-29: built (FD-R177): a changed card counts as seen after a second at half size or the zoom the garden opens at on this device, whichever is lower; the floor is still stated once. Page tests at 380 px and a rule in the layout bed on the phone's size. Reviewed: nothing to fix; no lower bound is set, which is a question for Brian. On `brian/next-line`, not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
