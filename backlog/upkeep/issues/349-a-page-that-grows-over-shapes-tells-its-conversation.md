# UPK-349 — When a page grows after drawing and now covers other shapes, Tend tells the conversation that holds the board

ID: UPK-349
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-474 (report 196). An agent writes a page with board.patch; its real height arrives later, when the person's app draws it and stores the measured h. On nov3-semantic-map `decide` grew from 386 to 701 and covered n-2, n-4, n-5 and u-1-b0..b4, and boxes that grew to fit their text overlapped neighbours (ba-job-a3 over ba-job-a4 by 49). Nothing told the agent; the person found it. The measure case in `apps/daemon/src/sessions/session-boards.ts` stored the new h and reported only anchors gone, and board.patch's answer carried no layout facts.

## What

- `overlapsOf(board, ids)` in `packages/boards/src/board-overlaps.ts`: for the given shapes, every other bounded shape their stored boxes intersect, with the overlap's w×h. Shapes anchored to the page, group mates, arrows and lines, and a box holding the other whole (a frame) are left out. A page is never a frame: a page grown over a whole box covers it.
- A height measure that makes a page cover shapes it did not cover before mails the conversation holding the board once (from Tend, queued): "On board map, `decide` grew from 386 to 701 and now covers n-2 (200×110), …; move what it covers or the page." Only new pairs are told, so the same measure, a shrink, or a growth over nothing tells nothing until a pair clears and comes back. Station boards tell nobody. Nothing is moved.
- board.patch answers `overlaps?: [{id, covers: [{id, w, h}]}]` for shapes the patch added or changed, by stored sizes. It reports, never refuses.
- The board.patch description and `docs/board-authoring.md` say so.

## Comments

- Landed in the commit carrying this ticket (trailer `R-474 · UPK-349`). Size: install.
