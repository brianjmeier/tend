# UPK-372 — A Worker on a PR's branch takes its lease only once it has commits to push

ID: UPK-372
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-496 (report 213). A read-only debater Worker took #4337's lease only because its clone was on the PR branch, so the fixer that needed the lease waited. Brian decided on 2026-11-06 that a Worker on a PR's branch takes the lease only once its checkout has commits to push; readers, reviewers and debaters never hold it. The rules "back in Workers" and "Worker on its branch" in `examples/stations/brian/lib/pr-leases.ts` took any Worker whose checkout was on the branch, and `leaseSessionsOf` (`lib/pr-station/lease-io.ts`) measured checkout gaps only for resting holders.

## What

- `reconcileLeases` picks a Worker on the branch only when its `CheckoutGap` for that branch has `ahead > 0`. Unknown (`null`) or 0 never takes the lease. The rule is renamed "Worker with commits for its branch"; "back in Workers" uses the same Worker, so a station-held draft is not handed to a reader either.
- A holder keeps its lease as before (idle, kept, stopped and standing rules unchanged). `askLease` is unchanged. Two Workers with commits keep the existing order.
- `LeaseIo.sessions(heads)` takes the PRs' current heads. `reconcileOn` passes them; callers that only read `alive` pass `[]`. `leaseSessionsOf` now measures the gap for every standing Worker on a branch with a known head (a PR's or the lease book's), besides resting holders.
- `checkoutGapVia` caches a gap only for a session with a rest stamp (resting or exited). A running Worker is measured again each pass, so a reader that later commits takes the lease without waiting for the PR head to move.
- Tests: `pr-leases.test.ts` covers ahead 0/null not taking a free or station-held lease, ahead 2 taking it, a reader not displacing an asking fixer, and a holder at ahead 0 keeping it. Existing tests that relied on being on the branch alone now give the Worker commits; the PR-station fixture's Workers carry a required `ahead`, and holders that took the lease with commits are set to 0 (pushed) before the tests about resting or stopping. `leases.test.ts` covers a reader Worker not taking a draft's lease through a real station tick, and taking it once its checkout gains commits.

## Comments
