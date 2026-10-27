# UPK-179 — A builder start stopped or reloaded between spawn and lease never leaves a second builder on the case

ID: UPK-179
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-273 (report 158). R-267 got two builders. vivid-parrot was spawned at 21:46:11Z. The upkeep pass's stop had fired at 21:44:46Z, so the lease update after the spawn (`buildStarted`) threw `PassStopped`. The case stayed queued with no builder. The next pass, at 21:56Z, spawned jade-crane for the same case. vivid-parrot landed 2fb6ee6 without a lease, and jade-crane built a duplicate before it held. A station reload in the same window ("retired activation", 21:34Z) takes the same path.

## What

- **The lease is recorded even when the pass has stopped.** `startBuilder` writes `buildStarted` through `upkeepFile.record`. That is the same file and the same series as `update`, but it runs whether or not the signal has fired. `storedAt` takes `{ inTurn, always }` for this.
- **Recording is idempotent.** `buildStarted` for a case that is already building with the same builder returns that case. A pass that adopted the session and a stopped start that records it afterwards agree, and nothing gets rested.
- **An unrecorded builder is adopted.** If a case has no builder, `startBuilder` first looks for a live session named for it: the worker delegate's "… · R-N — title" or Upkeep's "R-N · build · …". It hands that session to `findOrCreateSession`, which tells it to build. This covers starts where the delegate spawned a session but was stopped before it returned the id (worker-launch's roster write throws once stopped).
- **The build brief and the rebuild words** tell the builder to look for its case's ticket trailer (`R-N · UPK-`) on origin/main before building and before pushing. If the trailer is there, the builder stops and holds with "already landed".

## Comments

- Landed in the commit "fix(upkeep): a builder start stopped or reloaded between spawn and lease never leaves a second builder on the case". Size: reload.
- Known limit: a pass that reads its sessions while the delegate is still spawning can still start a second builder. Upkeep would need a "starting" mark written before the delegate (spec option a) to close that window. Add it if this recurs.
