# BD-37 — `subgraph … end` draws a titled frame around its nodes

ID: BD-37
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-30](30-lenient-mermaid.md), [BD-26](26-layered-layout.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 5 (subgraph)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

`subgraph` refuses, although the guidance itself recommends a grouping rectangle with a caption for
exactly what a subgraph says.

## Outcome

`subgraph X[title] … end` becomes a rectangle behind its members plus a caption; the layout keeps the
members together within their ranks; a nested subgraph refuses with a message that says so.

## Acceptance criteria

- [ ] A subgraph's frame encloses exactly its members, and no other node overlaps it. Proof: helper test.
- [ ] WB-06's read-back spells the subgraph again. Proof: `flowchart-revision.test.ts`.
- [ ] A new scorecard fixture with a subgraph scores `through` 0. Proof: BD-23's scorecard.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: the new fixture.

## Scope and non-goals

No nested subgraphs and no subgraph direction overrides.

## Existing tickets

If Brian picks stored groups in [BD-22](22-groups.md), the members also get the group id.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).
