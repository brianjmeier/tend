ID: AFTER-64
Status: done
Landed: d033aa93e7
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# The fold press's tooltip names Esc whenever Esc folds

**Why**: While a stop is under way Esc folds the bubble (FD-R156), but the fold press's tooltip leaves its key out then, as it does while a run is live and Esc would stop it (FD-R149). The tooltip and the key disagree for those seconds.

**What**: The fold press's tooltip carries its key in exactly the states where Esc folds, read from the keys table and the one place that says what Esc does next.

**How it is proved**: A page test: with a stop pending, the tooltip names the key and Esc folds; with a run live, it does not name it and Esc stops.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOKFIX2-REPORT.md`, the questions it could not ask; `apps/app/src/descriptions/parts/tendy/`.

## Comments
2026-11-29: filed from the fix round of the second look by eye at the canvas line. Small; the fixer left it because it needs the stops store handed to the Tendy's part.
2026-11-29: built on brian/night-nits: one rule, escStops in conversation/stop.ts, says whether Esc stops; the Tendy part reads the stops store through the window port (a required field), so the fold press names Esc while a stop is under way, and Esc on the fold press then folds.
2026-11-29: the conversation reads the same rule, escStops, so Esc on a stalled Tendy with a message queued folds the bubble; its Stop still takes the queue back.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: d033aa93e7.
