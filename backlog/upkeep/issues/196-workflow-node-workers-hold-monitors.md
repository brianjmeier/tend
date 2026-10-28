# UPK-196 — A Worker standing in a workflow node holds Workers' monitor actions

ID: UPK-196
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-290 (report 126). sunny-jaguar, a sub-Worker in workflow stage `wf-4810b7dd-preview`, had to wait about 20 minutes for a preview and 10 for a pipeline run. Its stage brief said to use Tend's monitor actions, but its catalogue held only `workers.next/leave/delegate/database/releaseDatabase`, so it slept in bash and was blocked meanwhile. A node station's grant (`NODE_VERBS` in `stations/workers/workflows/workflow-node-tree.ts`) never named the monitor verbs that `WORKERS_ACTIONS` grants a Worker at Workers.

## What

- `lib/worker-capabilities.ts` exports `MONITOR_ACTIONS` (`addMonitor`, `wakeAt`, `watchSlack`, `listMonitors`, `setMonitor`, `removeMonitor`); `WORKERS_ACTIONS` and `NODE_VERBS` both spread it, so the two grants cannot drift.
- Nothing else changes: monitor actions find their owner in Workers' roster, not in the sessions Workers holds, and a monitor's mail goes to the session wherever it stands. A `then: act` runs through `actions.invoke({ as })`, which the daemon admits for a session standing in a station whose owner Workers holds; the orchestrator owns every node station and stands at Workers.
- Tests: `workflow-node-tree.test.ts` — a node session's grant includes the monitor verbs (failed before). `tend.station.test.ts` — a sub-Worker standing in a node, not among Workers' sessions, arms a timer and a check monitor, and both mail it.

## Comments

- Landed in the commit carrying `R-290 · UPK-196`.
