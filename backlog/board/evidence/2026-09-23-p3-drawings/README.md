# P3 drawings: BD-27 and BD-28, before and after

Branch `claude/board-edge-labels-and-ports`, stacked on `claude/board-layered-layout`. The base is that branch at `2ef42816`.

**Before** is the base as it stands, run from an archive of `2ef42816`: its own committed fixtures, drawn and scored by its own router, label placer and scorer (`bun run board-scorecard:images` there). **After** is this branch's committed fixtures, which the scorecard's generator (`tooling/board-scorecard-corpus.ts`) reproduces exactly, rendered by this branch (`:images --before` the base's images). Every board is the daemon's `boardToImage` of the board as stored.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before and after, each captioned with its scores. The montage is 0.75 scale. |
| `06-comparison-options-before-after.png` | BD-27. Before, "portable" and "native" hung at the top and bottom of one column on dotted leaders, beside the wrong options. After, each label sits on its own shaft and none overlaps another (leaders 2 → 0, strays 2 → 0). |
| `09-fanout-join-td-before-after.png` | BD-28. Before, each outer child took the fan's head and the join's tail at one side's midpoint, so one shaft read as two-way (clashes 2). After, they land at two ports a third of the side apart, and the fan's and join's legs run 8 px apart (clashes 2 → 0). |
| `13-worker-lifecycle-before-after.png` | BD-27 and BD-28. Before, both loops back ran into "run agent" along one leg (shared 1), and both "no" labels hung on leaders (leaders 2). After, the loops enter at two ports in channels 8 px apart (shared 1 → 0), and each "no" sits at its own diamond (leaders 2 → 0, strays 2 → 1). |
| `scorecard-run.png`, `scorecard-run.txt` | A terminal capture: `bun run board-scorecard` on the base, the same on this branch, then the boards, scorecard and canvas-heads suites (277 pass, 17 todo, 0 fail). |

## Scorecard delta

11 cells improve and 3 are worse, the same as `packages/boards/src/drawing-scorecard-before-ports.json` (the base's baseline) against `drawing-scorecard-baseline.json`:

- Improved: 04 clashes 1 → 0; 05 shared 1 → 0 and clashes 2 → 0; 06 leaders 2 → 0 and strays 2 → 0; 09 clashes 2 → 0; 12 leaders 1 → 0 and strays 1 → 0; 13 shared 1 → 0, leaders 2 → 0 and strays 2 → 1.
- Worse: diagonal share on 03 (29 → 33), 12 (19 → 20) and 13 (8 → 9). No diagonal is added; the loops lose the small jogs the midpoint ports forced, so the same diagonals are a larger share of fewer segments. The scorecard records these against BD-29 (the elbow route).

The `before` table in `../2026-09-23-p3-labels-and-ports/scorecard-run.txt` scored the base's fixtures with this branch's label placer, so its 06, 12 and 13 label columns already read as after. The table here was run on the base's own code.

The harness screenshots (desk, iPad landscape, phone after Fit), the review's crops and the timing are in `../2026-09-23-p3-labels-and-ports/`.
