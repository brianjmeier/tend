# BD-50 — Pencil hover shows the ink's colour and width, or the eraser's reach

ID: BD-50
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding "hover mark is a fixed 8 px grey dot"
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Hovering the Pencil shows a small grey dot, and only for the pencil and smart tools
(`BoardCanvas.tsx:1469-1485`, `:2140-2143`, `:2509-2513`: `size-2 rounded-full bg-ink/40`). It does not
show the ink's colour, its width at the current zoom, or the eraser's radius, so the user cannot aim
before touching.

Evidence: [pen-hover.png](../evidence/2026-09-23-audit/pencil/pen-hover.png), [ipad-pen--01-pen-hover.png](../evidence/2026-09-23-audit/manipulation/ipad-pen--01-pen-hover.png).

## Outcome

The hover mark is a circle whose diameter is the ink width times the zoom (at least 4 px), filled with
the palette colour; the eraser shows a ring of its reach; Select and Lasso show a small dot. The mark
hides on `pointerleave` and while the pen is down, and stays imperative (no React state).

## Acceptance criteria

- [ ] A pen pointermove with `buttons` 0 sizes and colours the mark per tool, and at 2× zoom the size
  doubles. Proof: `BoardCanvas.test.tsx`.
- [ ] Hover moves re-render nothing. Proof: BD-05's render-count harness.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure and tilt) on iPad landscape and portrait, video and screenshots (hovering with buttons 0). Device proof on Brian's iPad in Safari is recorded by [BD-52](52-pencil-probe-runs.md).

## Scope and non-goals

Mouse hover is [BD-19](19-hover-outline.md).

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Device proof moves to BD-52 (the runs, split from BD-42).
