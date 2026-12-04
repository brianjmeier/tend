ID: BOARD-14
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: board-and-comments
Spec: [Board and comments](../spec.md)

# A kanban part agents draw with, so no board is scripted HTML

**Why**: Brian, 4 Dec, on Home's "Standup: cycle 33": "we need a better kanban board style component to make things like that work and avoid scripted html that does not follow stylings."

**What**: A kit kanban an agent fills from data: columns with a count, cards with a label chip, a title, links (tickets, pull requests, gardens by BOARD-11), and a column that scrolls on its own. Wide boards scroll sideways inside the card. Once it lands, the standup is redrawn with it.

**How**: The kit has `Board(Column(Card))` (`packages/kit/src/parts/board/board.ts`) and `bound-columns`; the standup agent wrote HTML instead, so first find what those parts lacked (counts, chips, link rows, scroll) and grow the one part rather than add a second. FRAME-13 (a kanban by workflow steps) is the same part laid out by step.

**How it is proved**: The standup of his screenshot drawn with the part, no HTML, on the kit page and on Home.

## Comments
