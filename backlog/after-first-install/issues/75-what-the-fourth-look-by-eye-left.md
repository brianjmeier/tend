ID: AFTER-75
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# What the fourth look by eye left

**Why**: The fourth look at the canvas line found seventeen new things. Six were fixed before the install (FD-R170). These are the rest: none stops work, each is a place a person stumbles.

**What**:
1. On the phone the comment's box does not cover its card's words or the pin just placed (with AFTER-73).
2. An open thread's Reply field comes next in Tab order after its pin, not after every other pin and the bar.
3. Tab never lands on the page's body: after "Say something to …" it goes on to the sidebar.
4. At the bubble's whole step a turn's row still names what was drawn.
5. A tooltip that opens because Esc moved the focus does not cost the next Esc; on touch a tooltip does not stay up after the tap.
6. With the bubble open an arrow does not stand on a card's words.
7. The role menu closes when a role is chosen.
8. On the phone a reload opens the garden that was open, as the desktop does.
9. A message queued behind a turn whose program ended reads as waiting, not as sent.
10. The refused rename's field keeps its width beside the refusal.
11. Going up from a child garden costs one Esc when the garden above had its bubble open: today the step up opens that bubble and the next Esc only folds it.
12. The other window takes the theme at once: today about two seconds.

**How it is proved**: A page test per item; a rule in the layout bed (AFTER-61) for 1 and 6.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK4-REPORT.md`, new findings 4, 6, 7, 9, 10, 11, 13 to 17 and the table's 16, with shots in `scratch-canvasline/shots7/`.

## Comments
2026-11-29: filed from the fourth look by eye.
2026-11-29: items 7 (the role menu closes when a role is chosen, and the focus goes back to its press) and 10 (the refused rename's field keeps its width) are built. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install. The other ten are open.
2026-11-29: items 1 (with AFTER-73: the phone's box takes the place that covers its pin least; the look's case, bubble at half or keyboard up, is a page test, as the layout bed could not stage it) and 2 (an open thread's Reply field comes right after its pin in Tab order) are built. On `brian/next-line`, not on main and in no install. Open: 3, 4, 5, 6, 8, 9, 11, 12.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
2026-11-30: status set to match: its commits are on main with the second line.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
