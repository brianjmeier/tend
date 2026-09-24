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

The cause is general: every caller that hangs a kit `Menu` inside a ref-based `inside`
predicate has the same phone bug — `ContextPage.tsx`'s ⋯ (Default model, History, …),
`SessionSurface.tsx`'s footer ⋯ and its child menu, `Shell.tsx`'s floating menus.

## The fix

Once, in the kit: `packages/kit/src/use-dismiss.ts` already knows the sheet's structure
(`[data-scrim]` is outside, `[data-menu-trigger]` is the opener); a target inside
`[data-menu-sheet]` is now inside, wherever the sheet was drawn. The three copies of that
predicate (`SessionPane`, `MenuButton`, the board strip) are gone; `MenuButton` and the
strip pass `nothingBesidesTheSheet`. The desktop path is unchanged.

Two more on the pane's Move to…, both from the review:

- The `Menu` remounts when Move to… swaps its rows (`key={menu}`), so the overlay contract
  (`useOverlayFocus`) focuses the first destination instead of dropping focus to the body —
  on the desktop and in the phone's sheet, whose Tab trap otherwise never fired.
- The phone's sheet header reads `<name> · Move to…` while the destinations are listed
  (`title.fact`); the desktop ignores the title's fact.

## What was run

- `bun test packages/kit/src/kit.test.tsx` — a new hook test: a shell hangs a `Menu` inside
  its own ref at 390px; a finger on a sheet row is not a dismiss, the scrim still is.
- `bun test packages/renderer/src/shell/ContextPage.test.tsx` — new: on the phone, a tap on
  the ⋯ sheet's History row opens the history instead of dismissing the sheet.
- `bun test packages/renderer/src/shell/Shell.screens.test.tsx` — the two phone tests
  (390px, touch: ⋯ → Move to… lists the other contexts, the header says `· Move to…`, the
  first destination has focus, and a tap sends `sessions.move`; "No other context" with one
  context).
- `bun test packages/renderer/src/shell/Shell.test.tsx` — the desktop test of the same
  flow, now asserting the first destination's focus; the existing tests are unchanged.
- All four new tests fail with the hook's sheet rule removed and pass with it.
- `bun test packages/renderer/src/sessions/SessionSurface.test.tsx packages/renderer/src/boards packages/kit/src`
  (the other `useDismiss` callers): 752 pass.
- `bun run test:ui`: 1921 pass, 0 fail (an earlier run under load had the two known
  `tend-view-runtime.test.ts` load timeouts, which pass alone: 13 pass).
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

After (light and dark): the ⋯ sheet, the destinations after **Move to…** under the
header `Shell · Move to…` (Context builder, Workers — never the session's own Shells;
the first destination has focus), then the moved session, whose crumb names the new
context.

- `phone-light-after-01-menu.png`, `phone-light-after-02-destinations.png`,
  `phone-light-after-03-moved.png` (moved to Workers)
- `phone-dark-after-01-menu.png`, `phone-dark-after-02-destinations.png`,
  `phone-dark-after-03-moved.png` (moved to Context builder)

The desktop, once, for comparison: `desktop-light-01-menu.png`,
`desktop-light-02-destinations.png`.

## The ticket's comment

The ticket file is not on main yet: it lives on `claude/backlog-prioritization-specs-up69e6`
(filed in `30d72eeb`), and this branch is on main, so the root-cause comment the ticket's
first acceptance criterion asks for cannot be committed here without an add/add conflict
when both land. Whoever lands the backlog branch appends this under the ticket's
`## Comments` and ticks the acceptance criteria:

> 2026-09-24 — Root cause: the kit's `Menu` portals the phone's sheet to `document.body`
> (`MenuSheet`, ledger 283), so a finger on any row lands outside `SessionPane`'s
> `menuRef`; `useDismiss` heard the `pointerdown` in the capture phase, read it as a press
> outside the menu and closed it before the row's `click` could run. Fixed once in
> `packages/kit/src/use-dismiss.ts`: a target inside `[data-menu-sheet]` is inside the
> menu that hung it — which also fixes `ContextPage`'s ⋯, `SessionSurface`'s footer ⋯ and
> `Shell`'s floating menus on the phone. Evidence:
> `backlog/ui-ux-audit-2026-09-04/evidence/2026-09-24-ux-20/`.
