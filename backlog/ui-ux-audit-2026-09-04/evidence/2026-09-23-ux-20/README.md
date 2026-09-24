# UX-20 — On the phone, ⋯ → Move to… lists the destinations

Ticket: `backlog/ui-ux-audit-2026-09-04/issues/20-phone-move-to-lists-destinations.md`.
Branch `claude/ux-20-phone-move-to`, on top of main `10a144ac`; before-shots on plain main `6fff9d60`
(no change to `packages/kit`, `packages/renderer` or `apps/mobile` between the two).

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
- Review, `367fcee7`: `MenuButton` and the board strip lean on the hook's rule alone, and
  their phone tests clicked rows without the pointerdown a finger lands first, so removing
  the rule left them green. `packages/kit/src/overlays.test.tsx`'s phone `MenuButton` test
  now taps (touch pointerdown, then click); `packages/kit/src/kit.test.tsx` gains a 390px
  tap on the strip ⋯ sheet's Eraser row; `Shell.screens.test.tsx` gains the context page
  in the whole app at 390px (⋯ → History, tapped, asks the change log and stands the
  History in the sheet's place; on main the row never runs). With the rule removed, seven
  tests fail; with it, `bun run test:ui` is 1923 pass, 0 fail, and `check-types` and
  `check-deps` are clean.
- Review, `37404df6`: the two other callers that hang kit Menus behind their own ref had no
  phone test. `packages/renderer/src/sessions/SessionSurface.test.tsx` gains two at 390px
  (a child card's ⋯ → Open beside, tapped, opens the child beside; the print line's ⋯
  sheet holds disabled facts, so a tap leaves it standing and the scrim closes it), and
  `packages/renderer/src/boards/BoardCanvas.test.tsx` gains two (the Board sheet's Rename,
  tapped, opens the name field; the Zoom sheet's 200%, tapped, zooms).
- Re-checked at `37404df6`: with the rule reverted (`const sheet = false`), `bun run
  test:ui` is 1916 pass, 11 fail, and the 11 are exactly the UX-20 tests above (the hook,
  the strip, `MenuButton`, the Board and Zoom sheets, the child card, the print line,
  `ContextPage`'s History, the two Move to… and the context page in the whole app). With
  the rule, all 11 pass, and `check-types` and `check-deps` are clean.
- The review's seven tests, captured at `0ca8a183` (terminal output rendered to PNG):
  - `tests-01-without-the-sheet-rule.png`: `use-dismiss.ts` with `const sheet = false`,
    each file run with `-t` on its new test; all seven fail (the strip's Eraser, the
    `MenuButton` switch row, the context page's History, the child card's Open beside, the
    print line's sheet, the Board sheet's Rename, the Zoom sheet's 200%).
  - `tests-02-with-the-sheet-rule.png`: the same commands with `use-dismiss.ts` as
    committed; all seven pass.
- Checks at `0ca8a183` (2026-09-24, Bun 1.4.2): `bun run test:ui` is 1925 pass, 2 fail;
  `check-types` and `check-deps` are clean. The 2 are `tend-view-runtime.test.ts`'s
  "the complete view runtime surface" cases (5–7 s each under the sandbox's load), and
  they fail the same way on plain main `2db4aa56` (1927 pass, 2 fail).

### Local CI (2026-09-24, head `5de47a2e`, Bun 1.4.2, one job at a time)

| Job | Branch | Failures, and the same on plain main (`6fff9d60`) |
|---|---|---|
| `test-shards.ts --list` | core 167, contexts 23, machines 48, ui 147, examples 133, gate 5 files | — |
| core | 2047 pass, 2 fail, 25 skip | 2 root-ignores-chmod: `conversation-host.test.ts` (accepted kill … source cleanup fails), `lifecycle/fixture.test.ts` (refused cleanup) — both fail alone on main |
| contexts | 652 pass, 2 fail | 2 root-ignores-chmod: `context-discovery.test.ts` (unreadable root), `context-hosting.test.ts` (unreadable context source) — fail on main |
| machines | 806 pass, 3 fail | 2 nvm login profile (`machine-provisioner`, `machine-ssh`: "existing login environment"), 1 no systemd (`remote-user-service`) — fail on main |
| ui | **1921 pass, 0 fail** | — |
| examples | 1625 pass, 1 fail, 12 skip | git 2.43 grep order (`contexts/brian/lib/desk-backend.test.ts`) — fails on main |
| `test:gate` | 26 pass, 15 fail, 2 skip | 15 macOS-only (`/private/tmp/…`: packaged-daemon and paired native-UI cases) — the same 15 fail on main |
| fault harness (`real-socket.test.ts`) | 8 pass, 2 skip, 0 fail | — (skips are the soak cases) |
| streaming performance (`mobile-streaming-performance.test.ts`) | 6 pass, 0 fail | — |
| `check-types` | clean | — |
| `check-deps` | clean | — |

## Visual proof

A real daemon (isolated `TEND_RUN`, the gateway on 127.0.0.1:7431), the phone page served
from `build:mobile`, driven in Chromium at 390×844 as a touch device with real touch taps,
each run recorded. **Before** is plain main: the daemon and the phone page are both built
from `origin/main` `6fff9d60`. **After** is this branch's head `5de47a2e`, daemon and page.
The desktop is the live harness at 1440×900, from the branch.

Before, on plain main (light and dark): the ⋯ sheet, then the screen after tapping
**Move to…** — the sheet is gone and nothing is listed.

- `phone-light-before-01-menu.png`, `phone-light-before-02-after-move-to.png`
- `phone-dark-before-01-menu.png`, `phone-dark-before-02-after-move-to.png`
- `phone-light-before.webm`, `phone-dark-before.webm`: the whole run, pairing included.

After (light and dark): the ⋯ sheet, the destinations after **Move to…** under the
header `Shell · Move to…` (Context builder, Workers — never the session's own Shells;
the first destination, Context builder, has focus), then the moved session, whose crumb
names the new context.

- `phone-light-after-01-menu.png`, `phone-light-after-02-destinations.png`,
  `phone-light-after-03-moved.png` (moved to Workers)
- `phone-dark-after-01-menu.png`, `phone-dark-after-02-destinations.png`,
  `phone-dark-after-03-moved.png` (moved to Context builder)
- `phone-light-after.webm`, `phone-dark-after.webm`: the whole run, pairing included.

The desktop, once, for comparison: `desktop-light-01-menu.png` (the ⋯ menu),
`desktop-light-02-destinations.png` (Move to… swapped the rows for Context builder and
Workers).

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
> `backlog/ui-ux-audit-2026-09-04/evidence/2026-09-23-ux-20/`.
