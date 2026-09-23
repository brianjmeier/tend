# P3 drawings: BD-27 and BD-28, before and after

Branch `claude/board-edge-labels-and-ports`, stacked on `claude/board-layered-layout`. The base is that branch at `2ef42816`.

**Before** is the base as it stands: its committed fixtures, drawn by its own router, with its own label placer. **After** is this branch's committed fixtures, which the scorecard's generator (`tooling/board-scorecard-corpus.ts`) reproduces exactly. Every agent image is the daemon's `boardToImage` of the board as stored. The harness screenshots are the visual harness (`visual.html?state=whiteboard`) after **Fit the drawing**. The before screenshots were served from a checkout of the base, so its own router and placer drew them. The after screenshots were served from this branch.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before and after, each captioned with its scores. |
| `NN-*.agent-image.before.png`, `NN-*.agent-image.after.png` | The agent's image of 03, 06, 12 and 14 (BD-27) and of 05, 09 and 13 (BD-28). |
| `harness/NN-*.{before,after}.{desk,ipad-land,phone}.png` | The same fixtures in the harness after Fit: desk (1440×1000), iPad landscape (1366×1024 at 2x) and phone (390×844 at 3x). 12 has after shots only: the base's server was gone when they were taken. |
| `scorecard-run.txt` | `bun run board-scorecard` over the base's fixtures, then over this branch, then the scorecard and generator suites. |
| `review-2/` | The second review's two findings, in the harness: `offset-pairs.{before,after}.{desk,ipad-land,phone}.png` (a rect → ellipse, a rect → diamond and an ellipse → diamond pair, each both ways) with 4x crops of the heads at the ellipse and the diamond, and 4x crops of 09's heads into "update docs" and "write notes" plus 09 on phone. Here **before** is this branch at `7b2bcece`, served from an archive of it, and **after** is the commit that answers the review. |
| `timing.txt` | BD-28's timing criterion: a drag frame on the audit's 133-shape board, the router's searches and expanded states, and the label placer's cost per frame, before and after. |

## BD-27: labels stay on their arrow

- **06.** Before, "portable" and "native" hung at the top and bottom of one column on dotted leaders, beside the wrong options. After, every label sits on its own shaft between the diamond and its option, and none overlaps another (leaders 2 → 0, strays 2 → 0). "fast" and "remote" sit at the diamond, "portable" and "native" part along their shafts where the fan is too tight at the diamond for four.
- **03 and 14.** On the audit's own drawings (`packages/boards/src/board-layout-fixtures/`), the base placed 03's "yes" and 14's "no" 103 px from their shafts. After, both sit on their shafts (0 px). On today's fixtures they already sat close, and they still do.
- **12.** Before, "unsure" was lifted below the drawing on a leader. After, "yes" and "no" sit at Valid? on their own shafts, 30 px apart, and "unsure" sits on its shaft a line below them (leaders 1 → 0, strays 1 → 0). No two labels in any fixture are closer than an em (12 px) either way, so they never read as one phrase ("yes unsure no") or as two lines of one label.
- **13.** Leaders 2 → 0. Each "no" sits at its own diamond: approved?'s on its loop where it leaves approved?, green?'s just beside its loop above green?'s left corner, on the side away from approved?'s loop. Before this fix both sat at the wrong ends of their shafts, approved?'s "no" beside green? (see the review). The two loops still climb 8 px apart, so green?'s "no" is within the scorecard's 20 px stray margin of approved?'s loop (strays 2 → 1). Meeting that margin takes the loops parted by a label's width, which no ticket covers yet. **BD-27 stays open on this one cell** until Brian files that ticket or accepts it; the scorecard's todo names BD-27.
- **Rules the placer now follows.** A branch out of a diamond is tried at the diamond first, on its shaft, then (where its sibling branches crowd the shaft) just beside it, with no leader. A label keeps an em from every other label. A label on its shaft never covers its own arrow's tail or head, unless it is longer than the arrow.
- The image now prints each edge label over a white halo, as the canvas already did. A label on its shaft stays legible. `board-svg.test.ts` holds the image's label positions to the canvas's call of `boardArrowLabel` on every fixture.

## BD-28: ports along a side, a channel each

- **09.** Before, each outer child took the fan's head and the join's tail at one side's midpoint, so one shaft read as two-way (clashes 2). After, they land at two points a third of the side apart (clashes 2 → 0), and the fan's and join's vertical legs run 8 px apart (x 116 and 108 on the left, 589 and 597 on the right: on both sides the fan, whose head is at the child, takes the outer channel, 20 px from the side). Before the review fix both legs were on one line (x 112), 14 px apart end to end, and read as one trunk with two hooks: the nudge now also parts runs that meet end to end on one line within two channels.
- **05.** Before, "context code → GitHub" and "GitHub → context code" were one double-headed slanted line (shared 1, clashes 2). After, they are two parallel shafts 8 px apart (shared 1 → 0, clashes 2 → 0).
- **13.** Before, both loops back ran into "run agent" along one leg (shared 1). After, they enter its left side at two ports and run in channels 8 px apart (shared 1 → 0).
- **04.** The return edge no longer lands where "agent tool call" → "tend CLI" leaves (clashes 1 → 0).
- **03, 12 and 13's diagonal share rises: 29 → 33, 19 → 20 and 8 → 9.** No diagonal segment is added; each fixture draws the same diagonals as before (2, 3 and 2). Their loops lose the small jogs the midpoint ports forced, so there are fewer segments in all (7 → 6, 16 → 15 and 26 → 22). The same diagonals are then a larger share. The scorecard records these three cells against BD-29, whose elbow route takes the share to 0.
- **No fixture moves on the next patch.** The router lays a board out from its boxes alone. Before, the next patch re-drew 12 and 13.
- **Timing.** On the 133-shape board, the router runs the same 14 searches and expands 252 grid states, against 266 before. A drag frame takes a median of 4.9–5.4 ms, against 5.4–6.2 ms before (`timing.txt`). It does not double.

## Gate

Measured from the base's baseline (frozen as `packages/boards/src/drawing-scorecard-before-ports.json`), 11 cells improve and 3 are worse. The worse cells are the three diagonal shares above. `drawing-scorecard.test.ts` lists every improved cell and every worse cell, so any other change fails. The shared, leaders and clashes targets are now assertions on every fixture. The todo count falls from 27 to 17.

## Review fixes

The commit on top of `2cb1e60a` answers the branch review. The router and placer changes are in `packages/boards` only; the branch no longer touches `packages/renderer`.

- **Arrowheads into an ellipse or a diamond, in an offset pair.** The pair's points are on the outlines, rounded to hundredths, and the painted end was clipped again a thousandth of a pixel off them; the head followed that sliver and could point backwards. This round's fix only changed `boardArrowEnds` in `packages/boards`, so the canvas still drew them wrong; see "Second review" below for the fix that reaches the canvas.
- **A straight shaft on a side with routed ports.** The straight end was counted into a slot it never moved to, so a routed end could take the slot on the shaft. The straight ends now split the side, and each routed end is spread over its part of it (`spreadPorts`). The review's board (e8/e9/e10) no longer clashes or shares a run.
- **A straight shaft a pixel off level.** The router's shared-run price and the nudge's fixed runs now see a shaft within one pixel across in four along as a run. On the reviewer's 300 random boards, shared runs 1 → 0 and clashes 9 → 7, crossings 405 → 403. The 7 clashes left are all between straight arrows only (an offset pair meeting another straight shaft at one point on a box), which port spreading does not reach.
- **Renderer test.** The branch no longer edits `packages/renderer/src/boards/pen.test.ts` (D-04). Its original obstacle passes again because a label on its shaft never hangs over its arrow's free end.
- **Timing.** The near-parallel check runs on every grid step, so it rejects on plain arithmetic first. Interleaved with `2cb1e60a`, a drag frame on the 133-shape board is 5.4–6.1 ms against 5.6–6.7 ms, with the same 14 searches and 252 expanded states (`timing.txt`).

## Known gap: Fit and the tool strip

After Fit, the harness's floating tool strip covers the tail of a tall drawing: 13's "retire worker" and "done" on desk, and everything below "approved?" on phone. The before shots are clipped the same way, so this branch did not cause it (`board-fit.ts` only moved helpers to `board-geometry.ts`). These shots prove the labels and ports, not that 13 reads whole at Fit on every device. Fit accounting for the overlay needs its own ticket; see the open questions in the PR.

## Second review

- **The canvas still drew offset-pair heads along a sliver.** The first fix (`endAt` in `boardArrowEnds`) reached the image's measure and the scorecard, never the canvas: `BoardCanvas.tsx` clips an end with its own `edgeToward`, and under D-04 this branch does not change it. The router now stores each pair's two points exactly where the shaft meets the outlines, unrounded (`offsetPairs`, `board-route.ts`). The canvas's clip toward such a point lands within 1e-13 px of it, and `arrowHeadPoints` skips a segment under 1e-6 px, so the head follows the shaft. `endAt` is gone, so `boardArrowEnds` is again the canvas's clip, line for line. On 300 seeded boards of six mixed boxes and seven arrows, heads more than 5° off their shaft before → after, in the canvas and the image: into an ellipse 271 → 0 and 268 → 0, into a diamond 124 → 0 and 281 → 0, into a rect 0 → 0, routed 0 → 0. The new `tooling/visual/src/board-canvas-heads.test.ts` asks the canvas's own `arrowRoute`: the reviewer's rect/ellipse/diamond grid of pairs, and 60 seeded boards, where the canvas's route must also equal `boardArrowRoute`. Both tests fail on `7b2bcece`. It lives in `tooling/visual` because a `packages/boards` test cannot import the renderer, and it only reads `packages/renderer`. In the fixtures, only 05's pair moves, by under 0.005 px. Its agent image is byte for byte the same.
- **09's fan head lost its shaft.** When the nudge sets two elbows apart, it no longer moves a run so that the leg into a head gets shorter than the router's own stem (16 px) (`moveRun`). Runs that meet end to end, with no run beside another, cannot cross in either order, so the nudge also tries the order reversed. In 09 the fan into "update docs" now takes the outer channel (x 116, a 20 px leg), as the fan into "write notes" already did (x 589), and each join's tail takes the inner one. `board-route.test.ts` draws that fan and join on both sides of a mirrored board and holds both head legs to the stem and equal to each other. The scorecard table and baseline do not change.

