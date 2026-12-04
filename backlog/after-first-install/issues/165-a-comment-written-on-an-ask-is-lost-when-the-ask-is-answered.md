ID: AFTER-165
Status: done
Landed: a635e5e6ff
Type: bug
Created: 2026-12-01
Project: upkeep
Spec: [After the first install](../spec.md)

# A comment written on an ask is lost when the ask is answered

**Why**: 1 Dec (FD-R327), installed 0.1.25. His words: "If I comment on an ask card, and press answer before sending the comment I think the comment is lost".

**What**: Nothing he wrote is lost. Answering an ask sends the comments written on that ask with the answer, in the same press. A draft whose card left the board for any other reason (the ask cleared, withdrawn or revised, a note taken off, a page redrawn) stays in the one list of comments as unsent, named by what it was on, to send or discard.

**How**: Branch `brian/selection-ring`, with the comment dots (AFTER-161). First a failing test that shows where the draft goes today.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: a635e5e6ff; an answer sends what stands on the ask once.
