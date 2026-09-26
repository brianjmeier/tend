# BD-33 — A long flow wraps into rows so a diagram reads at Fit

ID: BD-33
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-26](26-layered-layout.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 7 (layout half)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Box labels are 12 px and the layout ignores the sheet, so any diagram past five or six nodes fits at a
zoom where the words cannot be read: the LR architecture map (04, 2378×250) is 3.2 px on desk and 1.6 px
on a phone, and the 16-node lifecycle (13, 420×2010) is 3.7 px on a phone. Blocks stack in the
diagram's direction with no wrapping (`mermaid-flowchart.ts:185-195`), and `fitCamera`
(`BoardCanvas.tsx:436-455`) can only shrink. The agent's check image is capped at 2048 px on its long
side, so the agent does not see the problem.

Evidence: [shots/04-architecture-lr.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/04-architecture-lr.desk.png), [shots/09-fanout-join-td.phone.png](../evidence/2026-09-23-audit/agent-drawings/shots/09-fanout-join-td.phone.png),
[shots/13-worker-lifecycle.desk.png](../evidence/2026-09-23-audit/agent-drawings/shots/13-worker-lifecycle.desk.png), [scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt) (pxDesk, pxIpadP and pxPhone columns).

## Outcome

When a laid-out diagram's aspect passes 3:1 either way, the helper wraps its main chain into rows,
carriage-return style. Every row reads in the diagram's direction: left to right for LR, and top to
bottom for each column of a TD diagram. The next row starts back under the first row's start. A snake
(boustrophedon) is not used, because it reverses every other row.

**The wrap edge** runs from a row's last node to the next row's first node. It is one orthogonal
connector with three segments:

1. out of the last node's side that faces the next row;
2. back along the gutter between the rows;
3. into the first node's side that faces the previous row.

It lies in the gutter, so it crosses no box and has no diagonal segment. The helper writes it as a hand
route (`route: "hand"`) with those points, so the scorecard's through and diagonal metrics do not depend
on the router. The result tells the agent that it wrapped.

## Acceptance criteria

- [ ] Fixtures 04 and 13 come out at 3:1 or less. Proof: helper tests.
- [ ] Label px at Fit on a phone sheet is ≥ 9 for fixtures with 12 nodes or fewer (todo → assertion).
  Proof: BD-23's scorecard.
- [ ] The helper's result reports the wrap. Proof: helper test.
- [ ] In fixtures 04 and 13, each wrap edge has three orthogonal segments in the gutter, and each row
  reads in the diagram's direction. The scorecard's through and diagonal counts are 0 for both fixtures
  (todo → assertion). Proof: helper test and BD-23's scorecard.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixture 04 on desk, iPad portrait and phone.

## Scope and non-goals

The agent's LR/TD choice is kept; box text size is [BD-35](35-box-label-sizes.md).

## Existing tickets

None.

## Defaults taken

- The threshold is 3:1.
- Rows are laid out carriage-return style.
- The wrap edge is a hand route through the gutter.

That is one constant and two branches.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. "A snake that keeps the reading direction" contradicted itself. Rows are now carriage-return style, and the wrap edge is specified as an orthogonal hand route through the gutter.
