# Pages that fit their content, and work that fits a board

Created: 2026-10-08
State: proposed; [BA-08](issues/08-page-fit.md) is needs-triage on the questions it lists

An agent writing a page gives its width and nothing else about its size, and
never plans around Tend's limits with scripts. The case: Brian's "PRs lead"
(2026-10-08) had 22 explainer agents write "estimated pixel height" files under
/tmp/pr-boards/, chopped each explainer into chunks in a 2×3 grid of fixed cells
(`place2.py`), and planned to close 15 boards, answering three rules: html needs
a numeric `h`, a conversation holds 8 boards, refusals name only a number. The
daemon still parses no DOM.

## Decisions (the recommendation, then the alternative not taken)

1. **A page's `h` is `number | "content"`.** `"content"` means the page is as tall
   as its html at its `w`, measured by the renderer and never stored. Alternative:
   the renderer writes the measured height back; rejected because BA-06 forbids
   viewing from patching geometry, height varies with viewer width, fonts and
   theme, every viewer would bump the revision and wake the agent, and a board
   read with no renderer open would be stale.
2. **A content page owns the column below its top.** The daemon knows `x`, `y`,
   `w` and nothing more, so its geometry treats the page as running down from `y`
   with no bottom: routing avoids that column, lines attach to the top edge only,
   and `board.patch` refuses a bounded shape whose box would start inside it.
   Pages sit side by side. Alternative: a nominal height for daemon geometry;
   rejected because it is the guess this removes.
3. **One board per piece of work, one page per item, an index page first.** The
   person reads the pages in order through page reading (`neighbourPage`) and
   the index links to each (decision 6). This is the pattern guidance teaches;
   it is not enforced by a count.
4. **A conversation's open boards share a byte budget, not a count.** The
   8-board cap dates from the first board commit (b49a311dd, 2026-08-28) with no
   rationale; a station already gets 64. What scales is bytes: every board-stream
   snapshot carries each conversation's open boards (`daemon-server.ts:569`,
   capped at `STREAM_BOARD_MAX_BYTES` = 32 MiB) and the state document rewrites
   them. So: open boards share 2 MiB per conversation, today's worst case
   (8 × 256 KiB), so the change costs nothing; a board holds 1 MiB; a page
   holds 128 Ki characters; the count cap becomes 64, matching stations, as a
   tab-strip guard. Alternative: a larger count alone; count was never the cost.
5. **Closing never loses a board.** Today `withClosed`
   (`session-boards.ts:283-290`) keeps the newest 8 closed boards and silently
   drops the rest: the PRs lead's plan to close 15 would have lost at least 7.
   Closed boards are not streamed, only persisted, so move each to its own
   file beside the state document, listed by `boards.archived` and restorable,
   with no count cap. Alternative: keep the cap and refuse a close past it,
   naming the oldest closed boards; second choice if per-board files are unwanted.
6. **Board links (BA-07) are how an index reaches its pages.** The index page
   carries `data-board-link` and `data-board-shape` on each row, pointing at a
   page on this board (a self-link with a shape) or the overflow board, and each
   page links back. BA-07 opens a page target in reading; BA-07 is unchanged.

## What the code does today

- html shapes require numeric `x, y, w, h` (`packages/boards/src/board-geometry.ts:68`, `:763`).
  Canvas frames draw at `h`, and so do `board-svg.ts:52` and `board-fit.ts:27`. BA-06's
  uncommitted reading already ignores it and uses the measured height
  (`pageInView` in `page-reading.ts`, `HtmlFrame.height()` in `HtmlShape.tsx`).
- Caps live at `board-geometry.ts:420-431`. The refusals:
  "This conversation already holds 8 boards; drop one before drawing a new
  one." (`session-boards.ts:502`), "a board holds at most 500 shapes"
  (`:535`), "The board … would be N bytes; a board is at most 262144 bytes"
  (`:673`), and the html field's generic length refusal (`board-geometry.ts:765`).
- Closing keeps the newest 8 closed boards in the state document (`archivedBoards`)
  and drops the rest without saying so (`:290`); closed boards are never streamed.

## Page height

- Write: `h: "content"` is accepted on html only. A numeric `h` keeps today's
  meaning, a fixed frame, so existing boards decode unchanged. `board.read`
  returns the value as stored.
- Canvas: a content page draws at its measured height. Until the iframe
  reports one, it draws at `w` tall. Remeasuring (fonts, images, resize) changes
  only the view. Fit-to-board and selection bounds use the measured height.
- Daemon geometry (routing, line anchors, `board-fit.ts`, the column refusal)
  uses decision 2. `board-svg.ts`, behind `board.image`, draws a content page as
  a frame open at the bottom.

## Refusals (the cap, what is there, the better pattern)

- Conversation budget: "This conversation's open boards would be N bytes; they
  share 2 MiB: b-1 ("…") 900 KiB, … Close a finished board, or put pages on one
  board with an index page instead of a board per item."
- Board bytes: "Board b-… ("…") would be N bytes; a board holds 1 MiB. Put
  whole pages on another board and link to them from the index; do not split a
  page."
- Count (64): "This conversation holds 64 boards, the most it can: … Put the
  next item on one of these as a page."
- Page size: "Page p-… is N characters; a page holds 131072. Split it at a
  section into two pages and link them, or embed lighter images."
- Column: "Shape s-… would start under page p-…, whose height is its content.
  Place it beside the page or above it."

## Guidance (`packages/tend/src/agent-guidance.ts`)

BA-06's page paragraph keeps its rule for when to write a page. Its sentence
"write one page per item and an index page" gains: a page takes `h: "content"`
and a `w`; pages stand side by side, never stacked; one board holds a piece of
work; the index links to each page with `data-board-link`; at a cap, follow the
refusal. It never mentions pixels, chunking or height files. `docs/board-authoring.md`
gains a short "Pages" section with the same rules and the caps.

## Exclusions

Renderer performance, the PRs-lead prompt, auto-layout of pages, scrolling
inside a canvas frame, mobile, cross-session links.

## Open questions for Brian

1. The column refusal (decision 2) applies to the person's drags too, since one
   verb serves both. Refuse their drop, or let the person overlap a page and
   refuse only `board.patch`?
2. 2 MiB per conversation and 1 MiB per board keep today's worst case; should
   the budget grow once the renderer performance work lands?
3. Closed history: one file per closed board with no cap (recommended), or the
   cap of 8 with a loud refusal?
4. Should `h: "content"` become the only form for new pages, with numeric `h`
   kept for old boards alone?
