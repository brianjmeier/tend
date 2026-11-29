ID: FRAME-29
Status: in-review
Type: task
Created: 2026-11-28
Spec: [The app drawn from the kit](../spec.md)

# On a narrow pane, the pane's presses take a row of their own under the tabs

**Why**: A pane too narrow for its tabs and its three presses (Split right, Open in its own window, Close pane) drops the presses to a second row. With the head strip under the tabs that is three rows before the garden starts.

**What**: On a pane too narrow for both, the three presses become items of the head strip's ⋯, each with its glyph and whole words, and the tabs keep one row. On a pane wide enough nothing changes. A tab that is not a garden (Settings, a terminal) has no ⋯ today: say in the report what it shows.

**How it is proved**: A page test at a narrow pane: one row of tabs, no presses row, ⋯ holds Split right, Open in its own window and Close pane, and each acts. At a wide pane the presses sit beside the tabs as now. A browser confirms the rows at 640 px.

**Ref**: Question 13 in `backlog/night-2026-11-28-questions.md`; FD-R108; FRAME-15; `apps/app/src/shell/`, `apps/app/src/descriptions/parts/head/head.tsx`.

## Comments
2026-11-28: **Ruled (28 Nov)**: "3 + dragging a tab around should also split aand open in its own window automatically." Option 3 was: the pane's presses join the head strip's ⋯ on a narrow pane. The dragging is FRAME-30.
2026-11-28: for tabs that are not a garden (Settings, a terminal, Health, the archive): "A ⋯ at the tab row's end" (FD-R132).
2026-11-28: measured the pane strip's tabs and presses widths in `apps/app/src/shell/shell.tsx` via `ResizeObserver`; when too narrow for both, `PaneMoreContext` (`apps/app/src/shell/pane-more.ts`) moves Split right, Open in its own window and Close pane into `apps/app/src/descriptions/parts/head/head.tsx`'s ⋯ with a separator, or into a `More for this pane` `MenuButton` at the tab row's end on non-garden tabs; proved in `apps/app/src/shell/panes.test.tsx`, `apps/app/src/descriptions/parts/head/head.test.tsx`, and confirmed in Chromium at 645 px against a scratch daemon.
