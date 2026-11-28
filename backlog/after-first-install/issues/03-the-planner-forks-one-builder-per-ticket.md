ID: AFTER-03
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: Brian's word
Spec: [After the first install](../spec.md)

# The Tendy he plans with forks its own session into one builder per ticket

**Why**: Asked for on 27 November; an old branch has a start.

**What**: A planning Tendy forks its session into one builder per ticket, each carrying the conversation so far. Before building: is this Tend's or a toolkit of his setup (FD-R18)?

**How it is proved**: A plan with three tickets becomes three builders that each know the plan.

**Ref**: Branch `brian/spawn-forks-a-session`; memory "Planner clones builders".

## Comments
2026-11-28: **Ruled (28 Nov)**: built "After the Gardener's checkout" (AFTER-40), before his pull-request test (FD-R119). First one real turn each on Pi and Claude Code, on a scratch daemon and his subscriptions ("Yes, one turn on each"), to see whether a session forks into another folder. The primitive is Tend's (starting a Tendy as a fork of its starter); "one Builder per ticket" is a skill of his set-up.
2026-11-28: the check on real programs is done (`/Users/brianmeier/dev/tend-worktrees/night-forkcheck-REPORT.md`, two turns each, his subscriptions): both Pi and Claude Code fork a session into a different folder, the fork knows what the parent knew and the parent's session file is unchanged. Tend's launch flags need no change. What does: each Tendy keeps its sessions in its own home, so a Builder does not find its starter's session by id. Pi's fork takes the parent file's path; for Claude Code the parent's session file is copied into the Builder's home first. Claude Code chooses the fork's id itself, so Tend reads it from the stream's first event. Pi needs the model named with its provider.
