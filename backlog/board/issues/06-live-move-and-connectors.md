# BD-06 — Moving and resizing show the real shape, and its arrows follow every frame

ID: BD-06
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-05](05-drag-renders-what-moved.md); [BD-10](10-hit-areas-in-screen-pixels.md) for the iPad resize proof only (a finger must grab the handle)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 2 (blocker); agent-drawings audit, finding "moving a box gives no connector feedback"
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Dragging "intake" hides the box, moves a dashed outline under the cursor, and leaves the "then"
arrow pointing at the empty old spot until release (arrow a1's x stayed 434 during the drag and
became 521 after). The same happens with a finger on iPad, on resize and group scale, and when an
agent's flowchart is tidied: dragging "Revise" leaves its three arrows behind.

Cause: `previewOf(move)` yields copies with ids `preview-<id>` (`pen.ts:975-983`); the canvas hides
the originals (`BoardCanvas.tsx:2237-2243`), draws the copies dashed (`:1058-1063`), and arrows
resolve their anchors through `paintedById`, which is built from the unmoved shapes (`:2427-2455`).

Evidence: [desktop-move--01-move-mid-drag.png](../evidence/2026-09-23-audit/manipulation/desktop-move--01-move-mid-drag.png), [desktop-connect--03-move-gate-mid.png](../evidence/2026-09-23-audit/manipulation/desktop-connect--03-move-gate-mid.png),
[desktop-resize--09-group-resize-mid.png](../evidence/2026-09-23-audit/manipulation/desktop-resize--09-group-resize-mid.png), [desktop-move.webm](../evidence/2026-09-23-audit/manipulation/desktop-move.webm) (0–4 s),
[ipad-touch.webm](../evidence/2026-09-23-audit/manipulation/ipad-touch.webm), [shots/edit-03-flowchart-decision-loop-drag1-mid.png](../evidence/2026-09-23-audit/agent-drawings/shots/edit-03-flowchart-decision-loop-drag1-mid.png),
[03-drag-edit-selectall-desk.webm](../evidence/2026-09-23-audit/agent-drawings/03-drag-edit-selectall-desk.webm), [05-touch-move-ipad.webm](../evidence/2026-09-23-audit/agent-drawings/05-touch-move-ipad.webm).

## Outcome

During a move, resize or group scale, the shapes are drawn solid in their normal style at the live
geometry. Every arrow or line anchored to a moving shape resolves against that geometry each frame.
Auto-routed arrows attached to the moving shapes re-route at most once per animation frame; no other
arrow is re-routed.

## Acceptance criteria

- [ ] Mid-drag (pointerdown and pointermove, no pointerup) the moved box's element has no
  `stroke-dasharray`, sits at the new x, and an arrow anchored to it ends on its edge. Proof:
  `BoardCanvas.test.tsx`, failing on main.
- [ ] The same holds for a corner resize and for a group resize of two boxes. Proof: `BoardCanvas.test.tsx`.
- [ ] During a drag, only auto-routed arrows attached to the moved ids are re-routed, at most once per
  frame. Proof: a routing spy in `BoardCanvas.test.tsx`.
- [ ] Creation previews (box, line, arrow), the marquee and DK-04's drop footprint stay dashed. Proof:
  a regression case in `BoardCanvas.test.tsx`.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: desk drag of "intake" with "then" following; iPad touch drag of the same box and a finger resize of "rank" by its corner; a desk
  drag of "Revise" in the agent-drawings fixture 03 with its three arrows following.
- [ ] BD-05's frame thresholds still hold for a drag on the 96-shape fixture. Proof: BD-02 timing output.
- [ ] The PR adds BD-02's `move-drag` scenario, ported from the audit. On main it exits non-zero with the
  fact in this ticket's Problem; with the change it exits 0. Both outputs are pasted here. Proof:
  the scenario's output.

## Scope and non-goals

The arrow's style on drop (an elbow turning diagonal) is [BD-29](29-one-connector-style.md); snapping
is [BD-09](09-snapping-and-guides.md).

## Existing tickets

Absorbs the live-drag half of the agent-drawings audit's "moving a box" finding. [DK-04](../../desk/issues/04-cards-are-a-drag.md)
criterion 5 (the drop footprint while dragging a card onto the board) is a regression guard here:
its footprint stays a dashed creation preview.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-02 no longer ports this ticket's audit scenario; this PR does (criterion added).

2026-09-23 — Revised after the spec review. The iPad proof now includes a finger resize, which needs BD-10's handle zones (a proof-only dependency).

2026-09-24 — The reviewed live-move code landed through PR #372, a linear replacement for #358. An
exact-head production drag passed the move budgets at 8.3 ms p95 (96 shapes) and 9.3 ms p95
(384 shapes), with zero move long tasks, on a host with load about 5.8–6.0. Desktop and both
emulated iPad `move-drag` scenarios, focused tests, types/dependencies and web builds passed.
Keep this ticket open for the literal idle-host frame capture called out by its evidence; the
384-shape release long task remains BD-59's scope.
