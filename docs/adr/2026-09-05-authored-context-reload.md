# Authored views can request a context reload

Status: accepted implementation, 2026-09-05.

An authored configuration panel may save source through its user-only action,
then call the optional `useRuntime().reloadContexts(contextIds)` UI affordance.
It does not gain a new SDK verb, agent tool, or RPC endpoint.

The app owns this operation: await discovery of the requested passing versions,
enter the existing reload batch, make affected regions inert, and wait for the
host receipts and their presentation. Discovery is subscription-driven and
bounded to 30 seconds. Disconnection, missing contexts, invalid builds, and
competing reloads reject with a message. Partial retries in the same app lifetime
retain only failed targets, including when successful contexts changed IDs.

The runtime knows context IDs and fingerprints only. Profile names, repository
choices, source-file writes, and the durable pending marker remain in userland.
Views on an older renderer without this optional affordance must not save a
configuration that they cannot apply.

Workflow profile selection no longer uses this transaction. It selects fixed
instances through [authored navigation scopes](2026-09-05-authored-navigation-scope.md),
so changing a selection never retires remote ownership or awaits old-ID reloads.
