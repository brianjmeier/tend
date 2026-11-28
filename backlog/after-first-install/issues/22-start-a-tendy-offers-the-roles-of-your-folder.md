ID: AFTER-22
Status: todo
Type: improvement
Created: 2026-11-28
Project: upkeep
Blocked by: nothing
Spec: [After the first install](../spec.md)

# Start a Tendy offers the roles of your folder

**Why**: The Start a Tendy sheet offers Builder, Fixer and Gardener only. A role from the person's own folder, shown as loaded in Settings › Machines, can be started only by a Tendy with `garden.start`, never by the person.

**What**: The sheet lists every role that is loaded, Tend's own first, then the folder's, each by its name.

**How it is proved**: A page test with one folder role loaded: the sheet offers it, and Start sends that role.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/eye3-REPORT.md`, "Other things that looked wrong"; `apps/app/src/spawn/`.

## Comments
