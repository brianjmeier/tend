# UPK-239 — Brian's setup: the devbox Workers ladder uses the machine's own Claude sign-in instead of "personal", and re-applying the setup trims the seeded default ladder

ID: UPK-239
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-347 (report 203). Brian's personal Claude login is the devbox's own sign-in: a separate "personal" account could not be signed in (R-346), and the Workers ladder failed when "personal" went missing (R-343). Re-applying the setup as the README says failed on dev-brian with 'The station "workers" is served by the ladders "default" and "workers"; name it on one.': the 32→33 migration seeded a "default" ladder serving every station, and `agents.configure` merges ladders by name (`laddersEdited`, `packages/protocol/src/agents-wire.ts`), so that default survived. `examples/stations/brian/agent-policy.json` named claude-code "personal" on the devbox Workers ladder's rung 2, `agent-credentials.json` added "personal", and the devbox policy had no "default" entry.

## What

- `agent-policy.json`, devbox: Workers rung 2 is claude-code on account "own" (claude-opus-5-5, medium). A `default` ladder (pi · own · litellm/fireworks/global/kimi-k3 · medium; stay on warning, compact from 20%, return on reset, a 15-minute deepseek-v4-1-flash probe; refusal to modal/us/kimi-k3) serves Pantry, Retrospective, Safety and Shells, the stations no other ladder names; `wf-*` workflow stations are left to the machine default.
- `agent-credentials.json`, devbox: claude-code "personal" removed; "work" and the three Pi tags stay.
- README "Agent policy": the Workers ladder uses the machine's own Claude sign-in for Brian's personal account, and the setup names `default` so a re-apply replaces the migration's seed.

Tests: `examples/stations/brian/agent-policy.test.ts` — every ladder serves a station at most once per machine and names no `wf-*` station; every rung's account is "own" or declared; the devbox `default` ladder's shape; applying the devbox policy through `laddersEdited` over a seeded default serving every station decodes without the "served by two ladders" refusal (and without the `default` entry it is refused).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
