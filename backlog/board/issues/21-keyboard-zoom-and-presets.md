# BD-21 — Keyboard zoom, and zoom presets that keep the view's centre

ID: BD-21
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding "missing table-stakes commands" (zoom)
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

⌘=, ⌘−, = and − do not zoom. The zoom menu's 50 % and 200 % presets change the scale only
(`moveCamera`, `BoardCanvas.tsx:2364-2369`), so the view jumps away from what was centred.

Evidence: [desktop-zoom--02-zoom-menu-200.png](../evidence/2026-09-23-audit/manipulation/desktop-zoom--02-zoom-menu-200.png), [desktop-zoom.webm](../evidence/2026-09-23-audit/manipulation/desktop-zoom.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md)
("zoom menu 200% → point at viewport centre moved … JUMPS").

## Outcome

⌘= and ⌘− zoom by 1.2× about the view centre and never reach the browser's page zoom. The presets zoom
about the view centre with the same math the wheel uses.

## Acceptance criteria

- [ ] ⌘= and ⌘− map to zoom in and out and call `preventDefault`. Proof: `sheet-keys.test.ts`.
- [ ] A zoom about the centre keeps the board point under the view centre within 0.5 px, for the keys and
  each preset. Proof: a camera unit test (`use-board-zoom` or the canvas helper).
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): ⌘= twice, then the 50 % preset; the centred box stays centred.

## Scope and non-goals

Plain = and − stay free.

## Existing tickets

None.

## Defaults taken

⌘ only; plain = and − are not bound. One mapping each.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
