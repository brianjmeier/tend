# UPK-174 — A worker's active monitors live on its board as a Workers-drawn box, and a firing monitor shows as one quiet line in its conversation

ID: UPK-174
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-262 (report 149). Brian wants to see a worker's active monitors, devbox workers especially. They were folded with saved code into one chip on the row and card ("2 monitors", amber "1 of 2 alert"). Each monitor's state showed only in the chip's hover title, or on the code page behind a click. A firing monitor's steered mail read as an ordinary block in the conversation, not as "this is why the worker woke". Brian decided (ask:2d009c94) that monitors go on the worker's board the way questions do, and that a firing gets one quiet line.

## What

- `stations/workers/monitors/monitor-box.ts` draws a Monitors box (shape `workers-monitors`, `drawnBy` the Workers station id) on each worker that has a monitor. It draws on the board already holding the box, else on the worker's first board, else on a new "Monitors" board. There is one row per monitor, ordered alerting, then active, then paused/off. Each row shows:
  - the monitor's name;
  - its state: waiting, alerting (amber), paused, off, or failing N× (amber);
  - "When: … · Then: …";
  - its last summary and check time;
  - its next check;
  - once it fired, "fired 14:02 UTC, woke the worker" (or "ran <action>").
- Times are UTC clock times, like the asks widget's, not "40s ago". The box is redrawn only on change, never on a timer, so relative words would go stale.
- The tick keeps the box after `monitorRunner.tick`, and only when the tick succeeded. It redraws a worker's box only when that worker's box HTML differs from the last one drawn: at most once per run, and not at all without a change.
  - A box already on the board gets `set html`, so it keeps the place the person or agent moved it to.
  - A new box is placed beside everything else on the board (kit `occupiedBy`), and no other shape is touched.
  - A box the agent deleted comes back on the next change.
  - Removing the last monitor removes the box.
  - A board refusal is retried on the next pass and doesn't stop the other workers.
- Check monitors persist `firedAt` (set when a run triggers; an optional key in the store's exact decoder). `MonitorFact` carries it.
- The fire, error-pause, refused and interrupted mails (`reportMail`, `pausedMail`, `refusedMail`, `interruptedMail`) open with one line, e.g. `Monitor “ci” fired: all checks passed → woke the worker`, above the mail the agent always got. They are sent with `tags: ["monitor"]`.
- The chip keeps saved code. Monitors add to it only an amber "N of M alert" while one alerts. The code page stays.
- Size is reload, not the spec's install. Both conditions that would have made it install-size were already met:
  - stations already draw on their sessions' boards (`tend.board.patch` with the station hand, as `workflow-board.ts` and Backlog's status pages do);
  - the renderer already folds every letter to its sender and first line, with the rest expandable, and shows the tag in its provenance. `Transcript.test.tsx` now proves this for a monitor-tagged letter.

  No new daemon procedure or kit field is called (board read/patch and send `tags` already ship), so nothing needs feature detection. Adding a renderer branch on the `monitor` tag would have given a workflow concept a Tend code path.
- Known limit: the last-drawn cache lives in memory. A box left over from before a station restart, on a worker whose monitors were all removed meanwhile, stays until that worker gets a monitor again or the agent deletes it.

## Comments

- Fixed in the commit that adds this ticket.
