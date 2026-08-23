# Tend visual QA — smoke log

Date: 2026-08-21. Harness: `http://localhost:5173/visual.html?state=<name>` (daemonless fixtures).
Browser: headless Chromium via playwright-cli, 1440x900 unless noted.
Screenshots: `.scratch/ui-ux-audit/screenshots/` — 32 sweep shots + 18 smoke shots = 50 total.

## Task 2 — interaction smoke tests

| # | Test | Verdict | Evidence | Screenshot |
|---|------|---------|----------|------------|
| 1 | Focus fold | pass | Clicking "Open PR #15 · registro auth" folds to rail + stage with breadcrumb "← Board / PR #15 · registro auth"; stage shows the expected "Tend could not attach this session" (no daemon in harness). Escape returns to the board. | smoke-focus-fold.png, smoke-focus-fold-escape.png |
| 2 | Context reorder | janky | Title-bar drag lifts the region with a proper floating ghost (smoke-context-reorder-mid.png), but on drop the region snaps back and order stays "PR Babysitters | Workers | Planner" — no reorder commit, and unlike card move there is no on-card refusal message explaining why. Harness has no daemon, so the wire commit is a silent no-op. | smoke-context-reorder.png |
| 3 | Card reorder | pass | Dragging "PR #15" shows a card ghost following the pointer, drop-eligible regions highlight (Workers solid outline, Planner dashed), source card dims; on drop the move refuses with "There is no daemon behind this board." printed on the card — the designed refusal path. | smoke-card-reorder-mid.png, smoke-card-reorder.png |
| 4 | Column width grip | pass | Dragging `.context-region__grip` at x=532 → 650 widened PR Babysitters (grip x 526 → 644, other regions shifted right); double-click on the "Resize PR Babysitters" separator reset it (grip back to x=526). | smoke-column-width-drag.png, smoke-column-width-reset.png |
| 5 | Board search | pass | Typing "wheel" filters the board to just the Workers region with only "TICKET-114 · wheel focus ring"; region count updates to "1 SESSION"; a clear × appears in the field. | smoke-board-search.png |
| 6 | Archive drawer | pass | "Archived sessions" button (state=archived) opens the Session history drawer listing 3 archived sessions with Restore buttons; Escape closes it. Minor padding nit, see defects. | smoke-archive-drawer.png |
| 7 | Settings dialog | pass | Settings opens a dialog with Appearance Light/Dark radio + Contexts directory field; Dark selects correctly; Done and Escape both close. Note: the harness pins theme per fixture, so the board behind stays light even with Dark selected — harness limitation, not app bug. | smoke-settings-light.png, smoke-settings-dark.png |
| 8 | Zoom (⌘+/⌘−) | n/a in harness | Meta+Equal/Meta+Minus produced no measurable change (first region width 509px → 509px). By design: `ui/src/use-board-zoom.ts` installs the zoom port only in the Tauri shell — "Without a shell — the browser harness, a test — nothing is installed, nothing is intercepted". Untestable here. | smoke-zoom.png |
| 9 | Reload all contexts | janky | Clicking "Reload all contexts" (state=pending) greys out the button, but no pending/reload chips appear on any region — feedback is limited to the disabled button. | smoke-reload-all.png |
| 10 | Frames | pass | state=frames renders 5 frame kinds: 4 critical (poll timeout, missing directory, duplicate declaration, build error) + 1 neutral (daemon upload) — all legible with red left-edge accent on critical frames. | smoke-frames.png (also frames-1440x900.png) |
| 11 | Fold toggle | pass | "Stack PR Babysitters" collapses the region (cards hidden, chevron flips to ›, aria-expanded=false, label flips to "Unstack"); clicking again re-expands with all 3 cards back. | smoke-fold-toggle.png, smoke-fold-toggle-expand.png |

Score: 8 pass, 2 janky, 1 n/a (harness limitation).

## Console errors

None. Every state page and every smoke interaction reported `Errors: 0, Warnings: 0`.
The only console output on any page is the stock React DevTools info message from react-dom (dev build).

## Visual defects (from the screenshot sweep)

1. **Horizontal overflow with no scroll affordance** — `frames`, `dense`, `machines`, and `template-visual` at 1440x900 clip the rightmost region mid-content: `frames` cuts "Uploading the Tend daemon to de…" at the viewport's right edge; `dense` clips Context 5's RUNNING chips; `machines` shows a bare sliver of a 6th region; `template-visual` cuts PR Reviewers' RUNNING chip. No visible scrollbar or edge fade hints that more regions exist off-canvas. All fit at 2560x1440.
2. **Massive vertical dead space** — every board state renders regions top-aligned in a single row occupying only ~73–330px of the 900px viewport; at 2560x1440 regions use ~15% of the height. Nothing fills or anchors the lower ~70% of the window.
3. **Uncentered, low-emphasis full-screen messages** — `connecting` ("Opening Tend…") and `build-skew`/`error` ("The board could not be loaded.") render as small mono text at ~(100,143), top-left, while the rest of the 1440x900 window is empty; compare with `empty`, which centers its message properly.
4. **Region header truncation in `machines`** — headers crush to "PR Babysitter…", session counts truncate to "3.." / "2.", and machine chips truncate to "LOC…", "DEV-BRI…", "DEV-CLO…" even though empty regions (Toolwrights, PR Medics, Reviewers) on the same row hold mostly blank space.
5. **Archive drawer entry padding** — `smoke-archive-drawer.png`: archived entry titles ("PR #4 · logging groundwork") sit flush against the left dashed border of their boxes (no left padding), and the drawer's top edge shows a doubled border artifact where it overlaps the Planner region.
6. **`archived` state visually identical to `populated`** — no badge, count, or highlight on the Archived sessions button indicates archived items exist until the drawer is opened.
7. **`pending` state shows no pending chips** — identical to `populated` apart from the "Reload all contexts" button; clicking it only disables the button (see test 9).

Minor observations (likely intentional): session card titles render blue on hover/after focus-return; dense state sorts RUNNING cards above resting ones (Session 5 above Session 4); `connecting` is dark-themed with no light variant in the fixture list.
