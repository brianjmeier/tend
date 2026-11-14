# UPK-475 — Cmd K: a wheel or trackpad scroll stays where it was put, through world updates and with the pointer resting on the list

ID: UPK-475
Status: done
Type: bug
Created: 2026-11-14
Project: upkeep

## Why

R-684 (report 342). On the Mac app, scrolling Cmd K's list down with the wheel or trackpad snapped it back up. R-556 (ad840982c) made the scroll effect run only when the selected id or the query changes, and the snap still happened. Both leads in `packages/renderer/src/shell/CommandPalette.tsx` reproduced in tests:

1. When a world update dropped the cursor's row, `selected` fell back to row 0 (`Math.max(found, 0)`). The selected id changed, so the effect scrolled row 0 into view.
2. A row's hover set the cursor once the pointer was armed, and any pointermove armed it. During a scroll the browser sends pointer moves at the same coordinates while rows slide under the pointer. The selection followed the scroll, and `scrollIntoView({ block: "nearest" })` on the edge row pulled the list back.

## What

- The scroll effect brings a row into view only for a cursor set by an arrow key (it records the row to reveal) or when the query changes. A fallback to the first row, or a cursor set by hover, never scrolls. Printed shortcuts still scroll their row themselves.
- The pointer arms only on a pointermove whose coordinates differ from the last one. It is read in the capture phase, before the row's hover handler runs, so a move at the same position under a still pointer is not a hover.
- R-556 and R-558 behaviour holds: the highlight stays on its row, order holds while open, a new query brings the first row into view, and ArrowDown past the visible rows still scrolls the selection into view.

## Comments

- Fix landed in the commit that adds this ticket (`fix(renderer): …`, trailer `R-684 · UPK-475`). Tests: `packages/renderer/src/shell/CommandPalette.test.tsx` ("a wheel scroll stays where it was put while the palette is open (R-684)").
