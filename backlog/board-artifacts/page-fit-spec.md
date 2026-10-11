# Work that fits a board

Created: 2026-10-08
Re-scoped: 2026-10-09, against main at 27890b377 and Brian's rulings of 2026-10-09
Ruled: 2026-10-11; Brian's rulings below replace decisions 1, 2, 4 and 5 of 2026-10-09
State: built in part; [BA-08](issues/08-page-fit.md) is ready-for-agent on the 2026-10-11 rulings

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

That removes the first rule for the person. It leaves a stored number that
agents still guess and the daemon's geometry still reads; decisions 1 and 2 remove it.

## Decisions

1. **New pages take `h: "content"`; numeric `h` survives only on old boards.**
   (Brian, 2026-10-11.) `add` of an html shape refuses a number; old pages with
   a numeric `h` decode and draw as before, and `set` may move one to
   `"content"`, never back. The renderer's `fittedPages` already measures every
   page; a content page draws at `w` tall until measured. No viewer writes a
   height back: viewing never patches geometry (BA-06), and height varies with
   viewer width, fonts and theme. Alternative not taken: keep numeric `h` as a
   first frame (the 2026-10-09 decision), which left agents a number to guess.
2. **A content page owns the column below its top; agents may not draw in it.**
   (Brian, 2026-10-11.) The daemon knows `x`, `y`, `w` and nothing more, so
   its geometry treats a content page as running down from `y` with no bottom:
   `routeBoard` (`board-route.ts`) avoids the column and attaches lines at the top edge,
   `board-fit.ts` and the kit's `occupied-space.ts` behind `boardPlace` treat
   it as open below, and `board-svg.ts` behind `board.image` draws a frame open
   at the bottom. An agent's `board.patch` refuses a bounded shape that would
   start inside the column; the person's drags may overlap. Alternative not
   taken: no refusal, guidance only (the 2026-10-09 decision).
3. **One board per piece of work, one page per item, an index page first.** The
   guidance already says "one page per item and an index page, all on one
   board". Taught, not enforced by a count.
4. **Open boards in a conversation share 8 MiB; a board holds 2 MiB;
   `BOARDS_MAX_PER_SESSION` is 64.** (Brian: 64 on 2026-10-09, the budgets
   grown on 2026-10-11.) The 8-board cap dates from the first board commit
   (b49a311dd) with no rationale. Bytes are the cost: the board stream
   (`daemon-server.ts:550-569`, one object capped at `STREAM_BOARD_MAX_BYTES` =
   32 MiB) carries every conversation's open boards, and the state document
   rewrites them. `BOARD_MAX_SHAPES` (500) and `BOARD_MAX_HTML_CHARS` (131072) stay.
5. **The whole snapshot is a budget too; a station's boards share 16 MiB.**
   Four full conversations now reach 32 MiB, and a snapshot past it closes the
   stream for every conversation. A write that would carry every holder's open
   boards past `STREAM_BOARD_MAX_BYTES` refuses, naming the cap. The station
   budget stays 16 MiB, as built.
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
  they share 8 MiB: b-1 ("…") 900 KiB, b-2 ("…") 600 KiB, … Close a finished
  board, or put this work on one board as pages with an index page.`
- Station budget: the same wording with `The station "<id>"'s boards` and 16 MiB.
- Board bytes: `Board b-… ("…") would be N bytes; a board holds 2 MiB. Put
  whole pages on another board and link to them from the index page; do not
  split a page.`
- Snapshot: `Every conversation's and station's open boards would be N bytes;
  the board stream carries 32 MiB. Close a finished board here or elsewhere.`
- Column (agents only): `Shape s-… would start under page p-…, whose height is
  its content. Place it beside the page or above it.`
- Numeric page height: `Pages take h: "content"; Tend measures them.`
- Count (64): `This conversation holds 64 boards, the most it can: b-1 ("…"),
  … Put the next item on one of these as a page.` The restore refusal at
  `session-boards.ts:801-804` uses the same text.
- Page size: `Page p-… is N characters; a page holds 131072. Split it at a
  section into two pages and link them, or embed lighter images.` Replaces the
  generic `must be at most 131072 characters` for html only.

## Guidance

Built 2026-10-09: the page paragraph in `packages/tend/src/agent-guidance.ts`
teaches side-by-side pages, one board per piece of work, the index page and
following a refusal; `docs/board-authoring.md` has a "Pages" section; the
`board.patch` description names the caps. The 2026-10-11 rulings change three
places: "h is only its first frame" becomes "a page takes `h: "content"` and a
width" in the paragraph, the description and the "Pages" section, and the
caps they name become 8 MiB and 2 MiB.

## Exclusions

- Measured heights written back, and the column refusal for the person's drags.
- Renderer and stream performance for large boards.
- Board links themselves (BA-07); the index page's links use whatever BA-07
  ships, and a plain index page with no links meets this ticket.
- The PRs-lead worker's prompt, auto-layout or repacking of authored pages,
  scrolling inside canvas frames, mobile, cross-session links.

## Rulings

- 2026-10-09: 64 boards; 2 MiB per conversation, 1 MiB per board; every closed
  board kept in its own file with no cap. Built (see BA-08).
- 2026-10-11: the column refusal applies to agents only; the budgets grow now
  to 8 MiB per conversation and 2 MiB per board; one file per closed board with
  no cap (as built); `h: "content"` is the only form for new pages. These
  replace decisions 1, 2, 4 and 5 of 2026-10-09. The 16 MiB station budget
  stands as built.
