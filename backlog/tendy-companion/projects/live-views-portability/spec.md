# Generic live station views and portability

Project: TD-HOST
Status: needs-triage
Kind: platform capability with separate proof milestones
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

One closed, source-bound live-view host works for actual Goals, an existing PR surface and an unrelated plugin without workflow-specific Tend logic.

## Current state and ownership

Shared boards/kit binding and renderer host/loader; existing daemon board persistence. Day owns Goals projections/actions; PR and unrelated fixture own their data.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-05](../../issues/05-integrate-live-view-contract.md)
- [TENDY-07](../../issues/07-live-goals-today-board.md)
- [TENDY-10](../../issues/10-board-station-portability.md)

## In scope

- TENDY-05: preserved strict view/link integration and desktop/persistence proof.
- TENDY-07: actual compiled Goals using existing Day actions; final candidate retakes and a small independent phase PR.
- TENDY-10: existing PR plus unrelated authored fixture prove portability through the same public binding/host.
- Independent source/action versus board/layout revisions, stable mounting, drafts, undo, error/recovery and model-independent ordinary controls.

## Out of scope

- Determining the product gesture model (TD-INTERACTION), native mobile completion (TD-MOBILE), or styling all stations (TD-ROLLOUT).
- General tending policy, workflow-specific JSON inference, new document owners or per-element collectors/processes.
- Claiming reviseGoal rejects stale edits; exact action-basis guards belong to the owning action/TD-REVIEW.

## Dependencies and sequence

[TENDY-13](../../issues/13-station-board-interaction.md), [TENDY-08](../../issues/08-isolated-mobile-live-views.md). Dependency gates are milestone-specific; see sequence below.

- TENDY-05 is done in the isolated candidate; draft PR #532 remains separate from a release.
- TENDY-07 follows 05. Desktop proof exists; final retake/PR and precise remaining evidence close that milestone.
- TENDY-08 consumes 05/07 and TENDY-13’s decision; it does not wait for this whole project.
- TENDY-10 follows 07 and 08 for PR/unrelated-domain proof. The project-level dependency list names later gates, not a cycle requiring mobile before 05/07.

## Compatibility with current board artifacts

[BA-06](../../../board-artifacts/desktop-spec.md) owns the desktop workspace,
explicit HTML focus, one outer scroller and typed feedback/comment loop for
worker/session and existing station-owned boards. Reuse that contract where
applicable; do not build a second artifact platform. This project supplies
named compiled source views/bindings. Its preserved view-shape candidate and
proofs belong to base41a82ffe8 and the unmerged feature work; reconcile the
current SDK before runtime adoption. BA-06’s no-new-shape/store/permission-kind
contract is not approval of a second historical host platform.

## Completion gate

- Strict validation and owner round-trip/restart remain green, with no weakened session-link semantics.
- Actual compiled views preserve editor node, focus/draft, binding, camera/layout and independently verified actions through refresh/recovery.
- PR and unrelated fixture reuse the same host without domain branches or expanded authority.
- Exact source/proof/platform limits are recorded for each milestone; prototype or generic desktop success never closes a native gate.

## First bounded slice

Finish the latest TENDY-07 desktop retake and its small phase PR after the interaction contract is settled; preserve existing WIP instead of reconstructing it twice.

## Open decisions

- Portability fixture details and host interaction constraints are bounded follow-ups. No universal station conversion is bundled.

## Evidence and design references

- [Generic live element contract](../../live-board-elements/spec.md)
- [Integration evidence](../../implementation/evidence/tendy05-2026-10-06/README.md)
- [Goals proof](../../implementation/day-proof/goals-receipt.md)
