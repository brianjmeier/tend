# UPK-214 — An approved PR's comments and threads go to follow-ups, never to a fixer whose push dismisses the approval

ID: UPK-214
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-316 (report 184). On get-theo-ai/monorepo#4054 alanpog's review agent approved twice. Each time the PRs station started a fixer for a CodeRabbit or reviewer comment, the fixer pushed, and GitHub dismissed the approvals, leaving the PR at REVIEW_REQUIRED. `feedbackRow` (`examples/stations/brian/stations/prs/obligations.ts`) suppressed the comment rows only when `isReadyToLand` held, which also needs CI green; just after an approval CI on that head is usually still running, so the comments counted as owed and the fix lane ran beside the follow-ups lane.

## What

- `hasOutsideApproval` in `obligations.ts` decides "approved" once, from `pr.gh.approvals`; the `isApprovedByOthers` rule reads it.
- The comment rows (`commented-reviews`, `standalone-comments`, `threads`) owe nothing while the PR has an outside approval, whatever CI is doing, and still owe nothing when it is ready to land (a bot-only approval with CI green stays as it was). That feedback is the follow-ups lane's.
- Merge blockers still owe a fix: `changes` is now a plain fix row, beside `ci`, `conflict`, `promotion`, `rebase-refused` and `asked`.
- `fixBrief` leaves out the comment, commented-review and thread lines on an approved PR, so a CI fixer is asked only about CI.
- Tests in `ticks.test.ts` ("a PR of mine an outside reviewer approved"): approved with CI running starts only the follow-ups reader; approved with CI failing owes `ci` alone and its brief names no comments; a change request at the approved head is still owed; an unapproved PR still owes its comments and threads.

## Comments

- Landed in the commit carrying `R-316 · UPK-214`. Size: reload.
