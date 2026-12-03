ID: AFTER-238
Status: in-review
Status was: doing
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# Tend's record of a folder's branch goes stale when a Tendy uses git

**Why**

The owner, 2 Dec: "check the One off gardener chat and decide if
its a bug on us or not, I think it is." It is. Ending a Tendy kept
its folder "since it holds changes that are not committed" while git
showed it clean, three times in one day. And a Tendy that had made a
pull request's branch by hand took the pull request, was told it
holds it, and still could not push.

**What**

A folder clean by git is never called dirty. A take either leaves
folder and record on the pull request's branch, the folder already
standing there by hand included, or says in words that it did not
move the worktree, why, and what to do. Nothing widens: a Tendy
pushes its own branch or the head branch of a pull request it holds.

**How**

Removing a worktree judges edits against the folder's own HEAD
(`packages/repo/src/real.ts`, `removeWorktree` with `headOf` reads
the recorded branch today). The take is reproduced first. The lean
for the root: the folder is the truth about its branch, read where
it is needed. Lane `brian/worktree-truth`; independent review before
landing.

**How it is proved**

The repo contract holds the fake and the real repository to the
clean-folder case. A test takes after a hand checkout and pushes.

- 2 Dec, 19:40 (FD-R475): found from the devbox's records; a builder started.
- 2 Dec, 21:20 (FD-R489, FD-R490): two independent reads, rounds 3 and 4 in the branch; round 5 added from his picture of a refused push: a Tendy pushes a branch it named when it is new to the remote and nobody else's. Not landed.
