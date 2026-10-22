# UPK-04 — The Workers database call answers within the agent's tool timeout and says what Pantry is waiting on

ID: UPK-04
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

`actions.workers.database` polled inside the call for up to eight minutes, but
MCP clients give up at 120 s (R-37, R-56). When Pantry finished in between, the
call returned its ready answer to a caller that had already gone, forgot the
request, and the loop's tick skipped it as still active, so no message followed.
A Worker held at Pantry's disk floor heard only a bare timeout: the waiting text
never read Pantry's progress note (R-46, R-48, R-54).

## What

In `examples/stations/brian/stations/workers/database.ts`, `DATABASE_WAIT_MS` is
45 s and the deadline starts at the call's entry, so standing the Worker in a
clone of its own counts against the same wait. Every waiting answer goes
through `waitingText`, which adds `Pantry is <progress>.` and the
still-waiting line. The tick mails any answer Pantry gave, except one the call
already returned (keyed by request id and opening time); a call whose answer
the tick mailed first says so instead of failing. The action description says
it answers within a minute and messages when the database is ready.

`stations/pantry/pool.ts` notes a disk wait as `waiting for disk: <free> free,
Pantry keeps <floor> free; it gives up after <n> minutes`.

Tests in `workers/database.test.ts` (disk note in the waiting text, wait under a
minute, clone move inside the budget, a lease settled while the call runs is
mailed once) and `pantry/pool.test.ts` (the disk note) carry the regression.

## Comments

Fixed in tend (station code; reload). Mirrored into the setup's
`contexts/workers/` and `contexts/pantry/` and pushed to ai-sharing `main`.
