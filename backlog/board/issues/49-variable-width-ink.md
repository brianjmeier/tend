# BD-49 — Ink renders as a smooth, variable-width outline on the canvas and in the agent's image

ID: BD-49
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-43](43-wet-ink-layer.md); the pressure half also by [BD-48](48-pressure-per-point.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, findings 3 (render half) and 9 (smoothing)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Ink goes from samples straight to a `<polyline>` (`BoardCanvas.tsx:1190-1193`; `board-svg.ts:213`,
`:283`), with only jitter removal: `simplifyPath` keeps points 2 units apart and thins evenly past 2 000
points (`pen.ts:221-230`). Zoomed in, handwriting shows a corner at every sample. The smoothing routine
exists (`smoothBoardPoints`, `board-geometry.ts:153-172`) but only the smart pencil's curves use it.
Light strokes vanish.

Evidence: [portrait-ink.png](../evidence/2026-09-23-audit/pencil/portrait-ink.png), [portrait-ink-zoomed.png](../evidence/2026-09-23-audit/pencil/portrait-ink-zoomed.png) (366 %: corners on the sine),
[portrait.webm](../evidence/2026-09-23-audit/pencil/portrait.webm), [stream.png](../evidence/2026-09-23-audit/pencil/stream.png).

## Outcome

One outline function in `packages/boards` (perfect-freehand style: thinning from pressure, or from speed
when a path has no pressure, streamlining and tapered ends) turns a path into a filled outline. The
canvas, the wet layer and the SVG image all draw it. Douglas–Peucker (0.5 unit) replaces even thinning,
and a width floor of 0.75 px at 100 % keeps light strokes visible.

## Acceptance criteria

- [ ] A straight line at constant pressure gives a symmetric outline of the base width; a pressure ramp
  widens monotonically. Proof: a unit test beside the outline function.
- [ ] The canvas and the SVG image produce the same `d` for a fixture path. Proof: `board-svg.test.ts` and
  `BoardCanvas.test.tsx`.
- [ ] While inking, the wet layer outlines only the tail that streamlining and tapering can still move
  (the last 32 samples) and appends it to a cached outline of the rest. The whole path is outlined once,
  at pen-up. Proof: a call-count case in `BoardCanvas.test.tsx`: on a 1 000-sample stroke, the outline
  function sees at most 32 points per frame.
- [ ] BD-43's frame proof is re-run after this change: `--prod`, iPad landscape, the 134-shape board,
  120 Hz and 240 Hz pen streams. At 120 Hz, p95 event-to-DOM stays at 16.7 ms or less, with no long task
  over 50 ms; the 240 Hz numbers are recorded beside BD-43's. Proof: BD-02 timing output.
- [ ] Simplifying a 480-sample sine keeps the shape within 0.5 units using fewer points than even
  thinning. Proof: `pen.test.ts`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) pen scenario (CDP `pointerType: "pen"` with pressure and tilt) on iPad landscape and portrait, video and screenshots: handwriting and a pressure ramp; a 366 % screenshot with no visible corners; the agent image
  of the same board. Device proof on Brian's iPad in Safari is recorded by [BD-52](52-pencil-probe-runs.md).

## Scope and non-goals

No texture or brushes, and no tilt shading.

## Existing tickets

None.

## Defaults taken

- The outline is hand-rolled in `packages/boards` with no new dependency. If perfect-freehand (MIT) is
  ported, its licence notice goes with it.
- The wet tail is the last 32 samples, as a constant.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Adds a frame criterion (BD-43's 16.7 ms p95, re-run after this change), and caps the wet outline's cost at the tail rather than the whole path. Device proof moves to BD-52.
