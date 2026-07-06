# Spatial Canvas — contexts as places, not grid rows (ticket 001)

**Status:** approved (Brian, 2026-07-06) and IMPLEMENTED same day — all 6
slices on main (uncommitted). One deviation: no dot-grid viewport background
(the design ratchet tombstones gradients; the surface stays flat and the
moving places + grab cursor carry the pan affordance).

**Prototype:** `tend/docs/proposals/spatial-canvas.html` — live mock: pannable /
zoomable surface, draggable context places, session rows, Slate tokens. Drag
the background to pan, ⌘/ctrl-wheel to zoom, drag a card header to move it,
double-click the gutter to fit.

**Origin:** ticket 001 (P0, oldest open ticket) + Brian's 2026-07-06 report:
"when you see contexts on the sidebar you don't see them on the canvas; the
idea is you can move contexts AND agent sessions around from canvas and
sidebar, but there's no duplication." The one-tile-per-subject invariant
landed separately (pane-layout `findPaneBySubject`, 2026-07-06); this proposal
is the "see and move contexts on the canvas" half.

## Thesis

The 024 agent-manager gave Tend the right shell — permanent sidebar, free
tiled workspace — but the Board level inside the primary pane is still a
**flow grid**: contexts render wherever `auto-fit, minmax(300px, 1fr)` puts
them, and the moment the primary pane descends into a session, contexts exist
nowhere on the canvas at all. Ticket 001's claim is older than the fractal and
still true: the visual canvas is the stated reason this frontend exists —
"users need to be able to SEE the groups of agents and what they are doing."

So: the Board screen's grid becomes a **spatial surface**. Contexts are
*places* with persisted coordinates on a pannable, mildly zoomable world;
sessions live visibly inside their place; moving a session between contexts is
a gesture you watch happen. The sidebar stays — same models, same rows — as
the dense linear index of the same world. Nothing is duplicated: a context is
ONE model projected three ways (sidebar row group, canvas place, optional
tile), and the just-landed subject-identity rule keeps it that way on the
tiling side.

This is a re-skin of one screen, not a new IA. The 024 shell (sidebar, pane
multiplexer, drag-to-tile, focused flow, themes) survives untouched.

## What survives, what retires

Verified against `app/main.js` (~5,880 lines) and core modules, 2026-07-06.

**Survives as-is:**

- The 024 shell: sidebar (`renderSidebar` + islandCard models), pane
  multiplexer (`pane-layout.js`, incl. the new `paneSubject` /
  `findPaneBySubject`), drag-from-sidebar-to-tile (NAV_DND), tile swap
  (PANE_DND), layout persistence, themes, keybindings.
- `board-reduce.js`, `attention-route.js`, `rail-groups.js`,
  `feed-channel.js` — the surface is a new projection of the same state.
- `renderContext` / `islandCard` — the place card IS today's island card,
  absolutely positioned. Heartbeat patching (`repaintContextCard`) works
  unchanged because places are ordinary DOM children.
- Session flow: click a row → `enterSession` in the primary pane, terminal
  attach, Esc back — untouched (ticket 001 acceptance: "entering a session
  from the canvas still focuses the Pi terminal").
- Cross-context session move: the existing `draggedSession` HTML5 drag +
  `tend_session_move` runtime call; the canvas adds the visible landing
  animation, not new transport.

**Retires:**

- `.isl-grid` as a CSS flow grid (`grid-template-columns: repeat(auto-fit…)`)
  — becomes `.cv-viewport > .cv-world` with absolute positions.
- The "+ New context" card docked as last grid child — becomes a fixed
  overlay button on the viewport (bottom-right), outside the world so pan
  never loses it.
- (Later slice, discussion point) `moveContextInOrder` / `readBoardOrder` as
  the sidebar's order source — derived from spatial reading order instead.

## Surface spec

- **World + viewport.** `.cv-viewport` clips and owns input; `.cv-world`
  carries `transform: translate(x,y) scale(z)`. Places are absolutely
  positioned cards inside the world. Hand-rolled — no vendored pan/zoom lib;
  it's ~60 lines of pointer/wheel math and the no-build rule stays honest.
- **Pan:** pointer-drag on empty surface; trackpad two-finger scroll.
  **Zoom:** ⌘/ctrl-wheel, clamped 0.5–1.5 (readability floor; the sidebar is
  the real "zoomed out" view). **Fit:** double-click empty surface or `f` —
  fit all places.
- **Move a context:** pointer-drag its card header (NOT HTML5 DnD — places
  move smoothly under the pointer; HTML5 DnD stays for session rows and
  sidebar→tile drags, so the two systems never collide: header pointer-drag
  is exclusive to the surface, dragstart for NAV_DND is suppressed there).
- **Move a session:** drag its row from one place onto another (existing
  machinery); on the runtime's confirm, the row FLIP-animates from source to
  destination place. Reduced motion: instant.
- **New contexts** (and contexts with no saved position) are auto-packed into
  free space near the world origin by pure `placeContexts` — deterministic,
  no overlap with saved places.
- **Sessions inside places:** exactly today's card rows (cause folds, state
  rows, chips, machinery lines). A place card keeps a sane max height and
  scrolls internally past ~8 rows.
- **Keyboard parity:** places stay focusable; arrows pan when the surface has
  focus; all sidebar keyboard nav is unchanged and remains the a11y-complete
  path.

## Core model spec (frontends render, core decides)

New pure module `packages/core/src/canvas-layout.js` (+ byte-identical
`app/vendor/core/` mirror, MIRRORS entry, tests):

- Shape: `{ v: 1, positions: { [contextId]: {x, y} }, view: {x, y, z} }`.
- `placeContexts(layout, contexts)` → positions for every context (saved ones
  kept, new ones packed deterministically into free space).
- `moveContext(layout, id, x, y)` / `panTo(layout, x, y)` /
  `zoomTo(layout, z)` — clamped, identity on no-op (the pane-layout idiom).
- `fitView(layout, contexts, viewportSize)` → view that frames all places.
- `readingOrder(layout, contexts)` → row-major sweep of positions; the
  sidebar's order derivation (later slice).
- `serializeCanvas` / `restoreCanvas` — exact-shape-or-nothing sanitization,
  same discipline as `restoreWorkspace`.

Renderer owns the medium only: localStorage `tend-canvas:<profile>`, mirroring
workspace persistence. Positions are view comfort — never in the runtime
store, never on the wire.

## The board never vanishes (closing Brian's actual complaint)

A spatial board you can't see while working doesn't fix the report. So, one
behavior change rides along: **when the primary pane leaves board level and no
other pane shows the board, auto-split a Board tile** (subject `{level:
"board"}`, read-only projection of the same surface, click-through to focus).
Closing the session/island pane restores the full-bleed surface. The
one-tile-per-subject rule already guarantees this never stacks duplicates; cap
pressure (4 tiles, all busy) skips the auto-split silently.

## Slices (each shippable, QC via qc-server + /?mock=1)

1. **Core:** `canvas-layout.js` + tests + mirror. No renderer change.
2. **Surface:** Board level renders viewport/world with persisted pan/zoom +
   packed positions; grid CSS retired; FAB + fit. Places not draggable yet.
3. **Move places:** header pointer-drag + position persistence.
4. **Session gesture:** cross-place session drag kept + FLIP landing
   animation; enter-session parity check.
5. **Board-as-tile:** auto-split on primary descent; board-level secondary
   projection renders the surface read-only.
6. **One order:** sidebar order derives from `readingOrder`
   (`moveContextInOrder` retires); zoom-to-fit polish, keyboard pan, reduced
   motion.

## Honest risks

- **Two drag systems on one card.** Pointer-drag (move place) and HTML5 DnD
  (rows, sidebar→tile) must not fight. Mitigation: header = pointer-drag
  only; rows = DnD only; a 4px movement threshold before a header drag
  claims the gesture, so header *clicks* (descend) still work.
- **Spatial rot.** Free positions drift into piles; a fit button and
  deterministic packing mitigate, but this is a garden that needs light
  tending. If it rots in practice, `readingOrder` gives us a one-call
  "tidy" (re-pack to reading order) escape hatch.
- **Secondary board tiles** render the surface a second time (read-only).
  Cheap DOM, but the world transform must be per-pane state, not global.
- **Derived sidebar order (slice 6)** changes a behavior Brian uses (board
  order drag, slice 13 of the fractal). It's last and separately droppable —
  explicit go/no-go at that slice.
- **Zoom + text.** 0.5× text is decoration, not information — accepted; the
  classifier chips and dots stay legible, and the sidebar carries the dense
  truth.
