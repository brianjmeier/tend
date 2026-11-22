ID: OWN-18
Status: needs-triage
Type: task
Created: 2026-11-22
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A layout is kept in a toolkit, and a role, a garden or another layout picks it by name

**Why**: A new garden's layout is a name from a list of three fixed inside Tend, so nobody adds one without changing Tend, and the store of saved layouts in the daemon has no screen that uses it. Brian, 22 November: "Layouts also become user configuration and then we can unify even further?", and of putting a layout in a role: "It not flexible enough. There will be UIs/compoennts/tools that could be shared by many roles."

**What**: A toolkit declares layouts. A role names its starting one as `<toolkit>.<name>`, a garden's setting can name another for a role, and a layout can place another inside itself, which is how a group of regions is reused. The fixed list and the unused store go. A board a garden already locked is untouched.

**How**: Three blocks, LAY-1 to LAY-3 in the plan.

**Ref**: `packages/protocol/src/garden-starter-boards.ts:16` (the fixed list), `packages/tend/src/role.ts:37` (a role names one of them), `apps/daemon/src/boards/index.ts:74` (where a board starts), `apps/daemon/src/templates/index.ts` (the store nothing uses), `apps/daemon/src/compose.ts:666` (its two calls).

## Comments

- 2026-11-22: written from Brian's rulings 27 to 30 in the spec.
