# UPK-01 — The prs loop retries a read a moving pull request interrupted

ID: UPK-01
Status: done
Type: bug
Created: 2026-10-11
Project: upkeep

## Why

An agent's prs loop read the nested sources of PR #3767 while the pull request
changed underneath it. The read threw and the station loop logged
`[tend] the prs loop failed: Error: PR #3767 changed during nested source reading`.
One in-flight update stopping the whole loop is wrong: the loop should take the
fresh head and carry on, and only defer when the source will not settle.

## What

`examples/stations/brian/stations/prs/store.ts` now reads the complete source
through a bounded retry. `readAllPages` calls a new `readOnce` up to
`READ_ATTEMPTS` (2) times, discarding an attempt whose nested page reports a
moved head (`SourceMovedOn`) and retrying the whole read. If the second attempt
also sees a moved head, the store's `tick` catches `SourceMovedOn` and returns,
so the tick defers and keeps the last good read instead of failing the loop.
Budget accounting moved out of the per-attempt read into `account`/`spent`, so
the aborted attempt still counts against the rate window. Malformed-cursor and
genuine provider errors still propagate, and the explicit `reconcile` action
still reports a read that would not settle.

`examples/stations/brian/stations/prs/pagination.test.ts` proves it: a moved
head is retried within one refresh (two outer reads) and a sibling's fix starts;
a source that keeps moving does not reject and recovers on the next tick;
missing, stalled and cyclic nested cursors still reject. The fixture hook
`whileEveryNestedGitHubAnswers` in `testing/tend.ts` drives the second case.

## Comments

Fixed in tend `a7d7669` (station code; reload). The tests and fixture carry the
regression. Mirrored into the setup's `contexts/prs/` and pushed to ai-sharing
`main`.
