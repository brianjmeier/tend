ID: PLUG-01
Status: in-progress
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: nothing; in flight
Spec: [Sharing toolkits as plugins](../plan.md)

# Your folder refuses the one broken toolkit, not all of them

**Why**: One file that fails to build refuses every toolkit and role a person owns. P0 of the plan; ruled "Now, before the install" (FD-R33), so it is the one plugin ticket not parked.

**What**: Each toolkit and role that fails is refused by name with its reason and the rest serve; what depends on a refused one is refused naming it; Settings and `saving.where` list them.

**How it is proved**: The brief's tests; one shot of Settings with one refused toolkit.

**Ref**: Branch `brian/folder-refuses-one`; `/Users/brianmeier/dev/tend-worktrees/folder-FIX.md`.

## Comments
