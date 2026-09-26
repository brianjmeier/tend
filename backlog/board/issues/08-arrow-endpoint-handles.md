# BD-08 — Arrows can be re-pointed: endpoint handles and a bind-target highlight

ID: BD-08
Status: done
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-05](05-drag-renders-what-moved.md), [BD-10](10-hit-areas-in-screen-pixels.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 6
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

A selected arrow shows no endpoint handles (only waypoint squares on auto-routed arrows), so moving
an arrow to a different box means deleting and redrawing it. While drawing, the shape the arrow will
bind to is not highlighted: the preview just jumps to its centre, which makes it easy to bind to a
text label by accident (seen with "model: sol…").

The gesture model has resize, waypoint and move, but no endpoint gesture (`pen.ts:719-726`,
`:775-810`); the canvas draws waypoint handles only (`BoardCanvas.tsx:2492-2507`) and a selection
ring (`:965-977`); the line preview carries `toShape` but nothing draws it.

Evidence: [desktop-resize--08-arrow-selected.png](../evidence/2026-09-23-audit/manipulation/desktop-resize--08-arrow-selected.png), [desktop-connect--01-arrow-drag-mid.png](../evidence/2026-09-23-audit/manipulation/desktop-connect--01-arrow-drag-mid.png),
[desktop-connect--05-arrow-selected-no-endpoints.png](../evidence/2026-09-23-audit/manipulation/desktop-connect--05-arrow-selected-no-endpoints.png), [desktop-connect.webm](../evidence/2026-09-23-audit/manipulation/desktop-connect.webm),
[unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

A selected arrow or line shows a handle at each end. Dragging one moves that end with the pointer,
outlines the shape it would bind to, and on release sets `from` or `to` to that shape's id, or to
the free point over empty sheet. While drawing a new arrow or line, the shape under its end is
outlined the same way.

The details:

- **Travel.** The end stays bound until the pointer travels past the click slop in screen pixels: 3 px
  for a mouse, 10 px for a finger or pen. This is `CLICK_SLOP` through [BD-10](10-hit-areas-in-screen-pixels.md)'s
  screen-to-board conversion. A shorter press on the handle only selects.
- **Onto its own other end.** Dropping `to` on the shape that `from` is bound to (or the reverse) is
  refused: no outline is shown there, and release leaves the arrow unchanged.
- **Waypoints.** A `route: "auto"` arrow re-routes after the re-point. A hand route (`route: "hand"`, or
  absent) keeps its interior `points`, and only the moved end changes.
- **The outline.** The bind target gets a 2 px (screen) halo 3 px outside its outline, in the selection
  colour. That is [BD-40](40-distinct-board-colours.md)'s selection token once it lands, and today's
  selection stroke until then. Because the halo sits outside the shape, it reads on an accent-filled box.
- **The pen.** A pen re-points under Select until [BD-45](45-pen-keeps-its-tool.md), and with the pen's
  Lasso after it. In an ink tool the pen inks ([BD-04](04-opens-in-select.md)).

## Acceptance criteria

- [x] Dragging the `to` handle onto box B yields one `set` with `to: "B"`; onto empty sheet, `to: {x, y}`;
  the `from` handle likewise; Esc mid-drag yields no op. Proof: `pen.test.ts`.
- [x] Moving the `to` handle 2 screen px with a mouse, or 8 px with a finger, changes nothing; 4 px and
  12 px detach it; the same screen distances hold at `camera.scale` 0.5 and 2. Proof: `pen.test.ts`.
- [x] Dropping `to` on the `from` shape yields no op. A hand-routed arrow keeps its `points` after a
  re-point. Proof: `pen.test.ts`.
- [x] While an end hovers a shape there is exactly one `[data-bind-target]` element for that shape, and
  none over empty sheet or over the arrow's other end. Its stroke is 2 screen px in the selection colour,
  outside the shape's outline. Proof: `BoardCanvas.test.tsx`.
- [x] One ⌘Z reverts a re-point. Proof: `history.test.ts`.
- [x] An auto-routed arrow re-routes after a re-point. Proof: `apply-ops.test.ts`.
- [x] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk, iPad touch and iPad pen (under Select; BD-45 proves it again with the pen's Lasso),
  re-pointing "then" from "rank" to "deliver", and drawing a new arrow onto a box with the highlight
  visible.

## Scope and non-goals

Anchors stay what they are today (a shape id or a free point); no binding to a chosen point on a
shape's edge. Which shape kinds are bind targets does not change.

## Existing tickets

None.

## Defaults taken

- The end detaches after the click slop in screen px: 3 for a mouse, 10 for touch and pen.
- Dropping an end on its own other shape is refused. Making a self-loop instead is one branch.
- Hand waypoints survive a re-point.
- The halo is 2 px wide and sits 3 px out.

Each is one constant or one branch. The throwaway "8 px squares until BD-10" default is gone: BD-10 now
lands first.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Adds the interaction details: travel before detaching, dropping on the other end, hand waypoints, the outline's colour and width, and the pen. Adds a pen proof. It is now blocked by BD-10, which is ordered ahead of it.

2026-09-24 — The reviewed endpoint handles landed through PR #373, a linear replacement for #359.
Focused board/pen/history/apply-ops tests, types/dependencies, desktop/mobile builds and the
`arrow-ends` visual scenario on desktop and both emulated iPad profiles passed at its exact head.
The [BD-08 evidence](../evidence/BD-08/README.md) includes the re-point and halo proof.
