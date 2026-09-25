# BD-27 fixture 13: distinct labelled return loops

The two `no` loops back into `run agent` were 8 px apart. The label at
`green?` was 10 px from its own loop and 18 px from the other, leaving an
8 px ownership advantage against the scorecard's required margin of more
than 20 px. A label-only move could not clear the diamond and gain that
margin. The routing pass now sets the outer labelled return 34 px from the
inner one; the stored fixture's outer waypoints move from x = −16 to −42.

| Fixture 13 score | Before | After |
| --- | ---: | ---: |
| Crossings / shared runs / through boxes | 0 / 0 / 0 | 0 / 0 / 0 |
| Leaders / strays / label overlaps | 0 / 1 / 0 | 0 / 0 / 0 |
| Diagonal share | 9% | 9% |
| Box extent | 266 × 1244 | 266 × 1244 |
| Fit text, desk / iPad portrait / phone | 8.9 / 12 / 7.4 px | 8.9 / 12 / 7.4 px |
| Misranks / climbs / clashes / covers | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

The `green?` label now sits on its own route and 34.3 px from the adjacent
loop. All 14 fixtures were regenerated into a temporary directory; only
fixture 13 differed from the committed corpus. The audit's frozen fixtures
and `drawing-scorecard-before-ports.json` were not changed.

Fresh screenshots after Fit, from the production visual harness:

- [Desktop 1440 × 1000](desk.png)
- [Touch iPad landscape 1366 × 1024](ipad-land.png)

Run: `bun tooling/visual/board-proof.mjs --scenario bd27-28-replay --prod`
with the local Chromium cache. Both profiles passed. The proof checked all
stored shapes; the images were inspected for the two separate `no` loops,
their nearby labels, and absence of a new label overlap. The smaller Fit
text on desktop and phone remains BD-33's separate target.
