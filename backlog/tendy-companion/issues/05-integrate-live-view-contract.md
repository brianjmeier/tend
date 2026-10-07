# TENDY-05 — Integrate the live view contract without widening session links

ID: TENDY-05
Status: done
Project: [TD-HOST — Generic live station views and portability](../projects/live-views-portability/spec.md)
Type: task
Created: 2026-10-06
Priority: P1
Spec: [Tendy](../spec.md)

## Outcome

Complete the known narrow type/contract seams in the preserved WIP before adding features. Use [the manifest](../implementation/snapshot-2026-10-06.json) and its exact diagnostics. View shapes are bounded rectangles with a source binding; they are not session-linked shapes.

## Ownership and first edits

Daemon sessions/session-boards.ts, renderer boards/apply-ops.ts, kit board-authoring flowchart-revision.ts and mermaid-state-revision.ts, and their broad fixtures in legacy-conversion.test.ts, sheet/island-verbs.test.ts and Workers workflows/workflow-actions.test.ts. The real compiled proof additionally required the existing LazyBoardCanvas.tsx wrapper, plus tests/acceptance/board-authoring.test.ts and the proof sources/evidence in implementation/. The wrapper's component-type swap remounted the canvas on its first source update.

## Acceptance

- Core/UI/examples type checks pass without casts that hide invalid view/link combinations, weakened shape validation or widened isFramedKind.
- Meaningful existing link rejection, box-conversion and fixture cases stay green; new view rejection/round-trip behaviors are proven.
- Both station-owned and session-owned views persist through the existing StateWriter and decode through the existing stream.
- Dependency/runtime and focused board/owner/renderer checks pass with exact source and platform limits recorded.
- No new SDK verb, document field, persistence owner or workflow-specific core branch.

## Evidence

See [the integration receipt](../implementation/evidence/tendy05-2026-10-06/README.md) and [current manifest](../implementation/snapshot-tendy05-2026-10-06.json). All three type projects, dependency/runtime gates and affected suites pass. Both owners persist through real RPC/restart and decode through the production client. The compiled desktop proof retains the input node, focus, draft and geometry across a source refresh, records real save/refusal RPCs, and independently verifies disk state. Owned test state, sockets, browser/server and dependency link are cleaned up.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

2026-10-06 — Completed in /Users/brianmeier/.codex/worktrees/81bf/tend from the verified 28-file recovery patch on 41a82ffe8. Link admission narrows the actual shape; optimistic projection cannot link a view; native constructor/fixture unions remain closed. Rectangle-to-diamond conversion drops rectangle-only styling while retaining geometry, identity, grouping and the admitted session link. A real browser regression exposed a lazy-to-eager canvas type swap that lost drafts; retaining one lazy component identity fixed it. No casts weakened view/link validation, no SDK verb/document field/persistence owner/workflow branch was added. The generic fixture does not close TENDY-06/07 or establish mobile/native/provider/performance behavior.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.

### 2026-10-07 — Views are a station primitive (Brian)

`kind: "view"` is admitted. Views are meant to grow into station UI — part of
what a station shows, in a constrained manner with predefined components and
rules for their logic. They are not a shape any agent may place: for now a
view belongs only on a station-owned board, never on a session or worker
board. The decoder in `packages/boards/src/board-geometry.ts` admits the kind
on every holder today; refusing it on session/worker boards is open work.
