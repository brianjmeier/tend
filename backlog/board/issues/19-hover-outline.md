# BD-19 — The shape under the pointer is outlined in Select

ID: BD-19
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-05](05-drag-renders-what-moved.md), [BD-10](10-hit-areas-in-screen-pixels.md), [BD-40](40-distinct-board-colours.md) (the selection token)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "no hover feedback"
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Hovering a shape under Select changes only the cursor, so which of two overlapping boxes will be
picked is invisible, and connectors give no cue at all. Shape's className carries stroke, fill and
cursor only (`BoardCanvas.tsx:1048-1064`, `:2349-2350`).

Evidence: [desktop-select.webm](../evidence/2026-09-23-audit/manipulation/desktop-select.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("cursor over intake (select tool):
move").

## Outcome

Under Select, the shape that a click would pick (BD-10's screen-pixel reach) gets a 1 px outline, drawn
just outside its own outline in [BD-40](40-distinct-board-colours.md)'s selection token. Accent is a
palette colour a box can wear, so an accent outline would vanish on an accent box; the selection token
sits outside the palette.
There is no outline for touch, during a gesture, or on a shape that is already selected.

## Acceptance criteria

- [ ] A mouse pointermove over a box renders `[data-hover-ring]` for that id, and over an arrow within
  reach, for the arrow; none for touch pointers, during a gesture, or on selected shapes. Proof:
  `BoardCanvas.test.tsx`.
- [ ] The ring uses the selection token, and on an accent-filled box its colour differs from the box's
  stroke. Proof: `BoardCanvas.test.tsx`.
- [ ] Hover changes re-render no `Shape`. Proof: BD-05's render-count harness.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): hovering across two overlapping boxes, an accent box and an arrow.

## Scope and non-goals

Mouse and pen hover only; the pen's hover mark is [BD-50](50-pencil-hover-mark.md).

## Existing tickets

None.

## Defaults taken

The ring is 1 px wide and sits just outside the shape; it is one constant.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. The ring uses BD-40's selection token, not accent, and the ticket is ordered after BD-40, which moves to P1.
