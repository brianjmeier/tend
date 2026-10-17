# Board images show pages as the app does, or as their text

Date: 2026-10-16
Status: accepted. Brian's ruling of 2026-10-16: `board.read as:image` shows
pages both ways — the real page when an app has the board open, captured on
desktop by WKWebView `takeSnapshot` through the Tauri adapter, and otherwise
the page's content drawn by the daemon as text — and the image says which.

## Context

`board.read as:"image"` drew every HTML page as a box saying "view on board".
The daemon has no browser, so it cannot draw a page as the app does; the app
can, but nothing in Tend asked one client a question and waited for its answer.

## Decision

1. **The daemon draws a page's text.** `apps/daemon/src/boards/page-text.ts`
   reads a page's headings, paragraphs, tables and figures, and
   `packages/boards/src/board-page-face.ts` lays them out in the page's box
   with the board's text measure. Drawings pinned to the page stand where the
   app last measured their element, and a block waits for its pinned ink.
2. **An app that shows the page whole captures it.** A desktop board holds a
   long poll, `boards.capture.listen`, for the board it shows. `board.read`
   asks `PageCaptures` (`apps/daemon/src/boards/page-captures.ts`) for the
   board's pages; when an app listens, or listened within a two-second grace,
   the ask goes to every app listening on that board, and each answers with
   `boards.capture.answer`; the first shot of each page is kept. The ask names
   the board revision being drawn, and each shot names the revision the app
   showed; a shot of another revision is left out. An app answers only pages
   it shows whole and live, captured within three seconds; any page left out,
   and every page when nobody answers within four seconds, is drawn as its
   text.
3. **The image and the answer say which.** A stamp over each page reads "as
   the app shows it" or "its text only", and the answer's `pages` names each
   page `captured` or `text`.
4. **The capture is a window call.** `native_capture_page` snapshots a
   rectangle of the calling window's own web view, scaled by its page zoom.
   It reads that window's pixels and nothing else, which keeps Tauri inside its
   window scope. Only the desktop installs the `PageCapturePort`, so the phone
   and the browser never listen.

## Consequences

- A page partly off the sheet is drawn as its text, because a capture of part
  of a page would read as the whole of it.
- Overlays drawn above the page on screen (pins, the board's controls) come
  with the capture.
- An answer carries at most 768 KiB of PNG; the request bound for
  `boards.capture.answer` is raised to match on both the daemon and the shell.
  The app leaves out pages that would carry its answer past the bound, so those
  pages are drawn as their text and the rest still go.
- Pinned drawings that reach past a captured page's box are drawn over the
  capture, since the capture holds only what is inside the box.
- Capture asks follow the board's session like the other board procedures, so
  a remote session is asked on the machine that holds it. A forwarded listen
  is held for its whole 20 seconds plus the forwarding margin, not the unary
  deadline.
