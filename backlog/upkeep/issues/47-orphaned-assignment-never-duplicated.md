# UPK-47 — A lane start that finds an orphaned assignment at the head gives it up and starts once, instead of failing on it every pass

ID: UPK-47
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-100: the PRs station kept failing to start fix workers on #3958 and #3977
with "Assignment 1993 already stands at pr:3958:fix for 17558c3…" (and 2171 at
pr:3977:fix for f3511639…), retrying as station trouble on every pass. The
start path in `lib/lanes/store.ts` reused only the assignment in
`memory.reserved[lane]` or a resumable off-board binding; otherwise it began a
new one, and `ledger.begin` throws when any assignment is still `assigned` at
that route, scope and generation. An assignment memory no longer pointed to
(its worker gone, its reservation cleared) was never reconciled.

## What

- `lib/lanes/store.ts` `perform`: before beginning, look up the assignment
  standing at the location's route, scope and current generation.
  - A session on the board bound or holding it: the lane is busy (`LaneBusy`);
    nothing starts and no trouble is kept.
  - Nothing live holds it: it is abandoned as `given-up` and one assignment
    begins for everything now owed (the orphan's ids plus the new ones).
- Adopting the orphan as-is was not safe: the accounting only returns a
  location when obligations exist that the orphan does not cover, so adopting
  would drop them. The spec's fallback (give up, then begin) is what landed.
- `ledger.begin` keeps its invariant and throw. The reopen path (new
  generation) cannot meet an orphan; the effect path is press-driven and not
  a retry loop, so it is unchanged.
- Shared lane code, so the backlog lanes behave the same. Lanes README notes
  that a standing assignment is never duplicated.

## Comments

- Landed with the commit "fix(lanes): give up an orphaned assignment at the
  head and start once instead of refusing every pass" (size: reload).
