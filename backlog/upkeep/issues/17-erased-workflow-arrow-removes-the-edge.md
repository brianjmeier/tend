# UPK-17 — Erasing a workflow arrow on the board removes that edge

ID: UPK-17
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Report R-20: an orchestrator erased its review → attack arrow, yet reviewers
still took it with `next` and Workers spawned attack Workers, and every draw
put the arrow back. `next` checked only the workflow record, never the board,
and the drawing redrew every missing shape. Brian ruled on 2026-10-22: erasing
an arrow removes the edge; when that would leave a stage unreachable, the
arrow is drawn back with a note.

## What

- `workflow-board.ts` `adoptErasedEdges`: an edge whose arrow was drawn and is
  gone from the board (while the drawing still stands) is removed from the
  record and the orchestrator is mailed (tag `workflow`). If removing it would
  leave a node unreachable from the orchestrator, it is drawn back and the
  mail says so.
- Every draw adopts erasures before reconciling, except the draw after
  `defineWorkflow`, whose listed edges are the structure the agent restated.
- `next`, `enter` and `delegate { node }` adopt erasures first, so an erased
  edge is refused with "No edge leads from …". `delegate` now takes `tend`.
- README "Who owns what", `docs/agents/station-rules.md` "An agent's own
  space" and the `defineWorkflow` description say an erased arrow is a
  removed edge.

## Comments

- Built test first: `workflow-actions.test.ts` (erased A → B with a root edge
  into B is refused by `next` and `delegate`, mailed once, stays erased;
  erasing the only arrow into B draws it back and mails "put back").
- Landed in the commit that carries this ticket.
