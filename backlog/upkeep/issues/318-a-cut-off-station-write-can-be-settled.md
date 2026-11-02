# UPK-318 — An uncertain station write can be settled by the person or a lead, and the refusal says how

ID: UPK-318
Status: done
Type: bug
Created: 2026-11-02
Project: upkeep

## Why

R-437 (report 179). The PRs lead started the fixer on #3902 and was refused with "An external effect needs reconciliation before it can be retried". The earlier fix call never got a session and #3902's head had not moved, but none of the PRs station's actions could record what happened. #3902 sits at the bottom of a stacked lane, so everything above it waited. A lane call whose outcome was never recorded (a report cut off mid-settle, a write whose answer was lost) left a claim in `examples/stations/brian/lib/lanes/store.ts` that only internal code could reconcile: a claim left `processing` or `committed` was never checked at all, and an `uncertain` one the station could not verify stayed forever. The refusal named no way out.

## What

- `lib/lanes/store.ts`: every claim records `claimedAt` (`lib/lanes/memory.ts`; a claim from an older file reads `null`, "from before Tend kept claim times"). `verify` gets a fourth argument, `neverRan()`: true when no roster session carries the claim's report or assignment and the subject's stamp is still the assignment's.
- `stations/prs/store.ts`: worker report claims on every lane but review, and manual writes other than a handoff to Workers, answer `absent` when `neverRan()`, so the store retries them on its own. GitHub posts and handoffs keep their own checks: a fixer handed to Workers leaves the PRs roster, so a missing session proves nothing there.
- `settleEffect(key, lane, {outcome, by, reason})` on the lanes store. `never-ran` retracts a write or frees a report to be settled again; `ran` marks a write resolved, or acknowledges a report without settling it. It warns who settled it and why. Exposed as `actions.prs.settleEffect({pr, lane, outcome, reason})` (access user, delegable, in the PRs lead's actions and skill: Brian's press, the lead's only on his word; an agent hand is refused) and `actions.backlog.settleEffect({id, lane, outcome, reason})` (Brian's; the Backlog lead presses nothing by design). A PR row with a cut-off write offers "Settle <lane>: it never ran" and "Settle <lane>: it ran" (`settleLanes` on the row).
- Every refusal a claim causes reads: "#3902's last fix report was cut off and Tend can't tell whether it ran (claim <id>, 45 min old). Settle it with actions.prs.settleEffect({ pr: 3902, lane: 'fix', outcome: 'never-ran' }) or the Settle press on its row." Each store supplies its `settleCall`. The "Tend cannot tell" trouble and PRs' `CannotRetry` texts name the same way.
- A claim left `processing` or `committed` for over 30 minutes, with no roster session holding it, becomes non-retryable `effect` trouble at once, so `onStuck` mails the lead one line instead of blocking silently. `uncertain` claims already reach the lead through the trouble ladder.

Tests: `lib/lanes/store.test.ts` covers a start with no session and an unchanged head settled on the next pass, after which the next call starts a worker. It covers a held start and one at a moved head staying uncertain, a write the check can verify settling by itself, and the refusal text with claim and age. It covers never-ran and ran on a write and on a committed report, nothing to settle, and the 30-minute line reaching the lead once. `prs/read-actions-access.test.ts` covers the action being Brian's, delegable, lead-policed and absent from session grants. `prs/intents.test.ts` covers the row's two Settle presses.

## Comments

- Landed in the commit that carries this ticket (R-437 · UPK-318).
- Not covered: Backlog's rows have no Settle press yet. Its refusal names `actions.backlog.settleEffect`, which Brian can call.
- #3902's own claim was not inspected (it lives on the devbox). If it is a worker report or a lost write, the next pass settles it. If it is a handoff or a post, the refusal now names the Settle press.
