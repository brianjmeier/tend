# UPK-363 — Fixers pushes a commit rebased onto the base's head, and sends a refused second pass back to its fixer

ID: UPK-363
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-491 (report 279). On #4102 the DeepSeek first pass rebased the branch onto main because main's newer migrations made the PR's migration backdated. The Opus second pass committed on top and filed `second-pass`. `pushPrepared` (`examples/stations/brian/lib/pr-station/push.ts`) pushes a commit that leaves the head behind only in a rebase round (`isRebaseRound`: a rebase-only draft or a promotion), so it refused. `settleSecondPass` (`store.ts`) then failed the round as station trouble whenever the head had not moved, and never told the fixer. The row read "station trouble · failed 4 times at this head".

## What

- `Prepared` carries the base's current head (`pr.gh.baseHead`). A commit that does not build on the PR head is still pushed, with the same `--force-with-lease` on the held head, when it builds on the base's head. If the clone lacks that head, it is fetched with the same hardened git. A failed fetch, or a commit on neither head, is refused (`PushRefused`).
- In `settleSecondPass`, a `PushRefused` at an unmoved head now sends the second pass the refusal and what to do: put the work on head <short>, or on <base> @ <short> when it needs a rebase; commit; keep the checkout clean; file `second-pass` again. The result is `started`, not `failed`. `PushFailed` (git's own push failing) stays station trouble, as UPK-362 made it.
- A push onto the base adds "pushed as a rebase onto <base> @ <short>" to the pushed report's why and summary, so the row and the PR comment explain the force-push.
- Tests: `push.test.ts` runs against a real temporary git repo. A commit rebased onto the current base is pushed. A commit on neither head is refused. A base that moved after the rebase is fetched and refused. `second-pass.test.ts` covers the refusal going back to the second pass and the rebase words. The old test that expected a `PushRefused` at an unmoved head to fail the round now expects the new behaviour.

## Comments

- Landed with the commit that adds this ticket, on top of UPK-362 (R-494), which split `PushRefused` from `PushFailed` in the same files.
- Not done: the held-fix path on Brian's Push (`pushedByStation`) is unchanged. That path is never station trouble: it writes the refusal on the row and keeps the fix held, or tells a pushing fixer to push. Sending refusal words there would break the held-push tests in `ticks.test.ts` and `obligations.test.ts` that the spec says must stay green (for example, "its fixer commits only, so nobody is told").
