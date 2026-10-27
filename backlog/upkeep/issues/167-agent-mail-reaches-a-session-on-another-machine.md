# UPK-167 — An agent's sessions.send reaches a session on another machine, signed with the sender's callsign

ID: UPK-167
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-253 (report 142). The Mac Upkeep keeper could not correct the devbox PRs lead: `sessions.send` to "sage-yak" and to "sess-b05600b5-e434" both answered 'The session "…" does not exist.', though the session was live on dev-brian. `forwardSession` in `apps/daemon/src/machines/remote-routing.ts` kept every agent session verb on the agent's own machine, so mail never crossed. Devbox reports name their sessions by callsign, so a keeper had no way to answer them.

## What

- An agent's `sessions.send` to a session another machine holds, by id or by callsign, is admitted at the sender's daemon under the same mail rules as a local send (`remoteAgentMailAdmission` in `procedures.ts`), then forwarded with the `forwardedAgent` identity actions already carry.
- `isForwardedAgentProcedure` (`daemon-forwarded-agent.ts`) is the one list of calls a forwarded identity may make: station actions and `sessions.send`. The channel client, the server and the router all read it; a malformed identity, or one on any other call, is refused.
- The receiving daemon stores the mail as `{ kind: "agent", sessionId, callsign }` through the sender's station, and delivers it as "from session steady-whale · via upkeep".
- A session no machine holds still says 'The session "…" does not exist.'; an unreachable or updating owner says so with the machine wording. Every other agent session verb stays local.
- The home machine has no name on a remote daemon, so the header names the sender's callsign and station, not "(Mac)".

## Comments

- Landed in the commit "fix(mail): an agent's sessions.send reaches a session on another machine, signed with its callsign".
