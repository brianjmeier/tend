# UX-20 — On the phone, ⋯ → Move to… lists the destinations

Ticket: `backlog/ui-ux-audit-2026-09-04/issues/20-phone-move-to-lists-destinations.md`.
Branch `claude/ux-20-phone-move-to`, on top of main `10a144ac`.

## Root cause

`packages/renderer/src/shell/SessionPane.tsx` closes its ⋯ menu through `useDismiss`
when a press lands outside `menuRef`. On the desktop the kit's `Menu` renders inside
that ref. On the phone the same `Menu` becomes a bottom sheet that the kit portals to
`document.body` (`MenuSheet`, ledger 283), so a finger on any sheet row lands outside
`menuRef` in the DOM. `useDismiss` hears the `pointerdown` in the capture phase, reads
it as a press outside the menu and closes it; the sheet is unmounted before the row's
`click` runs, so **Move to…** never reaches `setMenu("move")` and nothing is listed.
Every row of the session's sheet was affected the same way, not only Move to….

The fix: the pane's `inside` predicate also counts a target inside `[data-menu-sheet]`,
the way the kit's own `MenuButton` and `board.tsx` already do. The desktop path is
unchanged.

## What was run

- `bun test packages/renderer/src/shell/Shell.screens.test.tsx` — the two new phone
  tests (390px, touch: ⋯ → Move to… lists the other contexts and a tap sends
  `sessions.move`; "No other context" with one context) fail on main's SessionPane
  and pass with the fix; the other 21 pass unchanged.
- `bun test packages/renderer/src/shell/Shell.test.tsx` — a new desktop test of the
  same flow; the existing tests are unchanged.
- `bun run test:ui`: 1917 pass, 2 fail — both `tend-view-runtime.test.ts` load
  timeouts that pass alone (13 pass), the known sandbox case.
- `bun run check-types`, `bun run check-deps`: clean.

## Visual proof

A real daemon from this worktree (isolated `TEND_RUN`, gateway on 127.0.0.1:7431 so
no other daemon shared the port), the phone page served from `build:mobile` of main's
SessionPane (before) and of the fix (after), driven in Chromium at 390×844 with touch
taps. The desktop is the live harness at 1440×900.

Before, on main (light and dark): the ⋯ sheet, then the screen after tapping
**Move to…** — the sheet is gone and nothing is listed.

- `phone-light-before-01-menu.png`, `phone-light-before-02-after-move-to.png`
- `phone-dark-before-01-menu.png`, `phone-dark-before-02-after-move-to.png`

After (light and dark): the ⋯ sheet, the destinations after **Move to…**
(Context builder, Workers — never the session's own Shells), then the moved
session, whose crumb names the new context.

- `phone-light-after-01-menu.png`, `phone-light-after-02-destinations.png`,
  `phone-light-after-03-moved.png` (moved to Workers)
- `phone-dark-after-01-menu.png`, `phone-dark-after-02-destinations.png`,
  `phone-dark-after-03-moved.png` (moved to Context builder)

The desktop, once, for comparison: `desktop-light-01-menu.png`,
`desktop-light-02-destinations.png`.

## Seen on the way, not fixed here

`packages/renderer/src/shell/ContextPage.tsx` hangs its own ⋯ menu with the same
`menuRef.contains` predicate, so on the phone a tap on any row of the context's sheet
(Default model, History, …) dismisses it the same way. Filed as a separate task.
