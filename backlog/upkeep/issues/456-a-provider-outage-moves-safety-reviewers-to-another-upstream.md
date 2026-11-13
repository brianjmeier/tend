# UPK-456 — A provider outage moves Safety's reviewers to another upstream

ID: UPK-456
Status: done
Type: bug
Created: 2026-11-13
Project: upkeep

## Why

R-631 (report 301). From about 06:14 UTC on 13 Nov every Safety check on the devbox came back PERMISSION_CHECKER_UNAVAILABLE: Fireworks answered 502 BAD_GATEWAY through litellm. `reviewer.ts` fell back to the next rung only on a lasting 429 (`isOverBudget`); any other provider refusal retired the reviewer and the check was answered unavailable. And every rung was the same Fireworks model (DeepSeek Flash on tend-prs, then tend-backup), so even a fallback would have hit the outage. Safety must never be down (Brian, 11 Nov).

## What

- `lib/provider-refusal.ts` marks a refusal `upstream` for 5xx, bad gateway, unavailable, overloaded, timeouts and refused or reset connections, with or without a status. 400, 401, 403 and 429 never are. `status` is null when the text named none.
- `reviewer.ts` moves a caller's checks to the next rung on an upstream refusal, as on a lasting 429. Every rung on the same model goes down with it, so a Fireworks outage skips straight to GPT-5.6 Luna. An outage rung is tried again after `OUTAGE_COOL_DOWN_MS` (10 min), and a caller on a lower rung goes back to the best rung up at its next check. Budget rungs keep their probe wait and do not pull callers back. 401/403 and 400 still retire.
- All rungs down: the check is still answered unavailable and the note names each rung and why. When none is down for budget, it says Safety tries them again on its own instead of "Raise or reset the budget". Verdicts on a stand-in say "while Safety's own model is out" for an outage.
- `settings.ts`: the pi ladder is DeepSeek Flash on tend-prs → tend-backup → GPT-5.6 Luna on tend-prs → tend-backup. The Claude Code choices keep their subscription rungs first, then that list. Menu labels say so.
- Tests: `reviewer.test.ts` "a provider outage moves the reviewers off that provider" (502/503/overloaded/ECONNRESET go to Luna; the cool-down goes back to DeepSeek on tend-prs; 401 and 400 retire; all rungs on 502 name each rung; an over-budget 429 still goes to tend-backup), `settings.test.ts`, `lib/provider-refusal.test.ts`.

## Comments

- Landed in the commit that carries `Upkeep: R-631 · UPK-456`.
