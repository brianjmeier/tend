# UPK-348 — A shape placed below or right of another keeps its place when that shape grows

ID: UPK-348
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

Report 198 (R-476): boardPlace placed a shape once and kept no relation, so when a
page's measured height arrived later, or a box was resized, whatever sat under it
was covered. On nov3-semantic-map an agent moved 13 shapes by hand after `decide`
grew by 315. Brian chose that Tend keeps relative placement for shapes placed that
way; absolute shapes and anything the person drags stay put.

## What

- A box, page, file card or diagram may carry `place: { below | right: <id>, gap }`
  (gap 0–400, default 40). board.patch refuses a place naming itself, a missing or
  unbounded shape, an anchored shape, or a cycle; `set {place: null}` removes it,
  and removing the reference removes it. board.read answers it.
- `settlePlaced(board, changedIds)` in `packages/boards/src/board-place.ts` sets each
  placed shape's y (below) or x (right) from its reference, down the chain, each once
  in dependency order. Only shapes carrying `place` move.
- It runs after a page height is measured (`measureBoard`, so daemon and renderer
  agree) and after any patch whose shapes' x, y, w, h or place changed (daemon
  `applyBoardPatch`, renderer `applyOpsLocally`), before arrows are routed.
- The person's drag of a placed shape drops its `place`; their drag of the reference
  moves its placed shapes along.
- boardPlace takes `keep: true` to store the side and gap it landed at; board.patch's
  description and docs/board-authoring.md ("Keeping a shape below a page") explain it.
- R-474's overlap report is not on main; settling happens before the patch answers,
  so any overlap report built on the stored board reads settled geometry.

## Comments

Landed in the commit carrying `R-476 · UPK-348`.
