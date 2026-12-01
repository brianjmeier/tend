ID: AFTER-51
Status: done
Type: task
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A fork that waits for its starter's turn says so where the person looks

**Why**: "waits for <starter>'s turn to end" is drawn only as a card's state line, and a Builder's garden draws no cards, so on four real forks it was never seen: the fork's own view said "Idle". The wait was about 2 s each time, so this is small; it matters when a starter's turn runs long after the fork call.

**What**: The fork's own view and its row in the sidebar say it waits for its starter's turn to end, in the place that says "Idle" today. Built with the turn's card on the canvas (FRAME-23 line), not before.

**How it is proved**: A test starts a fork while the starter's turn is held open and reads the fork's view and its row.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, surprise 5.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
2026-11-29: built: a fork's row in the sidebar reads "waits for <starter>'s turn to end" (it was empty), proved on the daemon with the starter's turn held open; its bubble head and header say the same. The "Idle" seen on real runs did not reproduce in a test, so a real fork run must check the fork's own view. On touch screens the row still reads "resting · waits for …", which needs a fact on the row view (not done). On `brian/next-line` (whole suite green at `aa6d8a1a41`), not on main and in no install.
2026-11-30: on main (65488b8928) with the second line, joined onto the night's other lanes: whole suite green, the seal bed green with its 29 layout rules, and looked at in a browser at the Mac's size and at 380 px (Home, the Start sheet, a started Tendy with a real ask, the bubble). In the next install.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
