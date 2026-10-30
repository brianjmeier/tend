# UPK-284 — A Worker keeps its PR leases while its checkout holds unpushed work on the branch, and a dropped lease goes to its supervisor, not the PRs pool

ID: UPK-284
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-399 (report 163). A cascade Worker under the RLS planner held six stacked PRs' leases with a full restack unpushed in its checkout, waiting for a reviewer. When its session stopped, all six leases went to the PRs station, which started fixers overnight on #3902, #3905 and #3910; each pushed, so the reviewed restack went stale. In `examples/stations/brian/lib/pr-leases.ts` HOLDER_ROWS kept a lease only while its holder was alive, sent a resting holder out of draft straight to the station, let a stopped unarchived holder fall through to "out of draft" (the station), and nothing knew whether the holder's checkout had unpushed commits. Only the stopped Worker was told.

## What

- New lease fact `unpushed: {sessionId, branch, ahead}[]`. `stations/prs/lease-io.ts` counts, for each resting or stopped holder with a checkout, `git rev-list --count refs/heads/<branch> --not --remotes=origin` in that checkout through the injected `git` seam, cached per session, branch, PR head and rest. A missing checkout or a failed count is none.
- New HOLDER_ROWS row "holds unpushed work", below "holder archived": a holder whose checkout is ahead on the PR's branch keeps the lease whether resting, returned or stopped. Archive, handover, release and settle still move it. The idle wake does not fire for a lease kept this way.
- A lease that drops goes to the holder's supervisor when it has one: "resting out of draft" and the new "stopped under a supervisor" row. The station takes it only when there is no supervisor. `exited` now carries each stopped session's supervisor.
- Stopped or resting with unpushed work longer than `UNPUSHED_KEEP_MS` (12 h), the supervisor is asked once to keep it or let it go; with no supervisor the PRs lead is mailed for Brian (`reassignLease`). The ask is recorded on the lease (`kept`), and the lease stays until someone lets it go. A supervisor may now `releaseLease` a lease its stopped or resting Worker holds.
- When a lease drops from a Worker that stopped, came to rest or was archived, its supervisor hears the reason and where it went; the stopped Worker is still told as before.
- The fix lane sees the kept lease as held by a session (`isLeasedHere`), so it starts no fixer on it.

Tests: `lib/pr-leases.test.ts` ("a holder with unpushed work on the branch"), `stations/prs/leases.test.ts` ("a stopped Worker with unpushed work on its branch": the fix lane, the git seam, supervisor hand-over and tells, the keep ask and release, the lead ask).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
