# BD-25 — Boxes are sized to their own labels, with compact gaps

ID: BD-25
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-24](24-sources-on-first-rank.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 2 (sizing half)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Every box in a flowchart is as wide as the longest label (`length * 9 + 40`, at least 160,
`mermaid-flowchart.ts:172`), 90 px tall, with 70 px gaps (`:146-147`). A five-word label sits in a
247×90 slab, so the text fills 3–7 % of the box against 14–17 % for the hand-placed fixtures, and one
40-character label (fixture 10) makes every box 400 px wide.

Evidence: [agent-image/10-one-long-label.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/10-one-long-label.agent-image.png), [agent-image/13-worker-lifecycle.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/13-worker-lifecycle.agent-image.png),
[scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt) (textFill column).

## Outcome

Each node is sized from its own label with the boards package's `fitBoxToText`, at least 96×44, with
one height per rank, 56 px between ranks and 48 px between nodes in a rank.

## Acceptance criteria

- [ ] In fixture 10 only the long-label node is wide. Proof: helper test.
- [ ] No node's text overflows its box under `boxTextLines`. Proof: helper test over every fixture.
- [ ] The scorecard's text fill is ≥ 15 % on every helper fixture (todo → assertion) and every extent
  shrinks. Proof: BD-23's scorecard.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixtures 10 and 13.

## Scope and non-goals

Placement within a rank is [BD-26](26-layered-layout.md).

## Existing tickets

Closes item 1 of [WB-07](../../whiteboard/issues/07-board-helper-reuse.md) (the box-width re-derivation) by construction, as [ST-08](../../stations/issues/08-board-authoring-is-tends.md) intends.

## Defaults taken

Minimum 96×44 and gaps of 56 and 48 px, as constants.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
