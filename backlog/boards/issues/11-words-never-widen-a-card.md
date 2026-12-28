ID: BOARD-11
Status: backlog
Landed:
Type: bug
Created: 2026-12-28
Project: boards

# Words never widen a card on the board

**Why**: A card that held a part with a width of its own, beside long
sentences, grew to about 5,000 pixels between neighbours of about 700. None
of its sentences wrapped, so the board had to be zoomed out until nothing on
it could be read.

**What**:

- Only what has a natural width, such as a diagram, a graph or two things
  side by side, widens a card.
- Words wrap at the reading width wherever they stand in it: beside such a
  part, inside a branch or a side, and in a question's answers.

**How to verify**:

- Put a sentence of 800 characters beside and inside each wide part, and
  measure that the card is no wider than with a short sentence.
- A wide diagram still shows whole.
