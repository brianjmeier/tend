# UPK-187 — A self-review is told not to report progress, and a stray call is answered quietly

ID: UPK-187
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-295 (report 164). Since 10-28 01:24 `actions.prs.progress` threw 11 times: "A self-review stays private: it keeps no progress comment." Self-review workers follow the `review-pr` skill, whose Tend-mode "Report progress" section told every review to call progress at each step; the self-review exception came only at its end. `selfReviewBrief` said nothing about it, and `store.ts` threw, so each harmless call was logged as an error.

## What

- `selfReviewBrief` says: "Do not call actions.prs.progress; a self-review keeps no comment. File the outcome with actions.prs.report."
- `review-pr/tend-mode.md` (ai-sharing) opens "Report progress" with the self-review exception.
- `progress` on a self-review answers `{ accepted: false, why: "a self-review keeps no comment" }` and posts nothing, instead of throwing.

Tests: `briefs.test.ts` (the self-review brief), `progress-comment.test.ts` (a self-review round is answered quietly and posts nothing).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
