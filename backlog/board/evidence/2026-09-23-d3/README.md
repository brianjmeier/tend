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
(load average 2–5 on 4 cores, printed at the top of each `run.log`'s
paragraph below). The numbers are an upper bound.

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

### `after/drag-cost/` — this branch, `--prod`, load 2.0 → 3.1

| Shapes | Moves p50 | Moves p95 | Moves max | Long tasks during the moves | Press | Release |
|---|---|---|---|---|---|---|
| 96 | 13.1 ms | 15.7 ms | 19.5 ms | 0 | 11.2 ms | 45.2 ms |
| 384 | 13.9 ms | 20.1 ms | 24.3 ms | 0 | 18.6 ms | 275.3 ms (one long task, 265 ms) |

Every check passes; the run exits 0. The two criteria: at 96 shapes no
long task and a moves' p95 of 16.7 ms or less; at 384 a moves' p95 of
33 ms or less.

Two more runs of the same build, for the spread under load (their logs
are in the scratchpad, not here):

| Run | Load | 96 moves p50 / p95 / max | 384 moves p50 / p95 / max |
|---|---|---|---|
| memoised shapes only, before the flushed move | 3.2 | 29.1 / 39.1 / 74.6 ms, one long task (52 ms) | 34.0 / 50.7 / 282.6 ms |
| the same build as `after/`, a run earlier | 3.1 | 13.5 / 20.9 / 23 ms, no long task | 13.4 / 22.1 / 26.2 ms, no long task |

The first row is the render cost alone: every shape but the moved one
keeps its element, so a move costs a few milliseconds of script, but its
answer is still painted a frame late. The second row is the build in
`after/` under a heavier moment; its p95 at 96 shapes is over the bar by
4 ms, from two moves that landed in a busy frame. A sample of every
move's own reading over three drags on the same build (the scratchpad's
`samples.mjs`): 40 moves each between 11.3 and 18.6 ms at 96 shapes, and
between 3.8 and 21 ms at 384.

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
