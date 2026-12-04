ID: AFTER-291
Status: done
Landed: 305e776b46
Type: bug
Created: 2026-12-03
Project: upkeep
Spec: [After the first install](../spec.md)

# A push to a branch the worktree does not hold says the way there

**Why**: A garden's head wrote on its board that Tend's push refuses a ticket's branch name, so its Builders pushed with git by hand. The way existed: `push.stand` puts a worktree on a named branch and carries the commits already made. The refusal did not name it, and the tool's description said "before your first commit", which the code never enforced.

**What**: The refusal ends "put the worktree on that branch with push.stand first, then push again", from one place the daemon and the fake garden share; the description says the commits come along.

**How**: Words only; the rule that a worktree pushes only the branch it holds stays.

**How it is proved**: A Tendy with two commits stands on a new name and pushes it, on the fake garden and on the daemon.

- 3 Dec, 23:02 (FD-R554): on main as 305e776b46, read by the lead. The words still name branches by their full ref.
