ID: AFTER-73
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# Four small things left on a comment at a spot

**Why**: The last look-fix round on pins and spots (FRAME-27) fixed the look's five findings and wrote down four things it saw and left.

**What**:
1. A spot's comment box never covers its own card's bar.
2. On the phone, when the bar has no room beside its card, the asking line does not lie over the card above.
3. A pin keeps its number across a reload: today numbers are given again from the data, so the gap a dropped pin left closes. This needs the order placed on threads and drafts, so it goes with an install that moves the wire.
4. Esc while a spot is asked for leaves the comment on the page as a whole without moving the drawing: today the composer opens in the card's head and pushes the drawing down.

**How it is proved**: A rule in the layout bed (AFTER-61) for 1, 2 and 4; a test through the page that drops pin 2 of 3, reloads, and reads 1 and 3 for the third.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOKFIX3B-REPORT.md`, items 1, 4 and 7.

## Comments
2026-11-29: filed from the report of the pins and spots round.
2026-11-29: built (FD-R178). 1: one rule places a spot's box: beside the pin, then under, then over, the first that covers neither the pin nor the bar; with no free place, the one that covers its pin least, never taller than the open part. 2: on the phone a bar with no room beside its card stands on its own card's top-right corner, over no other card. 3: a pin's number is its rank over every spot thread on the page, resolved ones too, by when made; a draft keeps the number it was placed with on this device; no change on the wire. A sent draft's number can still change once, when its thread arrives: after an earlier draft was dropped, for two drafts sent in one letter, with two devices drafting at once. 4: a comment on a page as a whole floats under the bar on every kind of card, so the drawing does not move and the bar's presses stay. Not looked at by eye: the floating composer on a markdown page, a list and an ask. On `brian/next-line`, not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
