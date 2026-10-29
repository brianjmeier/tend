# UPK-246 — PRs: a review filed at a head the author force-pushed away reviews again, and a review GitHub refuses is told to the lead once

ID: UPK-246
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-353 (report 142). A reviewer finished #3883's review at a head that its author then force-pushed away. Every tick after that, the PRs station tried to post the review at the gone head. GitHub answered `Unprocessable Entity (HTTP 422)` each time, the PRs lead got station-trouble mail, the review never reached GitHub, and no new review started at the new head. `settleReview` (`lanes.ts`) posted a landing review at `review.head` without comparing it to the PR's head. `io.ts` `post` threw gh's raw error, so the throw left the run unsettled and the next tick settled it again.

## What

- `settleReview`: a review whose head is not the PR's head is neither posted nor held there, and the held path sends no notice either. It settles as a drafted review with `land: false`, so `pr.memory.draft` keeps its findings. The review lane then re-reviews at the new head through `rereviewBrief`, as it already does when commits land under a held review. The lead is not told.
- `io.ts` `post`: a gh failure is wrapped with `refusedOn("review", …)`. A 4xx other than 401, 403 and 429 is thrown as `Refused`.
- `settleReview` settles a `Refused` post once with `stationFailed`: one station-trouble mail to the PRs lead naming the PR and GitHub's words, and no post on later ticks.
- `recovery.test.ts`: a freed report whose head moved is no longer posted again at the old head.
- The PRs README's review-route paragraph names both cases.

## Comments

- Landed in the commit carrying this ticket (trailer `R-353 · UPK-246`).
