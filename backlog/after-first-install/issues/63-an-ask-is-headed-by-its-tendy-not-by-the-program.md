ID: AFTER-63
Status: done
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
2026-11-29: review fixes on brian/night-reads: an ask is headed by its first question, for a program's ask as for a Tendy's, and each surface names who asks once (askerWords where nothing else names the asker: the arrow, the Need line, the waiting line, the ask card's screen-reader label); the answered card keeps the question. Each program's adapter leads its first question with what its title carried (headedBy in packages/programs/src/index.ts): a permission names its tool, a header and an MCP server's head lead their question, and a Pi dialog with a title and a message says both.
- 2026-12-01: read against main in the audit of work built and not landed: what this ticket asks is on main, by its commits or by the behaviour in main's files. Set to done.
