# Relay returns 500 for a successful empty heartbeat

Status: ready-for-human

2026-09-09: fixed locally in `apps/relay/relay-core.ts`. Bodyless responses now
return a null body and retire the upstream flight/ticket. Direct regressions
cover 204/205/304; the shared runtime suite covers an empty heartbeat whose
upstream stays open. Bun passes; workerd was unavailable (Wrangler not installed).
No deployment was made. See [connection investigation](../../connection-stability/investigation.md).

Observed on 2026-09-08 in the physical iPad Web Inspector: authenticated
`/v1/session/heartbeat` requests returned 500 through both the home route and
the direct devbox route. The device otherwise authenticated, loaded contexts,
and retained its selected machine across cold relaunch.

Suspected cause: `apps/relay/relay-core.ts` and `apps/relay/worker.ts` construct
stream-backed responses for every upstream status. A 204 response cannot have
a body. Confirm this with a regression using an upstream empty 204 before
changing either response path; include stream ownership/cleanup in the fix.

This was observed during the connection repair but is separate from selecting
the correct destination and installing the device's public grant. No relay
change or deployment was made during that repair.
