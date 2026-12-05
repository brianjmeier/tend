ID: BOARD-09
Status: done
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)
Landed: 2163979fe3

# Any element on a board is deleted by hand, and by an agent with the same tool

**Why**: Brian, 4 Dec: "I should be able to delete any element manually." Remember the rule: everything I can do agents can do.

**What**: Every card on a board (a page, a drawing, a region, a note) has Delete on its bar. One tool erases it, called by the press and by an agent. What was erased says who erased it in the garden's history.

**How**: Today the card bar (`apps/app/src/descriptions/card.tsx:137-180`) offers only Comment and Copy, plus Keep/Drop on a proposal. `board.unnote` erases a note, `board.remove` only proposes taking a region off, and nothing erases what `board.page` or `board.draw` made. Subtract first: one `board.erase` replaces `unnote`, and `remove` drops its proposal step. Lean: an agent erases in its own garden without asking, as for rename and end.

**How it is proved**: The press erases each kind of card; the tool does the same from an agent's call.

## Comments

- 2026-12-04, Builder: leans taken.
  - One eraser (`apps/daemon/src/boards/erase.ts`) does the work. `board.erase` reaches it in the Tendy's own call and the bar's Delete reaches it through the app's `boards.erase`, the way end reaches `roster.end` from the press and from the tool. A press drawn on a board was not used, because the card bar is not a drawn press.
  - `board.erase` takes `kind` (`note` or `region`) and `name`. When a region holds a page or a drawing, erase removes what is drawn and the region stays, so `canvas` can take a page again. When a region holds nothing, it leaves the board at once with no proposal.
  - The garden's history is its conversation. A note row is written there, for example "The person erased the note plan." or "Fern took the region asks off the board."
  - Delete is offered wherever Keep and Drop are offered (`arrangeBoards`). A note is a named `Card` statement in the garden's own description, so it becomes a selectable card with Comment and Delete. A `Card` written inline has no name and gets no Delete.
  - The board edit kind `remove` stays in the protocol. Boards saved with a waiting remove proposal still read, and the person can keep or drop that proposal. No tool proposes one any more.
- 2026-12-04, Fixer: review round.
  - A region that only a waiting add proposal shows keeps its Delete. Delete drops that proposal, so the template stays as it was (`withoutRegion` in `packages/protocol/src/garden-board.ts`, one place for the daemon and the test garden).
  - Erasing an empty region checks for a drawing inside the same commit that takes the region off. If the Tendy drew there in between, the region stays and the refusal says to erase it again. A drawing is never pruned silently, because a removed region keeps its drawing by design until the region comes back.
  - Delete's words quote the card's name, like the proposal words: `Delete "Needs you"`.
  - Open for Brian: Delete erases at once with no confirm and no undo. Options: (a) an undo line after the erase, with the trash press unchanged; (b) the press tinted in a danger tone (the design system has a warning tone, no danger token yet); (c) a second press to confirm, which the kit's `Confirm` already does. Lean (a), since it keeps the bar to glyphs and adds no step. Not built: undo needs a restore path that agents can also call, which is new scope.
- 2026-12-04, Fixer: second review round.
  - The erase says what it erases: `Erased` is `note`, `drawn` or `region`, one type on the wire, in the daemon and in the test garden (the old `ErasedWhat` is gone). `board.erase` takes `kind` `note`, `drawn` or `region`. A card's Delete sends `drawn` when the card shows a drawing or a page and `region` when it shows none. An erase of `drawn` where nothing is drawn is refused, and an erase of `region` where something is drawn is refused, so a stale card never takes off more than the person saw.
  - While a proposal waits on a card, its bar holds Keep and Drop and no Delete, so one glyph means one outcome. This replaces the first round's "a region only a waiting add shows keeps its Delete". `board.erase` with `kind` `region` still drops such a proposal for an agent.
  - A note's bar names the note by its title (`Delete "The order"`). Its statement name stays the erase key.
- 2026-12-04, Lander: landed on main.
  - Subtracted: `board.unnote`, `board.remove`'s proposal step and `tend.unnote` are gone; roles name `board.erase` in their place.
  - Added: one eraser in the daemon (`apps/daemon/src/boards/erase.ts`) behind `board.erase` for agents and the card bar's Delete for the person, erasing a note, a drawing (a page or a drawing) or a region, with a note row in the garden's conversation saying who erased it.
  - Proved: behaviour tests erase each kind of card by `board.erase` and by the person's Delete; on the head rebased onto origin/main, `bun run check-types`, `bun run check-deps` and `bun run test` (13691 pass, 0 fail) all green. No change under `native/shell`, so neither `test:shell` nor `test:seal` was run.
