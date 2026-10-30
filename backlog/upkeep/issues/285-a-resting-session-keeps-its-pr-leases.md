# UPK-285 — A session resting between turns keeps its PR leases, and a stopped one is told once

ID: UPK-285
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-400 (reports 163, 164). The RLS planner humble-heron lost the leases on its six stacked draft PRs every time its live conversation rested between turns, and was told "your session stopped, so no one holds it now". With the leases free, the PRs station's fixers pushed over its reviewed restack. A Worker that released #4060 itself and ended its turn got the same "stopped" notice three times. Each copy woke it again.

Tend parks a resting conversation's program. Its session then reads `alive: false` and its conversation status reads `exited`, exactly like a program that really exited. `isExited` in `lib/session-life.ts` counted both as a stop, so `standingOf` in `stations/prs/lease-io.ts` judged the planner exited after `EXITED_GRACE_MS`, and the draft's lease was let go.

The #4060 repeats came from the "pushed while unheld" row in `lib/pr-leases.ts`. When a holder pushed and then released before a pass saw the new head, the next pass gave the lease back to the releaser for its own earlier push and erased its release mark. Each later stop dropped the lease again with a notice, the notice woke the Worker, and it re-took the lease from its branch. The notice's request id included `facts.now`, so delivery never deduped a repeat.

## What

- `hasStopped` (`lib/session-life.ts`): a conversation has stopped only when its status is `failed` or its last turn ended with the program's exit (`turnEnd.kind === "exited"`). A parked rest keeps `turnEnd` `ended` or `interrupted`. `isExited` is unchanged for its other callers (database pause, finished-PR archive).
- `standingOf` (`stations/prs/lease-io.ts`) judges a session that has not stopped "idle" whatever its `alive` flag, so its leases follow the idle rows: kept in draft, with the 24 h wake and the unpushed-work keep. Only a stopped conversation becomes "exited" after the grace.
- The PRs station's life seam (`stations/prs/station.ts`) passes the session's conversation status and `turnEnd` from its props when `sessions.await` answers "resting".
- `reconcileLeases`: a push made before the pusher's own release no longer hands the lease back. The "stopped" notice is keyed on the PR, the holder and the lease's `since` (`lease-stopped`), and is never sent to a holder with a release mark. The supervisor's "dropped" notice from UPK-284 is keyed on the same drop, so it is sent once too.

Tests: `lease-io.test.ts` (parked is idle past the grace; program exit and failure are exited), `pr-leases.test.ts` (one request id over three passes at different times; no notice after a release; no re-take from a push before the release), `leases.test.ts` (a parked draft holder keeps its lease 31 min and 2 h after rest and nobody is told; a holder that pushed, released and stopped is never told). The harness's `exits` now means a program exit, and `parks` is a parked rest.

## Comments

- Landed in the commit that carries `R-400 · UPK-285`.
- humble-heron's PRs and #4060 are all drafts, so they took the draft path this fixes. The out-of-draft rest row is unchanged: a holder resting on a PR out of draft still hands it to Pull Requests on the next pass, the same as before for a holder resting at its prompt.
- The spec said a parked rest's conversation status is not `exited`. It is: the daemon's `restingSummary` reports `exited` for every rest. `turnEnd` is the field that tells a parked rest from a real exit.
- Built on UPK-284, which landed while this was in progress: a holder with unpushed work keeps its lease whatever its standing, and this fix decides which holders count as stopped at all.
- A resting session missing from the PRs station's props still reads `{ alive: false }` with no conversation. It is now judged idle rather than exited.
