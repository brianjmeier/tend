ID: OWN-04
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# A flow is one table of "when this role leaves this, then that"

**Why**: The review loop that ships today is spread over two stock roles' files, and Brian ruled on 21 November that it is his and not the stock Builder's. A person's own flow would be spread the same way, and written a little differently each time an agent builds it.

**What**: A helper in the SDK takes rows (`from` a role, `leaves` an outcome, `then` start a role, mail, ask the person, end) and gives the listeners for a toolkit that a garden's root carries. The rows run as the root: it reads the results of the Tendies in its garden, and what it starts is its child, a normal Tendy of that garden that Safety judges like any other. A change of role is the one row the root cannot run; it is a row the changing role carries. When the code loads, a row naming an outcome its role does not declare is refused. An outcome a role may leave that no flow in a garden reads is shown on that garden's board (OWN-05), since only the garden knows which flows it carries.

**How**: A pure function in `packages/tend` that returns ordinary listeners; the daemon learns nothing. A fan-out row (one Builder per ticket) uses `startOnce` with a key per item. Its first user is the review loop itself: the Builder's two listeners and the Fixer's `ready` move into one toolkit in the example folder, and the stock Builder keeps none (FLOW-2 in the plan).

**Ref**: `packages/tend/src/declare.ts:107`, `packages/tend/src/tend.ts:71`, `roles/builder/index.ts:200`. Needs OWN-03.

## Comments
