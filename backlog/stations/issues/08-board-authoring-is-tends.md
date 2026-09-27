# ST-08 — Board authoring is Tend's: boardPlace, boardFlowchart and readDestination leave the examples

ID: ST-08
Status: done
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: WB-08
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

The board is Tend's concept ([concepts.md](../../concepts.md)); Brian at
27:47: "the board is not something you can customize. I don't want to put all
this logic on the user side." Yet `boardPlace`, `boardFlowchart` and the
caller-scoped `readDestination` live in
`examples/contexts/brian/lib/board-actions.ts` (lines 36, 83, 95) and every
context re-exports `boardActions`. On the call both agreed, twice (28:23,
28:55: "this one should be moved"; 29:15). WB-07 lists the four things the
helpers re-derive from `packages/boards` because they may only import types
from public `tend`; moving them into the SDK removes the question.

## Outcome

Board helpers live in `tend/kit` under Brian's 2026-09-23 ruling, and a station
that offers them spreads `boardActions`. The destination rule (agents draw on
their own board, users must name a session) is enforced in core; the
board-authoring tests pass against the kit.

## Acceptance criteria

- [x] `boardPlace`, `boardFlowchart` and the destination check move into
  `packages/kit` as board actions a station can spread; `readDestination`'s rule
  ("agents draw on their own board, users must name a session") is core's.
- [x] `examples/board-authoring/` and `examples/contexts/brian/lib/board-authoring/`
  are deleted; the pure helpers (`mermaid-flowchart.ts`, placement) use the
  package's `fitBoxToText`, `BOARD_MAX_SHAPES` and `boardShapeBounds` directly,
  so WB-07's four re-derivations are gone by construction.
- [x] The nine action descriptions that say "context" to the agent are
  rewritten as they move (ST-02's rule, whatever the word).
- [x] `board-actions.test.ts` and `board-authoring`'s tests run against the
  kit; the copies test that pinned the two `lib` copies is deleted with them.
- [x] Any authoring guidance under `docs/` that names `boardActions` as something
  a context re-exports is corrected; none was found on 2026-09-18, so this is
  a check, not a rewrite.

## Comments

2026-09-18 — Filed from the canvas (WB-08) into the Stations project. Closes
WB-07 when accepted; recorded on WB-07.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#22 (P1)** in the 2026-09-22 prioritization.
Assignment: M · Sonnet 5 · medium effort — Bounded SDK move across one or two packages with existing tests to port; low ambiguity.

Out of date:

- `examples/board-authoring` and `examples/contexts/brian/lib/board-authoring` (and `lib/board-actions.ts`) still exist in the tree exactly as the ticket describes — confirms the problem statement is current, not stale.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

2026-09-23 — Brian ruled: see decisions.md (2026-09-23, before leaving).

2026-09-23 — The [Board project](../../board/spec.md) waits on this ticket: BD-23 (drawing scorecard), BD-24 (ranking), BD-30 (lenient Mermaid) and BD-31 (placement avoids every shape) land in the helpers' new home in `tend/kit`, once, instead of in both example copies. BD-25 removes WB-07's item 1 (box width) by construction.

2026-09-24 — Brian's kit ruling superseded the earlier SDK-provided-actions
wording above. The reviewed implementation landed through PR #377, a linear
replacement for #293. The kit action and real-daemon board-authoring tests,
types/dependencies and desktop/mobile/sidecar builds passed. Context board
reconciliation and restart durability landed first through CS-21 #376.
