# BD-48 — Paths keep the pen's pressure per point

ID: BD-48
Status: wontfix
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, Apple Pencil and ink, finding 3 (model half); direct-manipulation audit, finding 9 (width half)
Difficulty: M
Model: Opus 5.5
Effort: high

## Question for Brian

How should a path keep pressure? Options:

1. **Points gain an optional `p` (0–1)**, so a point is `{x, y, p?}`.
2. **A parallel optional `pressures: number[]`** of the same length as `points` (Excalidraw's layout).
3. **No wire change**: keep one width per stroke and vary the rendered width only by speed.

Each of options 1 and 2 adds a field that is stored on every board, validated by the daemon, drawn by
the SVG image and carried in agents' reads, so it cannot be quietly reversed. The recommendation is
option 1, because the pressure stays with its point through simplification and never falls out of
step with the points array.

## Problem

The board stores one `width` per path (`packages/boards/src/board-geometry.ts:109-113`; default 1.25,
maximum 8, `:147-148`), and the pen's pressure is averaged into it (`PressureSum`,
`BoardCanvas.tsx:493-523`; the width at pen-up, `:2200-2206`). A feather-light to full-pressure ramp
comes out as a uniform 1.31 px line, a light stroke (0.15) becomes 0.5 px and vanishes against the dot
grid, and tilt is ignored.

Evidence: [pen-pressure.png](../evidence/2026-09-23-audit/pencil/pen-pressure.png), [pen-pressure.webm](../evidence/2026-09-23-audit/pencil/pen-pressure.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("pressure stroke
0.1→0.9 … 1.5px").

## Outcome

Under option 1: each sample's pressure (to two decimals) is captured and kept through `simplifyPath`;
the daemon accepts and bounds it; old paths without `p` render as today; `width` stays the base size.

## Acceptance criteria

- [ ] A point with `p` in [0, 1] decodes; any other `p` refuses. Proof: a `board-geometry` test and a
  `session-boards` round-trip test.
- [ ] `simplifyPath` keeps each kept point's `p`. Proof: `pen.test.ts`.
- [ ] A 2 000-point path with pressure stays within the board's byte bound. Proof: a `session-boards` test.
- [ ] The rendering is proven by [BD-49](49-variable-width-ink.md).

## Scope and non-goals

Tilt is not stored.

## Existing tickets

None.

## Defaults taken

None: this waits for Brian's answer.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Brian decided: **no per-point pressure for now** (option 3). One width per stroke, varied only by speed; no wire change. Reopen if the ink work shows it is needed.
