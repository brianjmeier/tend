ID: LINK-3
Status: backlog
Landed:
Type: bug
Created: 2026-12-22
Project: machines

# When the folder that holds every worktree is away, Tend does not make it again

**Why**: Tend keeps a worktree's branch while the folder that should hold it
is missing, as when its disk is unmounted. A deleted worktree is told apart by
that folder still being there. But when the whole worktree root is away, the
next Tendy makes it again: `git worktree add` creates it, and so does
`createDirAll` for a reader's or a garden's own folder
(`apps/daemon/src/worktrees/index.ts`). Every absent worktree then looks
deleted. Its branch can be taken, its Git record goes, and Git does not know
it when the disk is back. Its files are untouched.

This needs a worktree root on another disk, given with `--worktrees`. By
default the root sits beside Tend's own state.

**What**:

- With the root missing while any clone's ledger keeps a worktree in it, Tend
  places nothing there and says that the folder is away.
- A person who deleted the root on purpose can say so in one step, and Tend
  makes it again. Decide where that is asked before building this.
- A first start, with no worktree kept, makes the root as today.
- An empty root, as an unmounted disk can leave behind, counts as away too: the
  first worktree placed in it would make the absent ones look deleted.
- A stray file in a mount folder, such as a `.DS_Store`, does not make every
  worktree on that disk look deleted. `inReach` in `packages/repo/src/real.ts`
  takes any folder that is not empty for a disk that is there.

**How to verify**:

- Two clones, worktrees of both in one root. Rename the root, start a Tendy
  that needs a worktree and one that needs a reader's folder: neither makes the
  root. Rename it back: every worktree works and keeps its branch.
- The root deleted on purpose: one step, and the next Tendy starts.
