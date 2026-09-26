# BD-05 — A drag re-renders what moved, not the whole board

ID: BD-05
Status: ready-for-agent
Type: task
Priority: P0
Created: 2026-09-23
Spec: [Board](../spec.md)
Blocked by: [BD-02](02-board-proof-script.md) for the frame proof only; the code starts now, and the render-count criteria prove it without BD-02
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: 2026-09-23 board audit, direct manipulation, finding 3 (blocker); Apple Pencil audit, finding 1 (render half)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Every pointermove sets React state (`holdGesture` → `setGesture`) on the 2 700-line canvas, and the
render then:

- recomputes `board = stored + pending` through `applyOpsLocally` (`BoardCanvas.tsx:1492-1510`),
  which re-runs `routeBoard(layoutBoardText(...))` on every apply (`apply-ops.ts:129-131`);
- rebuilds the `byId` maps (`BoardCanvas.tsx:1498`, `:1510`);
- renders every `Shape` (`:1006`, not memoized; `memo(` appears nowhere), each re-wrapping its label
  (`boxTextLines`, `wrapBoardText`) and each arrow re-deriving its label with an O(shapes) scan.

Measured at 96 shapes: about 275 ms per move, worst frame 2.1 s. At 384 shapes a one-box drag took
44 s. The CPU profile of a drag: jsxDEV 15 %, react-dom 6 %, `wrapBoardText`/`segmentsOf` 6 %,
`boardArrowLabel` 1–2 % self time. The Pencil audit measured the same cost per stroke sample: on a
134-shape board a 120 Hz stroke painted at p95 97 ms with 21 long tasks. The machine was busy and the
build was dev, so trust the proportions rather than the absolute times.

Evidence: [profile-96-shapes.webm](../evidence/2026-09-23-audit/manipulation/profile-96-shapes.webm), [profile-12-shapes.webm](../evidence/2026-09-23-audit/manipulation/profile-12-shapes.webm),
[profile-96-shapes--after.png](../evidence/2026-09-23-audit/manipulation/profile-96-shapes--after.png), [desktop-stress--01-stress-after-move.png](../evidence/2026-09-23-audit/manipulation/desktop-stress--01-stress-after-move.png),
[desktop-stress--02-stress-after-move-all.png](../evidence/2026-09-23-audit/manipulation/desktop-stress--02-stress-after-move-all.png), [stream-heavy.png](../evidence/2026-09-23-audit/pencil/stream-heavy.png), [report.json](../evidence/2026-09-23-audit/pencil/report.json).

## Outcome

During a gesture a pointermove re-renders the gesture overlay and the shapes whose geometry changed.
Every other shape keeps its element. Routing and text layout run when a patch is applied, never on
a paint.

## Acceptance criteria

- [ ] On a 96-shape board, 50 pointermoves of a one-box drag render no `Shape` other than the moved one.
  Proof: a render-count case in `BoardCanvas.test.tsx` (React Profiler or a counting wrapper). It fails
  on main.
- [ ] Deriving the painted board from the same `(stored, pending)` returns the identical object, and a
  render with no new ops does not call `routeBoard`. Proof: `apply-ops.test.ts` with a spy.
- [ ] A shape's wrapped lines and arrow-label bounds are computed once per board revision. Proof: a
  call-count case in `board-text.test.ts` or `BoardCanvas.test.tsx`.
- [ ] Frame proof with BD-02's timing helper (`--prod`, desk, idle machine): a 40-step drag on the
  96-shape fixture has no long task over 50 ms and p95 event-to-paint of 16.7 ms or less (60 fps). On 384
  shapes, p95 is 33 ms or less. The before and after numbers are both recorded here.
- [ ] The existing `BoardCanvas`, `pen`, `history` and `apply-ops` suites stay green, and the visible
  board is unchanged (BD-02 `smoke` screenshots before and after are identical).

## Scope and non-goals

No visual change. Out of scope: live geometry during a drag ([BD-06](06-live-move-and-connectors.md)),
marquee cost ([BD-14](14-marquee-stays-linear.md)) and the wet ink layer ([BD-43](43-wet-ink-layer.md)).

## Existing tickets

None. This is the foundation that BD-06, BD-09, BD-19 and BD-43 build on.

## Defaults taken

The thresholds are defaults: 16.7 ms p95 at 96 shapes and 33 ms at 384. Each is one number in the
scenario. 16.7 ms is the frame budget at which tldraw, Figma and Freeform drag hundreds of shapes, and it
is the same bar [BD-43](43-wet-ink-layer.md) sets for ink; a 33 ms target at 96 shapes would prove only a
30 fps drag.

## Comments

2026-09-23 — Filed from the 2026-09-23 board audit (see the spec's Evidence section).

2026-09-23 — Revised after the spec review. Its dependency on BD-02 is proof only, so the code starts on day one. The 96-shape target is 16.7 ms p95 (was 33 ms), and the 384-shape target is 33 ms (was 50 ms).

2026-09-24 — The reviewed BD-05 code landed through PR #369, a linear replacement for #312. An exact-code-head `--prod` run passed the 96- and 384-shape move bars at 8.2 ms p95 each, with zero long tasks during moves; its [evidence](../evidence/2026-09-24-bd05-final/README.md) records host load near 84. Keep this ticket open until the literal idle-machine capture in criterion 4 is available. The 384-shape release long task is tracked by BD-59 and does not change BD-05's move result.
