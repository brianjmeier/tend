ID: AFTER-09
Status: done
Landed: 9b32b9584d
Type: task
Created: 2026-11-27
Project: upkeep
Blocked by: the first install being tested, and Brian's word (FD-R38)
Spec: [After the first install](../spec.md)

# The board names every fault of a call at once

**Why**: On 27 November a Gardener on Haiku 5.5 was asked to draw something on its board. Four tries of `board.add` each came back with one new fault (the column counts from 1; the row counts from 1; the source is not one the board knows; the source needs a `drawing` value), and it never drew. While Safety could not start a reviewer each try also cost a press from the person.

**What**: A refused `board.add` names every fault of the call in one answer, and the tool's own description says what a column, a row and a source may be, so a small model gets it right on the first or second try.

**How it is proved**: A test that a call with three faults is answered with all three; a Tendy on the smallest model the fixtures name drawing on its board within two tries.

**Ref**: `toolkits/board/index.ts`.

## Comments

2026-11-28, on 0.1.10 with Safety working: five more turns before a page landed. The faults, one per try: the area overlaps regions already there; a `drawn` region cannot take a page; the Gardener holds no `board.draw`; "…'s board leaves no region to … to fill, so "sketch" cannot be filled: a region bound to garden.canvas or garden.drawing is one a Tendy fills" when the region had been proposed and Kept but the layout not yet locked (the words do not say to lock the layout). A kept proposal also takes a second press, Lock layout, before it counts. See FRAME-21.

2026-11-28, night-board: an edit is decoded for its shape only, so the board's own check names every fault of the area with the rest; `board.add` and `board.show` name an overlap and a twice-used id beside them; `board.page`, `board.scripted` and `board.draw` name every fault of their presses; add, show, move, page and scripted say how columns, rows and sources work, and which region takes a page; a region still proposed is refused saying the person has to press "Lock layout". Still one at a time: a parameter given twice, and a page fault followed by a region fault. Keep is only in the page (the daemon never hears about it), so filling after Keep alone would need a new daemon act and was not built.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 9b32b9584d.
