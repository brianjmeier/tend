ID: BOARD-13
Status: needs-triage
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
