# UPK-405 — Closing a comment box never scrolls the board, so pins, pages, fit and zoom stay lined up

ID: UPK-405
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-546 (report 291). On the "Upkeep backlog" board (alpha.234), Brian found comment pins off their elements, the view jumping sideways when a comment box closed, zoom no longer anchored to the cursor, and board shortcuts that seemed dead.

One cause explains all of them. When a comment box closed, `BoardCanvas.tsx` gave focus back to the comment's pin, or to the camera layer, with a plain `.focus()`. The composer editor (`BoardComments.tsx`) and Escape from inside a page (`page-document.tsx`) did the same. A plain focus scrolls the nearest scroll container until the element shows, and that includes `overflow: hidden` ones:

- When the pin was off screen (the keeper's 900-wide pages put pins below the fold, and a comment opened from the comment list keeps the camera still), the pin layer scrolled by (720, 676), so every pin left its element.
- When the board origin was off screen, the board surface scrolled by (1268, 1146). The camera maths assumes that surface never scrolls, so pages drew away from their pins, Shift+1 fitted the pages off the board, and ctrl-wheel zoom missed the cursor.

The build didn't cause this; the content did. The repo's history here is one squashed commit, so alpha.231's renderer couldn't be run side by side. The focus calls predate this week's renderer changes, and the wide pages are what put pins and pages off screen.

## What

- The three focus calls pass `{ preventScroll: true }`.
- The pin layer (`CommentPins`) and the board surface use `overflow-clip`, not `overflow-hidden`. The camera owns what they show, and a clip container can't be scrolled by focus, Tab or find.
- Fixture `upkeep-board` copies the board: a 480-wide tend-asks page of `.tend-callout` question blocks, `backlog-overview` at 520,0, 900 wide, with wide `tend-table`s, `pantry-proposal` placed right of it, and draft comments on elements in each. `upkeep-board-narrow` is one narrow page with no placed shapes. The keeper's board couldn't be read from the builder session, so the page HTML follows the report.

Tests: `tooling/verification/board-comment-focus.browser.test.ts` (WebKit, under `TEND_HTML_SHAPE_BROWSER_PROOF=1`), run on both fixtures:
- (a) every pin's tip sits inside its element's box, before and after a page grows by 300px;
- (b) opening a comment from the list, and composing a new one then panning, leave the surface and pin layer unscrolled, the pan unchanged and every table's horizontal scroll unchanged once the box closes;
- (c) after a box closes, Shift+1 fits every page inside the board and ctrl-wheel keeps the element under the cursor.

It fails on today's main on (a), (b) and (c) and passes with the fix. `BoardComments.test.tsx` now expects the pin layer to be `overflow-clip`. `BoardCanvas.comments.test.tsx`, `board-comment-layout.test.ts` and `html-shape-board.browser.test.ts` (WebKit and Chromium) stay green.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
