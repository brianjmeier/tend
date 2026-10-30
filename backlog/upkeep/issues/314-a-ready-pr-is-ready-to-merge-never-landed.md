# UPK-314 — A PR ready to merge always shows under Ready to merge with its Merge press, never under 'Landed'

ID: UPK-314
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-433 (report 177). #4101, the head of a merge-rule chain, was approved and clean at its head for ~45 minutes, and `inspectPr` said `Merge · ready — turn auto merge on`. The board filed it under "Landed", resting, with no press. Brian reads that as merged, so he never pressed Merge and the whole chain waited. In the PRs view's row table (`examples/stations/brian/stations/prs/view.ts`), rows match first-wins, and `Pushed` (a fix landed at this head) came before `Ready to land`. The plate label "Landed" meant "a station step landed at this head", which reads as "merged".

## What

- `Ready to land` comes before every row that files a PR because a station step landed (`Pushed`, `Self-reviewed`, `Reviewed`). A PR that can land is always under Ready to merge with Merge (autoMerge). The other rows above it only need Brian, have a worker on it, or refuse a PR that can land.
- The `landed` plate (key kept) is labelled "Done for now". Its headlines say `Pushed, waiting on review · …` and `Self-reviewed, waiting on review · …`.
- Turning auto merge on without Brian's press is not part of this. It is a separate question.

Tests: `view.test.ts` walks every row above Ready to land for a can-land PR with each landed fact (fix, self-review, review); none of them matches. `page.test.ts` covers ready + each landing → ready/Merge, a pushed fix that can't land yet → Done for now, and no plate label or headline on an open PR says Landed. `ticks.test.ts` and `intents.test.ts` assert the new headlines.

## Comments

- Landed with the commit that carries this ticket (`R-433 · UPK-314`).
