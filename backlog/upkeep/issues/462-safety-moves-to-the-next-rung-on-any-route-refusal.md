# UPK-462 — Safety moves to the next rung when a route is rate-limited, refused or its model is missing

ID: UPK-462
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-639 (report 306). On 13 Nov, from about 19:20 to 19:39 UTC, every Bash call from a background Worker came back PERMISSION_CHECKER_UNAVAILABLE: first a 429 cooldown, then a model 404. Safety was on the "claude-code-haiku" choice (Haiku on Claude Code work, then personal, then DeepSeek Flash and GPT-5.6 Luna on pi), and the later rungs were never tried. `movesOn` in `stations/safety/reviewer.ts` moved on only for an upstream refusal or a budget 429, so a plain rate limit, a 401/403 on one account, and a 404 model-not-found retired the reviewer and answered the check unavailable while other rungs still worked.

## What

- `lib/provider-refusal.ts` classifies a refusal of the route, not the request, as `routeDown`: any 429, 401, 403, 404 or model-not-found, plus the upstream class. A 400 or 422 is not. It also reports `modelMissing` and a rate limit's `retryAfterMs`.
- `reviewer.ts` moves on whenever `routeDown`, and cools a down rung by cause: a rate-limit 429 waits its retry-after (capped at `OUTAGE_COOL_DOWN_MS`) or `OUTAGE_COOL_DOWN_MS`; a budget 429, 401 or 403 keeps the budget/lasting wait; a missing model stays down until the choice changes or the daemon restarts, and every rung on that program and model id is marked down with it.
- The Safety page names a missing model ("Haiku on Claude Code (work), Haiku on Claude Code (personal): model not found. Pick another reviewer choice on the Safety page."). With every rung down Safety still answers unavailable, naming each rung and its cause, with each cause's remedy; it never fails open. The outage mail no longer tells Brian to raise a budget for a plain rate limit.

Tests: `lib/provider-refusal.test.ts`, `stations/safety/reviewer.test.ts` ("a Claude Code reviewer refused for its route moves to the next rung"; the R-631 502 and budget-429 tests unchanged; the 400 test now also covers 422), `stations/safety/outage.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
