ID: AFTER-61
Status: done
Type: task
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# What the looks by eye check runs as a test of real boxes

**Why**: Two looks by eye at the canvas line found thirty-one things the suite could not see, and one fix made without looking broke something else: the bubble taller than the window, Home's Tendy above the window, an ask 30 px wide. All are layout: where a box really ends up in a real engine. The tests hand sizes in and read the page as text, so a class that collapses a box passes.

**What**: A bed that draws the app's page on its fake data in a real web view at named window sizes and reads real boxes, with one check per rule the looks found: the bubble and the Tendy lie inside the pane at every step; the bubble's head and composer are wholly in view; an ask's card is at least as wide as its words need; the zoom corner, the arrows, the Tendy and the bubble do not overlap; a card's outline is its card's box; Home's bubble is under the head strip. On the hidden WKWebView the seal bed already drives (`bun run test:seal`), with no new dependency; if that cannot be done, the ticket stops and says what it would take.

**How it is proved**: Each check fails on the commit before its fix and passes after (the commits are named in the two look-fix reports). The bed runs in the install's test groups in under two minutes.

**Ref**: reports `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK-REPORT.md` and `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOK2-REPORT.md`; the seal bed, `native/shell/tests/seal/`.

## Comments
2026-11-29: filed from the second look by eye at the canvas line on a scratch daemon.
2026-11-29: built on the canvas line (`brian/canvas-line`), not yet on main. A fifth window, `layout`, in `bun run test:seal` draws the real app on fake data in the hidden web view at 1440×900, 900×700 and a phone's 380×820, light and dark, and reads real boxes for eight rules: the seven of this ticket and "every press of the bubble's step changes its size". Five of them were proved to go red when their fix is undone. It adds about a minute to the seal run (128 s to about 155 s), so the bed alone is under two minutes but is not a group of its own. Two findings it made: at 900×700 an ask brought in by its arrow is left 15 px above the canvas's top; on a phone a window opened straight onto a Tendy's tab draws nothing in the web view (being traced).
2026-11-29: Three rules added to `native/shell/tests/seal/laid.ts` on brian/canvas-line (LOOKFIX3): nothing a press brings in lies under the Send line; a selected card's bar covers no words and is not drawn while its card is out of the open part; the zoom read after a reopen is the zoom that was left. The first two go red with their fix undone. The third did not go red with the old measure undone: every bed scene holds an ask card exactly 720 px wide, so the old measure reads the same. Status unchanged; the rest of the ticket is not mine.
2026-11-29: Four rules added to `laid.ts` on brian/canvas-line (LOOKFIX3B): the drawing's box in its card is the same before, during and after asking for a spot; an open comment's box lies wholly inside the open part and is not drawn while its card is out of it; two phone pins do not overlap and each takes a press within 44 px; the asking line ends inside the pane on the phone. Each went red with its fix undone. The bed takes about 90 s of its 110 s watchdog. Status unchanged.
2026-11-29: Four rules added to `laid.ts` on brian/canvas-line (LOOKFIX4): a Fixer's garden is a canvas with its Tendy and no line names a region; a pin tapped on the phone has its middle within its seen size of the tap; a selected card with only its head in the pane has its bar inside the open part; a comment letter's line in the bubble has no cut text. The pins rule now also checks that a press where finger room overlaps opens the nearer pin, and the bar rule reads "wholly out of the pane". Each new rule went red with its fix undone. The bed takes about 98 s of its 110 s watchdog. Status unchanged.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
