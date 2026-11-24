ID: OWN-18
Status: needs-triage
Type: task
Created: 2026-11-22
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A toolkit declares components, and a role, a garden or another component picks one by name

**Why**: A new garden's layout is a name from a list of three fixed inside Tend, so nobody adds one without changing Tend, and the store of saved templates in the daemon has no screen that uses it. Brian, 22 November: "Layouts also become user configuration and then we can unify even further?", and of putting a layout in a role: "It not flexible enough. There will be UIs/compoennts/tools that could be shared by many roles."

**What**: A toolkit declares components: what sits in a region of a board, made of regions of other components. A role names the one its board starts from as `<toolkit>.<name>`, a garden's setting can name another for a role, a region can show a declared one, and a component and its source take parameters, so one list of pull requests serves Reviewers and Fixers. The fixed list and the unused store go. A board a garden already locked is untouched.

**How**: Four blocks, COMP-1 to COMP-4 in the plan, and the example EX-7.

**Ref**: `packages/protocol/src/garden-starter-boards.ts:16` (the fixed list), `packages/tend/src/role.ts:37` (a role names one of them), `apps/daemon/src/boards/index.ts:74` (where a board starts), `apps/daemon/src/templates/index.ts` (the store nothing uses), `apps/daemon/src/compose.ts:666` (its two calls).

## Comments

- 2026-11-22: written from Brian's rulings 27 to 30 in the spec.
- 2026-11-22: the word is component (rulings 34 and 35): "I like that!". The blocks were LAY-1 to LAY-3 for an hour and are COMP-1 to COMP-4 now; the file keeps its first name.
- 2026-11-24: COMP-1 and COMP-2 are built, reviewed by an agent that did not build them, fixed, and on `main`. A toolkit declares components, a role names one as `<toolkit>.<name>`, and a garden's `roles.board` setting says which one a role starts from there. Before the next install Brian's folder writes `components` in each toolkit and `board` where a role wrote `template`. The component in `roles.board` is typed and not yet picked.
- 2026-11-24: the board a role starts from is picked from the components loaded toolkits declare, and no longer typed. Reviewed by an agent that did not build it, fixed, and on `main`.
- 2026-11-24: COMP-3 is built, reviewed by an agent that did not build it, fixed, and on `main`. A region shows a component a toolkit declared, drawn inside its cell; a component shows others three deep and 48 regions at most, a board 96; an agent proposes one with `board.show`. Demo owed.
