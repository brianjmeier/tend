ID: AFTER-63
Status: in-review
Type: bug
Created: 2026-11-29
Project: upkeep
Spec: [After the first install](../spec.md)

# An ask is headed by the Tendy that asks, not by its program

**Why**: An ask's card is headed "Pi asks" (the program), while the arrow that points at it and the conversation name the Tendy ("Lupin asks"). One thing is named two ways on one screen, and the program is not who he answers.

**What**: Wherever an ask says who asks, it is the Tendy's name: the card's head, the arrow, the sidebar, the phone. The program is not in the head.

**How it is proved**: A page test of an ask from a Tendy on each of two programs: the head reads the Tendy's name both times and the program's name is not in it.

**Ref**: `/Users/brianmeier/dev/tend-worktrees/canvas-line-LOOKFIX2-REPORT.md`, the questions it could not ask.

## Comments
2026-11-29: filed from the fix round of the second look by eye at the canvas line.
2026-11-29: built on brian/night-reads: one place, askerWords in packages/view/src/asks.ts, makes "<Tendy> asks"; a program's ask is headed by it (the program's own title is no longer drawn, except as the message of an ask with nothing to answer), and the arrow, the Need line, the waiting line and the ask card's label ask the same place.
