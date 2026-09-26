# BD-26 — Parents sit centred over their children, and crossings are reduced

ID: BD-26
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-25](25-boxes-sized-to-labels.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 2 (blocker, ordering half)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

`layoutBoxes` is a grid placer: each node takes the next free slot on its rank and x is
`lane * (width + gap)` (`mermaid-flowchart.ts:176-183`). There is no ordering phase and no coordinate
assignment, so rank 0 is packed hard left, parents sit over their first child, and arrows cross that
did not need to (fixture 05 has 3 crossings). The fan-out and join (09) comes out lopsided.

Evidence: [agent-image/09-fanout-join-td.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/09-fanout-join-td.agent-image.png), [shots/09-fanout-join-td.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/09-fanout-join-td.desk.png),
[agent-image/05-architecture-td.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/05-architecture-td.agent-image.png), [scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt).

## Outcome

After BD-24's ranking, a layered (Sugiyama) layout: dummy nodes for edges that span several ranks, four
to eight barycenter sweeps to order each rank, then a coordinate assignment that centres parents over
their children. LR is the same layout transposed. The same source always gives the same geometry.

## Acceptance criteria

- [ ] Fixture 05 has at most 1 crossing and fixture 09's "plan the release" is centred over its fan
  (within 1 px of the children's span centre). Proof: helper tests.
- [ ] No edge runs through a box, because long edges get dummy slots. Proof: the scorecard's `through`
  metric is 0 on every fixture.
- [ ] Laying out the same source twice gives identical shapes. Proof: helper test.
- [ ] A 40-node diagram lays out within a fixed iteration budget. Proof: an iteration-count assertion; no
  wall-clock test.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixtures 05 and 09.

## Scope and non-goals

Labels reserve no space in the layout yet ([BD-27](27-edge-labels-on-their-arrow.md) places them after).

## Existing tickets

Refines [WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md); [BD-38](38-incremental-revision.md) builds the revision layout on it.

## Defaults taken

Hand-rolled, with no new dependency (`@dagrejs/dagre` would be one, and task agents may not add
dependencies). The layout is one module, so it can be swapped for dagre later if Brian wants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
