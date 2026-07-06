# TICKET-001: Spatial context canvas

**Status:** IMPLEMENTED 2026-07-06 (uncommitted, on main) — all 6 slices of
`docs/proposals/spatial-canvas.md` landed: `canvas-layout.js` core (+ mirror,
tests), pan/zoom surface replacing the grid, place drag (pointer, 4px
threshold), session-move FLIP, board-as-tile auto-split (the board never
leaves the canvas), sidebar order derived from reading order (the
tend-board-order store + context-reorder drag retired). QC'd via
qc-server + /?mock=1; npm test 525 green. Deviation from the proposal's
prototype: no dot-grid background (the design ratchet tombstones gradients —
the surface stays flat).
**Label:** P0
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Replace the static card grid with a real spatial canvas. The visual aspect is
the stated reason the frontend exists ("Users need to be able to see the groups
of agents and what they are doing so the canvas idea is kept from Terrarium").
Today the board is a responsive CSS grid of context cards — the Terrarium
`WorkflowCanvas.tsx` was listed as reference-only and never ported.

## Context

- `app/index.html` board is `<section id="context-grid">`; `app/styles.css:789`
  is `grid-template-columns: repeat(auto-fit, minmax(300px, 1fr))`.
- `app/main.js` `renderBoard()` just `replaceChildren`s cards. There is no
  pan/zoom, node positioning, or spatial layout — the only "drag" is file-drop
  for uploads.
- The app is intentionally no-build (vendored JS, `frontendDist ../app`), so any
  canvas library must be vendored and git-tracked, or hand-rolled.

## Acceptance criteria

- [ ] Contexts render as places on a pannable (and ideally zoomable) surface, not
      a flow grid.
- [ ] Agent sessions are visible *inside* their context, conveying grouping.
- [ ] Moving a session between contexts (ticket runtime already supports
      `sessions` move) is a visible gesture/animation on the canvas.
- [ ] Layout positions persist across reloads (per-context/session coordinates in
      app state or local storage).
- [ ] Works in the no-build constraint (vendored + tracked assets).
- [ ] Keyboard/click parity: entering a session from the canvas still focuses the
      Pi terminal.

## Notes

- Pairs tightly with ticket 002 (live activity). The canvas is the *where*; 002
  is the *what they're doing*.
- Consider whether the focused-session terminal view overlays the canvas or
  replaces it (current behavior hides the board while focused).
