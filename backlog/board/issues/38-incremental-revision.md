# BD-38 — Revising a flowchart keeps the drawing's lines straight

ID: BD-38
Status: ready-for-agent
Type: bug
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-26](26-layered-layout.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding "a revision slants arrows"
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Adding "Notify subscribers" and "Ask a human" with `boardFlowchartRevise` leaves Publish → Notify about
2° slanted, the new "Ask a human" → Publish edge loops under Publish, and "yes" stays displaced. New
nodes are placed at a fresh layout's positions plus the median offset of the staying nodes
(`flowchart-revision.ts:150-165`), and a fresh layout recomputes one width for every node (`:172`).

Evidence: [agent-image/12-revised-flowchart.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/12-revised-flowchart.agent-image.png).

## Outcome

Revision is incremental: staying nodes do not move; a new node is centred on its parent's centre line
in the free slot of its rank; new edges route like the rest.

## Acceptance criteria

- [ ] In fixture 12 each added node's centre x equals its parent's, and no staying node moves. Proof:
  `flowchart-revision.test.ts`.
- [ ] WB-06's existing revision tests stay green. Proof: the same file.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixture 12.

## Scope and non-goals

No re-layout of the staying nodes.

## Existing tickets

Refines the layout half of [WB-06](../../whiteboard/issues/06-mermaid-round-trip.md) (built).

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
