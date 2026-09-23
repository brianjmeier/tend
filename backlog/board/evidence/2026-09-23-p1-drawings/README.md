# P1 drawings: BD-30 and BD-31, before and after

Branch `claude/board-place-and-reader`, stacked on `claude/board-drawing-scorecard-on-authoring` (before is that branch at `b7bf63d4`).
Every image was rendered with the daemon's own `boardToImage`. Each board was drawn through the real `tend/kit` actions (`boardFlowchart`, `boardPlace`) and the daemon's `applyBoardPatch`. Every image is scored by this branch's scorer, so the before and after carry the same columns, `covers` included.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | The 14-fixture corpus. Each pair is before (b7bf63d4's fixtures) and after (this branch), captioned with its scores, at 0.75 scale. Only fixture 11 moves. |
| `11-beside-user-drawing-before-after.png` | Fixture 11 (BD-31). Before, the helper's "idea" box sits on the user's zig-zag (covers 1). After, the chart stays right of "my idea", top-aligned and past the zig-zag by the 60 px gap (covers 0). |
| `mermaid-agents-write-before-after.png` | BD-30. The same `graph LR` source (a `%%` comment, a stadium, a cylinder, a circle, `-- yes -->`, a chain, `&`, a dotted link). Before, `boardFlowchart` refuses it and draws nothing. After, it draws 6 nodes and 6 edges, and the answer's `unsaid` lists the comment and the dotted link. |
| `place-beside-note-before-after.png` | BD-31 and the `start` default. `boardPlace` puts a box right of "Plan", where a note and ink are in the way, then puts one below "Later" with no alignment. Before, the first box lands on the note and ink (covers 1) and the second call is refused ("Invalid alignment."). After, the first box answers `side: rightOf` and clears the ink, and the second answers `side: below`, start-aligned. |
| `scorecard-run.png`, `scorecard-run.txt` | A terminal capture of `bun run board-scorecard` and the scorecard gate (`drawing-scorecard.test.ts`, `board-scorecard.test.ts`) on this branch. |

## Scorecard delta

Only one row changes. Every other cell of every fixture is identical, and `covers` is 0 everywhere else.

| fixture | covers | extent | px iPad | px phone | everything else |
| --- | --- | --- | --- | --- | --- |
| 11-beside-user-drawing, before | 1 | 860x540 | 12 | 4.3 | same |
| 11-beside-user-drawing, after | **0** | 1001x540 | 11.3 | 3.7 | same |

The wider extent is the cost of keeping the chart beside the shape it was asked to sit beside, rather than sliding it down level with the user's ellipse. `drawing-scorecard.test.ts` records this departure from the baseline and gives the reason.

The earlier proof for the same tickets is in `backlog/board/evidence/2026-09-23-place-and-reader/`. It holds the full before and after tables, the 24-idiom reader run (4 of 24 draw before, 23 of 24 after; `subgraph` still refuses, BD-37), and desk and iPad screenshots of fixture 11.
