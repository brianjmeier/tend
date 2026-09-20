# ST-08 — Board authoring is Tend's: boardPlace, boardFlowchart and readDestination leave the examples

ID: ST-08
Status: ready-for-agent
Type: task
Created: 2026-09-18
Spec: [Stations](../spec.md)
Was: WB-08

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

No board helper remains under `examples/`; the destination rule (agents draw
on their own board, users must name a session) is enforced in core; the
board-authoring tests pass against the SDK.

## Acceptance criteria

- [ ] `boardPlace`, `boardFlowchart` and the destination check move into
  `packages/tend` as SDK-provided actions every context gets without
  declaring them; `readDestination`'s rule ("agents draw on their own board,
  users must name a session") is core's.
- [ ] `examples/board-authoring/` and `examples/contexts/brian/lib/board-authoring/`
  are deleted; the pure helpers (`mermaid-flowchart.ts`, placement) use the
  package's `fitBoxToText`, `BOARD_MAX_SHAPES` and `boardShapeBounds` directly,
  so WB-07's four re-derivations are gone by construction.
- [ ] The nine action descriptions that say "context" to the agent are
  rewritten as they move (ST-02's rule, whatever the word).
- [ ] `board-actions.test.ts` and `board-authoring`'s tests run against the
  SDK; the copies test that pinned the two `lib` copies is deleted with them.
- [ ] Any authoring guidance under `docs/` that names `boardActions` as something
  a context re-exports is corrected; none was found on 2026-09-18, so this is
  a check, not a rewrite.

## Comments

2026-09-18 — Filed from the canvas (WB-08) into the Stations project. Closes
WB-07 when accepted; recorded on WB-07.
