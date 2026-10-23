# UPK-49 — Safety deletes a reviewer it no longer needs, instead of archiving it

ID: UPK-49
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

R-104 (report 30): Safety archived every reviewer it retired — when its
session ended, when it was replaced at its review limit, and when it failed
(R-99). With one reviewer per session (R-95) that piles up hundreds of
archived Safety reviewers, and Brian deleted a batch by hand. A retired
reviewer's conversation has no use.

## What

- `stations/safety/reviewer.ts` calls `sessions.delete` in all three places;
  `ReviewerSessions` picks `delete` (and `peers`) instead of `archive`.
  `archiveIdle` is now `deleteIdle`; a failure reports "could not be deleted".
- A reviewer holding a check is still never removed, and at the review limit
  the replacement still spawns before the old reviewer is deleted.
- One-off: the first reconcile asks `sessions.peers(REVIEWER_REF)` and deletes
  the archived ones Safety owned. If that read fails it is skipped quietly and
  tried on the next pass; Brian can still use Delete archived.
- README says "deleted".

## Comments

- Landed with the commit "fix(safety): delete a retired Safety reviewer
  instead of archiving it" (size: reload).
