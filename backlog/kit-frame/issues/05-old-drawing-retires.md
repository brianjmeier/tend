ID: FRAME-05
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-04

# The old drawing retires

**Why**: Two ways of drawing a garden is one too many once nothing reads the old one.

**What**: The old regions, `board.draw`, the old Home layout, tabs and panes go. Every action the old UI offered is still offered, each a press with a glyph and its whole sentence; anything not carried over is listed in this ticket.

**How**: Waits for the owner's ruling on tabs and panes (spec, question 1). Tests: one per carried action, through the frame.

**Ref**: `apps/app/src/regions/`, `apps/app/src/shell/`, `apps/app/src/board/`.

## Comments
