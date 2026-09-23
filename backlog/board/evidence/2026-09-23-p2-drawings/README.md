# P2 drawings: BD-24, BD-25 and BD-26, before and after

Branch `claude/board-layered-layout`, stacked on `claude/board-place-and-reader`. The base is that branch at `fcc0a8b3`.

**Before** is the scorecard's generator (`tooling/board-scorecard-corpus.ts`) run on the base's `tend/kit` helpers and router. That is what the base's helpers draw today. The base's committed fixtures came from older helpers (615df5b3) and differ in box widths and x positions; `backlog/board/evidence/2026-09-23-layered-layout/` explains this and has a table for each version. **After** is this branch's committed fixtures, which the generator reproduces exactly (`tooling/board-scorecard.test.ts`). Every board was rendered by the daemon's `boardToImage` and scored as stored, by this branch's scorer, so before and after have the same columns.

| File | What it shows |
| --- | --- |
| `corpus-montage-before-after.png` | All 14 fixtures, before and after, each captioned with its scores. The montage is 0.75 scale. |
| `01-guidance-sigterm-flowchart-before-after.png` | BD-24. Before, "logs: stays up" was the last box, and its arrow climbed back into the question (misranks 1, climbs 1). After, both claims are on rank 0 over one question. The extent drops from 160x890 to 283x444, and box text fills 23 % of the boxes instead of 9.5 %. |
| `04-architecture-lr-before-after.png` | BD-24 and BD-25. Before, "agent tool call" was at the far right. After, it starts on rank 0, each box fits its label, and the drawing shrinks from 2000x250 to 1257x136. Label size at Fit rises from 8.2 to 12 px on desk and from 1.9 to 3 px on phone. |
| `05-architecture-td-before-after.png` | BD-24 and BD-26. Before, "iPad Safari" was at the bottom, and the drawing had 3 crossings. After, it starts on rank 0, each parent is centred over its children, and the drawing has 0 crossings. |
| `scorecard-run.png`, `scorecard-run.txt` | A terminal capture: `bun run board-scorecard` over the before fixtures, the same over this branch, then the scorecard, generator and layout suites (225 pass, 27 todo, 0 fail). |

To reproduce the before table, draw the corpus with the generator on the base's helpers into `.cache/board-scorecard/base-fcc0a8b3`, then run `bun run board-scorecard --fixtures .cache/board-scorecard/base-fcc0a8b3`.

The known regressions and their owning tickets are listed in `backlog/board/evidence/2026-09-23-layered-layout/README.md`. They are: diagonal share on 8 fixtures (BD-29), 12's climb (BD-38), 09's clashes (BD-28), and 10's area.
