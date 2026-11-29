ID: AFTER-49
Status: ready-for-agent
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A model picked in the Models map applies when it is picked

**Why**: In Settings, Programs and accounts, Fallbacks, the Models map's "Change…" takes a model, but nothing changes until an effort is also pressed ("the model's own"). A person who picks a model and closes has changed nothing and is not told.

**What**: Picking a model applies it with the effort the rung had, or "the model's own" when the model does not have that effort. Or the sheet says in words that an effort is still to be chosen and cannot be closed as if done. Take the first unless the code shows a reason for the second.

**How it is proved**: A test picks a model alone and reads the map.

**Ref**: report `/Users/brianmeier/dev/tend-worktrees/night-forkreal-REPORT.md`, surprise 3, shot `pi-01-model-picker.png`.

## Comments
2026-11-29: filed from the first real fork on Pi and on Claude Code (the check of AFTER-03).
