# UX-04 — Verify Home with empty and populated workspaces

ID: UX-04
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

The earlier audit raised a Home-entry hypothesis. The new Fable harness artifact and current Shell source confirm that Add a context opens existing contexts. Other empty/populated and native entry cases still require verification.

## Outcome

Implement Fable’s Home, Machines and Contexts settings proposals, with understandable navigation and next steps for zero, one and many contexts.

## Acceptance criteria

- [ ] TDA-04, TDA-17 and TDA-18 / FixEmptyStage: implement truthful Home entry, Machines rows and discovered-context management in Settings.

- [ ] Correct the confirmed Add/Open mismatch; distinguish zero-context creation, existing-context navigation and restoring a saved Home layout. Coordinate CB-01 so creation remains discoverable.
- [ ] Apply FixEmptyStage's truthful actions while retaining reachable documentation; do not copy its Settings-only creation placement as a new requirement.

- [ ] Compare first entry, explicit Home navigation and settled state with isolated zero/one/many-context fixtures.
- [ ] Capture current desktop, phone and tablet states and distinguish loading, no selection and empty-workspace behavior.
- [ ] Demonstrate reaching existing work from a populated Home state.
- [ ] Report only reproduced usability or rendering problems; an accessibility tree alone is not defect evidence.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX04 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#79 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend Home/Settings entry-point work with a concrete confirmed bug (Add/Open mismatch) to fix.

Out of date:

- CB-01 (Create a context through an agent session) shows real commits ('New context… installs the shipped Context builder', e5c424d7/f5c7568d, 'add the copy-owned Context builder template', 008b5980) — CB-01 has landed meaningful work since this ticket was written; UX-04 should verify against the now-real Context Builder entry point rather than treat CB-01 as a future coordination point.

Definition gaps:

- The ticket says 'Coordinate CB-01 so creation remains discoverable' without stating what CB-01's current state is or what coordination concretely means (a shared component? a sequencing note?).

Proposed acceptance criteria:

- [ ] Verify Home/Settings creation routes against the Context Builder as it now ships (post CB-01 commits), not as a hypothetical future integration.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
