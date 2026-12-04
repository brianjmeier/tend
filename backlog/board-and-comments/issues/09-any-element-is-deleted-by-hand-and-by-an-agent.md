ID: BOARD-09
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# Any element on a board is deleted by hand, and by an agent with the same tool

**Why**: Brian, 4 Dec: "I should be able to delete any element manually." Remember the rule: everything I can do agents can do.

**What**: Every card on a board (a page, a drawing, a region, a note) has Delete on its bar. One tool erases it, called by the press and by an agent. What was erased says who erased it in the garden's history.

**How**: Today the card bar (`apps/app/src/descriptions/card.tsx:137-180`) offers only Comment and Copy, plus Keep/Drop on a proposal. `board.unnote` erases a note, `board.remove` only proposes taking a region off, and nothing erases what `board.page` or `board.draw` made. Subtract first: one `board.erase` replaces `unnote`, and `remove` drops its proposal step. Lean: an agent erases in its own garden without asking, as for rename and end.

**How it is proved**: The press erases each kind of card; the tool does the same from an agent's call.

## Comments
