ID: BOARD-10
Status: done
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)
Landed: 91a5b07280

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
- 2026-12-05, Fixer (same branch), after review:
  - A card let go stayed where it was let go only on paper: the camera jumped by however far the canvas had moved in the window since it was last measured (60 px on the kit page, 392 px on a phone). The canvas now follows such a move only when its size changes too, as when the sidebar folds; a move with no resize leaves the camera where it is. Tested by a drag after the canvas moved in the window.
  - A region's place goes whenever the region goes: a kept or locked proposal that removes it, a dropped or discarded proposal that added it. A note's place still stays.
  - While carried, the bar is placed by the same rule as at rest, beside the card inside the open part, so the Move held in it never goes under the bubble. Lean: a card dropped partly under the bubble stays there, since a place is in the board's pixels, shared by agents and every window, and the bubble is this window's; a pan shows it, and its bar stays clear.
  - Lean: the drag stays on the grip in the bar, not the whole bar, since the bar's other presses (comment, copy, delete) take a press of their own; the grip and the ground's pan share the threshold (`DRAGGED_PAST_PX`) and `capture()`. One hook for both would carry the pinch and two-pointer state the card never uses.
  - The setup toolkits' cut is ready, not pushed: `brian/board-10-drop-area` in `~/dev/ai-sharing` (worktree `~/.t3/worktrees/ai-sharing-board-10`, commit abfff20b06) drops `area` from review-loop, reviewers and upkeep. It must land before this branch installs.
  - The WebKit-bed proof was not run. A scratch daemon (its own `--under` folder and HOME) and the dev page came up, but its Home shows no card that moves, and putting one there needs a Tendy running a program or a POST to the daemon's socket, which this session's shell refuses. The drag, the drop and the bubble were checked in Chromium on the kit page at 1440, 1024 and 390: the card stands where it is let go, an arrow key moves it 8 px at 100 %, and the grip stays out from under the bubble (`.cache/evidence/board-10-fix/`). The reload is proved by the daemon and app tests that draw a kept place.
- 2026-12-07, landing (same branch, rebased on main as e274eda4c4, c818af3a91, 91a5b07280): landed on main.
  - Rebased over the comments and garden-move work: the Builder and the Gardener now hold both `board.comment` and `board.move`; a press that places goes through the same `byItsOwn` guard as erase; the placed-card comparator is `samePlaced`, since protocol's `sameCard` now compares a comment's cards.
  - Proved on the dev page against a scratch daemon with fictional data and a stand-in program: Home's Tendy drew a note with `board.note`; the person dragged it by Move, a reload kept it at 0, 280; the Tendy's `board.move` put it at 120, 40, live and after a reload; a second drag by (-100, +100) kept 20, 140 after a reload.
  - The setup toolkits' cut landed on ai-sharing main beside it: regions carry no `area`, and a raised question names no `ownWords` (review-loop, step-back, upkeep), which type-check against this head.
  - Suite on the rebased head: check-types, check-deps and `bun run test` green.
