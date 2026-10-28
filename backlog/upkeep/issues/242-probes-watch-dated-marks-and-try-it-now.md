# UPK-242 — A probe watches a spent mark that has a reset time, and Settings › Credentials can try a spent account now

ID: UPK-242
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-350 (report 206). On dev-brian the LiteLLM key tend-base answered OK (200), yet Workers and Backlog conversations kept saying "Pi's budget limit is reached; no agent on the ladder is free": its spent mark was dated `until 2026-10-29T00:00:00Z`, and the ladder probes Brian configured for it never ran. `waiting()` in `apps/daemon/src/conversations/agent-probes.ts` kept only marks with `until === null`, and a LiteLLM budget refusal always records the provider's reset time, so no probe could ever clear a budget mark early (a key used out of order, a raised budget, a refusal that blamed the wrong key). Nothing but the clock cleared it, and there was no verb for the person to say "try it now".

## What

- The probe loop watches every current mark a ladder probe names, with or without `until`. An answered probe clears it through `clearExhausted` and `onCleared` wakes the waiting conversations; a refused probe leaves the mark and its `until` as they were; a mark whose `until` passes still drops out on its own.
- `AgentProbes.probeNow` runs one probe turn at once through the same `probeTurn`, and `accounts.probe {machine, program, name}` (a machine verb, so it reaches a remote daemon like dev-brian) uses it: the probe a ladder names for the account, else the model the account's first ladder rung names. An answer returns the account row with its mark cleared; a refusal answers "<program> <name> refused the probe, so it stays spent." and leaves the mark.
- Settings › Credentials shows "Try it now" on a spent account (not a signed-out one, which needs a sign-in); a refusal shows in the banner.

## Comments

- The fallback picks the first rung naming the account: the agent policy carries no model prices to pick a cheaper one by.
- A probe configured while the daemon runs starts at the next spent mark or daemon start, as before; "Try it now" covers the moment in between.
- Landed in the commit that adds this ticket (trailer `R-350 · UPK-242`).
