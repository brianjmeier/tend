# UPK-133 — Safety's gated-sessions pass stops when told, like its judge

ID: UPK-133
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-212 (report 108, alpha.159). When Tend cancelled Safety's gated-sessions pass, the pass kept going: the daemon let it go after 1 s with ForeignWorkUnjoinedError, and it could still start or delete reviewer sessions after the station had moved on. `gated()` in `examples/stations/brian/stations/safety/station.ts` never read `ctx.signal`, and `reviewer.gated()` took none, so reconcile, the parallel reviewer starts and `deleteIdle` could not be stopped. R-189 had fixed only `check()`.

## What

- `gated()` returns at once on an aborted signal, runs under `passSteps(ctx.signal)`, and treats `PassStopped` as a normal stop.
- `reviewer.gated(tend, onBoard, callers, signal)` steps through reconcile, each missing reviewer's start and `deleteIdle` under `passSteps(signal)`. Starts run one at a time so a stop starts no further reviewers; a start already in flight finishes and is recorded (its failure is still reported), and the next pass's reconcile sees it.
- No `tend.sessions` call the reviewer uses takes a signal, so none is passed.
- Tests: a pass stopped while a start is pending ends at once and starts no more; an already-stopped pass does nothing; the next unstopped pass starts the missing reviewers and leaves none starting (reviewer and station tests).

## Comments

- Landed in the commit that adds this ticket.
