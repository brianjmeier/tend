# BD-31 — "Beside" avoids every shape on the board, ink included

ID: BD-31
Status: ready-for-agent
Type: bug
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [ST-08](../../stations/issues/08-board-authoring-is-tends.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 6
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Brian had sketched a box, an ellipse and a freehand zig-zag. An agent placed a flowchart to the right
of his box, exactly as the guidance says, and the "idea" box landed on the scribble, whose stroke the
filled box then hid. Free text, file cards and arrow routes are ignored the same way.

Cause: the free-space search keeps only rect, ellipse and diamond bounds (`mermaid-flowchart.ts:162-163`,
`:324`) and pushes only along the diagram's own direction (`:153-161`); the placement helper considers
only the anchor. `boardShapeBounds` in `packages/boards` already measures text and file cards.

Evidence: [agent-image/11-beside-user-drawing.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/11-beside-user-drawing.agent-image.png), [shots/11-beside-user-drawing.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/11-beside-user-drawing.desk.png).

## Outcome

Occupied space counts every shape: `boardShapeBounds` for boxes, text and file cards, each path's
bounding box, and each arrow's rendered route. The search tries right, below, left and above the
anchor for the nearest clear rectangle plus the gap.

## Acceptance criteria

- [ ] In fixture 11 the placed diagram's extent overlaps no existing shape's bounds. Proof: a helper test
  (`relative-placement.test.ts` or `mermaid-flowchart.test.ts`), failing on main.
- [ ] Text and file cards are obstacles; the result is deterministic. Proof: helper tests.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixture 11.

## Scope and non-goals

Placement stays one-time geometry; nothing is kept as a constraint.

## Existing tickets

Improves what [WB-02](../../whiteboard/issues/02-relative-placement.md) (reopened) and [WB-11](../../whiteboard/issues/11-agents-find-board-placement.md) ask agents to find: the placement helper must land
well before it is worth finding. Uses `boardShapeBounds` directly, which [ST-08](../../stations/issues/08-board-authoring-is-tends.md) allows.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-24 — The reviewed obstacle-aware placement code landed through PR
#379, a linear replacement for #310. Fixture 11 regenerates to identical
committed JSON and agent-image PNG; exact-head desktop and both emulated iPad
browser captures show the diagram clear of the person's scribble at Fit.
A red-first shelf-and-column case found that a one-axis search skipped a closer
clear rectangle; the two-axis candidate search now chooses it. Keep this
ticket open until the outcome's unqualified nearest-clear claim is either
proved for arbitrary diagonal arrow obstacles or narrowed explicitly: global
continuous optimality is not established by the current candidate search.
