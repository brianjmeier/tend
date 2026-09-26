# BD-10 — Hit areas are measured in screen pixels, and handles are finger-sized

ID: BD-10
Status: done
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 7
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

Hit reach is a constant in board units: `LINE_REACH = 6`, `TEXT_REACH = 3` (`pen.ts:86-89`,
`:172-177`), never divided by `camera.scale`. At 44 % zoom an arrow is hittable only within 2 screen
px. Resize handles are 7×7 px at every zoom and on iPad (`HANDLE_PX` 3.5, `BoardCanvas.tsx:172`,
`:2244`, `:2481-2491`), and a finger 10 px outside a handle drops the selection instead of resizing.

Evidence: [desktop-hit--01-zoomed-out.png](../evidence/2026-09-23-audit/manipulation/desktop-hit--01-zoomed-out.png), [desktop-hit.webm](../evidence/2026-09-23-audit/manipulation/desktop-hit.webm),
[ipad-touch--04-handle-miss.png](../evidence/2026-09-23-audit/manipulation/ipad-touch--04-handle-miss.png), [unretained audit log](../evidence/2026-09-23-audit/README.md), [unretained audit log](../evidence/2026-09-23-audit/README.md).

## Outcome

Hit reach is measured in screen pixels: 6 px for a mouse and 12 px for a finger or pen. One helper
converts screen pixels to board units at the current `camera.scale`. [BD-08](08-arrow-endpoint-handles.md)'s
slop and [BD-09](09-snapping-and-guides.md)'s snap threshold use the same helper.

Every handle is drawn at 7 px for a mouse and 12 px for touch and pen, so the person can see what they
can grab; Freeform and tldraw draw larger handles on touch. Each handle also carries an invisible hit
zone: 24 px for a mouse, and 44 px for touch and pen. Handle size follows the last pointer type that
touched the sheet, and the first render uses `(pointer: coarse)`.

## Acceptance criteria

- [x] At `camera.scale` 0.44, `hitShape` with a mouse reach hits an arrow 5 screen px away; at scale 2
  it misses at 7 screen px. Proof: `pen.test.ts`, failing on main.
- [x] The helper turns 6 screen px into 12 board units at `camera.scale` 0.5. Proof: `pen.test.ts`.
- [x] After a touch or pen pointerdown the visible handle squares are 12 px; after a mouse pointerdown they
  are 7 px; the first render follows `(pointer: coarse)`. Proof: `BoardCanvas.test.tsx`.
- [x] Each resize, waypoint and endpoint handle has a transparent hit rect with the same `data-handle`,
  at least 24 px for mouse and 44 px for touch. Proof: `BoardCanvas.test.tsx`.
- [x] A touch 10 px outside a handle's visible square starts a resize. Proof: `BoardTouch.test.tsx`.
- [x] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk at 44 % clicking an arrow 5 px off its line; iPad touch resizing with a finger just
  outside the handle.

## Scope and non-goals

The selection island's own targets are [BD-20](20-island-touch-and-placement.md).

## Existing tickets

None.

## Defaults taken

- Reach is 6 px for a mouse and 12 px for touch and pen.
- Handles are drawn at 7 px for a mouse and 12 px for touch and pen.
- Handle hit zones are 24 px for a mouse and 44 px for touch and pen.

All are constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. It is ordered next to BD-03, BD-04 and BD-07, because BD-08, BD-09 and BD-06's iPad proof need its conversion. It now also sets a larger visible handle on touch and pen (12 px), besides the hit zone, and it owns the one screen-to-board helper.

2026-09-24 — The reviewed fix landed through PR #371, a linear replacement for #348. Exact-head
BoardCanvas/BoardTouch/pen tests, types/dependencies, desktop/mobile builds and Chromium hit-area
proof on desktop and both emulated iPad profiles passed. The final code includes the full 44 px
outward touch zones and keeps a tiny selected box movable beneath them.
