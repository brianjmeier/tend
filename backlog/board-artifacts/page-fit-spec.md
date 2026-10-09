# Work that fits a board

Created: 2026-10-08
Re-scoped: 2026-10-09, against main at 27890b377 and Brian's rulings of 2026-10-09
State: settled; [BA-08](issues/08-page-fit.md) is ready-for-agent

An agent writing a page gives its width and never plans around Tend's limits
with scripts. The case: Brian's "PRs lead" (2026-10-08) had 22 explainer agents
write "estimated pixel height" files under /tmp/pr-boards/, chopped each
explainer into chunks in a 2×3 grid of fixed cells (`place2.py`), and planned to
close 15 boards. It was answering three rules: html needed a height, a
conversation holds 8 boards, and refusals name only a number. The daemon still
parses no DOM.

## What main already does for page height

27890b377 draws every html page as tall as its content at its authored width.
The height is renderer-local: `fittedPages` in
`packages/renderer/src/boards/BoardCanvas.tsx` replaces `h` with the measured
height before painting, so the frame, selection ring, hit testing, comments and
canvas arrow routing all read it, and it follows reflows. The authored `h` is
stored as written and is only the first frame. The `board.patch` description
(`packages/tend/src/catalogue.ts:608`) says "h is only its first frame, so
never measure pixels", and the page paragraph in
`packages/tend/src/agent-guidance.ts:117-131` says "Tend draws a page as tall
as its content, so never measure pixels; choose its width".

That removes the first rule. The earlier proposal's `h: "content"` value and
its daemon-side "column below a page" model are dropped; see decisions 1 and 2.

## Decisions

1. **No `h: "content"` value; numeric `h` stays, as the first frame.** Every page
   is already content height on the canvas, so a second form would mean nothing
   the renderer does not already do, and would add a union to the schema, the
   decoders and every geometry switch. This resolves open question 4: moot.
   Alternative not taken: make `"content"` the only form for new pages.
2. **No column refusal.** The daemon's geometry (`routeBoard` in
   `session-boards.ts`, `board-fit.ts`, `board-svg.ts` behind `board.image`, the
   kit's `occupied-space.ts` behind `boardPlace`) still reads the authored `h`,
   so it can place a shape under the visible bottom of a long page. Guidance
   carries this instead: pages stand side by side, nothing goes below a page.
   This resolves open question 1: moot, since no refusal exists to apply to the
   person's drags. Alternative not taken: the column model, a refusal shared by
   both hands for a gap guidance closes for agents and the person sees and fixes.
3. **One board per piece of work, one page per item, an index page first.** The
   guidance already says "one page per item and an index page, all on one
   board". Taught, not enforced by a count.
4. **Open boards in a conversation share 2 MiB; a board holds 1 MiB;
   `BOARDS_MAX_PER_SESSION` becomes 64.** (Brian, 2026-10-09.) The 8-board cap
   dates from the first board commit (b49a311dd) with no rationale. Bytes are
   the cost: the board stream (`daemon-server.ts:550-569`, one object capped at
   `STREAM_BOARD_MAX_BYTES` = 32 MiB) carries every conversation's open boards,
   and the state document rewrites them. 2 MiB is today's worst case
   (8 × 256 KiB), so the change is cost-neutral per conversation. The count of
   64 matches `BOARDS_MAX_PER_STATION` and guards the tab strip.
   `BOARD_MAX_SHAPES` (500) and `BOARD_MAX_HTML_CHARS` (131072) stay.
5. **A station's boards share 16 MiB.** Raising `BOARD_MAX_BYTES` to 1 MiB
   raises a station's worst case from 64 × 256 KiB = 16 MiB to 64 MiB, past the
   32 MiB stream cap on its own. A 16 MiB station budget keeps today's worst
   case. This is the recommendation; Brian's ruling named conversations only.
6. **Closing never loses a board.** (Brian, 2026-10-09.) Today `withClosed`
   (`session-boards.ts:284-292`) keeps the newest 8 closed boards and drops the
   rest silently: the PRs lead's plan to close 15 would have lost 7. That is a
   data-loss bug, fixed here. Each closed board is kept on its own, in its own
   file under the state directory, with no count cap. The state document keeps
   only the history's index (id, name, closedAt); closed boards are never
   streamed. This resolves open question 3.
7. **Refusals name the cap, what the holder has, and the better pattern.** The
   better pattern is always one of: one board for the piece of work, an index
   page that links to the others, one page per item.

## Closed boards on disk

- A close writes the board to
  `<state directory>/closed-boards/<sessionId>/<boardId>.json` through
  `writeOwnerFile`, then commits the state document without the live board and
  with its index entry. A restore reads the file, commits the board live and
  the entry gone, then removes the file. `boards.delete` and a session's
  permanent delete remove the entry and the files.
- At start the daemon removes any file under `closed-boards/` that no index
  entry names. Both crash windows leave such a file only while the same board
  is live, so the sweep loses nothing.
- Migration: a state document whose runs carry `archivedBoards` with whole
  boards writes each to its file and keeps only the index. The migration is
  a state-document version step (`state-document-version.ts`).
- `boards.archived` lists the index as today, oldest first. Its shape is
  unchanged.

## Refusals

- Conversation budget: `This conversation's open boards would be N bytes;
  they share 2 MiB: b-1 ("…") 900 KiB, b-2 ("…") 600 KiB, … Close a finished
  board, or put this work on one board as pages with an index page.`
- Station budget: the same wording with `The station "<id>"'s boards` and 16 MiB.
- Board bytes: `Board b-… ("…") would be N bytes; a board holds 1 MiB. Put
  whole pages on another board and link to them from the index page; do not
  split a page.`
- Count (64): `This conversation holds 64 boards, the most it can: b-1 ("…"),
  … Put the next item on one of these as a page.` The restore refusal at
  `session-boards.ts:801-804` uses the same text.
- Page size: `Page p-… is N characters; a page holds 131072. Split it at a
  section into two pages and link them, or embed lighter images.` Replaces the
  generic `must be at most 131072 characters` for html only.

## Guidance

`packages/tend/src/agent-guidance.ts`'s page paragraph keeps everything it says
now and gains: pages stand side by side, never one under another; one board
holds a piece of work; the index page links to each page; at a cap, do what the
refusal says. It never mentions pixels, chunking, height files or closing
boards to make room. `docs/board-authoring.md` gains a short "Pages" section
with the same rules and the caps. The `board.patch` description, which names
no board cap today, gains one sentence naming them.

## Exclusions

- Any new `h` form, measured heights written back, and the column refusal
  (decisions 1 and 2).
- Daemon-side geometry reading measured heights: `routeBoard`, `board-fit`,
  `board.image`'s frame and `boardPlace` keep the authored `h`.
- Renderer and stream performance for large boards, and growing the budgets
  once that work lands.
- Board links themselves (BA-07); the index page's links use whatever BA-07
  ships, and a plain index page with no links meets this ticket.
- The PRs-lead worker's prompt, auto-layout or repacking of authored pages,
  scrolling inside canvas frames, mobile, cross-session links.

## Open questions for Brian

1. Station budget of 16 MiB (decision 5): keep today's worst case, or another
   number?
2. Should the budgets grow once the renderer performance work lands?
