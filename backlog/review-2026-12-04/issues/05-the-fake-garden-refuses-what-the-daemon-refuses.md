ID: REV-05
Status: done
Landed: 7a299fccb78e67bfa19b793456a1d225d2cd4060
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# The fake garden refuses what the daemon refuses: a push without a worktree, and ask, revise and listen by a supervisor

**Why**: After caller guards moved into `openTend` (this review), two drifts remain: the fake answers `pushed` to a Tendy that holds no worktree, and for `ask`, `revise` and `listen` the fake refuses a supervisor or a toolkit in its own words, which `openTend` does not use.

**What**: Contract cases for each on both hosts; the fake brought to the daemon's answers and words.

**How it is proved**: Cases red on the fake first, green on both.

**Ref**: PLUG-20.

## Comments
