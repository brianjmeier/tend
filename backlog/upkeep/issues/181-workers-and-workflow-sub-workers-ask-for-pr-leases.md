# UPK-181 — Workers and workflow sub-Workers can ask for a PR's lease, so a lease hand-off no longer waits on Brian

ID: UPK-181
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-274 (report 113). A workflow told each stage to call `actions.prs.askLease` before pushing, but no Worker session had it. `PR_SESSION_ACTIONS` (`examples/stations/brian/lib/worker-capabilities.ts`) was the only PR grant `workerCapabilityProfile` gave a Worker, and it left out `leases`, `askLease`, `releaseLease` and `delegateLease`, though PRs declares them `access: "all"` for agent sessions. Workflow node sub-Workers stand in a generated node station (`stations/workers/workflows/workflow-node-tree.ts`) whose `forSession` granted only `next`, `leave`, `delegate`, `database` and `releaseDatabase`, so they had no PR action at all. Brian had to move every lease by hand.

## What

- `PR_SESSION_ACTIONS` adds `leases`, `askLease`, `releaseLease` and `delegateLease`. `setGate` stays out: it is the holder's gate, and the PRs station keeps it. `prSessionActions(prsStationId)` names them for one PRs station.
- A workflow node's generated station grants its in-node verbs plus `prSessionActions` for the PRs station Workers names (`WorkflowIo.prs`), so the node grant and the Worker grant come from one list and can't drift.
- Asking stays as the PRs README describes: an unheld lease is granted by code; for a held one, the holder hears the why and the lock keeper decides. There is no orchestrator-asks-on-behalf path.
- Node stations already hosted are regenerated when their orchestrator next calls `defineWorkflow`.

Tests: `lib/worker-capabilities.test.ts` (every Worker has the lease verbs, not `setGate` or `decideLease`), `workflow-node-tree.test.ts` and `workflow-actions.test.ts` (a node grants the PR session actions), `prs/keeper.test.ts` (a sub-Worker gets an unheld lease at once; asking for one the station holds wakes the lock keeper with its why), `prs/read-actions-access.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
