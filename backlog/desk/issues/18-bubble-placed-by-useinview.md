# DK-18 — The selection bubble is placed by the kit's `useInView`, not a second placement rule

ID: DK-18
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-desk`, which adds `bubblePlace` and `anchorFor`)
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-03](03-file-surface.md) review skip (closing proof row #16); the 2026-09-23 desk gap pass
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

The 2026-09-10 DK-03 review skipped routing the bubble through `useInView` "in its own change",
and no ticket carried it ([closing proof](../../closing-proof-2026-09-23.md), DK-03 row #16). The
2026-09-23 gap pass made it sharper: `bubblePlace` in `packages/kit/src/file-editor.tsx` is now a
second, weaker copy of the placement the kit's `useInView` (`overlays.tsx`) does for every other
floating element.

## Outcome

One placement rule in the kit. The bubble hangs from the selection's first and last line blocks
through `useInView` and keeps DK-03's rule: it covers none of the selected text; it sits over the
first line when the selection ended low and under the last when it ended high; a side without room
gives way; it takes the box's edge when the selection fills the box.

## Acceptance criteria

- [ ] `bubblePlace` is deleted or reduced to reading the geometry; `useInView` resolves the anchor,
  with the selection's two blocks as its anchor rect.
- [ ] The `anchorFor` tests ("the bubble's anchor, read off the view") and the `bubblePlace` cases
  in `file-editor.test.tsx` carry over as tests of the shared rule, so no case of DK-03's rule is
  lost.
- [ ] The stage stays the bubble's containing block (the test "the bubble's containing block is the
  editor's own box" keeps passing).
- [ ] The DK-03 evidence frames are re-shot, and the bubble stands where it did.
- [ ] `overlays.tsx` is reshaped in its own commit, with its existing tests green.

## Comments
