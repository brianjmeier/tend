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
