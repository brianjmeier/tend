# UPK-280 — PRs reads a live worker as running, and never gives up on one it could not see

ID: UPK-280
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-394 (report 160). Around the alpha.203 daemon restart, the PRs station gave up on #3883 review, #3892 fix, #4146 fix and earlier #4109 self-review. Each gave up with "received the brief but never reported; it may lack the prs actions", and then stopped trying at that head. None of the workers lacked the actions. #4146's fixer pushed and filed, and #3892's report was refused because its assignment was already closed.

There were three causes:
- The roster read in `stations/prs/io.ts` judged running only by the Workers projection. That projection calls an alive session "returned" when its conversation is idle with a revision, even when no turn has ended yet (for example, its brief mail held across a restart). So the lanes saw it stop with no turnEnd and counted "quit without reporting".
- A worker missing from the listing ("departed") was dropped from the roster, and the lanes (`lib/lanes/roster.ts` `lanesVanished`) also counted that as a quit.
- A give-up for "quit without reporting" closed its assignment, so a later report at the same head was refused as stale. Only "nothing changed" give-ups could be revived.

## What

- `stations/prs/io.ts`: a worker Tend lists alive, whose conversation has not ended a turn and has not exited or failed, reads as running. An archived worker reaches the lanes as seen gone (`alive: false, offBoard: true`). A departed one, missing from the listing, does not reach them at all.
- `lib/lanes`: a kept session that leaves the listing without being seen gone is unknown, not quit (`isUnobserved`). Its turn rests, it counts no failure, and the orphan release still frees its assignment if it never returns. PRs readers of the roster (`retireFinishedFixers`, departures) look only at listed sessions.
- A never-reported give-up ("quit without reporting" or "nothing changed") abandons its assignment as given-up, so a report the worker files later at that head is accepted and settles the lane. A new head re-opens the lane as before.
- The give-up names what was seen: "its session was never seen running", "its session ended without a report" or "its turn ended without a report".

Tests: `stations/prs/io.test.ts` (an alive worker whose turn has not ended reads as running while its roster state lags; archived workers are seen gone and departed ones are absent) and `lib/lanes/store.test.ts` (missing for two ticks counts no failure; seen gone still fails and gives up after two; a turn that ended still gives up with the new words; a late report after the give-up settles the lane).

## Comments

- Landed in the commit that carries `R-394 · UPK-280`.
- The live state on dev-brian could not be read from this Mac, so the cause was reproduced from the code path, not from the devbox's records.
