ID: BOARD-14
Status: done
Landed: 319d0798c9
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

2026-12-04, review fixes:

- A kind chip is plain wherever it stands; the column carries the state. The sample's "Waiting on you" chip became the card's kind (Feature), and Board's description says the Badge is plain because the Column carries the state.
- A column's least width (`--container-column`) is 13.75rem, about 220 px, down from 16rem, so four columns fit the 992 px a 1024 px window gives a board. It is the one width both the row of lanes and a canvas's asked width read.
- A lane fills nothing and is edged in `line`, which stands above 1.2 against paper and card in both themes, so it reads the same on the page and in a note's card. `paper-deep` is left as it is: it is darker than paper in light as well as dark (both about 1.06), so the light theme was not the other way round, and it is a recessed well everywhere else it is used.

2026-12-05, review round 2 finished (the round's findings read from the fixer's left diff: the waiting column was not marked, a card's Title shouted over its Column, and a Board shrank inside a note's card):

- A Column takes a required tone, `"plain"` or `"waits"`, added last and recorded at kit version 6, so the standup's "Waits on you" column is drawn as waiting. No default: an agent says which.
- Headings step down from where they stand: a Board is h3, its Column h4, a Card's Title h5 in the row-title voice. A Title at the top of a description is still the page's h2.
- A Board fills the width it is given, so its columns stand side by side inside a note's card.
- Lean: a waiting lane keeps the same frame and padding as a plain one and is edged in the waits colour instead of unframed, so a waiting column inside a Board lines up with the others. The toolkit's waiting band above its Columns now carries that edge too.

2026-12-05, review round 3 fixes:

- A Board kept from before kit 6 is not upgraded. Its Columns carry no tone, so it is refused when drawn and at its next write, and the refusal gives Column's whole signature with `tone*: "plain"|"waits"`, so the agent rewrites each Column once. Lean: stored Boards are rare (the standup that led here was HTML, and no fixed description holds a Column), so a reader that rewrites old text is not worth adding. A kit test keeps a kit-5 Board and proves both halves.
- Headings step down only inside a Column: a Section, Running, Holds or MenuGroup draws its Title as before, an h2 in the page-heading voice. The general step-down context and its level list are gone; a Column says to what it holds that it is in a Column, and a Title there is an h5 in the row-title voice.
- A Markdown in a Column speaks in a card's voice: text-ui, muted, its links in the link colour at normal weight, so a card's link line sits under its Title. A note's own Markdown keeps the page voice, which is why the Column, not every Card, sets it.
- A kit Markdown's first and last blocks lose their outer margins, so a card's padding and gap alone space it. The transcript's Markdown is left as it was.
- The waiting Column follows the 15 Sep standing ruling (never a coloured edge; a component that needs him wears the row's state dot and word and a line-strong border): a needs-you dot and the waits word in its heading, a line-strong frame, and its count in the same voice as every other column. The other option, the coloured outline of round 2, is Brian's to bring back if he wants it.

2026-12-05, review round 5 fixes:

- A row of lanes wider than its room, and a column taller than its room, fade out on the side that has more, and only while it has more. The lane owns this (`useShowsMore` and the `shows-more-x`/`shows-more-y` utilities), so a toolkit's Columns, including an opened column, get it too. The fade is a mask, not a painted gradient, so it reaches the ground under it on the page and in a note's card in both appearances without a token per ground.
- Lean: the fade alone, no scroll snap. Snapping would change how the row scrolls; the fade answers "is there more" without that.
- Lean: the column cap stays at 70dvh. Capping at the row's height is circular, since the tallest column sets the row's height, and a lower fixed cap would cut short columns on tall windows. The bottom fade now says the long column scrolls.

2026-12-05, landed:

- Subtracted: the toolkit's `Columns` and the agent's `Board` no longer draw columns two ways; both draw from one lane and one row of lanes (`apps/app/src/descriptions/parts/column/lane.tsx`). Board's own 720 px stacking threshold is gone.
- Added: a Column's count, its required tone (`"plain"`/`"waits"`, kit 6), its own scroll and the fade on the side that has more; a Board that scrolls sideways when wide and fills a note's card; `Board(...)` in `board.note`'s parts; a standup as the Board's kit sample.
- Proved: the kit's Board, Column and toolkit tests, a kit-5 Board refused naming the tone, and the whole suite green on the rebased head (check-types, check-deps, `bun run test`: 13742 pass, 0 fail). The rebase met `board.note`'s new placement words on main; both were kept. Home's own standup is redrawn by Home's Tendy once this is installed.

2026-12-07, after install:

- Brian, on a Fixer's pull-request board: "scrolling inside the canvas is not a thing". The canvas takes every up-and-down wheel to move itself, so a column's own scroll could never be reached and its cards past 70dvh were cut off.
- Subtracted: a column no longer scrolls up and down, on the page, in a note or opened. It grows with its cards, and the fold at 12 (5 stacked) keeps it short until pressed. The 70dvh cap, `shows-more-y` and the lane's vertical `useShowsMore` are gone. The row of lanes still scrolls sideways, which the canvas passes through.
