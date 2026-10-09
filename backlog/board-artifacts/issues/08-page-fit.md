# BA-08 — Pages fit their content; work fits a board

ID: BA-08
Status: needs-triage
Type: feature
Created: 2026-10-08
Spec: [Pages that fit their content, and work that fits a board](../page-fit-spec.md)
Blocked by: Brian's answers to the spec's open questions; canvas measuring and guidance need BA-06's reading mode merged
Related: BA-06 (page reading, page guidance), BA-07 (board links carry the index); independent of mobile and ink

## Outcome

An agent adds a page with a width and `h: "content"`, and the person sees all of
it on the canvas and in reading, at whatever height its html lays out. An agent
with many items writes one board: an index page that links to one page per
item, read in order. When a cap stops it, the refusal names the cap, what the
holder has, and the pattern that fits, so no agent writes height files,
chunking placers or board-closing plans again.

Example: the PRs lead (2026-10-08) asks 22 agents for explainers. Each returns
one page with `h: "content"`. The lead writes one board: an index page whose
rows carry `data-board-link` to each explainer page, then the 22 pages side by
side. The person opens the index, presses a row, reads that explainer at full
width, steps to the next one. If the pages pass 1 MiB, the rest go on a second
board and the index links there. Nothing estimates a pixel height, no page is
split, and a board closed later is still in history, whatever else was closed.

## Settled scope

- html `h` is `number | "content"`. `"content"` is never stored as a number and
  never written back by a viewer; numeric `h` keeps its fixed-frame meaning, so
  existing boards decode unchanged. `board.read` returns what is stored.
- The renderer measures a content page at its `w` and draws it at that height
  on the canvas (at `w` tall until measured); fit and selection bounds use it.
  Measuring changes only the view, never the revision.
- The daemon parses no DOM. For a content page its geometry runs from `y` down
  without a bottom: routing avoids the column, lines attach at the top edge,
  `board-fit.ts` and `board-svg.ts` treat it as open below, and `board.patch`
  refuses a bounded shape that would start inside the column.
- A conversation's open boards share a 2 MiB budget (today's worst case of
  8 × 256 KiB); a board holds 1 MiB; `BOARDS_MAX_PER_SESSION` becomes 64 to
  match stations. `BOARD_MAX_SHAPES` and `BOARD_MAX_HTML_CHARS` stay.
- Closing never loses a board: each closed board moves to its own file beside
  the state document, listed by `boards.archived` and restorable, with no count
  cap; `withClosed` no longer slices. Existing `archivedBoards` migrate out.
  (Fallback, pending open question 3: keep 8 and refuse a close past it.)
- Refusals at the conversation-budget, board-byte, count, page-size and column
  limits use the spec's wording: the cap, the holder's boards (with sizes) or
  the offending ids, and the better pattern.
- Copy-owned guidance in `packages/tend/src/agent-guidance.ts` and a "Pages"
  section in `docs/board-authoring.md` teach `h: "content"`, side-by-side
  pages, one board per piece of work, the linked index page, and following a
  refusal. Neither mentions pixels or chunking.

## Explicit exclusions

Stream size and canvas speed for large boards (renderer performance work), the
PRs-lead worker's prompt, auto-layout or repacking of authored pages, scrolling
inside canvas frames, board links themselves (BA-07), mobile and cross-session
targets.

## Acceptance criteria

- [ ] `board.patch` adds a page with `h: "content"`; `board.read` returns it as
  written; a board with numeric-`h` pages decodes and draws as before.
- [ ] A 3,000 px content page draws whole on the canvas; a late image or font
  reflow regrows it; resizing or opening the composer changes no revision.
- [ ] Two content pages side by side read in order through page reading, and
  their comments pin at the right elements on canvas and in reading.
- [ ] An arrow to a content page attaches at its top; routing avoids its
  column; `board.image` draws it open below; adding a box under it refuses with
  the column wording, and beside it succeeds.
- [ ] Each cap refusal is asserted by text: the conversation budget lists open
  boards with sizes, board bytes says 1 MiB and "link to them from the index",
  page size says 131072 and "split it at a section". Nine open boards under
  2 MiB are accepted.
- [ ] Closing 15 boards one after another leaves all 15 in `boards.archived`,
  each restorable after a daemon restart; the state document holds none of
  their shapes; a state document with today's `archivedBoards` migrates intact.
- [ ] The PRs-lead case end to end with 22 recorded explainers: one board, an
  index page linking every page, no `/tmp` files, no chunks, no closes, and the
  rest on a second board only past 1 MiB.
- [ ] Guidance and catalogue tests assert the new page sentences; plain
  `bun test`, `bun run check-deps` and the design-system gates pass, with the
  exact commands recorded.

## Done clause

Done when an agent can publish any number of pages without stating a height,
the person reads every one at its own height on canvas and in reading, the
daemon still validates plain data only, and every cap an agent can meet tells
it the pattern that fits instead of only the number it hit.

## Owned paths

- `packages/boards/src/board-geometry*`, `board-fit*`, `board-svg*`, `board-layout*`
- `apps/daemon/src/sessions/session-boards*` (caps, refusals, closed shelf),
  `apps/daemon/src/state/state-document*` and its store (closed-board files, migration)
- `packages/renderer/src/boards/HtmlShape*`, `BoardCanvas*`, `page-reading*`
- `packages/tend/src/agent-guidance*`, `docs/board-authoring.md`, `tests/acceptance/`
  board fixtures, and this folder

## Comments

2026-10-08 — Filed from the PRs-lead audit. Found while specifying: at 256 KiB
a board holds about two full pages, so "one board, a page per item" could not
hold the case without decision 4; and closing past 8 drops the oldest closed
board silently (`withClosed`), so the lead's plan to close 15 would have lost at least 7.

2026-10-08 — Brian ruled the 8-board limit "makes no sense"; it dates from the
first board commit (b49a311dd) with no rationale. Replaced by a 2 MiB
per-conversation byte budget (cost-neutral against today's worst case) and a
count of 64; closed boards are never evicted.
