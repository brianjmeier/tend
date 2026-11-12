# UPK-442 — Fixers lets the Workers Lead block and unblock: an action's caller carries its station and refs

ID: UPK-442
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-616 (report 293). The Lead Worker sandy-bear called `actions.fixers.block({ pr: 4450, … })` and Fixers refused it: "Only the Lead, the Worker that owns #4450 … or Brian may block it. If #4450 must not leave draft, ask its Lead." So the Lead was told to ask itself. R-609 says the Lead may block and unblock any PR.

`blockingOf()` (`lib/pr-station/station.ts`) looked for the caller in `ctx.sessions`, which holds only Fixers' own sessions. The Workers Lead stands in station workers, so Fixers never found it. A station had no way to learn another station's session's refs:
- `ActionCaller` carried only `sessionId` and `callsign`.
- `sessions.identity` refuses other stations' sessions.
- `sessions.peers` throws `RefOutOfReach`.

Keeper's decision: the caller carries its own identity, not a wider read. A station learns only who is calling it, which the credential already proves.

## What

- Daemon and SDK: an agent's `ActionCaller` now has `stationId` and `refs` (`{ kind, id }[]`). `station-hosting.ts` fills them from the verified route and the refs Tend holds for that session, never from input. A call forwarded from another daemon carries its station but no refs. A user's call is unchanged. `agentCaller(sessionId, { stationId, refs })` in `tend/testing` builds one. `docs/architecture.md` says so.
- Stations: `isStationLeadCaller(caller)` (`lib/station-leads.ts`) is true only when the daemon-stamped refs hold the lead ref of the caller's own station, with id `lead`: `workers-lead` for workers, each PR side's lead ref for fixers and reviewers. This is Safety's `isDecisionLead` rule, now shared. A ref an agent can give a delegated Worker (such as kind `leads`) never counts, and neither does a lead ref worn in another station.
- Fixers: `isLeadCaller` / `blockingOf` (`lib/pr-station/leases.ts`) count that caller, or one of Fixers' own sessions that `isLeadSession` marks (today's check), as the Lead. Block, unblock, lease release and delegate use it. `lib/lead.ts` `leadOf` also reads the caller's refs, but only for a caller stamped with its own station.
- The block refusal now ends "ask its Lead; if you are the Lead, ask the Worker that owns it." That covers a Lead refused by an older daemon that sends no refs.

Tests:
- `station-hosting.test.ts`: an agent's action gets `stationId` and refs from its session, and the same values when its input names `refs`. A user call is unchanged. A forwarded call has no refs.
- `blockers.test.ts`: the Workers Lead, absent from Fixers' sessions, blocks and unblocks a PR it doesn't own. A plain Worker is refused, and so are one wearing a `leads` ref and one wearing `workers-lead` in another station. The owner and Brian are allowed. Without refs, behaviour is today's.
- `lead.test.ts`: `leadOf` reads the caller's refs only for a caller from its own station.

Size: install. Station code reads `caller.refs` only when present and falls back to today's behaviour without them.

## Comments

- Landed in the commit that carries this ticket (trailer `Upkeep: R-616 · UPK-442`).
- `tests/acceptance/station-actions-remote.test.ts` (opt-in `TEND_ACCEPTANCE=1`) times out persisting a session credential on this machine, on clean main as well. Its caller expectations are updated to the new shape.
