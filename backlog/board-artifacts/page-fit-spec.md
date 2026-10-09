# Pages that fit their content, and work that fits a board

Created: 2026-10-08
State: proposed; [BA-08](issues/08-page-fit.md) is needs-triage on the questions it lists

An agent writing a page should give its width and nothing else about its size,
and should never have to plan around Tend's limits with scripts. The case that
asked for it: Brian's "PRs lead" worker (2026-10-08) told 22 explainer agents to
write "the page's estimated pixel height as a bare number in
/tmp/pr-boards/<N>.h", then ran a placer (`place2.py`, `LIMIT = 1100, 80, 11000`)
that chopped each explainer into section chunks in a 2×3 grid of fixed cells,
and planned to close 15 boards. Each part answered a rule Tend gave it: html
needs a numeric `h`, a conversation holds 8 boards, the refusals name only a
number. The result was slow and unreadable. Tend still carries pages opaquely
and the daemon still parses no DOM.

## Decisions

Each: the recommendation, then the main alternative not taken.

1. **A page's `h` is `number | "content"`.** `"content"` means the page is as tall
   as its html at its `w`, measured by the renderer and never stored. Alternative:
   the renderer writes the measured height back; rejected because BA-06 forbids
   viewing from patching geometry, height varies with viewer width, fonts and
   theme, every viewer would bump the revision and wake the agent, and a board
   read with no renderer open would still be stale.
2. **A content page owns the column below its top.** The daemon knows `x`, `y`,
   `w` and nothing more, so its geometry treats the page as running down from `y`
   with no bottom: routing avoids that column, lines attach to the top edge only,
   and `board.patch` refuses a bounded shape whose box would start inside it.
   Pages sit side by side. Alternative: a nominal height for daemon geometry;
   rejected because it is the guess this removes.
3. **One board per piece of work, one page per item, an index page first.** The
   person reads the pages in order through page reading (`neighbourPage`), and
   the index links to each one (decision 6). `BOARDS_MAX_PER_SESSION` stays 8: a
   board is a tab, and 22 tabs are no more readable than 22 chunks.
   Alternative: raise the board cap to 32; rejected because it pays for the
   workaround instead of the pattern.
4. **`BOARD_MAX_BYTES` rises from 256 KiB to 1 MiB; `BOARD_MAX_HTML_CHARS` stays
   128 Ki.** At 256 KiB, two full pages fill a board, so decision 3 cannot hold
   the PRs-lead case. Work that still overflows goes on a second board, with
   the index linking to its pages. Alternative: count only shape geometry
   against the board and store html beside it; deferred to the renderer
   performance work, which owns stream size.
5. **Refusals at a cap name the cap, what is there, and what to do instead**
   (wording below). The closed shelf stops evicting silently: `withClosed`
   (`apps/daemon/src/sessions/session-boards.ts:283`) drops the oldest closed
   board without a word. The close result names the board it forgot.
   Alternative: refuse a close that would evict; open question.
6. **Board links (BA-07) are how an index reaches its pages.** The index page
   carries `data-board-link` and `data-board-shape` on each row, pointing at a
   page on this board (a self-link with a shape) or on the overflow board. Each
   item page links back to the index. BA-07 opens a page target in reading at
   its top; nothing here changes BA-07.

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
- Closing keeps the newest 8 closed boards and drops the rest without saying so (`:290`).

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

- Board count: "This conversation holds 8 boards, the most it can: b-1 ("…"), …
  Put the next item on one of these as a page, or close one."
- Board bytes: "Board b-… ("…") would be N bytes; a board holds 1 MiB. Put
  whole pages on another board and link to them from the index; do not split a
  page."
- Page size: "Page p-… is N characters; a page holds 131072. Split it at a
  section into two pages and link them, or embed lighter images."
- Column: "Shape s-… would start under page p-…, whose height is its content.
  Place it beside the page or above it."
- Close that evicts: "Closed b-…; history keeps 8 closed boards, so b-… ("…") is gone."

## Guidance (`packages/tend/src/agent-guidance.ts`)

BA-06's page paragraph keeps its rule for when to write a page. Its sentence
"write one page per item and an index page" gains: a page takes `h: "content"`
and a `w`; pages stand side by side, never stacked; one board holds a piece of
work; the index links to each page with `data-board-link`; at a cap, follow the
refusal. It never mentions pixels, chunking or height files. `docs/board-authoring.md`
gains a short "Pages" section with the same rules and the caps.

## Exclusions

Stream size and canvas speed for large boards (renderer performance work),
worker prompt wording (the PRs-lead prompt), auto-layout or repacking of
authored pages, scrolling inside a canvas frame, mobile, cross-session links.

## Open questions for Brian

1. The column refusal (decision 2) applies to the person's drags too, since one
   verb serves both. Refuse their drop, or let the person overlap a page and
   refuse only `board.patch`?
2. 1 MiB per board: acceptable before the renderer performance work lands, or
   wait for it and ship heights and refusals first?
3. Closing past 8: name the forgotten board (recommended), refuse the close, or
   raise `BOARDS_MAX_CLOSED_PER_SESSION`?
4. Should `h: "content"` become the only form for new pages, with numeric `h`
   kept for old boards alone?
