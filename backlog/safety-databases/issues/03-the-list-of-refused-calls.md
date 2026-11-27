ID: SAFE-03
Status: ready-for-agent
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: its rebase onto the joined branch
Spec: [Safety and Databases: what the old app had and the new lacks](../gaps.md)

# Home lists the calls Safety refused

**Why**: Refusals are only in each Tendy's transcript. Picked by Brian (FD-R25).

**What**: Built on `brian/stations-seen` (11 commits to `382059805f`): `tend.refused()` and a Safety region on Home listing each refused call with the Tendy's name, the reason, the call and how long ago; a garden lists its own. It joins when its rebase onto the joined branch is green; if that is after the install, this ticket is that join.

**How it is proved**: The contract test runs on the fake and on the daemon; shots `stations3-safety-*`.

**Ref**: Branch `brian/stations-seen`; `/Users/brianmeier/dev/tend-worktrees/stations-BUILD-REPORT.md`.

## Comments
