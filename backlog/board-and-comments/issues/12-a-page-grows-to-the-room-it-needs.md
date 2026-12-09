ID: BOARD-12
Status: done
Type: bug
Created: 2026-12-04
Project: board-and-comments
Landed: 5850367e59b76704db9b122c0e979816c4703cfb
Spec: [Board and comments](../spec.md)

# A page grows to the room it needs, diagrams first

**Why**: Brian, 4 Dec: "Pages are too narrow and don't grow correctly especially for diagrams." Screenshot: a stack diagram drawn at 44 % in a 300 px column, with most of the board empty.

**What**: A page is as wide as its content needs. A diagram is never squeezed to fit a column, and the zoom handles what does not fit the pane.

**How**: Three caps hold every card to 720 px: `CARD` (`region-kinds/regions.tsx:878`), the column's children (`conversation.tsx:655`) and `COLUMN_PX` (`camera.ts:81`). `board.page`'s words say "up to 720 pixels" (`toolkits/board/index.ts:188`), and the frame measures the HTML's own width (`region-kinds/page-frame.tsx:39-45`). Lift the cap for pages and drawings, let the frame take the content's width, and have Fit fit the widest card. Lands with BOARD-10, since placed cards no longer share one column.

**How it is proved**: The Roles diagram from his screenshot fills its card at 100 % and fits the pane with Fit.

## Comments
- 2026-12-05, Builder (`brian/board-12-dec5`): built without BOARD-10, since a card that grows past the column needs no placed cards. Leans taken:
  - A page's words still wrap at the room its card gives: 720 px, or the column's width when it is narrower, as on a phone. Only what runs past that room widens the frame and its card; nothing scrolls sideways any more. Laying every page out at 720 px whatever the pane was the other choice, and was not taken: a phone would open every board with a page zoomed out to about half.
  - "A diagram is never squeezed" is read as: an svg keeps its own width, and an svg with a viewBox and no width, or a width in percent, is drawn at its viewBox's width. Images (`img`) still fit the page's width.
  - The frame no longer reads or sets the room (`--room` and the room's measure are gone); the frame fills its card by CSS, and the card is `w-min` with a floor of the room, so it grows only for what is wider.
  - Only pages lift the cap. A drawing made with `board.draw` keeps its 720 px card: its parts wrap, and a Graph fits itself.
  - Fit reaches any card marked wide (pages and cards of columns) and, with the conversation open, fits into the room beside the bubble, so no part of a wide page sits under it.
  - The tool's words say a page is as wide as it needs, its words wrapping at 720 px and an svg keeping its width; the line that a page's drawing shrinks on a phone now says a phone sees it only zoomed out.
  - Evidence: `.cache/evidence/board-12/` (kit page, a 640-wide viewBox diagram at 100 % in a 404 px and 604 px column, and after Fit).
- 2026-12-05, Fixer (`brian/board-12-dec5`): the canvas opens at the same fit Fit gives, the room beside an open bubble, so the Roles diagram opens wholly beside Willow's bubble. Until the board is moved, opening or closing the bubble refits it the same way. The kit shows the Page sample on a canvas, as every board shows a page (a board with no Conversation is put on one), so the sample zooms rather than running past its column. Tests whose fake board was wider than the room beside the bubble now measure a board as wide as that room, as the real column is. Evidence: `.cache/evidence/board-12/fix/`.
- 2026-12-05, Fixer (`brian/board-12-dec5`), after the second look:
  - How wide a card is has one owner again: `Width` gains "its page", and `FRAMES` maps each width to its look and its marks, read by both a region's card and a drawing's card.
  - A code block and a table never set the width of what holds them; they scroll inside their own box, so only an svg widens a page's card. A markdown page opens at 100 % in a 360 px pane. A code block's Copy press and language tag sit in their own row above the code, so they never cover it.
  - When the pane moves so far on the screen that keeping the cards still would show none of them, the canvas opens at the fit again rather than on an empty canvas. Each kit sample keeps its own camera.
  - A wide diagram on a phone, lean taken: it still opens at the fit of the whole card, as the ticket asks ("the zoom handles what does not fit the pane"), so its words are small until zoomed. Not built: wrapping the words at the phone's column inside a frame an svg widened, since the frame would have to read the room again, which this branch removed. The other choice for Brian: open at the column's fit, words at 100 % and the diagram running off to the right, reached by pan or Fit.
  - Evidence: `.cache/evidence/board-12/fix2/`.
- 2026-12-05, Lander: landed on main. Subtracted: the three 720 px caps on a page (the frame no longer reads or sets the room, `--room` is gone), and a code block or table setting its holder's width. Added: a card as wide as its page needs (`Width` "its page" in one `FRAMES` map), an svg kept at its own or its viewBox's width, Fit reaching wide cards beside an open bubble, and the canvas opening at that fit. Proved on the rebased head: check-types, check-deps, `bun run test` (13744 pass, 0 fail), test:shell and test:seal green.
- 2026-12-07, Builder (`brian/board-12-graph-wide`): reopened for graphs. Brian, on 0.1.57: a Graph with lanes Code, Database and Screens drew as one tall thin column in its card at 56 %, the canvas empty beside it. Cause: a Graph fitted itself to its card's width, so it never asked for more room, and its "down" shape stacked every lane in one column. Changed:
  - On a canvas a Graph is drawn whole at its own size, in the shape (across or down) its pane shows biggest, across when both show it whole; it is marked wide, so the card holding it, a note or a bound-graph region, grows to it and Fit reaches it. Off a canvas it still fits its room as before.
  - Down, lanes are columns side by side, across the way the work flows, as they are rows across. The one-column shape is the only one that stacks lanes, and it draws no lines, so its edge routing is gone.
  - Evidence: `.cache/evidence/board-12-graph/` (3 lanes, 12 nodes, light and dark at 1440, across at 44 %, and 1024, down at 77 %).
- 2026-12-07, Fixer (`brian/board-12-graph-wide`), after review: a pane wider than tall draws a Graph across unless down shows it a fifth bigger; the shape is chosen from the room Fit uses (the canvas less the open conversation), handed over as the canvas seat's `room`; a note card holding a Graph is as wide as its drawing; down, a lane is at least as wide as its name; an edge's words stand on its own line in a gap, not the gap's middle. Left for Brian: off a canvas, a narrow room now draws a laned graph as the one-column shape, words on each box and no lines, where it once drew one column with lines. Not changed: a card moved to its own place on the board still fills the canvas when it holds a Graph (`has-[[data-wide]]:w-full!` in `descriptions/card.tsx`).
- 2026-12-07, Lander: the graph reopening landed on main as `125011c780` and `45e632e199`, rebased onto `c687819de9`. The one conflict was the board column's width class: it keeps main's `max-w-reading` token and widens any card that holds a wide drawing. Proved on the rebased head: check-types, check-deps, and `bun run test` (13126 tests, 0 fail).
- 2026-12-09, Builder (`claude/board-overlap-overflow-fixes-f609c0`): reopened for overlap and cut-off. Brian, 9 Dec, with screenshots: a diagram's numbered notes stood over other parts and past the page's edge, and a table on a page always lost a column; a page should never shrink below what it holds. Changed:
  - A diagram's note stands beside its target or beside a group around it, clear of boxes, labels, group titles, lines and other notes, crossing no group's border, its leader crossing no line but its own target's and no other leader; with no clear spot it folds to a badge on its target. An edge's words that reach left of every box shift the drawing instead of being cut.
  - On a canvas a Diagram is drawn at its own size, as a Graph is; one room (`graph/room.tsx`) draws both.
  - This reverses the 5 Dec line that a table never sets the width of what holds it: a table on a page widens its card so no column is cut off, and scrolls inside its own box only in a lane, a grid of cards or a transcript row. A page and a region's card never shrink below what they hold; a note does so once placed.
  - Not changed: a page that grows on the canvas can now reach a page placed beside it; the board does not yet make room.
  - Evidence: `.cache/evidence/board-fit/`, `.cache/evidence/board-fit-look/` (kit at 1600, 760 and 390, light and dark).
