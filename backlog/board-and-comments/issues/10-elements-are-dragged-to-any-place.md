ID: BOARD-10
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# Elements are dragged to any place on the board, and stay there

**Why**: Brian, 4 Dec: "I should be able to drag and move around elements." Remember the rule: everything I can do agents can do.

**What**: A card is dragged by its bar to any place on the canvas and keeps that place. An agent places a card with the same tool. A card nobody placed is laid out as today.

**How**: Regions carry a 12-column grid area (`board.add`/`show`/`move`, `toolkits/board/index.ts:240-268`) that the canvas ignores: `parts/regions/regions.tsx:18` stacks every region in one column. Subtract: the grid area goes and a canvas place replaces it. `board.move` stops being a proposal and becomes that tool. The drag reuses the canvas's pan gesture (`conversation.tsx:347-380`): a drag on a card's bar moves the card, and a drag on the ground pans.

**How it is proved**: In the WebKit bed, a drag moves a card and a reload keeps it there; an agent's place lands the same way.

## Comments
