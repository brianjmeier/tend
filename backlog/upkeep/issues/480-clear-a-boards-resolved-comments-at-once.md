# UPK-480 — One press clears a board's resolved comments into its history

ID: UPK-480
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-697 (report 345). Brian: "there should also be a nicer way to remove resolved comments. Now is just one by one". UPK-479 moves old resolved comments into the board's comment history only once the live comments pass their budget; the person still deleted resolved comments one at a time.

## What

- New verb `board.comments.clearResolved({ session?, station?, board })`: moves every resolved comment on the board into the holder's `boardCommentHistory` (oldest resolved first, the same history UPK-479 ages into). Open comments and drafts stay; with none resolved it changes nothing. Same access as `board.comments.resolve`: the person, the owning or linked session, a station.
- Moved comments stay readable through `board.comments.list` with `state: "resolved"` or `"all"`.
- Wired through the catalogue, the daemon procedure, a station's and a session's tend handle, remote-machine routing, and the renderer's comment port.
- The board's comment list shows one "Clear resolved" press while the board holds resolved comments; it calls the verb once through the comment outbox.

## Comments

Landed in the commit that carries this ticket (trailer `R-697 · UPK-480`). Tests: `apps/daemon/src/sessions/board-comments.test.ts` ("clearing a board's resolved comments"), `packages/renderer/src/boards/BoardComments.test.tsx` ("Clear resolved stands only…"), `packages/renderer/src/boards/BoardCanvas.comments.test.tsx` ("Clear resolved in the list…").
