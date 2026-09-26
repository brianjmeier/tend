# BD-07 — Shift while resizing keeps the aspect ratio

ID: BD-07
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 4
Difficulty: S
Model: Fable 5.1
Effort: low

## Problem

Shift-dragging the NE handle of a 228×103 box produced a 268×268 square that swallowed its
neighbour; shift on the group handles squares the whole selection. Resize and group gestures map
shift to `squareBox` (`pen.ts:116-123`, `:916-919`, `:935-938`, `:943-955`), which grows both sides to
the longer drag axis and never reads the original ratio.

Evidence: [desktop-resize--03-shift-resize-mid.png](../evidence/2026-09-23-audit/manipulation/desktop-resize--03-shift-resize-mid.png), [desktop-resize--04-shift-resize-after.png](../evidence/2026-09-23-audit/manipulation/desktop-resize--04-shift-resize-after.png),
[desktop-resize.webm](../evidence/2026-09-23-audit/manipulation/desktop-resize.webm), [unretained audit log](../evidence/2026-09-23-audit/README.md) ("228x103 (ratio 2.22) → 268x268").

## Outcome

Shift during a resize or group scale keeps the original width-to-height ratio, anchored at the
opposite corner; the axis with the larger projected change drives. Shift while creating a box still
makes a square.

## Acceptance criteria

- [ ] Shift-dragging the NE handle of a 228×103 box gives a box whose ratio is 2.21 ± 0.01 and whose SW
  corner has not moved. Proof: `pen.test.ts`, failing on main.
- [ ] A shift group resize keeps the selection bounds' ratio. Proof: `pen.test.ts`.
- [ ] Shift while creating a rectangle still makes a square. Proof: `pen.test.ts` (kept).
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots (desk): shift-resize of "rank".
- [ ] The PR adds BD-02's `shift-resize` scenario, ported from the audit. On main it exits non-zero with the
  fact in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof:
  the scenario's output.

## Scope and non-goals

Corners only; the board has no edge handles.

## Existing tickets

None.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR does (criterion added).
