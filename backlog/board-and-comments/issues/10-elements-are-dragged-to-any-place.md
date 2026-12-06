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

- 2026-12-05, Builder (branch `brian/board-10-dec5`): built in two commits, the subtraction first.
  - Subtracted: a region's grid `area`, its overlap and placement checks, the `move` board edit and its proposal words, the old `board.move` proposal tool, and the grid inside a component's region (its regions now stack in the order they are named). A board kept with areas still reads, in the grid's reading order, its waiting moves dropped.
  - Added: `places` on a garden's board (`CardPlace`: a note or a region, at whole pixels x, y from the board's top left at 100 %). One daemon placer (`apps/daemon/src/boards/place.ts`) behind `board.move` for agents and `boards.place` for the person; the card bar's Move press (grip glyph) drags the card, or moves it 8 px a press with the arrow keys (32 with Shift). A card nobody placed stays in the column as before.
  - Leans taken: places live on the board itself, not on a region, so notes are placed too; whole pixels at 100 %, not fractions of the pane; a place writes no history line (a drag would flood it); a note's place outlives the note being erased (a note written again under that name comes back there), while a region's place goes with the region; the Fixer does not pick `board.move` (it picks no add or show either); the lead board lists Databases and Safety before the canvas, which keeps the grid's old reading order.
  - Open: Brian's setup toolkits in `ai-sharing/brian-setup/tend-gardens/toolkits/{review-loop,reviewers,upkeep}` still write `area` on regions and will be refused at load once this lands; they need the same cut as `tests/own/toolkits`. The WebKit-bed proof with a reload was not run here: the dev page needs a daemon socket, so the drag was checked on the kit page (no daemon) and the reload by tests.
