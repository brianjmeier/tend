ID: BOARD-12
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A page grows to the room it needs, diagrams first

**Why**: Brian, 4 Dec: "Pages are too narrow and don't grow correctly especially for diagrams." Screenshot: a stack diagram drawn at 44 % in a 300 px column, with most of the board empty.

**What**: A page is as wide as its content needs. A diagram is never squeezed to fit a column, and the zoom handles what does not fit the pane.

**How**: Three caps hold every card to 720 px: `CARD` (`region-kinds/regions.tsx:878`), the column's children (`conversation.tsx:655`) and `COLUMN_PX` (`camera.ts:81`). `board.page`'s words say "up to 720 pixels" (`toolkits/board/index.ts:188`), and the frame measures the HTML's own width (`region-kinds/page-frame.tsx:39-45`). Lift the cap for pages and drawings, let the frame take the content's width, and have Fit fit the widest card. Lands with BOARD-10, since placed cards no longer share one column.

**How it is proved**: The Roles diagram from his screenshot fills its card at 100 % and fits the pane with Fit.

## Comments
