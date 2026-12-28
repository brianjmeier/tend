ID: BOARD-7
Status: done
Landed: b78d95a595
Type: bug
Created: 2026-12-24
Project: boards
Reports: d3a3f072c45b95a28f44834005ca386926b3df15f640d0df7affa287036a7d2f

# "Waits on you" on a note comes with something to press

**Why**: The examples a Tendy reads showed "waits on you" as a table's
state, so questions for the person ended up as text they could not answer.

**What**:

- A note that marks something as waiting on the person also holds an ask
  they can answer, or it is refused with words that say how to raise one.

**How to verify**:

- A table cell, a graph node or another part in the waits tone, with no ask
  on the note, is refused.
