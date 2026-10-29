# UPK-272 — Safety names a provider refusal and holds while the key is out of budget

ID: UPK-272
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-388 (report 159). On the devbox, Safety went down at about 21:55Z: every queued call was refused PERMISSION_CHECKER_UNAVAILABLE with "The Safety reviewer could not run: its last turn ended in an error", and 47 reviewer sessions piled up. The litellm key brian-prs-automation-key was over its budget, so every model call on it got 429 "budget exceeded". Raising or resetting the budget is Brian's; this case is only Tend's handling.

Cause: `safety/reviewer.ts` `failureOf` read only the glance's `status: "failed"`, never the error note the turn ended on, and treated every failed turn as a per-call failure, so each caller's next check (and every gated pass) spawned a fresh reviewer that failed the same way.

## What

- `lib/provider-refusal.ts` reads a provider's answer (status, kind, key as the provider masks it). 401, 403 and 429 over budget are lasting; any other status is per-call.
- A reviewer whose turn failed has its last error note read through `tend.sessions.transcript` (feature-detected; without it the reason stays "its last turn ended in an error."). The journal line and the check's reason carry the provider's words: "Safety is unavailable: the model provider answered 429 (budget exceeded) for key brian-prs-automation-key."
- A lasting refusal opens a route outage (`safety/outage.ts`): one mail to Brian and a banner on Safety's board ("Safety, the namer and PRs comment triage are blocked: … Raise or reset the budget."). While it stands, checks are refused at once with the named reason, gated passes start no reviewers, and one probe check at a time (spaced by the restart cap, 4 minutes) may start one. The first verdict closes it: the banner goes and one "Safety is reviewing again: key … answers." mail is sent.

## Comments

- Tests: `lib/provider-refusal.test.ts`; `safety/reviewer.test.ts` "a model provider that refuses the reviewers' key" (reason names budget and key; N queued calls give one alert; no spawns but the one probe; an answered probe clears the alert and the next call gets a real verdict; a 500 and a timeout stay per-call; a Tend without transcript reads keeps today's reason); `safety/tend.view.test.tsx` banner.
- Station code only, so it reloads; no daemon change was needed.
- Landed in the commit that adds this ticket.
