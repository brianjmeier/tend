# BD-24 — Every source node starts on the first rank, and a join sits below all its parents

ID: BD-24
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [ST-08](../../stations/issues/08-board-authoring-is-tends.md), [BD-23](23-drawing-scorecard.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 1 (blocker)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

The tend-board skill's own worked flowchart (tests and logs both feeding "who handles it?") draws
"tests: restarts" at the top and "logs: stays up" as the last box, with its arrow climbing back up
the right side into the diamond. The pairing skill's contradiction → resolution recipe (two claims side
by side over a question) cannot be drawn with `boardFlowchart` at all. The same misrank sends "iPad
Safari" to the bottom of fixture 05 and "agent tool call" to the far right of fixture 04.

Cause: `ranksOf` (`mermaid-flowchart.ts:121-141`) is a breadth-first search seeded one root at a time
with a global depth counter, so every later root of the same component is pushed past everything
already ranked. BFS also puts a node at its shortest distance from a root, so joins rank too high.

Evidence: [agent-image/01-guidance-sigterm-flowchart.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/01-guidance-sigterm-flowchart.agent-image.png),
[shots/01-guidance-sigterm-flowchart.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/01-guidance-sigterm-flowchart.desk.png), [agent-image/05-architecture-td.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/05-architecture-td.agent-image.png),
[shots/05-architecture-td.ipad-land.png](../evidence/2026-09-23-audit/agent-drawings/shots/05-architecture-td.ipad-land.png), [agent-image/04-architecture-lr.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/04-architecture-lr.agent-image.png); the
hand-placed version of the same content for comparison: [agent-image/02-guidance-sigterm-patch.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/02-guidance-sigterm-patch.agent-image.png).

## Outcome

Standard layering in the flowchart helper (`mermaid-flowchart.ts`; under `tend/kit` once ST-08 lands, today `examples/board-authoring/` and its copy in `examples/contexts/brian/lib/board-authoring/`): break cycles with a DFS that marks back edges; give every source rank 0;
give each node the rank one past the largest rank among its non-back incoming edges; lay out
disconnected components as their own blocks.

## Acceptance criteria

- [ ] BD-23's fixture generator (the audit's [gen.ts](../evidence/2026-09-23-audit/agent-drawings/gen.ts),
  committed under `tooling/`) is pointed at `tend/kit`'s helpers. Run on the
  helpers immediately before #313, it reproduces all 14 of their generated
  fixtures; run after, it regenerates the fixtures. Compare scores using the
  same scorer and retain the older audit-frozen scores separately as historical
  evidence. Proof: the scorecard, generator output and three-way comparison in
  the PR.
- [ ] The SIGTERM example puts "tests: restarts" and "logs: stays up" on rank 0 and "who handles it?" on
  rank 1. Proof: helper test, failing on main.
- [ ] In fixture 09 the join sits below all of its parents; the decision loop (03) and a self-loop still
  lay out. Proof: helper tests.
- [ ] The scorecard's second-root misrank count is 0 on every fixture, turned from `todo` to an assertion.
  Proof: BD-23's scorecard.
- [ ] WB-06's `flowchartSource` round-trip tests stay green. Proof: `flowchart-revision.test.ts`.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixtures 01, 04 and 05.

## Scope and non-goals

Order within a rank does not change here ([BD-26](26-layered-layout.md)).

## Existing tickets

Refines [WB-03](../../whiteboard/issues/03-mermaid-to-shapes.md) (built). It lands in the helper's new home
from [ST-08](../../stations/issues/08-board-authoring-is-tends.md) once, not in both example copies. It is
the first helper ticket after ST-08, so it also points [BD-23](23-drawing-scorecard.md)'s fixture
generator at `tend/kit`.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. BD-23 now scores committed fixtures without ST-08, so this first helper ticket points the fixture generator at `tend/kit`.

2026-09-25 — Brian selected the immediate pre-#313 helper output as the
generator's causal baseline after a three-way comparison. It reproduces 14/14
fixtures; nine geometry differences from the 2026-09-23 frozen audit predate
#313. Preserve that audit and its scorecard as historical evidence. The
causal comparison records ten worse cells for BD-28, BD-29 and BD-38.
