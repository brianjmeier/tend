# BD-27 — Edge labels stay on their arrow and clear of each other

ID: BD-27
Status: ready-for-agent
Type: bug
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-23](23-drawing-scorecard.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 4
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Decision labels get thrown away from their arrow. "yes" for Valid? → Publish lands under the Publish
box with a dotted leader running through it (03); "no" in fixture 14 sits above the diamond; "yes" in
the lifecycle (13) floats above "spawn worker" with a leader through four boxes. In the options fan
(06), "portable" and "native" land on the same spot and print as "|native|e". The reader cannot tell
which branch is which, which is the whole point of a decision.

Cause (`packages/boards/src/board-layout.ts`): another arrow's route counts as obstacle rectangles, one
axis-aligned bounding box per segment of the unclipped centre-to-centre route (`:88-99`). A diagonal's
bounding box is huge, so every nearby position collides. Candidates vary only y at a fixed x
(`:101-104`), and placed labels are not obstacles. Measured with [label.ts](../evidence/2026-09-23-audit/agent-drawings/label.ts): fixture 14's "no" has
its midpoint at y 125 and is placed at −13 (118 with other arrows ignored); fixture 03's "yes" is at 285
and is placed at 423 (278).

Evidence: [agent-image/03-flowchart-decision-loop.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/03-flowchart-decision-loop.agent-image.png),
[shots/03-flowchart-decision-loop.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/03-flowchart-decision-loop.desk.png), [shots/03-flowchart-decision-loop.phone.png](../evidence/2026-09-23-audit/agent-drawings/shots/03-flowchart-decision-loop.phone.png),
[agent-image/14-two-diagrams.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/14-two-diagrams.agent-image.png), [agent-image/13-worker-lifecycle.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/13-worker-lifecycle.agent-image.png),
[agent-image/06-comparison-options.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/06-comparison-options.agent-image.png), [shots/06-comparison-options.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/06-comparison-options.desk.png),
[agent-image/11-beside-user-drawing.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/11-beside-user-drawing.agent-image.png).

## Outcome

Candidates are tested by point-to-segment distance against other routes, not segment bounding boxes.
Positions along the arrow's own route (t = 0.5, 0.35, 0.65, and near the source for an edge that leaves
a diamond) are tried before any sideways move. Each placed label becomes an obstacle for the next.
A leader never crosses a box: when nothing is clear, the label stays on its shaft with its knockout.

## Acceptance criteria

- [ ] Fixture 14's "no" and fixture 03's "yes" are within 12 px of their own routes. Proof:
  `board-layout.test.ts`, failing on main.
- [ ] No two labels overlap in fixture 06, and no leader intersects a box in any fixture. Proof:
  `board-layout.test.ts` over the fixtures.
- [ ] The canvas and the SVG image place each label at the same rect, both from `boardArrowLabel`. Proof:
  `board-svg.test.ts`. The glyphs inside the rects match only once [BD-34](34-real-glyph-widths.md) gives
  both renderers one font; the rects match now.
- [ ] The scorecard's leaders and label overlaps are 0 (todo → assertion). Proof: BD-23's scorecard.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixtures 03, 06 and 14, desk and phone.

## Scope and non-goals

Reserving label space inside the layout (dagre's label nodes) is not in this ticket.

## Existing tickets

None. The change is only in `packages/boards`, and [BD-23](23-drawing-scorecard.md) scores the committed
fixtures without ST-08, so this ticket starts as soon as BD-23 lands.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. No longer waits for ST-08 through BD-23. "Identically" now means the same label rects; identical glyphs are BD-34's job.
