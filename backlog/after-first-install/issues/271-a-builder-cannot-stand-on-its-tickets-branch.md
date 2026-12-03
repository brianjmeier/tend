ID: AFTER-271
Status: ready-for-agent
Type: feature
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A Builder cannot stand on its ticket's branch

**Why**: Brian, 3 Dec: "It also happens with branches, I'm asked all the time if they should push to the linear branch or the tend tmp branch. That should be a rule (the linar branch is tha awnser) but this is more on my setup than on tend itself, is just that idk if tend is ready to support this". Tend is not ready. A Builder's worktree is made on a branch named by its own Tendy id (`apps/daemon/src/tendies/index.ts`, `parseBranch(entry.id)`), and `push.push` refuses every other branch ("this worktree may push only …, the branch it holds", `apps/daemon/src/worktrees/acts.ts`). His setup's rule names the ticket's branch, Tend allows only its own, so each Builder meets two rules that cannot both hold and asks him.

**What**: A Builder told its ticket's branch works on that branch: its commits, its push and its pull request are on it, and no Builder asks him which branch. The rule that the ticket's branch is the answer stays in his setup; Tend only makes it possible.

**How**: What exists: the move of a worktree to a named branch is already an act a Tendy may do for itself or for a Tendy one level below it (`tend.moveWorktree(tendy, { kind: "branch", branch }, leaving)`, `apps/daemon/src/runtime/index.ts:628`), with its refusals (uncommitted changes; a branch checked out in another worktree). Only the Fixer reaches it, through `pr.take`, for a pull request that is already open. So one tool is missing, not a mechanism: the Builder puts its own worktree on a branch it names, by that same act. No change to how a Tendy is started, no branch field on a start, no reading of a ticket service in core. To read first: whether the move makes a branch that does not exist yet, from the point the worktree stands on (not checked when this was filed). A guard that belongs in the tool, since after this a Builder's push follows the branch it chose: the repository's default branch is refused in words, and so is a branch another Tendy's worktree holds (the act already refuses that one).

**How it is proved**: Through the tool call, on the fake garden and the daemon's bench by one shared rule: a Builder names a branch nobody holds, its worktree stands on it and `push.push` to that branch passes; naming the default branch is refused in words and the worktree stays where it was. Local bare repositories only. An independent reviewer reads it before it lands, since it changes what may be pushed.

- 3 Dec, 12:25: filed on his word (FD-R533).
