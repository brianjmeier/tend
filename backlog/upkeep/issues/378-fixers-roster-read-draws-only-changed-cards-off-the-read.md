# UPK-378 — Fixers' roster read draws only changed worker cards, and the draws no longer hold up the read

ID: UPK-378
Status: done
Type: bug
Created: 2026-11-07
Project: upkeep

## Why

R-515 (report 230). On 7 Nov, on alpha.228, the Fixers pass hung at "the session roster read" for more than 180 s 11 times between 16:30 and 20:29 UTC. More than one pass in ten was lost, and pushes, second passes and worker starts queued behind the hung passes. The devbox daemon was slow on every call rather than stuck on one.

Cause: `examples/stations/brian/lib/pr-station/io.ts` `roster()` ran `delegation.reconcile` and `databaseWrites.list`, then awaited `tend.sessions.draw` once for each on-board worker (about 35), one after another, on every pass, including when a card had not changed. On a daemon that takes seconds per call, those round trips alone ran past the 180 s watch, and the delay grew with the number of sessions.

## What

- The pr-station `Io.roster` takes the pass watch's `step`. The reconcile and the database-writes read each run as a named step, "the worker reconcile" and "the database writes read". A hang inside the roster read now reports which of the two was slow. The store passes its `watch.step` in, and the generic lanes store still calls `roster()` with no argument.
- Card draws are no longer part of the read. `roster()` builds its rows from the projection, then starts the draws in the background: at most 4 at once, and only one batch in flight. A pass that arrives while a batch is still running starts no new draws.
- The station keeps, in memory, the last card and warning chip it drew for each session. It draws a card only when that card differs. A card that was refused, skipped by a reload or gone is drawn again on the next pass. A session that leaves the board is forgotten, so its card is drawn again when it returns. After a station restart, the first pass draws every card, as before.
- `cardRefused` still reaches the rows, taken from the last draw that finished.
- If the devbox log shows that "the worker reconcile" is the slow step, it gets the same treatment in a follow-up. It is not hidden behind a last-known roster.

Tests in `examples/stations/brian/lib/pr-station/io.test.ts`:
- Two roster reads with unchanged cards draw each card once.
- A changed card is drawn again, and no other card is.
- The read answers while a draw hangs, and names its reconcile and database reads as steps.
- A refusal shows as `cardRefused` on a later read.

The existing gone, reload and moved-to-Workers tests, and the Pantry chip test, now let the background draws finish before they check what was drawn.

## Comments

- Landed in the commit that carries `R-515 · UPK-378`. Size: reload.
