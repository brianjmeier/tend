# UPK-262 — A posted Tend review deletes its progress comment, so the PR shows its checklist once

ID: UPK-262
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-370 (report 219). On #4187 the `tend:claim` progress comment, flushed to "🌿 Tend reviewed head 0fb7dc1 and approves." plus every step, and the posted `tend:close` review, "🌿 Tend approves head 0fb7dc1. What we checked:" plus the same steps, carried the same checklist. The claim is the review run's progress comment (`run-comment.ts`, `markerOf` → `claimMarker`), and on run end the station flushed it to its finished state while posting the review. Nothing deleted it, and the README said a comment deleted on GitHub is posted afresh.

## What

- When a review-lane run's review posts (at once, or when Brian presses Post on one held for him), `runComments.finish` does not flush the comment. It deletes it through the github service (`DELETE repos/<repo>/issues/comments/<id>`, new `deleteComment` in `io.ts`) and keeps the entry retired at that head with no id, so no later report, flush or reboot reposts it.
- A failed or 404 delete is logged, the id is forgotten anyway, and the review result is unchanged.
- A review that waits for Brian, stops or gives up keeps its comment as before, and so does every fix-lane comment.
- `endingOf` ends a review run as posted only when its review was posted (`handled`). A review GitHub refused no longer reads "approves".
- README: the claim paragraph and "Progress comments" say the comment is deleted once its review lands, and that a deleted claim reads as no claim.
- Tests in `progress-comment.test.ts` and `run-comment.test.ts` with the fake GitHub cover: the delete, no repost, a held review deleted on Post, a stopped or given-up run, a fix run, a 404 or 500 delete, and the claim reader reading the PR as unclaimed.

## Comments

- Landed in the commit that adds this ticket.
