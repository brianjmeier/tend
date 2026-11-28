ID: RENDER-04
Status: in-review
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [The render layer: every screen is a description](../spec.md)

# Test gardens carry a description, and `shipped/` holds the frame

**Why**: Page tests draw gardens through the old garden layout code, so they do not prove the description route a person sees. Slice 4 of the plan. It was held on 27 November before any commit, so the install could come first.

**What**: The frame's description moves into `apps/app/src/shipped/` as a pure move. Page tests find things by role and words, passing on today's code first. Then every test garden carries one description, kept as one constant. When the builder tried that, many page tests failed (pane tests 19 of 39, phone tests 10 of 10, phone garden 14 of 20): a garden drawn from a description differs from the old layout in more than names. Each failure is sorted, in a table sent before any fix, into a gap the description route must close or behaviour only the old layout has (the seated Tendy, the board's scroller, grid columns), which stays pinned to the old layout until RENDER-06.

**How it is proved**: Every page test passes with test gardens carrying a description; the table of differences is in the report; the import gate's lists have not grown.

**Ref**: Branch `brian/render-layer` (at the joined tip, no slice 4 commits). The move of `frame.ts` sits uncommitted in the `render-build` worktree. The builder's three questions, answered by the lead: the two test files that import `./frame` change that one import line; the order above is accepted; pane and navigation tests change only their locating lines, never an assertion, and each is listed. Tests that look for Tend, Jump or the foot were changed by the frame work of 27 November and must be re-read first.

## Comments
- 2026-11-28: The frame moved to shipped/ with the host rule covering that folder. Page tests find things by role and words. Test gardens carry Home's and the worker's templates. 71 tests of what only the old layout draws are pinned through onTheOldLayout until RENDER-06; the table and three probes are in night-render4-REPORT.md.
