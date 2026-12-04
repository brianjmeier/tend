ID: AFTER-233
Status: done
Landed: cc8cf0cdb4
Type: feature
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# What Home's Tendy could not do on its own board

**Why**

The owner, 2 Dec: "take a look at what I asked to Home and what it
tried to do on the board. I expect those kinds of things to work".
In a few minutes its Tendy was refused a start with words that sent
it to his page, probed a move with an invented name to learn its
regions, needed four ordered presses of his to move one region up,
and could neither fold a region nor link a garden from a page.

**What**

Built: a refusal names the tool the caller holds; a Tendy reads its
board's regions and their areas by asking, and a refusal lists them;
one proposal moves a region and everything it displaces. Mapped, not
built: a board fed by data, data that stays fresh, a wide region, a
region folded to one line, a chip that opens a garden from a page, a
Tendy seeing its board as drawn.

**How**

In the board and garden toolkits and the daemon's boards. The words
are tried on a weak model: asked to move a region to the top at full
width on a board of five, it reads the layout first.

**How it is proved**

Tests on each of the three; the trial; a picture of the one proposal
card, light and dark.

- 2 Dec, 14:50 (FD-R447): started on `brian/board-asks`. The data-fed
  board is AFTER-234.
- 2 Dec, 15:55 (FD-R454): built on `brian/board-asks` and corrected twice: the person's card names regions as he reads them, never by id. Waits for a landing suite.
- 2 Dec, 17:33 (FD-R458): landed on main through cc8cf0cdb4, joined with live columns slice 1 and the sidebar movement on one green landing suite.
- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: cc8cf0cdb4.
