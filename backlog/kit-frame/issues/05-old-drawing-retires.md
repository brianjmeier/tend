ID: FRAME-05
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-04, FRAME-07

# The old drawing retires

**Why**: Two ways of drawing a garden is one too many once nothing reads the old one.

**What**: The old regions, `board.draw` and the old Home layout go once nothing reads them. Tabs, split panes, beside and their keys stay inside the frame. Every action the old UI offered is still offered, each a press with a glyph and its whole sentence; anything not carried over is listed in this ticket.

**How**: Nothing is deleted before the lead has the list of what would go and what replaces each item, and gives the go. Tests: one per carried action, through the frame.

**Ref**: `apps/app/src/regions/`, `apps/app/src/shell/`, `apps/app/src/board/`.

## Comments
