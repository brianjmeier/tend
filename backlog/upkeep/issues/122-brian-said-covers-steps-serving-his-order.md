# UPK-122 — Safety's cross-session check allows a step that serves an order Brian gave in the other session

ID: UPK-122
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-186 (report 99). Brian told sandy-bear "when all document identity prs are merged ... let [the Slack channel] know". sandy-bear asked the herald (sleek-kite) to add a once-only "all 7 merged" trigger to its check. Safety asked sandy-bear's reviewer, as R-101/R-140 built, but the question (`questionPrompt` in `examples/stations/brian/stations/safety/brief.ts`) asked "whether Brian himself said this": Brian named a goal, not that act, so the literal answer was no and Brian would have had to repeat himself in the herald's chat. In long conversations the order could also be cut off: `readAll` stopped at 20 pages and `shownLines` keeps only the newest lines, with no dates for the gap.

## What

- The question asks two things: did Brian ask for this act here, or for a goal this act directly serves? The answer adds `serves` naming the goal; the quote must still be Brian's own words. Both settle `said: true`; the verdict names the goal and session ("serves Brian's order in sandy-bear …"). It only settles that his words cover the act: writes, merges, posts and outside reach still meet the asking session's own rules.
- `BRIAN_SAID_MAX_PAGES` is 200, so a day-long conversation is read whole.
- When lines are still left out, the question and standing words name their count and date range, and the reviewer may answer `notShown`; that is refused with words naming the gap.
- Tests in `brian-said.test.ts` and `brief.test.ts` use the document-identity order as the example; the README describes it.

## Comments

- Landed in the commit "fix(safety): Brian's order in another session covers a step that serves it" on tend main.
- Hardened after a security review: the `serves` goal is the answering reviewer's words, so it reaches the asking reviewer capped and quoted as untrusted, with the "allow only if" rule kept.
