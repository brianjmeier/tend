# BD-09 — Snapping and alignment guides when moving, resizing and creating

ID: BD-09
Status: done
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-06](06-live-move-and-connectors.md), [BD-10](10-hit-areas-in-screen-pixels.md) (the screen-pixel conversion)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 5
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Dragging "intake" to within 3 px of "rank"'s top edge shows no guide and drops it 3 px off. Nothing
snaps to other shapes' edges or centres; resize handles and new boxes land on arbitrary sub-pixel
coordinates. `moveOp` and `nudgeOps` add the raw delta (`pen.ts:440-491`), `penMove` has no snap step
(`:815-849`), and the canvas has no guide layer.

Evidence: [desktop-move--03-near-aligned-mid.png](../evidence/2026-09-23-audit/manipulation/desktop-move--03-near-aligned-mid.png), [desktop-move.webm](../evidence/2026-09-23-audit/manipulation/desktop-move.webm) (5–9 s),
[unretained audit log](../evidence/2026-09-23-audit/README.md) ("alignment guides during near-aligned drag: 0").

## Outcome

Moving, resizing or creating a box snaps to other shapes' left, centre and right lines and their top,
middle and bottom lines when within 6 screen px. Thin accent guide lines show while snapped. Holding
⌘ (Ctrl off macOS) bypasses snapping.

## Acceptance criteria

- [x] A pure snap function (in `pen.ts` or a new `snap.ts`) takes the moving bounds, the other shapes and
  `camera.scale`, and returns the snapped delta plus guide segments. It excludes the moving shapes,
  uses a threshold of 6 screen px through [BD-10](10-hit-areas-in-screen-pixels.md)'s conversion (6 / scale board units), and prefers the nearest candidate per axis. Proof: unit
  tests in `pen.test.ts` or `snap.test.ts`.
- [x] Dragging within the threshold renders `[data-snap-guide]` lines, and the committed op is exactly
  aligned; with ⌘/Ctrl held there are no guides and the position is raw. Proof: `BoardCanvas.test.tsx`.
- [x] A resize handle snaps its moving edge, and a new box snaps its corners. Proof: `pen.test.ts`.
- [x] Candidate search keeps BD-05's frame thresholds on the 96-shape fixture. Proof: BD-02 timing output.
- [x] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk and iPad touch, aligning "intake" with "rank"'s top edge.

## Scope and non-goals

Not in this ticket: equal-spacing guides, grid snapping, snapping arrow waypoints. Each is filed later
only if Brian asks for it.

## Existing tickets

None.

## Defaults taken

Snapping is always on and ⌘/Ctrl bypasses it (Figma's convention; tldraw's is the reverse). The
threshold is 6 screen px. Both are single constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. The snap threshold uses BD-10's screen-pixel conversion, and BD-10 is now a blocker.

2026-09-24 — The reviewed snapping and guides landed through PR #374, a linear replacement for
#360. Focused snap/board tests, types/dependencies, desktop/mobile builds and the exact-head
`snap-align` scenario on desktop and both emulated iPad profiles passed. Production drag p95 was
9.4 ms at 96 shapes and 9.2 ms at 384, with zero move long tasks. The [BD-09 evidence](../evidence/BD-09/README.md)
holds the before/after visual proof.
