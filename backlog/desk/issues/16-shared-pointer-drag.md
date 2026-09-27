# DK-16 — One `usePointerDrag` for the hand-rolled pointer gestures

ID: DK-16
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-01](01-peer-regions.md) "Left for later" (closing proof row #16); the 2026-09-23 desk gap pass on `claude/close-gaps-desk`
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

DK-01 left a shared pointer-drag hook for later, and no ticket carried it
([closing proof](../../closing-proof-2026-09-23.md), DK-01 row #16: "NOT DONE, no home"). The
2026-09-23 gap pass counted five `pointerdown` → window `pointermove`/`pointerup` → cleanup blocks,
each dropping something different: the `pointerId` check, `pointercancel`, Escape, or the
`button !== 0` guard.

- `packages/kit/src/regions.tsx`: the divider and the rail stub
- `packages/renderer/src/shell/PaneTree.tsx`
- `packages/renderer/src/sheet/SheetSplit.tsx`
- `packages/renderer/src/shell/Shell.tsx`

## Outcome

One kit hook carries the most complete semantics (today the regions divider's), and every site
uses it.

## Acceptance criteria

- [ ] One hook in `packages/kit`; the five call sites use it.
- [ ] Every site's existing gesture tests still pass, including DK-01's stub drag-out and DK-06's
  stub-drag-up tests added on `claude/close-gaps-desk`.
- [ ] No site loses `pointerId`, `pointercancel` or Escape handling.
- [ ] A cancelled drag never commits a layout (a test per site, or one kit test the sites share).

## Comments
