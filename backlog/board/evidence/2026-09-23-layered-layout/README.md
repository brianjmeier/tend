# Layered layout: BD-24, BD-25 and BD-26, before and after

Branch `claude/board-layered-layout`, stacked on `claude/board-place-and-reader`. The before is that branch at `fcc0a8b3`, with its committed fixtures and baseline.

Every board was drawn by the scorecard's generator (`tooling/board-scorecard-corpus.ts`). The generator is the audit's `gen.ts`, pointed at `tend/kit`. It drives the real `boardFlowchart` and `boardFlowchartRevise` actions and the daemon's `applyBoardPatch`. Every agent image was rendered by the daemon's `boardToImage`, and both halves of each pair were scored by this branch's scorer. The screenshots are the visual harness (`visual.html?state=whiteboard`) after **Fit the drawing**, on desk (1440×1000) and iPad landscape (1366×1024 at 2x).

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before and after, each captioned with its scores. |
| `NN-*.agent-image.before.png`, `NN-*.agent-image.after.png` | The agent's image of fixtures 01, 04 and 05 (BD-24), 10 and 13 (BD-25), and 05 and 09 (BD-26). |
| `NN-*.before.desk.png`, `NN-*.after.desk.png`, `NN-*.before.ipad-land.png`, `NN-*.after.ipad-land.png` | The same fixtures in the harness after Fit, on desk and on iPad. |
| `scorecard.txt` | The four tables: before, the generator on the base's helpers, and after, followed by every cell that moved. |
| `helper-tests-on-base.txt` | This branch's helper tests run against the base's `mermaid-flowchart.ts`. The 8 layout tests fail there. |
| `tests-run.txt` | The scorecard, the generator and the helper suites on this branch: 226 pass, 18 todo, 0 fail. |

## What each ticket shows

- **BD-24.** Before, "logs: stays up" was the last box of the SIGTERM example, and its arrow climbed back up into the question. "iPad Safari" sat at the bottom of 05, and "agent tool call" at the far right of 04. After, every source starts on rank 0 and the misrank count is 0 on every fixture. That target is now an assertion.
- **BD-25.** Before, every box was as wide as the diagram's widest label (fixture 10: 373 px for every box). After, each box fits its own label: in 10, only the long label's box is wide. Text fill is 15 % or more on every helper fixture (17–23 % on the boards the helper draws alone), against 3–7 % before, and that target is now an assertion. No helper box's label overflows it in any fixture, and every helper fixture's extent is smaller.
- **BD-26.** Before, fixture 05 had 3 crossings and 2 shared runs, and 09 had 6 shared runs and "plan the release" packed hard left. After, 05 has 0 crossings and 0 shared runs. 09's root sits centred over its fan, and the join centred under it, each within 1 px. No arrow runs through a box on any fixture.

## Gate

No fixture scores worse than the base on crossings, shared runs, through, leaders, label overlaps, misranks, covers, label px or text fill. **57 cells improve.** For example: crossings 05 3 → 0, 03 1 → 0, 06 2 → 0, 12 1 → 0; shared runs 05 2 → 0, 06 1 → 0, 09 6 → 0; leaders 06 4 → 2, 12 2 → 0, 13 3 → 0; phone px 01 10.3 → 12, 13 4.5 → 7.4.

**One column is worse: diagonal share, on 10 helper fixtures.** The layered layout centres a parent over its children and a join under its parents, so the arrows fan out. The router draws a clear straight line as it is, so a centred fan comes out as diagonals. Before, the grid packed boxes into one column, which gave vertical shafts, or into each other's way, which forced elbows. BD-29, the `elbow` route in the decisions, is the ticket that makes helper arrows orthogonal. Its todo in the scorecard names it for each of these fixtures.

## Decisions taken

- **Box size.** BD-35's box `size` field does not exist yet, so labels stay at 12 px and the sizing is in pixels.
- **Room inside a box.** A box is as wide as its label on one line, up to the board's 320 px text wrap width. On top of that, a diamond gets 1.5× the text width and an ellipse 1.2×, because their middle row is narrower than the box.
- **One height per rank.** This applies in both directions. In LR, the boxes of a column share a height and are centred in the column.
- **Gaps.** Components are 96 px apart (twice the neighbour gap). A self-loop reaches 24 px out of its box.
- **Scorer change.** The scorecard's misrank count now reads a diagram's direction only from edges between boxes that share a row or a column, when there are any. Otherwise a wide centred fan read as sideways. The change leaves every base score the same.
