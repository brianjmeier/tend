# UPK-362 — When the station's own push fails, Fixers keeps the accepted commit and retries the push itself instead of blaming and re-briefing the second pass

ID: UPK-362
Status: done
Type: bug
Created: 2026-11-05
Project: upkeep

## Why

R-494 (report 211). On #3901 the second pass filed a correct commit three times and each was accepted, but the station's own `git push` failed: the devbox's credential helper pointed at a garbage-collected nix-store gh ("fatal: could not read Username"). `settleSecondPass` turned every refusal from `pushedFromClone` into a failed outcome on the second-pass session, so the lane counted it against the worker (`failures["second-pass"].by = "worker"`) and re-sent the identical brief. The row's reason was a truncated "env exited with status 128. /nix/store/…/.gh-wrappe", which hid git's fatal line. #4270 hit the same thing.

## What

- `push.ts`: `pushPrepared` throws `PushRefused` for the preconditions the fixer owns (clone dirty, clone moved, commit not on the branch's head) and `PushFailed` when `git push` itself fails, carrying git's last stderr line ("git push failed: fatal: …").
- `store.ts`: a `PushFailed` push marks the prepared commit `owed` (kept on disk) and notes retryable station trouble on the lane (`core.strain`). On the second pass, it settles as handled. The worker is not counted against and is not re-briefed. It hears once that its commit is accepted and that the station will push it.
- A new tick phase, "pushing what the station owes", retries the push through `core.step` on the trouble's backoff wait. Success files `pushed` and clears the trouble. A commit that is no longer pushable as held (the head moved, or the fixer changed) re-briefs the second pass with the stale words, or leaves an action error on a held fix.
- A press of Fix while a commit is owed at the head retries only the push.
- The same applies to `pushedByStation` (a held fix pushed on Brian's Push): a failed git push is owed and retried, and no fixer is told to push.

Tests: `push.test.ts` (an exit-128 push rejects as `PushFailed` with the fatal line; a precondition rejects as `PushRefused`), `second-pass.test.ts` (station trouble, no new brief, no failure, later station push files `pushed`; Fix retries just the push), `ticks.test.ts` (held Push whose git push fails is retried by the station).

## Comments

- Landed in the commit that carries this ticket (`R-494 · UPK-362`). R-491 also changes how `settleSecondPass` sorts refusals; it was not on main when this landed, so it rebases onto this.
