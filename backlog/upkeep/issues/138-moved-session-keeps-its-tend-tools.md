# UPK-138 — A session moved to another station keeps its Tend tools

ID: UPK-138
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-214 (report 110). Session sess-7c054cac-c3da was started by Workers and moved to PRs. From 20 Oct, its tool calls arrived with "workers" as their issuer. `evaluateAgentCapabilities` (`apps/daemon/src/sessions/session-host.ts`) refused every one with `sessionInOtherStation`: 79 refused tool calls and 49 failed declarations. The agent worked for a week with no Tend tools or mail policy. The log said so 49 times, because the failure note was kept per session: each successful call issued as "prs" cleared it, and the next "workers" call logged again.

## What

- A session record keeps `movedFrom`, the stations it moved away from (at most 32). `moveSession` and `moveAll` add the station the session left. A new bump-only schema rung, "a session remembers the stations it moved away from", carries the field.
- `holderFor` maps an issuer the session moved away from to the station that holds it now. `ensureAgentCapabilities`, `prepareAgentMail`, `admitGrantedCall`, `checkGrantedCall` and `agentGrants` resolve their issuer through it. A moved session's next call and declaration succeed against its new holder, with no restart.
- An issuer the session never moved from is still refused. Declaration failures are keyed by issuer and session, so successful calls under the right station no longer re-arm the note. A mismatch that can't be resolved is logged once, saying the session's Tend tools stay refused until it is restarted from the station that holds it.

## Comments

- Tests: `session-host.test.ts` (moved session declares with its new holder; a stale-issuer granted call, check and grant list resolve against the new holder; an unresolved mismatch logs once while the right station's calls succeed), `state-document-version.test.ts` (the session-moves rung; `movedFrom` survives a write; a duplicate is refused).
- Size: install. No station code changed.
- Commit: see `fix(sessions): a session moved to another station keeps its Tend tools`.
