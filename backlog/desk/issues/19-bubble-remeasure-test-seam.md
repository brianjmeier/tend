# DK-19 — A test seam for the bubble's re-measure when the editor's box changes

ID: DK-19
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-desk`)
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-03](03-file-surface.md) criterion 3, the 2026-09-23 desk gap pass and its review
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

The 2026-09-23 gap pass fixed DK-03's bubble covering the selection
([closing proof](../../closing-proof-2026-09-23.md), DK-03 row #3). Part of that fix hangs the
bubble again on `update.geometryChanged` (a divider dragged, or a region tucked beside the editor,
re-wraps the lines). Only the `dk-01-file-dominant` frame proves it. CodeMirror reports no geometry
in happy-dom (`coordsAtPos` is null), so no test fails if that branch is removed. The selection-set
branch and the drag-hide are proved.

## Outcome

A behaviour test proves the re-measure.

## Acceptance criteria

- [ ] Either the `CodeMirrorHost` measure path takes an injectable measurer (the `MeasuredView`
  slice `anchorFor` already reads), or the test drives a real `geometryChanged` update (a
  browser-run test under `tooling/visual`). Use whichever keeps product code honest. No mocks, no
  fake timers.
- [ ] A test resizes the editor's container with a selection standing and asserts that the bubble's
  `style` moved to the new place. Removing the `geometryChanged` branch fails it.
- [ ] If the seam allows it cheaply, the same test covers DK-01's divider-drag path at the desk
  level in `worker-desk.test.tsx`.

## Comments
