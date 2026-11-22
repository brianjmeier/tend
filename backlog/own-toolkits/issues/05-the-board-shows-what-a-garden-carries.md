ID: OWN-05
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A garden's board shows what its Tendies carry and when each listener last looked

**Why**: A listener that never fires and one that fails look the same from the app: nothing. A failure is mailed to the Tendy once and written to diagnostics, and no page shows either.

**What**: A region: each role in the garden, the toolkits it carries there, each listener with when it last looked, when it last acted, and its last failure in words.

**How**: A board source over what the listeners module already stores, and one catalogue component. `roles.words` already lists a role's tools and listener ids and has no caller.

**Ref**: `apps/daemon/src/listeners/index.ts:60`, `:158`, `apps/daemon/src/compose.ts:629`, `packages/protocol/src/garden-template.ts:21`, `packages/view/src/fill.ts:246`.

## Comments

- 2026-11-22: the region lists each Tendy, since a Tendy may hold a part it was handed that others of its role do not; each toolkit says why it is held: the role's file, a garden's setting, or handed by which Tendy. BOARD-1 in the plan.
