ID: BOARD-11
Status: done
Landed: b78e4d6ee1
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A garden is linked anywhere, as a part

**Why**: Brian, 4 Dec: "You should be able to link to a garden anywhere as a composable component. So we can do things like \"This PR is on <garden>\" and clicking on the garden takes me there."

**What**: One kit part, a garden named live by its Tendy, that sits inline in any text, row, card or column an agent draws. A press opens that garden.

**How**: `Tie` (`packages/kit/src/parts/tie/tie.ts:9`) already names a garden live and takes you there, but only as the reason for a dependency. `Piece` (`parts/piece/piece.ts:13`) steps into a garden. Subtract before adding: Tie's link becomes the general part, and Tie and Piece are built on it. Works in markdown text too, so a sentence can carry it.

**How it is proved**: "This PR is on <garden>" drawn by an agent in a page and in a table row, and a press on it opens the garden.

## Comments

2026-12-04, the Builder's leans:

- The general link is the garden chip the conversation already drew for a Tendy named in its words (`TendyChip`). Tie, Piece, the new `Garden` part and words all draw that one chip, and a press on it sends the board's one open act. An agent links a garden by drawing it; I found no agent tool that opens a garden for the person, so none was added.
- Inside words, a Tendy's id (`t-reed`) is the garden, bare or in backticks, in a Text, a Markdown, a markdown page and a Table's cell. The board now hands its live Tendies to words the way the conversation does, so a Tendy's name used once in the garden also becomes its chip, as it already does in the conversation.
- A Tie's press is now the garden's name, not its whole line; the keyboard's along key still reaches it.
- A Piece's Step in press is gone: the Tendy's name on it is the press, and Enter on the focused card still steps in.
- `Garden` is a new part, so the kit version rose to 5. The Table sample's "Garden" group became "Orchard" so the kit page keeps one region per name.

2026-12-04, the fixer's leans after review:

- The garden chip's title and accessible name are the whole act, "Open Thistle's garden"; the id is no longer shown. No key is named on the chip: Enter on the focused chip is the button's own, and Enter on a focused Piece is the card's, not the chip's.

2026-12-04, the second fixer's leans after review:

- The Tendies words can name come from what is drawn, not from the window: a board reads them from the live data its parts read (`GardensInWords` in the descriptions layer), and the conversation from its own data and act. Both use one hook, `useTendyRefs`, so a Garden part and a sentence beside it always name the same Tendies, on the kit page and in tests too. The window carries no Tendies, so the app, the overlay, the kit page, the seal and the tests stop handing them in.
- Where the chip stands as the press (a Tie, a Piece, a `Garden` part) it ends in an arrow, so it reads as a way in beside a role badge that has none, and on a touch screen an unpainted 44 px reach sits behind it, so the pill keeps its line's height. Inside a sentence the chip has neither.
- The chip never cuts a name off: a long name wraps inside the pill.

2026-12-04, landed:

- Subtracted: Tie's own garden link and Piece's Step in press. Tie, Piece and words now draw the one garden chip the conversation already drew for a Tendy, and the window no longer carries Tendies: the app, the overlay, the kit page, the seal and the tests stopped handing them in.
- Added: the `Garden` part (kit 5), a garden in a row, card or column; a Tendy's id inside a Text, a Markdown, a markdown page or a Table cell draws as that garden's chip; both read their Tendies through one hook, `useTendyRefs`, and a press sends the board's one open act.
- Proved: the Garden sample on the kit page draws "Its review is on Moss." and a table cell as presses named "Open Moss's garden" with no raw id, and the part, text, markdown, table, tie and piece tests press the chip and see the garden opened. Whole suite on the rebased head: check-types and check-deps green; `bun run test` 13714 pass, 12 fail under load. The kit page's guard test ran 6.2 s under load and 3.0 s alone; it now draws every part's helpers in one render (1.7 s alone). The 11 others are the Home rule's model check (`home-rule.test.ts`), which passed whole when run alone (873 pass) and is slow on its own already (TEST-04).
