ID: AFTER-69
Status: done
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# Three small looks: the folder picker's path twice, the zoom presses' steps, the comment field's focus ring

**Why**: Seen on the third look: the folder pickers cut a known path with "…" and then repeat it whole on the next line; the zoom presses step past 50 % and 200 % (100 → … → 23 %, and up to 207 %) so a round size cannot be reached by pressing; the comment field's focus ring is blue at 1440 and amber on the phone.

**What**: A known folder's path is said once, whole. The zoom presses land on round sizes that include 50 %, 100 % and 200 %. The comment field's focus ring is the app's one focus colour on every screen.

**How it is proved**: Page tests of the picker's row, of the sizes the two presses walk through, and of the field's ring at both sizes.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK3-REPORT.md`, new finding 17.

## Comments
2026-11-29: filed from the third look by eye at the canvas line on a scratch daemon.
2026-11-29: on brian/night-nits the folder picker says a known folder's path once and whole, and both comment fields, the new comment and the reply, draw the app's one focus ring; the zoom presses' steps are left.
2026-11-29: built (FD-R173): the zoom presses step along 25, 33, 50, 67, 75, 100, 125, 150, 200 and 300 % from the zoom shown, and each tooltip names the size it goes to. At an end the press stays reachable by keyboard, says it is unavailable, and does nothing. With the path and both rings done earlier, the ticket is whole. VoiceOver was not tried. On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
