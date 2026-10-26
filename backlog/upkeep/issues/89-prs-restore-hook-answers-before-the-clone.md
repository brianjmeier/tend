# UPK-89 — The PRs station's restore hook answers before the worker's clone is back, and prs.send retries a failed restore once

ID: UPK-89
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-150 (report 85). On the devbox at 2026-10-25T23:59:32Z, `actions.prs.send` answered: The station "prs" could not prepare "sess-e6e5c274-0650" for its restore: the hook did not answer within 60 seconds. The words never reached the worker, and the sender got only that sentence.

Found, not assumed. The devbox roster (`~/.local/state/tend/prs/roster.json`) holds the worker on PR #4047 (`brian/the-6320`) as archived, with no clone retention, and its clone directory `prs-workers/workspaces/4d0d83ad-…` no longer exists. Archiving had reclaimed the clone. So `prs.send` → `io.workers.relay` → `sessions.restore` → the PRs station's hook `delegation.restore` → `worker-lifecycle.restore` ran `workspaces.prepare`, and with no clone on disk that meant a full `git clone` of the monorepo inside the hook. It could also wait first on a teardown of that clone still in hand. Under the night's load and flapping transport, that took more than the daemon's 60s `SESSION_LIFECYCLE_HOOK_TIMEOUT_MS`. The daemon log has only the outcome, with no step timings.

## What

- `worker-lifecycle.restore` now answers at once. Inside the hook it holds the slot, so the background teardown leaves it alone, marks the record restored and forgets its cleanup intent. The clone's preparation (waiting for any teardown in hand, then `prepare`, then marking the record restored again) runs after the hook as managed station work. `preparing(tend, sessionId)` hands a follow-up that work to wait on. A preparation that failed is started again by the next follow-up that asks, and the follow-up waiting on the failed one hears why.
- `delegation.restore` keeps today's behaviour: it waits for the clone, so Workers, Backlog, Upkeep and Retrospective are unchanged. `delegation.restoreQuickly` answers at once, and only the PRs station's restore hook uses it.
- The PRs io restores a worker for work through one helper. A restore that fails is tried again once. A second failure says `Could not bring back the worker <session>, twice: <the daemon's sentence>. It stays in the archive; it is safe to retry.` "Not in the archive" is passed through untouched, so `findOrCreateSession` still creates a new worker for it.
- `workers.send` and `workers.relay` answer once the session is restored. Their words go out after the clone is back, as managed work; a delivery that then fails is logged with the session id. `toWorkers` waits for the clone before it moves the session.
- `prs.send` failures name the PR: `Words for #<n> did not reach its worker: …`, so the daemon log line carries both the PR number and the session id.

## Comments

- Tests, each failing before the fix:
  - `worker-lifecycle.test.ts`: a restore whose prepare is held answers with the record restored, and the clone finishes after it. A prepare that fails rejects for the follow-up waiting on it, and the next follow-up prepares again.
  - `prs/io.test.ts`: words to an archived worker answer after the restore and reach it after the clone. A hook that fails once is retried once. A hook that fails twice gives the plain sentence naming the worker and "safe to retry".
  - `prs/sync-behavior.test.ts`: `actions.send` failing on that sentence names `#4047` and the session id.
- Gates: `check-types`, `check-deps`, all of `examples/stations/brian` (3507 pass) and the repo-wide station-source tests (187 pass). `prs/properties.test.ts` timed out under load 48 on its `#3662` and fidelity cases. Clean `main` fails the same cases at the same load, and none of its imports is touched here.
- Not done: the hook still waits on the station's own roster and cleanup files. A daemon whose disk stalls for 60s would still time it out, and the sender's retry would then cover it.
- Landed in the commit that adds this ticket. Size: reload.
