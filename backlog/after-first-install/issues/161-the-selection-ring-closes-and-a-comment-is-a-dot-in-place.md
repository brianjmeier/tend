ID: AFTER-161
Status: done
Landed: a635e5e6ff
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# The selection's ring closes on its card, and a comment is a dot in place

**Why**: 1 Dec (FD-R311, FD-R312). On a selected page card the ring was open at the right and the bar of presses sat on the card's corner: "the selection to comment is also buggy". A comment on a page as a whole drew its whole thread inside the page, pushing the content down by about 290 px: "I said 'comments appear in place' I expected a dot like it happens with artifacts and floating list with all and click to scroll into view."

**What**:
1. A card on the board is as wide as what it holds, so the ring sits on the edge a person sees; the bar is placed from the ring and never stands over the card it acts on; an arrow chip that would land on the ring slides along it.
2. A thing with an open thread carries a dot at the spot commented on and takes no room. The thread floats from its dot. One floating list holds all the board's comments; a row scrolls its dot into view and opens the thread; resolved threads sit behind one press. On a phone the thread and the list are sheets. A Tendy's side (`board.threads`, `reply`, `resolve`, `reopen`) is unchanged.

**How**: Branch `brian/selection-ring`. Cause of the ring: every card was capped at the board column's 720 px while a page card is 746 px, so the ring was measured 19 px inside. A test in the real WebKit bed measures the ring against the card. **Left**: a card that fills the whole view leaves the bar at the old corner; this branch and `brian/gardener-organizes` both changed a card's width and meet at the rebase.

1 Dec: the second part, a dot that takes no room and one floating list, is undone by AFTER-181. The old app wins there: numbered pins, and a panel docked beside the board with its room kept. The ring on the edge a person sees stays.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: a635e5e6ff; the dot half was undone on purpose by AFTER-181.
