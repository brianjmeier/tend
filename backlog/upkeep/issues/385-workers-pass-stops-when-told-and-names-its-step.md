# UPK-385 — The Workers loop pass stops when it is told to, and says which step it was in when it ran long

ID: UPK-385
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-522 (report 284). On dev-brian, a Workers loop pass hit its 10-minute limit at 21:18:26 UTC on 8 Nov and Tend aborted its signal. It ignored the abort for 10 more minutes and was let go at 21:29:16. A pass that cannot be cancelled within 1 s (ForeignWorkUnjoinedError) had been seen 5 times since 28 Oct. While a pass hangs, Workers does none of its other jobs: launches, retiring, rested work, databases, monitors and its board. The loop's run (`examples/stations/brian/stations/workers/station.ts`) awaited about 30 steps in sequence and never checked `ctx.signal`. Only `monitorRunner.tick` was given the signal. No external command it awaited saw the signal, and nothing in the log named the step it was stuck in.

## What

- The loop body runs as named steps through `namedSteps` (`lib/pass-step.ts`). Once the pass's signal aborts, no further step starts. The abort logs `[workers] the Workers pass was in <step> when its signal was aborted.`, naming the step in progress, both for the 10-minute limit and for a cancellation.
- `signalled(runner, signal)` (`lib/managed-command.ts`) ends every command a runner runs with the pass's signal: the managed runner kills the child's process group on abort.
- The rested-work checkout reads in `reconcile` (`lib/worker-delegation.ts`) run through the pass's signal when the settle comes from a pass. The settle queue keeps its other callers, launches and retirement, which run outside a pass and have no signal.
- `createSessionRetirement().pass` takes a required `signal`, and its unsaved-work reads (git, plus gh) end with it. Workers, Backlog and the PR stations pass their loop's signal.
- No signal was needed in these steps, because none of them awaits a command in the pass itself:
  - `warmSpare`: the clone runs in the background under `tend.manage` with its own signal.
  - `databases.tick`: seeds run in the background under `tend.manage`. A checkout of its own is cloned only in the database action.
  - `babysitting.advance` and `launchRequests`: they make Tend calls only, and their API takes no signal.
  
  The between-step check bounds all four.
- The daemon's loop watchdog is unchanged.

Tests:
- `stations/workers/tend.station.test.ts`:
  - A pass whose resting Worker's checkout read never answers ends promptly once aborted. The read sees the abort, and the log names "reconciling Workers and reading resting Workers' checkouts". It timed out before the change.
  - A pass that is not aborted runs through to its board and logs no stop.
- `lib/pass-step.test.ts`: steps run in order; an abort reports the step in progress and stops the next one; an abort after the pass ended reports nothing.

## Comments

- Which step hung on 8 Nov cannot be recovered. The devbox journal has no Workers line from the retired activation's last errors at 21:08:41 until the let-go at 21:29:16, and the old loop named no steps. It was the first pass after a reload, so it also ran the one-time steps (moving open asks, locking spoken drafts). The next occurrence logs "the Workers pass was in <step>".
- Landed in the commit carrying `R-522 · UPK-385`.
