ID: OWN-04
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own tools](../spec.md)

# A flow is one table of "when this role leaves this, then that"

**Why**: The stock review loop is spread over two roles' files. A person's own flow would be spread the same way, and written a little differently each time an agent builds it.

**What**: A helper in the SDK takes rows (`as` a role, `leaves` an outcome, `then` start a role beside or inside, mail, take a role, ask the person, end) and gives the listeners for a tool. Each row runs as the Tendy it names, so it changes only its own role and starts only what that Tendy may start. When the code loads, a row naming an outcome its role does not declare is refused, and so is a declared outcome with no row.

**How**: A pure function in `packages/tend` that returns ordinary listeners; the daemon learns nothing. A fan-out row (one Builder per ticket) uses `startOnce` with a key per item.

**Ref**: `packages/tend/src/declare.ts:107`, `packages/tend/src/tend.ts:71`, `roles/builder/index.ts:200`. Needs OWN-03.

## Comments
