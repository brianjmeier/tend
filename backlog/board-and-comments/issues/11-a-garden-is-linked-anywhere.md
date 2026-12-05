ID: BOARD-11
Status: needs-triage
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

- The Tendies words can name are resolved once, by the window (`windowOf` takes them as `tendies`), from the app's live Tendies and its one act. The board's own copy and the conversation's own copy are gone, and the overlay's conversation names gardens the same way. `tendyRefsOf` builds the open act itself, so it is spelled once.
- The garden chip's title and accessible name are the whole act, "Open Thistle's garden"; the id is no longer shown. No key is named on the chip: Enter on the focused chip is the button's own, and Enter on a focused Piece is the card's, not the chip's.
- Where the chip stands as the press (a Tie, a Piece, a `Garden` part) it is at least 44 px tall on a touch screen. Inside a sentence it keeps the line's height, so prose does not grow on a phone.
