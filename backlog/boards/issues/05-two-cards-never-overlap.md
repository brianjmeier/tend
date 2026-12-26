ID: BOARD-5
Status: landed
Landed: d2c2a9785
Type: bug
Created: 2026-12-24
Project: boards

# Two cards on a board never overlap

**Why**: A board lays its cards out two ways. Cards nobody placed flow in a
column (`Canvas` in `apps/app/src/descriptions/parts/conversation/conversation.tsx`);
a card someone placed is drawn on its own layer at the place kept for it
(`withPlace` in `packages/protocol/src/garden-board.ts`, `board.move`,
`apps/app/src/descriptions/card.tsx`). Nothing keeps the two apart. Placing a
card lifts it out of the column at its spot, so the card below slides up
underneath it, and a placed card that grows covers whatever is below. The
person saw a garden's Needs you card drawn over a question card, though the
board had room everywhere: the canvas has no edges.

**What**:

- One layout owns where every card stands, placed or flowing, and no two
  cards ever cover each other.
- A placed card keeps its place; a card that would fall under it stands
  clear of it, and a card that grows moves what it would cover.

**How to verify**:

- Placing a card where it stood in the column leaves the card that was below
  it fully visible.
- A placed card that grows taller pushes the cards below it, and none
  overlap.
- A card placed over another card does not cover it.
