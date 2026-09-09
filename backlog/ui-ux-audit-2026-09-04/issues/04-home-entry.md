# UX-04 — Verify Home with empty and populated workspaces

ID: UX-04
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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
