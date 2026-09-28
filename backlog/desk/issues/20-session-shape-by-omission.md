# DK-20 — Derive the authored session shape from the wire session by omission

ID: DK-20
Status: ready-for-agent
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-desk`, which strips `boards` and adds `conversation.drawing`)
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-08](08-the-desk-remembers.md) Comments ("worth a ticket"), closing proof row #10; the 2026-09-23 desk gap pass
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

`RegionProps.sessions[]` in `packages/kit/src/view.tsx` is a hand-typed narrowing of
`TendBoardSession`, and `regionPropsOf` in `packages/renderer/src/contexts/RegionView.tsx` retypes
it field by field. Every fact a desk needs is added in four places and two decoders, and the copies
drift. DK-08 said this was "worth a ticket" and none was filed
([closing proof](../../closing-proof-2026-09-23.md), DK-08 row #10: "NOT DONE, no home").

The 2026-09-23 gap pass found the drift live: `boards` was crossing to authored views at runtime
under a type that did not name it. That pass stripped `boards` and added `conversation.drawing`.

## Outcome

One authored shape, derived from the wire shape by naming what is withheld (`credential`, `launch`,
`boards`, …) and what is added (`drawing`), so the two cannot disagree.

## Acceptance criteria

- [ ] `RegionProps.sessions` is expressed as `Omit`/`Pick` over `TendBoardSession` plus the added
  facts, and the withheld fields are listed in one place.
- [ ] `regionPropsOf` builds from that same list instead of retyping fields.
- [ ] `RegionView.test.tsx` "the view receives the whole region as §8 props" and "a session holding
  a drawing says so as one fact — and hands over none of the geometry" still pass.
- [ ] A test asserts that the withheld fields never reach an authored view.
- [ ] No authored example view changes.

## Comments
