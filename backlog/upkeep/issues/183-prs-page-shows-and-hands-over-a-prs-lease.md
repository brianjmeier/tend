# UPK-183 — The PRs page shows who holds each PR's lease, and Brian gives, grants or denies it there

ID: UPK-183
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-275 (report 114). Brian went to the PRs page to move #3997's lease from the PRs station to plucky-vole so Pack 3 could push, and found no lease surface. `view.ts` `leaseSessionOf` mapped only a session holding the lease elsewhere, so a lease the station held (#3997, #3580) was invisible, and the holder showed only inside the desk's Queued note. No press called `decideLease`, although the ADR (2026-10-26, one holder per PR) says Brian may decide a contest and only he may transfer a lease to a session that did not ask.

## What

- `PullRequest.lease` carries the PR's lease book entry as plain data: its holder (session, station or none) and its open asks, read from the keepers book on each read (`store.ts` `leasedIn`). `reconcileOn` now also returns the live sessions it read, and the draw carries them as `leaseSessions`.
- `rowOf` resolves it once into `Row.lease`: `{ holder: { kind: "station", name } | { kind: "session", id, name } | null, asks: [{ id, name, why }] }` (`stationName` names the PRs station "Pull Requests").
- The desk shows one line on the plain and held layouts: "Lease: Pull Requests", "Lease: <session>" (a link that opens it), or "Lease: free", followed by "· <asker> asks: <why>" for each open ask.
- Presses, all on the existing `decideLease` with Brian as actor: "Give lease to…" picks a live session other than the holder, confirms, and transfers; "Grant to <asker>" for each ask; "Deny" denies the asks. Each sends a fixed reason ("Brian gave/granted/denied it from the PRs page."). After a decision the store reads again soon so the line moves.
- Not built: "Lease: you" and Release. The lease book has no holder kind for Brian, and `releaseLease` is the holding session's alone with no Brian path in `decideLease`; both would need new lease logic, which the spec rules out. A free lease offers no Give, because `decideLease` refuses a free lease ("ask for it and code grants it").

## Comments

- Tests: `view.test.ts` — rows held by the station, a session, nobody, with an open ask, and with no lease carry the right `lease` (failed before: `Row` had no lease). `tend.view.test.tsx` — the lease line in all four cases and the session link; Give lease to… → confirm → `decideLease { verdict: "transfer", to: "plucky-vole" }`; Grant and Deny send the asker. `keeper.test.ts` — Brian's transfer moves a station-held #4058 to quiet-mink, tells it, and the row then shows it.
- Size: reload. Station code only.
- Commit: see `fix(prs): the PRs page shows who holds each PR's lease, and Brian gives, grants or denies it there`.
