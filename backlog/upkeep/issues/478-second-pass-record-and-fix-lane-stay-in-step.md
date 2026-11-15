# UPK-478 — The second-pass record and the fix lane stay in step: a re-asked pass's refile is settled, and a closed round's pass is handled

ID: UPK-478
Status: done
Type: bug
Created: 2026-11-14
Project: upkeep

## Why

R-678 (report 335, with R-683, R-685 and R-687 joined). Two ways Fixers' second-pass record (`second-pass.json`) and the fix lane fell out of step on the devbox. Each time the row read stuck and no agent action cleared it.

- (A) #4467: plucky-oriole's second pass filed `land: true` at b11a85f21 and was told "accepted". The station never pushed it, and `actions.fixers.push` kept answering "second pass is still reading the fix". Cause: when the station's own `git push` of an accepted land fails, `settleSecondPass` credits the pass (its assignment ends `completed`) and keeps the pass owed. If the head then moves, `retryOwedPush` (store.ts) re-asks with a `second-pass` press. The pass's obligation id was `second-pass:<fix assignment>` (second-pass.ts), and the credited pass had already receipted it. So the press could open no fresh assignment and only relayed words to the old session. The worker's refile then hit a `completed` assignment, and admission called it `duplicate`: it answered "accepted" and filed nothing. Its rest counted as a turn with nothing changed, up to the give-up, and the pass stayed owed for ever. The earlier refused `blocked` filing only added strikes; it was not the cause.
- (B) #4454: a second pass started for a fix round whose commit was already on GitHub. `creditStationPushes` files `pushed` for the fix lane when the PR's head equals the prepared commit. In the same tick the second-pass lane still started, because `isSecondPassOwed` (rules.ts) compared assignment ids only. When that pass filed, its round was gone, and `settleSecondPass` returned the non-retryable "The second pass filed for a fix the station no longer holds".

## What

- The second-pass obligation id now carries the pass's `at`: `second-pass:<fix assignment>@<at>`. Every re-ask stamps a new `at` (the station's own re-ask after a push it could not make, or a Fix press), so the re-ask is new work that opens a fresh assignment. The refile is then settled and pushed, still pinned to the head the pass read. On reload, a pass that is already owed and was swallowed this way starts afresh. A pass that is running is not doubled.
- `isSecondPassOwed` is false once the PR's head is the first line's committed commit, so no second pass starts for a round that is already pushed, and Push no longer refuses it on those grounds.
- A second pass that files after its fix round closed is handled at the PR's current head, with no station failure. The station drops the stale record. If the pass filed a commit other than the head, the worker is told nothing was pushed. The station stays the only pusher.

## Comments

- Fix landed in the commit that adds this ticket (`fix(stations): …`, trailer `R-678 · UPK-478`). Tests: `examples/stations/brian/lib/pr-station/second-pass.test.ts` ("the second-pass record and the fix lane stay in step"). `first-line.test.ts` now moves the head to a SHA other than the committed fix's.
