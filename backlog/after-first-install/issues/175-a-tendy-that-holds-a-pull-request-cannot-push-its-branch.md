ID: AFTER-175
Status: in-review
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A Tendy that holds a pull request cannot push its branch

**Why**: 1 Dec (FD-R347), installed 0.1.25. A Fixer started on a pull request it had not opened took it, checked its branch out, squashed as the person had asked, and Tend's push refused: "this worktree may push only" the branch of the Tendy's own generated name, "the branch it holds". It then asked the person whether to go around Tend with a raw git push. His words on seeing it: "is this another bug?"

**What**: A Tendy that holds a pull request, opened or taken, squashes and pushes that pull request's branch from its worktree with Tend's own tools. Nothing else widens: no Tendy pushes the default branch or the branch of a pull request it does not hold.

**How**: Lane `brian/held-push`. Read: `apps/daemon/src/worktrees/acts.ts:46` compares the push's target with the branch Tend kept when it made the worktree (`packages/repo/src/real.ts:311`), never with git, so only a Builder turned Fixer could push. The lean: taking a pull request moves the worktree onto its branch by code and Tend's record with it, refused in words when the tree has changes, the branch is the default one, another Tendy's worktree holds it or the head is a fork. A take already made by hand is put right by taking again. The Fixer's text is tried with a reader round and a weak-model trial.

**Added 1 Dec** (FD-R349): "a tendy should be able to hold any number of prs". The limit of one take a Tendy goes in this lane: what a Tendy keeps is a set, an old record of one still reads, a pull request still has one holder. One worktree is on one branch at a time; taking a pull request already held moves the worktree onto it.

## Leftovers
- A remote with a port or `www` (`ssh://git@github.com:22/o/r.git`, `https://github.com:443/o/r`, `https://www.github.com/o/r`) is not matched to its repository. It fails closed: the take holds without moving, and the Tendy cannot push the head branch.
- A head cannot leave a pull request held on another machine once no child of its own runs there. The leave asks only the machines its living Tendies one level down run on.
- Two Tendies on different machines can each hold one pull request, because pr keeps its records per machine. The second push is rejected, so nothing is lost.
- `pr.leaveFor` and `pr.offHere` answer any toolkit's own hand, not only pr's. The toolkit `Caller` (`packages/tend/src/ports.ts`) carries no toolkit id, so the host cannot tell which toolkit calls. Limiting both to pr needs that id on the caller, set where `toolkitCaller` is made.

## Comments
- 2026-12-01: built on brian/held-push. pr.take moves a Tendy's worktree of the pull request's repository onto its head branch, and Tend's record moves with it (repo `move`, SDK `worktree`/`moveWorktree`). It is refused for uncommitted changes, stranded commits, the default branch, a branch another worktree holds, and a fork, and nothing moves. Taking again puts a hand checkout right; pr.leave puts the worktree back on its own branch. The Fixer text says it, and the haiku trial passed 6 of 6.
- 2026-12-01 (owner ruling 12:40): a Tendy now holds any number of pull requests; a pull request still has one holder. The one-take ledger is gone and old `take:` records are left inert. Taking again a pull request you hold moves the worktree onto its branch. A holding keeps the branch the take put the worktree on, so leaving moves the worktree home only when it stands there. The texts say this, and in the two-pull-request haiku trial 6 of 6 runs moved with pr.take and pushed with push.push (without a lease, as a fast-forward).
- 2026-12-01 (fix round from the review):
  - A worktree leaves a branch that landed and was deleted.
  - A worktree is never moved from a HEAD on no branch, or while a rebase, merge or cherry-pick is under way.
  - pr.take moves a worktree only onto the branch of an open pull request. It holds first and lets go when the move is refused.
  - A leave runs on the machine that keeps the hold, and moves the holder's worktree there.
  - pr.held names the pull request the worktree stands on.
- 2026-12-01 (fix round 2, from the second review):
  - A leave is decided by where the living holder is: a leftover record on the head's machine no longer answers it, and is marked left once the far machine leaves it.
  - A take writes the branch with the hold, in one write.
  - When GitHub cannot be read, a refused move says so and asks to try again.
  - The texts say this. Haiku passed 6 of 6 on both tasks.
