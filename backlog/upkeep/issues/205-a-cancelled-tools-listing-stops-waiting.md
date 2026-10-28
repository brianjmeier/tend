# UPK-205 — A cancelled tools listing stops waiting on station moves and declarations

ID: UPK-205
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-308 (report 177). When the daemon restarted to 0.0.1-alpha.176, seven agents' tools listings were cancelled, none ended within 1 s, and each was logged as `ForeignWorkUnjoinedError` and let go. `procedures.tools` had the request's signal but called `sessions.agentReach` without it, and `agentReach` waits on station-move admission, the grant transition and the capability declaration, none of which watched a signal.

## What

- `agentReach`, `ensureAgentCapabilities` and `prepareAgentMail` take an optional signal. Each round checks it first and races it against the waits (the stopped-session reobservation, the shared declaration, grant compaction, station-move admission and the grant transition). On abort they reject with the abort reason; a declaration already committed stays, no new round or grant read starts, and an aborted declaration is not reported as a failed one.
- `procedures.tools` passes `execution.signal`; agent `sessions.send` admission passes it to `prepareAgentMail`, and so do the remote mail paths (`routeMailHome`, `forwardAgentMail`) through `AdmitRemoteAgentMail`'s `signal`.

Tests: `session-host.test.ts` (a cancelled listing waiting on a held station move rejects at once and the move still settles; a pre-cancelled listing or mail admission declares nothing), `daemon-server.test.ts` (a shutdown stops a tools listing held in its declaration inside the bound, so nothing is let go).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
