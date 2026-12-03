# UX-01 — Verify touch controls on mobile

ID: UX-01
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Source inspection suggested compact transcript and removal controls, but effective touch areas and spacing were not measured.

## Outcome

Implement Fable’s mobile-control proposals and make session controls reliably tappable, with native interaction evidence.

## Acceptance criteria

- [ ] TDA-15, TDA-16, TDA-25 and TDA-42: implement the phone board controls, undo/redo icons, non-overlapping row menu target and single colour label.

- [ ] Exercise transcript and removal controls on both native mobile surfaces and record effective hit areas and spacing.
- [ ] Test edge taps, adjacent controls, accessible names and visible focus where applicable.
- [ ] Record device/build, screenshots and Pass / Degraded / Fail per tested state; distinguish native units and relevant exceptions.
- [ ] Fix reproduced touch failures in the owning control and verify the effective hit area without overlapping adjacent actions.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

2026-09-25 — UX-09's [browser evidence](../evidence/2026-09-23-ux09/signoff.md)
measures its iPad recovery presses at 24 px high, while the phone uses
36 px presses. Include the iPad header recovery verbs in the native touch
target check; the browser measurement alone is not a native pass.

Preserves candidate UX01 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#82 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend/interaction work in the renderer/board surfaces; Fable builds it with Opus fallback per repo convention. No architecture ambiguity, but requires native device verification loops.

Out of date:

- Zero TDA-15/16/25/42 or UX-01 commits found in git log; the four named Fable proposals are unimplemented, consistent with the current ready-for-agent status.

Definition gaps:

- Acceptance criteria rely on subjective 'Pass/Degraded/Fail' judgment per state with no automated hit-area test; there is no numeric hit-area/spacing threshold to check against (e.g. a minimum px target size).
- 'native interaction evidence' is required but no simulator vs physical-device split is specified for which platforms need physical proof (contrast with UX-03, which is explicit about this).

Proposed acceptance criteria:

- [ ] Define numeric minimum hit-area (px) and spacing thresholds for phone board controls, undo/redo icons and the row menu, and assert them in a rendered-layout test.
- [ ] State explicitly which checks require a physical device versus iOS/Android simulator evidence.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
