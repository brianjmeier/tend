# tend-as-multiplexer — prototype notes

*2026-08-21, branch `mux-workspace` in the `tend-mux` worktree. This document
keeps the first three-mode prototype below as history. The convergence section
is the current design.*

## Convergence: tabs are the workspace

The Board / Tabs / Grid modes and their switcher are gone. Tend now opens as
one browser-like tile whose strip contains every context. A workspace is only a
tree of tabbed tiles: drag a tab to another strip to join or reorder it, or to a
tile edge to create a row/column split. This keeps the useful multiplexer model
without exposing its degenerate tree shapes as product concepts.

- The persistent app header, brand, search field, layout commands, and action
  icons are removed. `/` or Cmd+F opens find as a temporary overlay; Cmd+,
  opens settings; Cmd+Shift+A opens archived sessions; F9 opens overview.
- Every tile shows its tab strip, including a one-tab tile. Context title bars
  no longer double as workspace drag handles; the tab is the one honest handle.
- A tab dropped on a roomy left/right/top/bottom edge authors a split. Center
  and strip drops join the target tile. Split dividers resize and persist.
- The focused-session fold still keeps every context mounted. Its rail begins
  with **Back to tabs**, while the stage owns the rest of the window.
- Old v1 mode preferences still migrate into the split tree, but a new or
  cleared workspace derives one tile containing all current contexts.
- Visual harness layouts are now `single` and `nested`; legacy fixture query
  values map forward to one of those shapes.

Current smoke evidence lives in `/tmp/agent-browser-smoke/tend-mux-workspace/`:
`tabbed-default.png`, `edge-split.png`, `tabbed-split.png`, and
`focus-regression.png`. A real pointer drag exposed the right-edge drop zone and
produced two tiles. The fresh browser session had no application errors.

Verification after convergence: `bun test` (1,737 pass, 12 intentionally
skipped, 0 fail), `bun run check-types`, and `bun run build` all pass.

## First prototype (superseded)

## What works

- **Mode switcher in the app bar** (Board / Tabs / Grid), persisted as a
  drawing preference. Board is byte-for-byte the old row; see
  `shots/board-regression.png`.
- **Tabs mode** — one context at a time at the row's full width, strip
  above the board with title, session count, and the region's fire dot.
  Click switches; ⌘1–9 jumps; Ctrl+Tab / Ctrl+Shift+Tab cycles. The active
  tab persists. Shot: `shots/tabs-dense.png`.
- **Grid mode** — the strip becomes the pinboard: press an unpinned tab to
  pin it into the wall, press a pinned tab (or its ×) to lift it out.
  "Pin to grid" on the strip pins the active tab and switches; pinning into
  an empty grid takes the next tab along, so the split starts 2-up. Tiles
  are CSS grid cells hosting the same region elements; cols×rows come from
  `gridSizeFor` (viewport via ResizeObserver + pinned count; 480×360 floor,
  most square-ish, landscape tie-break, 8×8 cap, then the wall scrolls).
  Shot: `shots/grid-4-pinned.png`.
- **Overview** — F9 or the app-bar button zooms the whole collection out:
  the real regions, scaled with `transform: scale()` + a centering
  translate, measured once at open from `.context-board`'s scroll size.
  Cards render glance-tier (title + liveness; actions, slots, chips, mail
  hidden via the `board-scroll--overview` scale class). Inner content is
  `pointer-events: none`; a capture-phase click on `main` selects the tile
  (no coordinate remapping through the scale). In tabs mode the click
  activates that tab; in grid mode it pins it; in board mode it scrolls the
  column into reach. Esc / F9 closes. Shots: `shots/overview-all-6.png`
  (from board), `shots/overview-from-tabs.png`.
- **Focus composes**: opening a session from tabs or grid folds into the
  existing rail+stage (mode classes stand down while `focus` is open); Esc
  returns to the mode you came from, tiles intact. F9 is inert during
  focus — a wall of a folded rail is not a picture worth taking.
- **Persistence** — `board-preferences.ts` grew a `workspace` slice
  (`mode`, `tabOrder`, `activeTab`, `grid`) following the file's exact
  subscribe/read/prune pattern; a slice back at every default writes
  itself away. Pruning drops dead contexts from `tabOrder`/`grid` and
  nulls a dead `activeTab`.

## Decisions made

- **Overview chord: F9.** Ctrl+O was the alternative, but a terminal's
  Ctrl is the session's own (xterm passes through every chord it does not
  consume), and nothing in the shell speaks F-keys. Chords are excluded by
  place — terminal panels, inputs, dialogs — the way the fold's Esc
  excludes them. Ctrl+Tab cannot be verified in a real browser tab
  (browsers reserve it); it works in the packaged webview and in headless
  Chromium. ⌘1–9 does not collide with zoom (⌘=/⌘−/⌘0) or the terminal's
  font zoom (same three keys).
- **CSS transition, not the morph, for the overview zoom.** `captureMorph`
  flies measured rects between two standings of the same elements
  (columns ↔ rail). The wall has no second standing: it is a transform on
  one element, and FLIP would have meant generalizing the capture effect
  off its `[focusOpen]` dependency for no visible gain at prototype
  fidelity. `prefers-reduced-motion` kills the transition.
- **The wall always reads the Board's row.** First cut kept the mode
  classes on under `board-scroll--overview`, and grid's tile rules crushed
  unpinned regions into slivers. Dropping `board-scroll--tabs/grid` while
  the overview stands is both the fix and the honest reading: the wall is
  the collection, not the mode.
- **Active/tile marks are painted from the shell** via a layout effect
  (`context-region--tab-active`, `context-region--tile`) instead of a prop
  — the same pattern the `session-card--staged` mark already uses, and the
  reason `ContextRegion` stays unmodified.
- **Per-tile unpin became strip unpin.** A tile chrome button would have
  meant either wrapping regions (unmounts them on mode switch — breaks the
  invariant) or adding a prop to `ContextRegion`. The strip's pinned tabs
  carry an × instead; document and let Brian rule.
- **`?mode=tabs|grid|board` on visual.tsx** seeds the preference before
  first render (grid pins the fixture's first four contexts), so
  screenshots are deterministic. Overview needs no seed: the harness
  presses the real F9.
- **The switcher is `aria-pressed` buttons, not a radiogroup.** First cut
  used `role="radio"`, which landed in `getAllByRole("radio")` ahead of the
  settings dialog's appearance radios and broke a frozen test
  (`App.test.tsx` settings). Plain pressed buttons read the same and keep
  the dialog's radio group alone.

## What's janky

- The mode switch is a hard cut (display none/flex). Regions stay mounted
  so state survives, but there is no fold between modes the way focus has.
- Overview is measured once at open; a resize mid-wall does not re-fit
  (deliberate — re-measuring under the eye swims — but a narrow window
  opened into a wide one shows it).
- Tile height in grid mode rides `1fr` with a 360px floor; a tile with few
  cards in a tall row leaves air, and the fold's measured-height animation
  is bypassed inside tiles (slots are `height: auto` there).
- The strip keeps ARIA `tablist` semantics in grid mode, where the buttons
  are really toggles. Prototype-grade.
- Ctrl+Tab cycles in strip order, not most-recently-used.

## Open questions for Brian

- **Grid × Focus** — parked as `issues/01-grid-focus-tile-vs-rail.md`; Brian
  rules after daily-driving the prototype.
- **Authored views in tiles.** A custom view that assumes column width
  (~280–460px) gets a 480px+ tile — probably fine. But should a view be
  able to declare a preferred tile span (2-wide), or does Tend never look
  inside the draw, per the width law?
- **Keyboard model.** ⌘1–9/ Ctrl+Tab are tab-mode only. Should grid mode
  grow tile focus movement (arrows? ⌘⌥arrows?), and should overview get
  arrow-key + Enter selection? Also: is F9 the chord we keep, and does
  Cmd+1..9 belong to contexts at all once sessions can also be tabbed?
- **Default mode.** Slice defaults to `board`; Brian rules on the shipped
  default.
- **Drag-to-reorder tiles** was the stretch goal and is unbuilt; tile
  order is pin order (`grid: string[]` is already ordered, so the
  preference side is ready).

## Verification

- `bun test` — full suite green (one real failure found and fixed along
  the way: the switcher's first cut used `role="radio"`, which collided
  with the settings dialog's appearance radios in a DOM-wide query —
  see decisions).
- `bun run check-types:ui` — clean.
- `bun run build` — clean.
- Behavior verified live in the harness (port 5174): tab click, ⌘3 jump,
  Ctrl+Tab cycle, pin → 2-up grid, strip unpin, F9 wall + tile-click
  select, focus fold from grid and back, grid law live at 2560×1440
  (6 pinned → 3×2, `shots/grid-6-at-2560.png`).

One environment note: the harness URL is `/visual.html` (vite root is
`ui/`) — `/ui/visual.html` silently serves the Tauri `index.html` and
crashes outside the shell. Cost me a debugging detour; worth a sentence in
the harness docs.
