# BD-05 — evidence, 2026-09-23

Every file here was taken with the branch's own script,
`bun tooling/visual/board-proof.mjs --scenario <name>`, with Playwright's
Chromium under `/opt/pw-browsers`, against production builds (`--prod`,
or `--base` at a `vite build` + `vite preview` of another checkout). Each
folder holds the run's whole console output as `run.log` beside its
`facts.json`, the step screenshots, and the video, re-encoded to 960 px
wide (VP9) to keep the folder small.

- `drag-cost` (BD-05, desk): the whiteboard's dozen shapes doubled with
  ⌘A ⌘D until 96 are painted, then "intake" dragged 40 steps by
  (+200, +160) screen px; the same again at 384. The moves' event-to-paint
  timing is the criterion; the press and the release are printed beside
  it. The `--after-drag` shots show the board after each drag.
- `smoke` (BD-02, all three profiles): the visible board is unchanged.

The machine was not idle: other agents' suites ran alongside every run
(load average 2–5 on 4 cores for the runs in `before-*/` and `after/`,
6–13 for the later ones in `after/drag-cost-runs/`; each run's load is
in its paragraph or its `run.log`). The numbers are an upper bound, and
the 96-shape frame criterion, whose margin at load 3 is 1 ms, is left
unproven here — see the `after/drag-cost/` section.

## Where BD-05 stands

- **Proven, whatever the load:** a one-box drag re-renders the moved
  shape alone (fifty moves on a 96-shape board paint one shape), a pinch
  paints no shape or the selected one alone, the painted board is derived
  once per (stored, pending), and lines are wrapped and labels placed
  once per revision — `packages/renderer/src/boards/BoardCanvas.test.tsx`
  and the board-layout, board-text and board-proof suites. The three
  BoardCanvas render-count tests are the change's own witness: with
  `memo(` stripped from `Shape` (`BoardCanvas.tsx` line 1043, nothing
  else touched) all three fail — 96 shapes painted where 0 or 1 were
  expected — and with it all three pass.
- **Proven at load ≈ 3, three times:** the 384-shape bar (moves' p95
  33 ms or less): 20.1, 22.1 and 26.9 ms, no long task in any.
- **Open:** the 96-shape bar (no long task and a moves' p95 of 16.7 ms
  or less, on an idle machine). Three `--prod` runs at load ≈ 3 — two of
  the build at 9e53f190, one of HEAD's (`19-21-head-prod`, load
  2.8 → 4.7) — met it once, by 1 ms, and missed it twice, by 4 ms; none
  had a long task, and their p50s are 12.6–13.5 ms. HEAD's other `--prod`
  run (`19-12-head-prod`, load 6.5 → 8.0) misses by 4.5 ms at the same
  p50, 14.3 ms: the load takes the tail. No run has had an idle box. The
  PR says "1 of 3 at load ≈ 3, by 1 ms; criterion 4 open", and BD-05 is
  not closed until `bun tooling/visual/board-proof.mjs --scenario
  drag-cost --prod` has been taken once on an idle machine and its
  folder added here. A last `--prod` run of HEAD after the local CI
  (`20-04-head-prod`, load 3.2 → 5.3) missed both bars, 22.8 and
  38.9 ms, with no long task during the moves.

## How the sampler reads a drag

The timing helper stamps an input at the end of the frame that painted its
answer. Chromium delivers a pointermove at the start of a frame; a render
React runs in its own task lands after that frame's animation callbacks,
so its answer is painted by the next frame and reads as two frames
(≈ 29 ms) however little work it did. That is why the second commit
flushes the gesture's render inside the move handler: the answer is then
in the frame that carried the move, and a move reads 13–15 ms. The
release, where the patch is applied, fitted and routed, is left to React's
task and is printed as a fact, not a criterion.

## Before

### `before-base/drag-cost/` — the base branch (`claude/board-dm-keys-select-aspect`, 57e906ff), load ≈ 3.1

| Shapes | Moves p50 | Moves p95 | Moves max | Long tasks during the moves | Press | Release |
|---|---|---|---|---|---|---|
| 96 | 45.0 ms | 102.8 ms | 149.3 ms | 1 (75 ms) | 54.2 ms | 43.5 ms |
| 384 | 212.6 ms | 409.3 ms | 588.2 ms | 41 (8066 ms, worst 363 ms) | 352 ms | 448.2 ms |

Three checks fail; the run exits 1.

### `before-main/drag-cost/` — main (c81663e3), load ≈ 5.0

| Shapes | Moves p50 | Moves p95 | Moves max | Long tasks during the moves | Press | Release |
|---|---|---|---|---|---|---|
| 96 | 34.6 ms | 66.1 ms | 67.7 ms | 0 | 28.3 ms | 38.7 ms |
| 384 | 306.8 ms | 528.7 ms | 565.5 ms | 41 (9716 ms, worst 375 ms) | 245.2 ms | 566.4 ms |

Two checks fail; the run exits 1. (Main mounts the harness twice, BD-01,
which the base branch has fixed; the numbers are what main does.)

### `before-base/smoke/` — the base branch, production build

Every check passes. Timing: desk mouse drag p50 28.8 ms, p95 34.5 ms;
ipad-land finger drag 51.7 / 68.6 ms, pen stroke 32.8 / 38.5 ms; ipad-port
finger drag 47.5 / 50 ms, pen stroke 33.5 / 37.9 ms.

## After

### `after/drag-cost/` — this branch at 9e53f190, `--prod`, load 2.0 → 3.1

| Shapes | Moves p50 | Moves p95 | Moves max | Long tasks during the moves | Press | Release |
|---|---|---|---|---|---|---|
| 96 | 13.1 ms | 15.7 ms | 19.5 ms | 0 | 11.2 ms | 45.2 ms |
| 384 | 13.9 ms | 20.1 ms | 24.3 ms | 0 | 18.6 ms | 275.3 ms (one long task, 265 ms) |

Every check passes in this run; it exits 0. The two criteria: at 96
shapes no long task and a moves' p95 of 16.7 ms or less; at 384 a moves'
p95 of 33 ms or less.

**The 96-shape bar is not proven.** This is the one run of the final
build that passed it, by 1 ms, and the criterion names an idle machine,
which no run has had. Every other drag-cost run of this branch is in
`after/drag-cost-runs/` (its `run.log`, and `desk.facts.json` where the
run still had it), one folder per run, named by the time of day and the
build it was of:

| Run | Build | Load | 96 moves p50 / p95 / max · long tasks | 384 moves p50 / p95 / max · long tasks | 96-shape bar |
|---|---|---|---|---|---|
| `17-21-memoised-only` | memoised shapes (751ff69c), before the flushed move | 3.2 | 29.1 / 39.1 / 74.6 ms · 1 (52 ms) | 34.0 / 50.7 / 282.6 ms · 1 (245 ms) | fail |
| `17-30-flushed-move-43-inputs` | the flushed move, with the scenario before the press and the release were split from the moves: its 43 inputs and its max hold them both | ≈ 3 | 15.2 / 29.1 / 80 ms · 0 | 18.7 / 27 / 374.2 ms · 1 (364 ms, the release) | fail |
| `17-38-final-build` | the same build as `after/` | 3.1 | 13.5 / 20.9 / 23 ms · 0 | 13.4 / 22.1 / 26.2 ms · 0 | fail, by 4 ms |
| `after/` itself, 17:46 | the same build | 2.0 → 3.1 | 13.1 / 15.7 / 19.5 ms · 0 | 13.9 / 20.1 / 24.3 ms · 0 | pass, by 1 ms |
| `18-51-pinch-fix-1` | with the pinch fix (the commit after 1fed56cc), `--base` at this checkout's `vite build` + `vite preview` | 7.4 → 11.5 | 20 / 46.2 / 59.5 ms · 0 | 23.8 / 42.7 / 67.6 ms · 0 | fail |
| `18-52-pinch-fix-2` | same | 11.5 | 17.3 / 36.4 / 46.6 ms · 0 | 26.4 / 51.6 / 86 ms · 0 | fail |
| `18-53-pinch-fix-3` | same | 11.6 | 20 / 43.6 / 71.1 ms · 1 (62 ms) | 26.6 / 41.4 / 74 ms · 1 (57 ms) | fail |
| `18-54-pinch-fix-4` | same | 11.5 → 13.3 | 18 / 82.2 / 112.6 ms · 2 (worst 109 ms) | 26.9 / 41.5 / 74.7 ms · 0 | fail |
| `18-55-pinch-fix-5` | same | 13.3 | 24.6 / 59.1 / 91.2 ms · 0 | 28.9 / 56 / 74.5 ms · 0 | fail |
| `19-12-head-prod` | HEAD (4701eb58, the pinch fix), `--prod` | 6.5 → 8.0 | 14.3 / 21.2 / 21.9 ms · 0 | 23.2 / 49.1 / 66.3 ms · 0 | fail, by 4.5 ms |
| `19-21-head-prod` | same | 2.8 → 4.7 | 12.6 / 20.6 / 25.1 ms · 0 | 14.7 / 26.9 / 31 ms · 0 | fail, by 4 ms |
| `20-04-head-prod` | HEAD after the last simplify pass (30fe71c5, a refactor), `--prod`, taken after the local CI | 3.2 → 5.3 | 14.5 / 22.8 / 24 ms · 0 | 16.8 / 38.9 / 43.1 ms · 0 | fail, by 6.1 ms (384: by 5.9 ms) |

So the final build met the 96-shape bar in one run of two at load ≈ 3,
and the 384-shape bar in both; at load 7–13 on four cores (the five
`pinch-fix` runs, taken while other agents' suites ran) nothing meets
either bar, and the moves' p50 itself moves from 13 to 17–25 ms, which
is the machine: a move's script is a few milliseconds (the first row is
that alone, painted a frame late), and the rest of a reading is the
frame it lands in. The pinch fix changes nothing a drag exercises — a
drag never zooms, and the memoised shape is handed the camera's scale
only when selected — so its runs are the same code as `after/` on a
busier box. The last two rows are the `--prod` runs of HEAD's own build
(the five `pinch-fix` runs were `--base` at a preview of the same
checkout). At load 2.8 → 4.7 (`19-21-head-prod`, the quietest the box
got in a ten-minute wait) it reads what `17-38-final-build` read at
load 3.1 — 12.6 / 20.6 ms against 13.5 / 20.9 — 4 ms over the bar with
no long task, and meets the 384-shape bar at 26.9 ms. At load 6.5 → 8.0
(`19-12-head-prod`) the 96-shape p50 is still 14.3 ms and the p95 21.2,
while the 384-shape p95 of 49.1 ms is the same build that read 20.1,
22.1 and 26.9 ms at load ≈ 3. A sample of every move's own reading over
three drags on the `after/` build (the scratchpad's `samples.mjs`): 40
moves each between 11.3 and 18.6 ms at 96 shapes, and between 3.8 and
21 ms at 384.

What the frame numbers do prove: the moves' reading fell from two to
three frames (`before-base/`: 45 ms p50 at 96 shapes, 213 ms at 384) to
under one frame at load ≈ 3 (13 ms at both), and the 384-shape long
tasks from 41 to none. What they do not prove is the last millisecond
of the 96-shape bar, which needs the idle machine the criterion names.
The proofs that hold regardless of load are the deterministic ones in
`packages/renderer/src/boards/BoardCanvas.test.tsx` (fifty moves of a
one-box drag paint the moved shape alone on a 96-shape board; twenty
moves of a two-finger pinch paint no shape, or the selected one alone)
and the board-layout, board-text and board-proof suites (the painted
board derived once per revision, the painter's identity kept). The
criterion should be re-taken once, `bun tooling/visual/board-proof.mjs
--scenario drag-cost --prod` on an idle box, before the PR claims it;
until then the PR says "1 of 2 at load 3, by 1 ms", not "every check
passes".

The release at 384 shapes is a 265 ms long task: the harness's stand-in
daemon fits and routes the 384-shape board on the page's own thread, and
the optimistic overlay routes it once more. In the app the daemon does
its half out of process. Routing cost is not this ticket's; it is noted
in the PR.

### `after/smoke/` — this branch, `--prod`

Every check passes. All twelve step screenshots are pixel-identical to
`before-base/smoke/`'s (compared raw, pixel by pixel, with sharp; the
scratchpad's `compare-png.mjs`): the visible board is unchanged.
Timing, for the record: desk mouse drag p50 13.4 ms, p95 16.5 ms (was
28.8 / 34.5); ipad-land finger drag 33.4 / 34.7 ms, pen stroke 16.4 /
21.3 ms; ipad-port finger drag 32.9 / 34.6 ms, pen stroke 15.8 / 19.3 ms.
A finger's drag reads about two frames on both iPad profiles, before
and after; the finger's path is BD-44's to rework, and why its reading
stays there is not settled here.

### `after/smoke-head/` — HEAD (30fe71c5), `--prod`, load 3.6 → 3.8

The smoke taken again on the branch's last build, after the pinch fix
(4701eb58) and the last simplify pass. Every check passes on all three
profiles. Eleven of the twelve step screenshots are byte-for-byte the
same pixels as `before-base/smoke/`'s (git stores them as the same
blobs). The twelfth, `ipad-land--04-pen-stroke.png`, differs in 27 of
1 398 784 pixels, all inside x 34–39, y 124–155: the sidebar's chevron
and ticket dots, off the board. A second ipad-land run of the same build
reproduces those same 27 pixels, and the pen stroke and every shape are
unchanged; `ipad-land--04-diff-crop-before.png` and `-after.png` are that
region, six times enlarged, and they look alike. The board, which is all
this change renders, is pixel-identical. Timing: desk mouse drag p50
12.8 / p95 20.2 ms; ipad-land finger drag 32.2 / 41.3 ms, pen stroke
20.8 / 43.2 ms; ipad-port finger drag 33.2 / 41.4 ms, pen stroke
14.6 / 22.2 ms.
