ID: LINK-4
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: machines

# Dropping a deleted worktree's record loses no commit and stops no other worktree

**Why**: A worktree folder deleted by hand frees its branch for the first that
asks, and Tend then drops its Git record (`fateOf`, `prune` and `vacate` in
`packages/repo/src/real.ts`). Four rare cases are left, each run on real Git:

- The deleted worktree stood on no branch and had commits of its own. A new
  worktree on its branch drops the record, and the commits are then on no ref.
  `git worktree prune` does the same; Tend used to refuse the first ask.
- While Tend waits for one missing worktree, it no longer runs Git's own
  prune. A worktree someone made by hand and deleted then keeps its branch,
  and Tend answers with Git's own "already used by worktree".
- A folder that can be entered but not listed makes the look at it throw, and
  so stops every new worktree of that repository.
- A deleted worktree whose record has no `HEAD` file makes any move throw.

**What**: One rule for every record Tend drops, in place of a check per case.

- Before a record goes, a commit only it holds is kept under a ref of Tend's
  own, as an archived worktree's branch is.
- With that, Tend decides record by record from `git worktree list`, those
  made by hand included, and never needs Git's prune.
- What cannot be read counts as away: it is kept, and nothing throws.

**How to verify**: on real Git, for a move and for a new worktree:

- Detach, commit, delete the folder, ask for the branch: it is given, and the
  commit is on a ref.
- A hand-made worktree deleted while another is on a disk that is away: its
  branch is given, and the absent one works when the disk is back.
- A parent folder with mode 0311, and a record without `HEAD`: a worktree on
  another branch is added and moved as usual.
