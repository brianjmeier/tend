# UPK-194 — A stall question the PRs station asked is withdrawn once its PR no longer needs it

ID: UPK-194
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-280. The PRs station asked Brian "no reviewer asked" for #4067/#4101 (ask:65a216ba), #4101/#4107/#4115 (ask:612274d4) and #4107/#4115 (ask:1baa57b0). Reviewers were then requested on all of them (REDDITARUN, alanpog) and the heads moved, but the questions stayed open on the lead's board. The ladder kept `asked` across a head move, a reviewer requested any other way than by the rule took no rung, and the rule's rung dropped the question only from the ladder's record. No verb could close a station's or an agent's own ask, so Brian was answering questions that were already settled.

## What

- New catalogue verb `sessions.withdrawAsk({ask, why})`, wrapping `SessionAsks.withdraw`. Agents call it on their own session's asks. Stations call `tend.sessions.withdrawAsk(id, {ask, why})` on a session they hold. Only the raiser withdraws: an agent can't withdraw its station's ask, a station can't withdraw an agent's ask or another station's, and an ask that is already answered stays answered. A withdrawn ask is settled `by: {kind: "asker"}` with the why as its value and nothing mailed. It leaves Questions, and its history reads "withdrawn · withdrawn by the one who asked" with the why.
- The PRs ladder re-checks each open question after the pass. It withdraws one when its PR's head moved, when the PR, read as if the question weren't open, is no longer stalled or is stalled for a different reason, or when the rule just requested review. The why is "no longer needed: #N …". The earlier questions it replaced go with it, unless another PR still stands on one. PRs still on a withdrawn question are asked again on a question of their own, and the cleared PRs' `asked` is emptied.
- `lead-asker.ts` (moved out of station.ts) feature-detects `tend.sessions.withdrawAsk`. On a Tend without it, `withdraw` is null and the ladder leaves questions as before. `answerOf` never reads a withdrawal as Brian's answer.

Tests: `session-asks.test.ts` (withdraw your own; refuse someone else's or an answered one), `procedures.test.ts` (agent's own, another session's, the person), `ladder.test.ts` (a hand-requested reviewer on one of two PRs, a head move, replaced questions, a Tend lacking the verb), `lead-asker.test.ts`.

## Comments

- Fixed in the commit that carries `R-280 · UPK-194`. Size install: the daemon verb ships with the next install. Until then, the synced station finds no `withdrawAsk` and behaves as before. After the install, its next pass withdraws today's three stale questions by itself.
