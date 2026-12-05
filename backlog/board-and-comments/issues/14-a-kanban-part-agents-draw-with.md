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

2026-12-04, the Builder's leans:

- Subtracted first: the toolkit's `Columns` and the agent's `Board` drew columns two ways. One lane (a column named with its count) and one row of lanes (side by side, scrolling sideways when wide, stacked on a phone) now live in `apps/app/src/descriptions/parts/column/lane.tsx`, and both draw from them. Board kept its 720 px threshold no longer; it stacks where Columns stacks (420 px).
- Board and Column keep their props, so the kit stays at 5. What they lacked was counts, sideways scroll and a column scrolling on its own; all three come from the shared lane. A Column's count is the parts it draws, so a refused part is not counted.
- No new card part: a card is a `Card` with a `Badge` for its kind, a `Title`, and a `Markdown` line of links, where a ticket or pull request is a markdown link and a Tendy's id is its garden chip (BOARD-11). Board's description says so, since it is what an agent reads.
- A Column scrolls on its own only while the columns stand side by side; stacked on a phone the page scrolls, never a box inside it.
- `board.note` now takes a `Board(...)` in its parts beside Table, Graph and Explain, and `board.page`'s last-resort words name "columns of cards a Board", so the agent that wrote the standup as html is pointed at the part where it decides.
- The Board's kit sample is a standup ("Standup: cycle 33") written from the tickets of 4 Dec, since the screenshot itself is not in the repo; links point at example.com.
- Home's own standup is not redrawn here: it lives in the installed app's data, which a build never touches. It is redrawn by Home's Tendy once this is installed.
