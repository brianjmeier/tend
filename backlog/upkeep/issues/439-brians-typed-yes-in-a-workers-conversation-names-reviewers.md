# UPK-439 — Brian's typed "yes" in a Worker's own conversation names its reviewers, and a refusal carries Safety's reason

ID: UPK-439
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-613 (report 291). On #4337 Brian typed "Request review from alanpog, domkm on #4337?" and then "yes" in Worker zesty-eagle's Claude Code conversation. Each `actions.fixers.requestReview` was refused with "his words in your conversation don't name alanpog, domkm… Only his answer there or his own words typed in your conversation count", the exact path he used. No Safety reviewer was ever asked.

- `isTyped` (`stations/safety/brief.ts`) required `row.said === undefined`; the transcript reader gave Brian's typed rows `said: null`, so every typed line was hidden and `hear()` refused with "Brian wrote nothing in …" before asking any reviewer.
- A failed `reviewer.ask` was swallowed and read as "did not answer in time".
- Fixers' `sourceOf` (`lib/pr-station/writes.ts`) dropped any checked reason that was not a words verdict, so Safety's why never reached the caller or the log.
- `lastQuestionOf` took questions only from agent rows, so a "yes" to a question Brian typed himself had no question in the reviewer's claim.

The reader being remembered before the check (case (a)) already held: `judged` remembers it first.

## What

- `isTyped` treats `said: null` like no `said`.
- `putToReviewer` reports a failed ask as "could not be asked: <why>", not a timeout.
- `notSaidVerdict` / `notSaidWhyOf` (`lib/reviewer-requests.ts`) own Safety's not-said reason; Fixers' refusal ends with "Safety: <why>" and logs it once.
- `lastQuestionOf` also takes Brian's own typed question; the claim reads "The last question put to Brian, or typed by him".

Tests: `stations/safety/brian-said.test.ts` (said: null typed rows reach the reviewer and the yes is accepted; Brian's own question then "yes" is accepted; a failed ask says so) and `lib/pr-station/writes.test.ts` (the refusal ends with "Safety: <reason>").

## Comments

- Landed in the commit carrying `R-613 · UPK-439`.
