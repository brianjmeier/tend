# BD-29 — An arrow keeps one connector style: flowchart arrows stay elbowed

ID: BD-29
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-23](23-drawing-scorecard.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, findings 3 (style half) and "moving a box" (drop half)
Difficulty: M
Model: Opus 5.5
Effort: high

## Question for Brian

The router draws an auto arrow straight whenever the straight line is clear and orthogonal
otherwise, so one drawing mixes diagonals with elbows, and moving a box flips an elbow into a
diagonal. Which fix?

1. **Add a route value `"elbow"`.** It is always orthogonal. The flowchart helpers write it, and `"auto"`
   keeps today's straight-when-clear look for arrows a person draws. The daemon validates it, the SVG
   image draws it, and the agent guidance names it.
2. **Make every `"auto"` arrow orthogonal.** No new value, but every existing auto arrow, including ones
   a person drew with the arrow tool, re-draws as an elbow.

The recommendation is option 1, because it changes no existing board and keeps a hand-drawn arrow
straight. Either way the stored shape or its meaning changes, so it waits for Brian.

## Problem

`board-route.ts:252` returns no waypoints (a straight shaft) whenever no box is in the way. The share
of diagonal segments in helper output is 25–39 %, and after a person drags a node in an agent's
flowchart the loop-back route becomes a long diagonal across the drawing (drag2-after); on iPad,
moving "iPad Safari" leaves a diagonal into the side of "tend daemon".

Evidence: [shots/edit-03-flowchart-decision-loop-drag1-after.png](../evidence/2026-09-23-audit/agent-drawings/shots/edit-03-flowchart-decision-loop-drag1-after.png),
[shots/edit-03-flowchart-decision-loop-drag2-after.png](../evidence/2026-09-23-audit/agent-drawings/shots/edit-03-flowchart-decision-loop-drag2-after.png), [shots/touch-move-ipad-after.png](../evidence/2026-09-23-audit/agent-drawings/shots/touch-move-ipad-after.png),
[03-drag-edit-selectall-desk.webm](../evidence/2026-09-23-audit/agent-drawings/03-drag-edit-selectall-desk.webm), [scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt) (diagPct column).

## Outcome

Under option 1: an `"elbow"` arrow always routes orthogonally with rounded corners, before and after any
move; the flowchart helpers write it; `"auto"` and `"hand"` are unchanged.

## Acceptance criteria

- [ ] An elbow arrow between two clear boxes routes orthogonally, and stays orthogonal after one box moves.
  Proof: `board-route.test.ts` and `apply-ops.test.ts`.
- [ ] `board.patch` accepts `route: "elbow"` and still refuses unknown values. Proof: a `session-boards`
  test.
- [ ] The SVG image draws an elbow arrow like the canvas. Proof: `board-svg.test.ts`.
- [ ] The scorecard's diagonal share is 0 for helper output (todo → assertion). Proof: BD-23's scorecard.
- [ ] Visual proof: a [BD-02](02-board-proof-script.md) scenario video and screenshots: dragging "Revise" in fixture 03 on desk and iPad touch keeps every elbow.

## Scope and non-goals

No curved connectors.

## Existing tickets

Takes the drop half of the agent-drawings audit's "moving a box" finding; [BD-06](06-live-move-and-connectors.md) takes the live half.

## Defaults taken

None: this waits for Brian's answer.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Brian decided: **option 1, a new `"elbow"` route.** The flowchart helpers write it, and `"auto"` keeps today's look for arrows a person draws; no existing board changes.
