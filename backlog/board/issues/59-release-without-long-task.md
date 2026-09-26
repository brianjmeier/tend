# BD-59 — Releasing a drag on a 384-shape board runs no long task

ID: BD-59
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-05](05-drag-renders-what-moved.md) (PR #312), for the `drag-cost` scenario this ticket measures with
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: PR #312 (BD-05), open question 2
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

PR #312 made a drag's pointermoves cheap: at 384 shapes the moves read 13–27 ms p95 at load ≈ 3, with
no long task. The release did not get cheaper. Releasing the drag of one box on a 384-shape board is
one long task of 265–470 ms before the release paints. Every `drag-cost` run in #312 shows it:

| Run (#312's evidence) | Load | 384-shape release, to paint | Long task |
| --- | --- | --- | --- |
| `before-main/drag-cost` (main, c81663e3) | ≈ 5.0 | 566.4 ms | 532 ms |
| `before-base/drag-cost` (#308, 57e906ff) | ≈ 3.1 | 448.2 ms | 348 ms |
| `after/drag-cost` (9e53f190, `--prod`) | 2.0 → 3.1 | 275.3 ms | 265 ms |
| `after/drag-cost-runs/17-38-final-build` | 3.1 | 256.7 ms | 243 ms |
| `after/drag-cost-runs/19-21-head-prod` | 2.8 → 4.7 | 299.4 ms | 284 ms |
| `after/drag-cost-runs/19-12-head-prod` | 6.5 → 8.0 | 417 ms | 401 ms |
| `after/drag-cost-runs/20-04-head-prod` | 3.2 → 5.3 | 468.8 ms | 425 ms |

At 96 shapes the same release is 45 ms with no long task, so the cost grows faster than the shape
count. The five `pinch-fix` runs at load 7–13 read 396–1 074 ms.

Routing is where the time goes. On release the patch is applied, fitted and routed:
`applyOpsLocally` runs `routeBoard(layoutBoardText(fitted))` over the whole board
(`packages/renderer/src/boards/apply-ops.ts`, the `routed` line; `routeBoard` is
`packages/boards/src/board-route.ts`). In the proof harness the stand-in daemon fits and routes the
board on the page's own thread, and then the optimistic overlay routes it once more. So a one-box move
re-routes every arrow on the board at least twice. In the app, the daemon's half runs out of process,
but the overlay's route is still on the page's thread.

Evidence is on #312's branch, `claude/board-dm-drag-renders-moved`, under
`backlog/board/evidence/2026-09-23-d3/`. Each run's `run.log` prints "384-shape release", and the
folder's `README.md` records every run's load. The first step is a CPU profile of one release. It
confirms how the task divides between the stand-in daemon's route, the overlay's route and the text
layout, and it goes into this ticket's evidence.

## Outcome

Releasing a drag routes the board once on the page's thread, not twice. No slice of the release
blocks the page for longer than one frame budget: at 384 shapes, the release has no long task over
50 ms.

## Acceptance criteria

- [ ] At 384 shapes, releasing the drag stays under one frame budget per 16 ms slice: no long task
  over 50 ms. Proof: `bun tooling/visual/board-proof.mjs --scenario drag-cost --prod`, where the
  384-shape release line reports no long task. The before and after `run.log` and `desk.facts.json`,
  with the load of each run, are recorded here.
- [ ] A release routes the board at most once on the page's thread. Proof: a call-count case in
  `apply-ops.test.ts` or `board-route.test.ts`, with the router passed in as an injected collaborator
  that counts its calls. It fails on main.
- [ ] The routed result is unchanged: for the same board and move, every arrow's path equals what the
  full route gives today. Proof: an equality case in `board-route.test.ts` over the `drag-cost` fixture.
- [ ] Visual proof: BD-02's `drag-cost` screenshots and video before and after, and `smoke` on all three
  profiles with pixel-identical step screenshots. The PR copies them into `backlog/board/evidence/BD-59/`.
- [ ] The existing `BoardCanvas`, `apply-ops`, `board-route`, `board-layout` and `board-proof` suites
  stay green.

## Scope and non-goals

- Routing and text layout on release, in `packages/boards` and `packages/renderer/src/boards/`.
- No change to how an arrow is drawn. The result must be pixel-identical.
- No new stored field on board shapes.
- Not the moves: those are BD-05's.

## Comments
