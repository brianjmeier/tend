ID: AFTER-80
Status: done
Landed: eb0bd0ff7b
Type: feature
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# A proposed card shows what it will hold, and its Tendy goes on when it is kept

**Why**: A card a Tendy adds to its board is a proposal that waits on the person. Seen in the installed 0.1.19: the proposal is one line, "Proposed by Canvas check · adds "Notes"", with Keep and Drop. The Tendy is refused when it tries to draw on the card before it is kept, so it stops and says "Press Keep … and I'll draw these three lines". After Keep the card reads "Nothing is drawn on it yet." and the Tendy stays idle: nothing tells it the card was kept, and the person has to say so. Every new card costs the person a press on something they cannot see, then a message. With a board of many cards (the pull-request case) that is two rounds per card.

**What**: Brian picks. (a) A Tendy may draw on a card it proposed while it waits; the card is drawn as proposed with its real content, and Keep keeps what is seen. (b) As today, but keeping a card tells its Tendy, which then draws. (c) A garden setting that keeps a Tendy's own cards without asking, with moves and removals of the person's cards still proposed. (d) Leave it, and use "Lock layout" once per batch.

**How it is proved**: Through the daemon's bench and the page: a Tendy adds a card and draws on it in one turn, and the person sees the drawn card before pressing Keep (for (a)); or the kept card is drawn with no message from the person (for (b)).

**Ref**: `packages/tend/src/press.ts` (the refusal's words), `packages/protocol/src/garden-board.ts`, the first look at 0.1.19 (AFTER-79).

## Comments
2026-11-29: filed from the lead's look at the installed 0.1.19. Waits on Brian's pick; it shapes how the pull-request test is set up.
2026-11-29: Brian picked "Draw while proposed": a Tendy may draw on a card it proposed while it waits, the card is drawn as proposed with its real content, and Keep keeps what is seen. Being built on `brian/night-propdraw` from main.
2026-11-29: built and reviewed. The review found that Drop could delete a drawing kept earlier on a card proposed again; a fix round is running (FD-R196).
2026-11-29: fix round done. The store holds one drawing per card, so when a Tendy redraws a re-proposed card and the person drops it, the newer drawing stays held and the earlier kept one is not brought back; no history is built. An empty proposed card with no title keeps the strip, having no head. Whole suite next.
2026-11-29: on main (eb0bd0ff7b) after a green whole suite, joined by hand with the first-look lane's rule for the empty-board sentence. Not yet looked at by eye.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: eb0bd0ff7b.
