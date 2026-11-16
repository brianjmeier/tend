# UPK-479 — A board always takes a new comment; old resolved comments move to its comment history

ID: UPK-479
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-696 (report 344). Brian's comment on the Lead's board was refused: "Comment not delivered: The board "lead" already holds 200 comments; delete resolved ones before adding another." Resolved comments counted against a 200-comment cap and a 256 KB budget, and only a manual delete cleared them. The cap was enforced in the decoder, in the daemon's draft, and by a silent drop of the person's mark in `board-person-artifacts.ts`.

## What

- No count cap: the decoder, `board.comments.draft` and the person's mark no longer refuse or drop a comment for how many a board holds. The catalogue no longer names a count.
- The live comments keep their 256 KB budget. When a comment write would pass it, `ageBoardComments` moves the oldest resolved comments (by `resolvedAt`) out of the board record into the holder's `boardCommentHistory` (beside `boards` on the session run or the station), until the live comments fit. Open comments and drafts never move.
- If the open comments alone pass the budget, the comment still lands and the daemon log carries a warning.
- `board.comments.list` with `resolved` or `all` reads the history first, oldest first, then the live comments.
- The state document accepts `boardCommentHistory` on runs and stations; documents without it decode unchanged.
- Past the budget, a reply from a session or station is refused (agents cannot grow the open comments without bound); the person's own reply lands, and resolving still works and ages the comment out.
- A board's comment history goes with it: dropping a station board, or deleting a closed session board, removes its history, so a board made again under that id reads none of the old. Closing and restoring a session board keeps it.
- A mark made through `board.patch` no longer ages comments itself (marks are drafts, which never move); the next comment write ages resolved ones out.

Not in this slice: the keeper's follow-up, one "Clear resolved" press on a board that moves every resolved comment to history (Brian, 16 Nov). It is its own case.

## Comments

Landed in the commit that carries this ticket (trailer `R-696 · UPK-479`). Tests: `apps/daemon/src/sessions/board-comments.test.ts` ("the bounds"), `packages/boards/src/board-comments.test.ts` ("ageing resolved comments out of the live board").
