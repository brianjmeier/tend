ID: OWN-04
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own tools](../spec.md)

# A flow is one table of "when this role leaves this, then that"

**Why**: The stock review loop is spread over two roles' files. A person's own flow would be spread the same way, and written a little differently each time an agent builds it.

**What**: A helper in the SDK takes rows (`from` a role, `leaves` an outcome, `then` start a role, mail, ask the person, end) and gives the listeners for a tool that a garden's root carries. The rows run as the root: it reads the results of the Tendies in its garden, and what it starts is its child, a normal Tendy of that garden that Safety judges like any other. A change of role is the one row the root cannot run; it is a row the changing role carries. When the code loads, a row naming an outcome its role does not declare is refused, and so is a declared outcome with no row.

**How**: A pure function in `packages/tend` that returns ordinary listeners; the daemon learns nothing. A fan-out row (one Builder per ticket) uses `startOnce` with a key per item.

**Ref**: `packages/tend/src/declare.ts:107`, `packages/tend/src/tend.ts:71`, `roles/builder/index.ts:200`. Needs OWN-03.

## Comments
