# UPK-110 — The questions widget redraws after a board revision clash instead of dropping the draw

ID: UPK-110
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-181 (report 81). The questions widget patched the session's board with the revision it last read. When the agent or a station page wrote that board in between, the draw failed with "is at revision 98, not expected revision 97". `keep` tried once more on any error, so two clashes in a row left the Questions page stale until some later event redrew it, and every other error was retried for nothing.

## What

- `keep` re-reads the board and draws again on a revision clash, up to 3 tries. Each try rebuilds the ops from the current asks and skips the write when the page already matches.
- Any other error is thrown at once and logged by the callers as before.
- `isBoardRevisionClash` in `session-boards.ts`, beside the message it recognises.
- Tests in `asks-widget-board.test.ts`: two clashes then drawn on the third try; three clashes give up and `keepAll` logs; a non-revision error is not retried.

## Comments

- Landed in the commit that adds this ticket.
