# UPK-192 — A finding cut mid-emoji stays whole, and one PR's GitHub throw troubles that PR instead of failing every PRs pass

ID: UPK-192
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-293 (report 162). From 2026-10-22 the PRs loop failed 20 times with `gh exited with status 1. invalid UTF-8 string` and never finished a pass. `clipped` in `stations/prs/store.ts` cut a self-review finding by UTF-16 code unit, so an emoji at the cut left a lone surrogate in the findings comment. And `reconcileSelfReviews`, run at the top of every tick, called GitHub for each PR with no per-PR catch: one PR's throw aborted the whole pass, and it threw again on the next.

## What

- `clipped` cuts by code point, as `run-comment.ts`'s `capped` already did. No other clip reaches gh arguments: `comment-triage` goes to a model, `reads.ts` to agents.
- `lib/text.ts` `wellFormed` swaps any lone surrogate for U+FFFD. The managed runner passes every argument through it, local and routed, so gh never gets a broken string, whatever the text came from. Bun 1.4.2 already does this when spawning on this Mac; the guard no longer depends on that.
- `reconcileSelfReviews` runs each PR's check under `core.step(n, "self-review", …)`: a throw becomes that PR's station trouble, and the pass goes on. `settleRevisions` catches per request and calls `core.fail(pr, "revise", …)`. Handing findings to Workers was already caught per PR, as lane work.

Tests: `ticks.test.ts` (a finding with an emoji across the cut is posted whole; a gh comment that throws for one PR troubles that PR only; a head read that throws while one PR's uncertain self-review is reconciled leaves the other PR's report to settle in the same pass); the fake GitHub refuses a body with a lone surrogate, as gh does. `managed-command.test.ts`, `text.test.ts`. `station-source-bundle.test.ts`'s Backlog copy test gets 15 s: it ran up to 5 s on main and timed out at random.

## Comments

- Fixed in the commit that carries `R-293 · UPK-192`.
- Not confirmed against the devbox's daemon.log: the devbox needs `gcloud auth login`. If a pass still fails, its log names the command, and that step is the next to catch per PR.
