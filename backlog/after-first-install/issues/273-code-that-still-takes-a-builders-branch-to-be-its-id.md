ID: AFTER-273
Status: needs-triage
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# Code that still takes a Builder's branch to be its id

**Why**: Since `push.stand` (AFTER-271) a Builder may stand on a branch it names. The independent review of that change found places that still take a Tendy's branch to be the one named by its id, and one case the new tool cannot serve. None loses work; each will be met once Builders work on ticket branches every day.

**What**: Each of these behaves for a Builder on a named branch as it does for one on its own:

- A Builder that committed before it stood, and whose ticket branch already exists, has no way to bring those commits onto that branch: the stand is refused, and its words send it to a new name. His rule names one branch for a ticket, so this case ends on a second branch.
- A Builder ended with commits pushed nowhere is archived under a ref named after its id branch, though its work stood on the named one. The content is kept; the name misleads.
- Restoring an ended Tendy whose worktree was kept fails "already in use" when it stood on a named branch. This was already so for a Fixer on a pull request's head.
- `pr.leave` by a Builder that opened its pull request from a named branch moves it off that branch, back to its id branch; with commits pushed nowhere the leave is refused. Before, a Builder was never moved by a leave.
- An older daemon would read the new move as a move back to the Tendy's own branch. The toolkit ships with the daemon today, so nothing meets it yet.

**How**: To triage one by one; the first is the only one that needs a decision (a way to carry commits onto an existing branch means a rebase or a cherry-pick done by Tend, or leaving it to the Builder's own git and a second stand). Where each sits: `packages/repo/src/real.ts` `move`; `apps/daemon/src/tendies/index.ts` `heldAt` and the restore beside it; `apps/daemon/src/worktrees/index.ts` `archive`; `toolkits/pr/holder.ts` `standsOffAnyTake`. The review: `named-branch-REVIEW.md` in the lead's side folder, finding 4 and its notes.

**How it is proved**: Per item, a test through the tool on the daemon's bench with a Builder standing on a named branch.

- 3 Dec, 13:13: filed from the review of AFTER-271.
