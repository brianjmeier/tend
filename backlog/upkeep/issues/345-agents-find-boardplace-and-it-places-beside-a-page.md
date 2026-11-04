# UPK-345 — Agents find boardPlace when placing free shapes, and it can place beside or below a page

ID: UPK-345
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-477 (report 199). An agent drew about 200 shapes by hand-computed x and y because nothing it was taught named boardPlace. The tend skills never mentioned it, and tend-pages gave figure-region coordinates ("start boxes at (24,24), (240,24), (456,24)") that read as the way to place any shape. The only pointer was one sentence deep in board.patch's description, and boardPlace refused an html page as its anchor, so it could not put a box under a page. This is WB-11, seen live again. Retained placement (report 198) is R-476 and not part of this.

## What

- The tend skill and tend-pages say, near the top: to put a shape beside, below or right of another shape or a page, call your station's boardPlace (`actions.<station>.boardPlace`; search 'boardPlace' when tools wait behind tool search); use board.patch x and y for the first shape on an empty area and for shapes anchored inside a page's figure. The (24,24)… coordinates are scoped to figure regions.
- board.patch's description names boardPlace in one sentence next to where x and y are introduced, before the shape list.
- boardPlace (and the anchored flowchart and table actions, which share its placement) accepts an html page as its anchor and places against the page's stored box: its measured h once the app stored it. Its description says so and still says placement is one-time.

Tests: `packages/tend/src/agent-guidance.test.ts`, `packages/tend/src/catalogue.test.ts`, `packages/kit/src/board-authoring/board-actions.test.ts`.

## Comments

- Landed in the commit that adds this ticket; it also closes WB-11.
