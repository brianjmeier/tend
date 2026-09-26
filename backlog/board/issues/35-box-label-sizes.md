# BD-35 — Box labels take a size

ID: BD-35
Status: ready-for-agent
Type: task
Priority: P1
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: none
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, agent drawings, finding 7 (text-size half)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Question for Brian

May rect, ellipse and diamond gain the optional `size` (s, m, l: 12, 16, 24 px; absent means s) that text
shapes already have, with flowchart nodes defaulting to m? It becomes a stored field that the daemon
validates, the SVG image draws, and agents read and write, so it is not a quiet default. The
recommendation is yes: it mirrors an existing field, and without it a diagram of more than a few nodes
cannot be read at Fit on a phone.

## Problem

Box labels are always 12 px (`BOARD_TEXT_SIZE_PX`, `packages/boards/src/board-text.ts:28`), and boxes have
no size field, so the island's S/M/L keys do nothing for a box and agents cannot draw a readable
diagram at phone Fit.

Evidence: [shots/09-fanout-join-td.phone.png](../evidence/2026-09-23-audit/agent-drawings/shots/09-fanout-join-td.phone.png), [scorecard.txt](../evidence/2026-09-23-audit/agent-drawings/scorecard.txt).

## Outcome

If yes: boxes accept `size`; the canvas, the SVG image and `fitBoxToText` use it; the island's size keys
apply to boxes; the flowchart helper writes m.

## Acceptance criteria

- [ ] A box with `size` decodes and a bad value refuses. Proof: a `board-geometry` test and a `session-boards` test.
- [ ] The canvas and the SVG image render an m box label at 16 px and fit the box to it. Proof:
  `board-svg.test.ts` and `BoardCanvas.test.tsx`.
- [ ] The island's S/M/L keys set a box's size. Proof: `BoardCanvas.test.tsx`.
- [ ] Scorecard label px at Fit rises for every helper fixture. Proof: BD-23's scorecard.
- [ ] Visual proof: the fixture's agent image (`boardToImage`) before and after, and a desk and iPad screenshot of the fixture in the harness's whiteboard state after Fit: fixture 09 on a phone.

## Scope and non-goals

No new sizes beyond s, m and l.

## Existing tickets

None.

## Defaults taken

None: this waits for Brian's answer.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Brian decided: **yes.** Rect, ellipse and diamond gain the optional `size` (s/m/l), and flowchart nodes default to m.
