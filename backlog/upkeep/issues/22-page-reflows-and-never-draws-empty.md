# UPK-22 — An HTML page reflows instead of clipping when its shape is narrowed, and its image is never an empty box

ID: UPK-22
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Report 13 (R-18): a doc-style page resized to w=556 cut the right side of its
lines at the frame edge instead of wrapping them, and author CSS did not help.
`board.read as:image` drew the page as an empty box, so the agent could not
check layout without a screenshot.

Cause: the page kit's body was content-box with no cap on its children, and
`html{overflow:hidden}` turned any overflow (wide tables, fixed-width author
boxes) into a silent clip. In the image, a page whose text face held no blocks,
or a capture with no size, drew only the paper rect.

## What

- `page-kit.ts`: body is `box-sizing:border-box`; `:where(body *)` gets
  `max-width:100%;min-width:0`; `:where(table)` is `display:block;
  overflow-x:auto`; cells take `overflow-wrap:anywhere`. Everything is `:where`,
  so author CSS still overrides it.
- `HtmlShape.tsx`: html keeps `overflow:hidden`, body is `overflow-x:auto`, so
  leftover overflow scrolls instead of clipping.
- The page bridge takes every wheel and only scrolls anchored-drawing regions
  sideways, so a sideways-scrolling table would hide its columns in a live
  board. Cells breaking anywhere keeps a wide table inside the frame. This goes
  beyond the spec but serves its "no text clipped" test.
- `board-page-face.ts`: `pageDrawnOf` names a face `empty` when its text has no
  blocks or its capture has no size; `pageOutlineOf` gives the page's title and
  h1/h2 headings in one forward scan that skips comments and
  script/style/template/noscript (1 MB of hostile markup takes about 10 ms; a
  regex version was quadratic). `board-svg.ts` draws that outline under the stamp "could not
  be drawn as text", and `board.read` reports `pages[id] = "empty"`. The
  catalogue line and `BoardReadAnswer` name the new value.
- Spec point (d) did not hold on current main: span-only and loose-`td` pages
  already read as paragraphs. Its test is kept as a guard; it passed before the
  fix. The "view on board" empty box from the report's build is gone already.
- Tests: `board-svg.test.ts` (zero-block text face and zero-size capture draw
  the outline and the empty stamp), `page-text.test.ts` (span/td guard),
  `page-kit.test.tsx` (the reflow rules). agent-browser smoke with a 9-column
  table, an unbroken word in a grid, and an 800 px author box in a 556 px
  frame: before, 11 cells and the box ran past the frame (document 1032 px
  wide, clipped); after, nothing runs past it and the table is 492/492.

## Comments

- Landed in the commit "fix(boards): a page reflows to its shape instead of
  clipping, and its image is never an empty box". Size: install.
