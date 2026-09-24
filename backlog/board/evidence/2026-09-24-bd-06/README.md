# BD-06 — visual proof, 2026-09-24

**Status: BD-06 is not done.** Its sixth criterion, BD-05's frame limits for
a drag on the 96-shape fixture, is not proven on this branch. The other six
rest on `BoardCanvas.test.tsx` and the `move-drag` runs below. No
`drag-cost` run on either side reaches 16.7 ms p95 at 96 shapes. In the
second batch the branch's 96-shape p95 was worse than the base's in three
of four pairs (see "Timing" below). The sandbox's 1-minute load never fell
below 15 on 4 cores. Do not close BD-06 or mark it done on this evidence.
First run the pair on an idle machine, with the base at `594dbaad` and the
branch at its head:

    bun tooling/visual/board-proof.mjs --scenario drag-cost --prod

A move and a resize draw the real shape, and its arrows follow every frame.
The branch's `move-drag` scenario runs on the desk (1440×1000) and on the iPad
landscape (1366×1024) and portrait (1024×1366) profiles. Each profile uses
**a mouse, a finger and a pen** (CDP touch and CDP pen), and the board is read
**mid-gesture**, after the press and the moves and before the lift.

    bun tooling/visual/board-proof.mjs --scenario move-drag     # after, on this branch
    bun tooling/visual/board-proof.mjs --scenario move-drag     # before, from a detached worktree at 594dbaad

- **After** (this folder): the branch head `bb54d883`, the simplify pass on
  top of the review fixes (`3cda209a`) and the fix (`56724f68`), on its own
  dev server. **246 checks pass and 0 fail**, 82 on each profile. Exit 0.
  This run replaced the earlier one at `3cda209a`: both gave the same 246
  passes, and all three `<profile>.facts.json` files are byte-identical. From `3cda209a`, a routed arrow is re-routed only in
  the frame's own paint, once a frame; the scenario reads the board after the
  moves have painted, so Revise's two routed arrows end on its live edge.
  `56724f68` gave the same 246 passes.
- **Before** (`before/`): the same scenario, run from a detached worktree at
  `594dbaad`. That commit adds only the scenario and the harness's agent
  `patch` to the base branch `claude/board-dm-hit-areas` (`11c5f986`); the
  canvas is the base's. **102 checks pass and 144 fail**, 34 and 48 on each
  profile. Exit 1. It was run again beside the head run above and gave the
  same counts and byte-identical facts.

The audit's fact, as the before run prints it on the desk:

    arrow a1 (then) during the mouse drag: x=434 (before 434, after 522)

The audit read 434 during the drag and 521 after it. The after run prints:

    arrow a1 (then) during the mouse drag: x=522 (before 434, after 522)

`run.log` and `before/run.log` hold each run's whole console output, with
ANSI colour removed and the worktree paths written as `<repo>` and `<base>`.
Each `<profile>.facts.json` holds every reading, in board units: the shape's
box mid-gesture, whether it is drawn and whether it is dashed, how many
dashed copies stand, and each arrow's two drawn ends.

## Before and after (desk; the iPad profiles give the same results)

| Mid-gesture, with each of mouse, finger and pen | Before (`594dbaad`, base canvas) | After (`bb54d883`) |
| --- | --- | --- |
| "intake" dragged +140,+120: is it drawn? | no. The original is hidden and one dashed copy stands in for it | yes, solid, at x 193.1, y 191.3 (the live geometry) |
| "then" (a1) during that drag | still at the old spot: x=434, then 522 after the lift | ends on intake's edge: x=522 during the drag and 522 after |
| "rank" grown by its SE corner +60,+40 | hidden; a dashed copy; a1, a2 and a3 end on the old box | solid at 225.6×99.8; a1, a2 and a3 end on its new edges |
| "Revise" in the agent's decision loop, dragged +120,+90 | hidden; a dashed copy; "no" and the loop point at the empty spot | solid at x 365, y 410; "no" and the loop re-routed, ending on its edge |
| Where the shape lands on release | where the pointer left it | where it was drawn mid-gesture |

## Timing: drag-cost, `--prod`, before and after (criterion 6)

BD-05's frame bars are measured by `drag-cost`: no long task and a p95 of
16.7 ms or less for a 40-move drag among 96 shapes, and a p95 of 33 ms or less
among 384. The branch at `56724f68` and the base were first run in turn,
three times each,
because the sandbox was never idle: its 1-minute load stood at 15 to 20 on
4 cores. `drag-cost/<side>-<n>/` holds each run's `desk.facts.json`,
`run.log` and the load before and after it.

| Run | Load | 96 shapes: p50 / p95 / max, long tasks | 384 shapes: p50 / p95 / max, long tasks |
| --- | --- | --- | --- |
| before-1 | 15.0 → 16.8 | 18.8 / 64.3 / 102.8 ms, 0 | 23.3 / 59.1 / 82.4 ms, 1 |
| after-1 | 16.8 → 14.8 | 23.1 / 52.7 / 71.0 ms, 1 | 21.9 / 58.2 / 71.8 ms, 0 |
| before-2 | 14.8 → 19.4 | 33.2 / 79.4 / 101.2 ms, 4 | 48.9 / 151.1 / 267.7 ms, 9 |
| after-2 | 19.4 → 19.6 | 17.2 / 72.5 / 197.0 ms, 2 | 24.3 / 83.1 / 184.7 ms, 3 |
| before-3 | 19.6 → 20.5 | 14.2 / 39.9 / 40.6 ms, 0 | 18.5 / 36.1 / 38.9 ms, 0 |
| after-3 | 20.5 → 17.7 | 20.1 / 37.6 / 46.5 ms, 0 | 33.1 / 80.7 / 159.6 ms, 2 |

At this load neither side meets either bar, and the two sides spread over
the same range. On the whiteboard, no arrow in the 96-shape drag is
auto-routed, so the drag adds one repainted arrow per move: `then`.
`BoardCanvas.test.tsx` counts that repaint.

After the review fixes (`3cda209a`), the pair was run four more times,
interleaved with the base at `594dbaad`. The load stood at 16 to 21 on 4
cores throughout.

| Run | Load | 96 shapes: p50 / p95 / max, long tasks | 384 shapes: p50 / p95 / max, long tasks |
| --- | --- | --- | --- |
| before-4 | 18.0 → 18.6 | 14.9 / 32.5 / 42.2 ms, 0 | 18.1 / 44.0 / 67.0 ms, 1 |
| after-4 | 18.6 → 18.9 | 21.6 / 124.8 / 180.6 ms, 3 | 23.3 / 96.8 / 171.8 ms, 3 |
| before-5 | 18.9 → 16.3 | 17.9 / 31.8 / 95.5 ms, 0 | 19.1 / 29.1 / 46.3 ms, 0 |
| after-5 | 16.3 → 20.6 | 14.2 / 49.9 / 282.8 ms, 0 | 23.8 / 103.5 / 205.9 ms, 2 |
| after-6 | 19.0 → 20.0 | 14.3 / 31.7 / 64.4 ms, 0 | 22.7 / 55.0 / 86.9 ms, 2 |
| before-6 | 20.0 → 17.9 | 21.1 / 47.2 / 113.2 ms, 0 | 24.3 / 94.9 / 112.2 ms, 0 |
| after-7 | 17.9 → 17.2 | 32.9 / 73.7 / 95.4 ms, 2 | 38.8 / 138.0 / 240.2 ms, 5 |
| before-7 | 17.2 → 19.4 | 13.8 / 23.2 / 41.1 ms, 0 | 17.3 / 47.9 / 113.9 ms, 2 |

No run on either side meets the 16.7 ms p95 bar at 96 shapes. In this batch
the base's 96-shape p95 ran lower than the branch's in three pairs of four,
which the first batch did not show. At this load the numbers cannot say
whether the branch costs the drag anything.

**Criterion 6 is not proven, and BD-06 is not done.** It needs this pair run
on an idle machine, and the branch then needs to meet 16.7 ms p95 with no
long task at 96 shapes and 33 ms at 384. BD-05's own frame criterion is open
for the same reason.

## Files

Each `<profile>--NN-<label>.png` is one step. `<profile>` is `desk`,
`ipad-land` or `ipad-port`.

1. `mouse-intake-mid-drag`: intake under the mouse, mid-drag.
2. `mouse-intake-dropped`: after the lift.
3. `mouse-rank-mid-resize`: rank under the mouse, mid-resize by its SE corner.
4. `finger-intake-mid-drag`, 5. `finger-intake-dropped`, 6. `finger-rank-mid-resize`: the same with a finger.
7. `pen-intake-mid-drag`, 8. `pen-intake-dropped`, 9. `pen-rank-mid-resize`: the same with a pen.
10. `agent-drawing-03`: the agent-drawings fixture 03, laid on the sheet as the agent's `board.patch` and fitted.
11. `mouse-revise-mid-drag`, 12. `mouse-revise-dropped`: Revise and its two arrows, mid-drag and after.
13. to 16.: the same with a finger and a pen.

`<profile>.webm` is each run's video. It shows the pointer marker in blue for
the mouse, orange for the finger and purple for the pen. `before/` holds the
same files from the base run.
