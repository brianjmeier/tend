# UPK-366 — A supervisor releases the lease its archived Worker holds, and archiving a Worker frees its leases before it answers

ID: UPK-366
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-495 (report 212), with R-496. zesty-eagle archived its background Worker 6abcf6d3, which held #4337's lease, then called `actions.fixers.releaseLease({ pr: 4337 })`. The station refused with "Only #4337's lease holder does this, and that is 6abcf6d3-…", and mail to the archived session is refused too. The lease reached the asking fixer only about 40 s later, when the lease rules saw the holder archived.

- `release()` in `examples/stations/brian/lib/pr-station/leases.ts` looked for the holder's supervisor only among exited and idle sessions, so the supervisor of an archived holder fell through to the holder-only refusal. `leases.sessions()` already carried archived holders with their supervisor.
- `archiveMany` in `examples/stations/brian/lib/worker-retirement.ts` only marked Workers leaving and answered. Their leases were released later, in the background drain.

## What

- `release()` finds the supervisor among exited, idle and archived holders. That supervisor's release passes the lease to the oldest session asking, and the feed says "released by <supervisor> for <worker>".
- A session that is neither the holder nor its supervisor is refused with words naming who may release it: the holder, its supervisor (or the Worker supervising it once it stops or rests), or Brian with reassignLease.
- `archiveMany` releases each accepted Worker's leases through `releaseLeases(tend, sessionId)` before it answers, keyed by the Worker's session id whatever the request named it by. The drain's release still runs and finds nothing left to release.

Tests: `lib/pr-station/leases.test.ts` (an archived holder's supervisor releases to the oldest asker; a non-supervisor is refused with the new words) and `lib/worker-delegation.test.ts` (archiving by Worker id frees the session's lease to the asker, with no drain run).

Out of scope: the report's point that a read-only Worker should never take a lease. That is a separate decision.

## Comments

- Landed in the commit that carries this ticket (`R-495 · UPK-366`).
