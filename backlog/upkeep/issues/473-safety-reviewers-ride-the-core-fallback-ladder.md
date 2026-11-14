# UPK-473 — Safety's reviewers ride Tend's own fallback ladder, and the core moves every station on a spent budget at any 4xx, a refused key, a missing model or a provider outage

ID: UPK-473
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-670 (report 337). On the devbox Safety's first reviewer step, pi on tend-prs, failed every check with LiteLLM's `422 budget_exceeded … Key=brian-prs-automation-key`, and Safety never moved on, so checks came back unavailable. Safety ran its own fallback ladder (rungs, a down map, its own provider-error parser and a reviewers.json ladder store) beside the daemon's, and pinned each reviewer to an explicit account, so the daemon's ladder never applied. The daemon could not have moved it either: pi-transport only read a budget refusal under a 429, and no transport turned a 403, a 404 or a 5xx into a limit.

## What

Core (install):
- pi-transport reads `budget_exceeded` or "Budget has been exceeded" at any 4xx as a spent budget (the devbox 422 included). A 401 or 403 is signed out. A 404 or a model the provider says is not found is `model_missing`. A 5xx, an overloaded provider or an unreachable one is an `outage`. Claude Code reads a 404 / "issue with the selected model" as `model_missing`, and a 5xx / overloaded error as an `outage`, so Workers fall back on 404s too.
- A ledger mark may carry a model. A `model_missing` mark keeps out only that model on its credential: `decide()` skips that model and moves onto the rung's own model, never carrying the missing one. Model marks survive a cleared credential and are never probed. An `outage` holds the credential for 5 minutes, even on a probed key.
- New station-callable read `stations.ladder`: the ladder serving the calling station, each rung with its account, model and live spent mark. A station reads only its own.
- `conversationTestKit({ ladder })` fakes the ladder: a spawn lands on the first free rung, `kit.limit` marks a rung and moves the session on with its prompt replayed, or holds it when none is free.

Stations (reload):
- agent-policy.json: a `safety` ladder on both machines, DeepSeek Flash on pi tend-prs, then on tend-backup, both keys probed, never tend-base. The Mac declares both key tags. No second model per rung: the ladder moves by account.
- Safety starts each reviewer as pi with the ladder's model and no account. Its own rungs, down map, fallback, reroute, `setReviewers`, presets, reviewers.json store, `lib/provider-refusal.ts`, `ladder.ts` and `limit-ended.ts` are gone. An old reviewers.json is reported once as ignored.
- Kept: the price ceiling, checked against the ladder's rungs (any rung over it refuses every check with the reason); a check never fails open (a reviewer the daemon holds because every rung is spent has its checks refused, and the outage alert names the spent keys and the remedy); the outage alert.
- The Reviewers plate is read-only: each rung in use, spent with why and until, or standing by, from `stations.ladder` (feature-detected; without it the plate lists the rungs with no state), and "Change it in Settings › Agents."

## Comments

Landed in the commit that carries this ticket (`Upkeep: R-670 · UPK-473`).

Tests of the removed machinery were deleted: in safety/reviewer.test.ts the describes "a reviewers' key over budget falls back to Haiku", "Brian moves the reviewers to another route", "a provider outage moves the reviewers off that provider", "a Claude Code reviewer refused for its route moves to the next rung", "a Claude Code reviewer whose turn ends on its usage limit", and the rung-labelled tests of "a model provider that refuses the reviewers' key" and "a reviewer whose turn ends without a verdict"; in tend.station.test.ts "Brian sets the ladder Safety's reviewers run on"; in tend.view.test.tsx the step editor, preset and move/save tests of "the Safety page's Reviewers plate"; in settings.test.ts the preset and route tests; and all of lib/provider-refusal.test.ts.
