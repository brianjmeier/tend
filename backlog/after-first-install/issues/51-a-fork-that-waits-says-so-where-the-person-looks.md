ID: AFTER-51
Status: ready-for-agent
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
