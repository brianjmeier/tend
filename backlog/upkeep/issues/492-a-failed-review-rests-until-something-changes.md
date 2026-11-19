# UPK-492 — A failed review rests until something changes, instead of being sent again

ID: UPK-492
Status: done
Type: bug
Created: 2026-11-18
Project: upkeep

## Why

R-724 (report 369). On #4539 at 27bde8d a reviewer filed `failed` twice: its independent security specialist returned BLOCKED after Safety refused its read-only tracing. Reviewers sent the same assignment again each time, at the same head with the same instructions. Nothing had changed, so the retry could not succeed and only burned tokens, overnight too.

Cause: `settle` (`examples/stations/brian/lib/pr-station/lanes.ts`) turns a `failed` report into a `noted` outcome, and the quiet turn end after it is counted as a retryable strike (`settleQuit` in `lanes/store.ts`). That allows up to `MAX_ATTEMPTS` (4) rebriefs at an unchanged head. Only a checker outage parked the assignment (`settleChecked` in `pr-station/store.ts`), and the review lane had no `isNotParked` rule.

## What

- A `failed` report on the review lane that is not a checker outage parks the assignment on a new wait, `{kind: "decision-saved", sessionId, since, failed}`. The Lead hears it once as station trouble (`review failed: <reason>`).
- The review lane checks `isNotParked("review")`. The parked review shows on Reviewers as "Review failed" under Needs you, with the `review failed: <reason>` headline and the Review press.
- The review is briefed again only when the head moves, when Brian presses Review, or when Safety saves a decision in force for that reviewer session after the failure (`hasSavedDecisionSince`, read through `actions.safety.decisions` as the session). The brief opens with what changed.
- Checker-outage parking (`checker-back`) is unchanged.

Tests: `pr-station/ticks.test.ts` ("a review that reports failed at a head (R-724)": no rebrief while the head stays; a new head; the retry press; a saved decision), and the review lane's read pin in `pr-station/properties.test.ts`. The checker-outage tests are unchanged and still pass.

## Comments

- Landed in the commit `fix(reviewers): a failed review rests until the head, a press or a Safety decision changes something` (R-724 · UPK-492).
