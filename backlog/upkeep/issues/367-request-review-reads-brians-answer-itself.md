# UPK-367 — requestReview reads Brian's answer to Fixers' reviewer question itself, instead of waiting for a station pass

ID: UPK-367
Status: done
Type: bug
Created: 2026-11-06
Project: upkeep

## Why

R-507 (report 224). Brian answered Yes to Fixers' questions "Request review from gupta-nakul on #4355?" and "…kcharvi on #4337?". The lead called requestReview again and got the same refusal, as if he hadn't answered. Brian's answer was read only in `take()` (`examples/stations/brian/lib/pr-station/reviewer-asks.ts`), which the station pass runs. The passes were hanging at the session roster read (R-505), so the answer was never recorded. `raise()` found the standing ask with `answer === null` and asked Brian again, without calling `asker.answerOf`.

## What

- `raise()` reads the answer to a standing ask on this repo, PR and logins through `asker.answerOf`. If Brian answered, it records the answer through `settle`, the helper `take()` now shares (it fills in `readReviewerAnswer`, `chosen`, `chosenPrs` and `told`). It also tells the other sessions that asked. Then it decides from `sourcesOf` in the same call: a Yes returns the answer source, so the request goes through, and a No is refused with his words.
- `AskBrian` answers either a refusal or that source. `requestReview` refuses only on a refusal.
- `take()` still tells the requesters of an answer it reads itself. `told` stops it from telling a session twice once the action has settled the ask.

Tests: `reviewer-asks.test.ts`, with no `take()` in between: a Yes goes through on the action, a No is refused with Brian's words, a later `take()` sends no second message, and a second requester is told once.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
