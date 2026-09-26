# BD-28 — Arrows spread along a side and never share a trunk

ID: BD-28
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-23](23-drawing-scorecard.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 3 (ports and overlap half)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

In the fan-out (09), the three right-hand children are fed from one horizontal bus and joined back on
another, so you cannot tell which arrow goes where (15 overlapping collinear segments). In the
lifecycle (13) all three "no" back-edges run up one shared trunk. Two arrows in opposite directions
between "context code" and "GitHub" (05) draw as one double-headed line. Every arrow into a side lands
on that side's midpoint.

Cause (`packages/boards/src/board-route.ts`): four ports at side midpoints (`:108-113`); the step cost
prices boxes and crossings but not running along another arrow (`:336-341`); arrows are routed one by
one in stack order with no nudging pass (`:410-423`).

Evidence: [agent-image/09-fanout-join-td.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/09-fanout-join-td.agent-image.png), [agent-image/13-worker-lifecycle.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/13-worker-lifecycle.agent-image.png),
[agent-image/06-comparison-options.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/06-comparison-options.agent-image.png), [agent-image/05-architecture-td.agent-image.png](../evidence/2026-09-23-audit/agent-drawings/agent-image/05-architecture-td.agent-image.png),
[scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt) (shared column).

## Outcome

Ports are spread along a side in proportion to the arrows using it, ordered by the angle to the far
end. A step that runs collinear within 4 px of an existing segment costs extra. A final nudging pass
separates parallel channels by 8 px, and opposite-direction pairs are offset.

## Acceptance criteria

- [ ] Three arrows into one side land at three distinct points, ordered so they do not cross. Proof:
  `board-route.test.ts`.
- [ ] Two arrows through the same corridor run at least 8 px apart; A → B and B → A between the same boxes
  do not overlap. Proof: `board-route.test.ts`.
- [ ] The scorecard's shared count is 0 on every fixture (todo → assertion). Proof: BD-23's scorecard.
- [ ] Routing the 133-shape board stays within the router's existing iteration cap. Proof: an iteration-count
  test. The audit's [timing.ts](../evidence/2026-09-23-audit/agent-drawings/timing.ts) measurement (16.6 ms at 133 shapes today) is re-run and recorded here; it
  must not double.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixtures 05, 09 and 13.

## Scope and non-goals

The connector style (straight or elbowed) is [BD-29](29-one-connector-style.md).

## Existing tickets

None. Only `packages/boards` changes, so this ticket starts as soon as [BD-23](23-drawing-scorecard.md)
lands; it needs nothing from ST-08.

## Defaults taken

None.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. No longer waits for ST-08 through BD-23.
