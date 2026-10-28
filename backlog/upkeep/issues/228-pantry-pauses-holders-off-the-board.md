# UPK-228 — Pantry pauses holders that are off the board or finished, and a waiting ask names its place and who holds the room

ID: UPK-228
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

On dev-brian a Worker's database ask (lease l-fd3f11bf) waited 15+ minutes
behind "waiting for another database to stop" while the pool ran full. Several
leases belonged to holders that were finished or not on the Workers board
(read "gone · sess-…"), yet Workers renewed them all as working every pass:
`renewAskOf` counted any holder not proven gone as standing, and only an
exited board session could pause. A supervisor could not give back a finished
child's database, and the waiting Worker heard no place in line and no holders.

## What

- Workers' renew pauses a holder after the 30-minute grace when it is off the
  board and Tend does not answer that its turn is running, or when its Workers
  record says done or closed (done, leaving, departed) and it is not running.
  A proven-gone holder is still released. The renew carries `pausedSince`, so
  Pantry's paused clock (and the page row's age) starts when the holder began
  to rest, and the lease is dropped a day later.
- A holder Workers cannot name reads "off the board · <id>", not "gone".
- `releaseDatabase` takes `holder` (a session id): the holder itself, its
  supervisor per the Workers record, or the person may give back its
  databases; anyone else is refused with who may.
- A start waiting for room names its place in line and each lease holding a
  running database: name, session, working or paused, and since when. The
  Worker's answer carries it; its card chip keeps the short words.

## Comments

- Landed in the commit that carries this ticket (trailer `R-333 · UPK-228`).
- Tests: `workers/database.test.ts` (off-board and finished holders paused,
  running off-board holder kept working, holder release permissions),
  `pantry/pool.test.ts` (paused-off-board lease stopped with data kept,
  dropped a day after it left; room wait names place and holders).
