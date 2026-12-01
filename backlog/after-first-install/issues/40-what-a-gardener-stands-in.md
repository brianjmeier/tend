ID: AFTER-40
Status: done
Type: task
Created: 2026-11-28
Project: upkeep
Spec: [After the first install](../spec.md)

# A Gardener's program stands in an empty folder and cannot read its garden's code

**Why**: A Gardener starts in a folder Tend makes for it, not in a checkout of its garden's repository: its own git status says "not a git repository" and it cannot read the code it plans over. Brian, 28 Nov: "How does the fork pattern to plan -> fork into builders work. The planner is not the Gardener in that case? That is weird, I would prefer it to be...leaning to 2 but I want to discuss becuase as the gardener should not edit the code, maybe is a special case we can work around with a better solution." Option 2 was the Gardener's own checkout.

**What**: To talk through with him before his pull-request test: a Gardener that can read the code without being the one who edits it (its own checkout; or a checkout it may read and not write), and how that sits with the pattern where the Tendy he plans with forks its own session into one Builder per ticket (27 Nov; old branch `brian/spawn-forks-a-session`, not on main).

**How it is proved**: His ruling, then one change to the role and a test of what folder a Gardener starts in.

**Ref**: Question 38; FD-R113; `toolkits/` (the Gardener's role), the second look by eye.

## Comments
2026-11-28: not settled; he wants to discuss.
2026-11-28: **Ruled (28 Nov)**: "Reading checkout" (FD-R118). A Gardener stands in a checkout of its own garden's repository, refreshed before each turn; its edit calls are refused in code with the reason. Two steps: the checkout placed from its own garden (a new Gardener starts before its garden has a repository, so the start carries it and the Gardener moves when the repository is first chosen or changed), then the reading kind beside "worktree" and "folder" with the refusal. Facts and options: `/Users/brianmeier/dev/tend-worktrees/night-gardener-OPTIONS.md`.
2026-11-28: **Built** on brian/night-gardener: a third worksIn kind, "reading", which the Gardener wears. Its folder under the worktrees is a checkout of its own garden's repository (inherited from above when its garden has none of its own), on no branch, at the default branch; before each of its turns Tend brings it up to date, moves it in place when the repository was first chosen or changed, or empties it when the repository is taken away, and tells the Tendy once in a Tend line. A fetch that fails keeps the folder as it was and says so once. Its program's own edit calls are refused by one check in core beside the holds-none check. The wire still says "folder" for it, so older builds read the role listing. Report: night-gardener-REPORT.md.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
