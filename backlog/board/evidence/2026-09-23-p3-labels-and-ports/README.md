# P3 drawings: BD-27 and BD-28, before and after

Branch `claude/board-edge-labels-and-ports`, stacked on `claude/board-layered-layout`. The base is that branch at `2ef42816`.

**Before** is the base as it stands: its committed fixtures, drawn by its own router, with its own label placer. **After** is this branch's committed fixtures, which the scorecard's generator (`tooling/board-scorecard-corpus.ts`) reproduces exactly. Every agent image is the daemon's `boardToImage` of the board as stored. The harness screenshots are the visual harness (`visual.html?state=whiteboard`) after **Fit the drawing**. The before screenshots were served from a checkout of the base, so its own router and placer drew them. The after screenshots were served from this branch.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before and after, each captioned with its scores. |
| `NN-*.agent-image.before.png`, `NN-*.agent-image.after.png` | The agent's image of 03, 06, 12 and 14 (BD-27) and of 05, 09 and 13 (BD-28). |
| `harness/NN-*.{before,after}.{desk,ipad-land,phone}.png` | The same fixtures in the harness after Fit: desk (1440×1000), iPad landscape (1366×1024 at 2x) and phone (390×844 at 3x). |
| `scorecard-run.txt` | `bun run board-scorecard` over the base's fixtures, then over this branch, then the scorecard and generator suites. |
| `timing.txt` | BD-28's timing criterion: a drag frame on the audit's 133-shape board, the router's searches and expanded states, and the label placer's cost per frame, before and after. |

## BD-27: labels stay on their arrow

- **06.** Before, "portable" and "native" hung at the top and bottom of one column on dotted leaders, beside the wrong options. After, every label sits on its own shaft between the diamond and its option, and none overlaps another (leaders 2 → 0, strays 2 → 0).
- **03 and 14.** On the audit's own drawings (`packages/boards/src/board-layout-fixtures/`), the base placed 03's "yes" and 14's "no" 103 px from their shafts. After, both sit on their shafts (0 px). On today's fixtures they already sat close, and they still do.
- **12.** Before, "unsure" was lifted below the drawing on a leader. After, it sits on its own shaft between "yes" and "no" (leaders 1 → 0, strays 1 → 0).
- **13.** Leaders 2 → 0. The loops' "no" labels now sit on their own shafts, but the two loops back into "run agent" climb 8 px apart. Green?'s "no" can sit only where approved?'s loop is 14 px away, so a reader can still take it for either loop (strays 2 → 1). This is still a strays todo.
- The image now prints each edge label over a white halo, as the canvas already did. A label on its shaft stays legible. `board-svg.test.ts` holds the image's label positions to the canvas's call of `boardArrowLabel` on every fixture.

## BD-28: ports along a side, a channel each

- **09.** Before, each outer child took the fan's head and the join's tail at one side's midpoint, so one shaft read as two-way (clashes 2). After, they land at two points a third of the side apart, and the fan's and join's elbows run in their own channels (clashes 2 → 0).
- **05.** Before, "context code → GitHub" and "GitHub → context code" were one double-headed slanted line (shared 1, clashes 2). After, they are two parallel shafts 8 px apart (shared 1 → 0, clashes 2 → 0).
- **13.** Before, both loops back ran into "run agent" along one leg (shared 1). After, they enter its left side at two ports and run in channels 8 px apart (shared 1 → 0).
- **04.** The return edge no longer lands where "agent tool call" → "tend CLI" leaves (clashes 1 → 0).
- **03, 12 and 13's diagonal share rises: 29 → 33, 19 → 20 and 8 → 9.** No diagonal segment is added; each fixture draws the same diagonals as before (2, 3 and 2). Their loops lose the small jogs the midpoint ports forced, so there are fewer segments in all (7 → 6, 16 → 15 and 26 → 22). The same diagonals are then a larger share. The scorecard records these three cells against BD-29, whose elbow route takes the share to 0.
- **No fixture moves on the next patch.** The router lays a board out from its boxes alone. Before, the next patch re-drew 12 and 13.
- **Timing.** On the 133-shape board, the router runs the same 14 searches and expands 252 grid states, against 266 before. A drag frame takes a median of 4.9–5.4 ms, against 5.4–6.2 ms before (`timing.txt`). It does not double.

## Gate

Measured from the base's baseline (frozen as `packages/boards/src/drawing-scorecard-before-ports.json`), 11 cells improve and 3 are worse. The worse cells are the three diagonal shares above. `drawing-scorecard.test.ts` lists every improved cell and every worse cell, so any other change fails. The shared, leaders and clashes targets are now assertions on every fixture. The todo count falls from 27 to 17.
