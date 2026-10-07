# TENDY-07 — Prove a real Goals element on the existing Today board

ID: TENDY-07
Status: ready-for-agent
Project: [TD-HOST — Generic live station views and portability](../projects/live-views-portability/spec.md)
Type: feature
Created: 2026-10-06
Dependency: TENDY-05 (done)
Spec: [Tendy](../spec.md)

## Outcome

Author one named boardViews Goals component in Day using its existing draw and existing Goal actions. Instantiate it once on an existing Day-owned station board, preserving conversation boards and annotations. The desktop candidate now contains the named registry and one-time template;
final compiled retakes and the small phase PR remain.

## Acceptance

- Real compiled module loads through the production loader/client and existing daemon, rather than only a mocked port.
- A source refresh with identical geometry updates facts without remounting the editor or moving layout, focus, draft, selection or camera.
- Goal editing/actions, source updates, moving/resizing and rendering use zero model calls and no per-element collector/process.
- Save uses the correct source station's existing action; independent CLI/disk reads prove its durable effect and unchanged unrelated layout.
- Existing reviseGoal semantics are disclosed: no stale-edit rejection claim without a separately implemented owner guard.
- Missing source/entry/crash and recovery retain binding/geometry. Model outage leaves ordinary controls usable.
- Restart proves independent source/layout persistence; screenshots, ARIA, trace, RPC and owned-resource cleanup are retained.

## Next composition

The station/board interaction prototype records how later Agenda, Needs me
collections and annotation space should compose. Their implementation is a
separately bounded authored Today follow-through, not additional acceptance
for this Goals proof or an automatic change in the visual-rollout project.
A template initializes once; refresh must not overwrite user arrangement.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

2026-10-06 — Desktop candidate implemented: actual named Goals registry, existing
GoalDialog/createGoal/reviseGoal actions, station-owned one-time template and
session Conversation fallback. [Desktop receipt](../implementation/day-proof/goals-receipt.md)
proves physical mouse move/resize, retained editor node/focus/draft/camera/layout,
real refusal/save RPCs and independent source/daemon/board effects with the fake
assistant resting. Actual Day source/layout restart acceptance passes one test,
12 assertions with no model session. Paired review also fixed delayed board
navigation, content layering, irrelevant text-formatting controls, and distinct
Today board navigation. Latest small UI refinements have types/unit checks;
their final compiled retake and a separate phase PR remain pending. Existing
reviseGoal overwrites as the next revision and does not reject stale edits.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.
