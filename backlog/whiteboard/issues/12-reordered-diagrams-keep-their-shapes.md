# WB-12 — Reordering diagrams in a multi-diagram source keeps their shapes

ID: WB-12
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Whiteboard](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [WB-06](06-mermaid-round-trip.md) "Left open" (closing proof row #14: "OPEN, no home")
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

WB-06's "Left open" section says: "A namespace held by several diagrams re-indexes nothing: the
source's diagram order is the index order, so reordering diagrams in the source moves their
contents between indices and reads as removals and additions." So when an agent swaps two diagrams
in the source it sends to `boardFlowchartRevise`, both diagrams are removed and redrawn. Every
hand-moved position, colour, link and route on them is lost. No ticket carries this, and Brian has
not accepted it as designed ([closing proof](../../closing-proof-2026-09-23.md), WB-06 row #14).

## Outcome

Brian decides, and one of two things follows:

- The limitation is accepted as designed. WB-06's "Left open" says so with his words, the skill
  tells agents that reordering diagrams redraws them, and this ticket closes as `wontfix`.
- Or `reviseFlowchart` matches a diagram in the new source to the one it was (for example by its
  node-ID set). A reorder then moves no shapes and keeps their hand edits.

## Acceptance criteria

- [ ] Brian accepts the limitation or asks for the fix (why this is `needs-triage`).
- [ ] If fixed: a `flowchart-revision.test.ts` case swaps two diagrams in a source whose shapes
  carry hand edits, and the patch is empty (or holds only the real differences), with every hand
  edit kept.
- [ ] If fixed: the byte-identical copy under `examples/contexts/brian/lib/board-authoring/` is
  updated (`copies.test.ts` green), and `board-actions.test.ts` covers the action path.
- [ ] If accepted: the `tend-board` skill and `workers/board-guidance.ts` say in one line that
  reordering diagrams redraws them.

## Comments
