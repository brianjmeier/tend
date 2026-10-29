# UPK-267 — A workflow ends with its orchestrator, however the orchestrator went, and the Lead can end one on Brian's word

ID: UPK-267
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-375 (report 221). On dev-brian, wf-b353a05c-binding and wf-b353a05c-verify stood after their orchestrator sess-7dd66493-70e9 (Fix PR #3986) was archived. Neither Brian nor an agent could remove them. `removed(tend, owner)` in `workflows/workflow-stays.ts` was the only place an ended workflow's node stations were released, and an orchestrator archived on a path that never ran it left its record and stations behind for good.

The ownerless daemon shells (wf-707a65c7-*) are a separate daemon case, filed apart from this ticket.

## What

- `workflowStays.ended(tend, owner)` brings every Worker standing in the workflow home, releases its node stations and forgets its record. `removed` runs it first, so ending a workflow takes one path.
- Every Workers pass (`settle`) ends each workflow whose orchestrator is neither on Workers' board nor an unarchived roster entry, through `removed`. wf-b353a05c-* go on the first pass after reload. Workflows whose orchestrator stands stay.
- `actions.workers.endWorkflow { workflow, confirmed }` ends a live workflow, named by its orchestrator's session or one of its wf-… stations. It refuses without `confirmed: true`, as `delete` does. It is a Lead Worker press, held to the Worker Brian named.

Tests: `workflows/workflow-actions.test.ts` (an archived orchestrator, an orchestrator missing from the board, a live orchestrator, a pass ending a workflow the same way `removed` does, endWorkflow), `lead.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
