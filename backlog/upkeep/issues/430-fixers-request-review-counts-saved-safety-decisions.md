# UPK-430 — Fixers requestReview counts Brian's saved Safety decision that names the PR and reviewer

ID: UPK-430
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-602 (report 287). silver-mole's `requestReview` for domkm on #4102 was refused twice ("Brian chooses reviewers, and his words in your conversation don't name domkm"), although Brian had saved Safety decision dec-0c93df69: "#4102: silver-mole may request a review from domkm through the Fixers station's requestReview". Brian had to answer the same question again on the Fixers board. The same was coming for alanpog and domkm on #4106 (dec-25388aa4).

`sourceOf` in `examples/stations/brian/lib/pr-station/writes.ts` counted only Brian's press, his answer to the Fixers question, his reviewer rule, and his words in the caller's own conversation. It did not read saved Safety decisions.

## What

- A new reviewer source, `decision`, in `lib/reviewer-requests.ts`. `decisionNaming` counts a decision when it is saved by Brian (`savedAt` set), not revoked and not expired, and one of its clauses (split on lines, `;`, `(n)` markers and sentence ends) names the PR (`#4102`, not `#41020`), the login (case and `@` ignored), and a review request. If the clause names a session (a callsign such as `silver-mole`), only that session's request counts. Every asked login must be covered.
- Fixers reads decisions through Safety's existing `actions.safety.decisions`, invoked as the calling session, and never parses Safety's files. A failed read falls back to today's behaviour: Fixers asks Brian.
- The request records "Brian's saved decision dec-…" as its source.
- The Lead's conversation is not added as a source.

Tests: `lib/reviewer-requests.test.ts` checks that a decision naming #4102 and domkm covers domkm on #4102. It does not cover alanpog, domkm with alanpog, #4106, #410, an expired, revoked or unsaved decision, or another session. A decision that names no session covers any session. Safety's answer is decoded, and an answer of another shape lists none. `lib/pr-station/writes.test.ts` checks that the decision lets an agent's request reach GitHub for domkm and is refused for alanpog.

Size: reload.

## Comments

- Landed in the commit whose trailer names `R-602 · UPK-430`.
