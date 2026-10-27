# UPK-153 — A stacked PR rebased before the PRs station saw its base merge is marked ready

ID: UPK-153
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-231 (report 125). #3964 was stacked on #3961. When #3961 merged, its coordinating session rebased #3964 onto main and pushed 2fbe415 before the PRs station saw the merge. The stack watch recorded 2fbe415 as the pre-rebase head, and `isRebased` (`stations/prs/store.ts`) needed the head to move away from it on a non-draft PR, which a draft that is already rebased never does. `promoteFrom` stayed set, so `isStacked` stayed true, `readied` never marked it ready, and the fix worker was briefed "finish this stack rebase and push" four times with nothing to do until its trouble went non-retryable.

## What

- "Rebase done" is decided from git facts: when the station sees the parent merged it records the parent's final `headRefOid` in the watch as `parentHead`, and asks GitHub's compare `parentHead...childHead` once per child head (cached as `containsAt`). `behind` or `diverged` means the branch no longer contains the parent: the watch is dropped and `promoteFrom` stays clear. `ahead`/`identical` keeps the promotion and the stack-rebase brief. Draft state no longer decides it.
- A watch saved without `parentHead` (like #3964's) is backfilled from the parent PR on the next read.
- When the promotion clears this way the station lets go of the fix lane's given-up failure and worker/report trouble at that head, and a draft on main with no gates is marked ready by the same undraft path the post-push settle uses (`undraftRebased`, extracted from `afterSettle`, with its verify-and-restore handling). ADR drafts are left for a person.
- A compare GitHub cannot answer warns and keeps the rebase owed, uncached, so one bad reply never fails the pass.
- `Io.github.compare` is new; the `gh` adapter calls `repos/<repo>/compare/<base>...<head>`.

## Comments

- Tests: `stations/prs/ticks.test.ts` — a draft already rebased when the merge is first seen is undrafted with no worker turn and its watch dropped; a head still containing the parent keeps the stack-rebase brief and caches `containsAt`; a compare GitHub refuses keeps the watch uncached and clears on the next read; a watch saved without `parentHead` with four given-up fix failures at the head is backfilled, cleared, undrafted and its failure and trouble let go. All four failed before the fix. Existing stack tests (push then undraft, uncertain undraft, ADR held push) still pass.
- Size: reload. Station code only.
- Commit: see `fix(prs): decide a stack rebase is done from git, not the head the station first saw`.
