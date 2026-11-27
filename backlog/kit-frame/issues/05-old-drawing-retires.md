ID: FRAME-05
Status: needs-triage
Type: task
Created: 2026-11-27
Spec: [The app drawn from the kit](../spec.md)
Blocked by: FRAME-04, the lead's go

# The old drawing retires

**Why**: Two ways of drawing a garden is one too many once nothing reads the old one.

**What**: The old regions, `board.draw` and the old Home layout go once nothing reads them, Home's region of full ask cards among them. Every action the old UI offered is still offered, each a press with a glyph and its whole sentence. Named so they are not lost:
- the tab strip, split panes, beside and all their keys stay inside the frame;
- the overlay window's Talk (`overlay-app.tsx`) stays whole;
- the floating Tendy's Tuck away and its corners;
- the ask notices in the corner and the system notifications.

**How**: Nothing is deleted before the lead has the list of what would go and what replaces each item, and gives the go. Tests: one per carried action, through the frame.

**Ref**: `apps/app/src/regions/`, `apps/app/src/shell/`, `apps/app/src/board/`, `kit-ALIGN-REVIEW.md` section 4.

## Comments
