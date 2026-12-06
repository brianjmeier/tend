ID: BOARD-13
Status: done
Landed: 4b518cf240
Type: bug
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# "Working here" sits with the board, not floated in a gap beside it

**Why**: Brian, 4 Dec: "the positioning of \"working here\" is weird." Screenshot: the list floats half-way down, to the right of the pages.

**What**: The Tendies list is a card like the others: placed where the layout puts it, movable by BOARD-10.

**How**: `LAID.both` (`conversation.tsx:96-103`) floats `[data-tendies]` right at `calc(100%-744px)` whenever the pane is wider than about 1134 px. Remove the float and let the list take a card's place.

**How it is proved**: A garden at 1440 and 900 px wide shows the list in line with the rest.

## Comments

2026-12-04, Builder: leans taken.
- The column is one stack at every width. The "both"/"one" split (`Side`, `BOTH_PX`, `data-room`) existed only for the float, so it went with it; `columnOf` returns the column's width.
- Working here is capped at 720 px like every other card, instead of spanning the whole column. At 1440 px a full-width list left most of its band empty.
- AFTER-160's order stays: the Needs you band is the list's own card at its place in the description, and the Working and Idle bands go to the foot of the column, so what waits on the person is still on the first screen.
- board.note's sentence said "beside the Tendies working here". It now says "under the Tendies that need the person and above the others working here".
- The seal bed's "cards beside the Tendies" measure became "cards in line with the Tendies": at 1440 and 900 px every card starts at the column's left edge and stands below the one before. It was red on main (Working here 744 px in, beside the asks card) and is green on this branch. Screenshots are in `.cache/evidence/board-13/` (not committed).

2026-12-05, lander: landed on main.
- Subtracted: the float of `[data-tendies]` beside the notes, and the "both"/"one" split it needed (`Side`, `BOTH_PX`, `data-room`).
- Added: nothing in the app; the seal bed measures that at 1440 and 900 px Working here and every card after it stand one below the other on the column's left edge (09d55f1cac).
- Proved on the rebased head: check-types, check-deps, `bun run test` (13727 pass, 0 fail), `test:shell` and `test:seal` green, the new measure among them.
