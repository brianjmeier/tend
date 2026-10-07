# Station and board interaction prototype

Project: TD-INTERACTION
Status: ready-for-agent
Kind: disposable HTML prototype and interaction decision
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

Resolve how an authored station UI is viewed and edited when presented on a board, including the mobile editing path.

## Current state and ownership

Isolated repo HTML prototype and written interaction contract; no production renderer or persisted board migration.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-13](../../issues/13-station-board-interaction.md)

## In scope

- Runnable comparisons using the same Goals edit, long PR evidence/question and annotation task.
- Ordinary native-sized form editing, selectable text/scroll, board overview/opening, deliberate arrangement/drawing modes and relevant toolbar visibility.
- Compare explicit full-size opening from an overview with a direct full-size station surface on desktop, phone and tablet.
- Test existing draft/recipient/focus continuity, geometry/camera preservation, readable text enlargement and keyboard-constrained layouts with clearly labelled fixtures.

## Out of scope

- Production host rewrite, new SDK fields/verbs, station workflows, all-station conversion, physical-device transport claims or a page-scale leaf.
- The design-library index’s pan/zoom as proof of product gestures.
- Reopening the already-approved palette, miniature roles, local leaf or Minimize/Pause distinction.

## Dependencies and sequence

[TENDY-14](../../issues/14-design-language-library.md). Dependency gates are milestone-specific; see sequence below.

- TENDY-13-A: two runnable, comparable local HTML interactions, with direct editing independent of a model.
- TENDY-13-B: exercise editing versus arrangement/drawing/overview and capture desktop/narrow/phone/tablet evidence.
- TENDY-13-C: record the selected interaction contract, rejected alternatives and any specific unresolved choice before dependent host changes.

## Compatibility with current board artifacts

[BA-06](../../../board-artifacts/desktop-spec.md) owns the desktop workspace,
explicit HTML focus, one outer scroller and typed feedback/comment loop for
worker/session and existing station-owned boards. Reuse that contract where
applicable; do not build a second artifact platform. This project compares
editable live station forms and mobile editing paths. It does not reopen the
desktop artifact workspace decision or gate mobile on all BA-06 delivery.

## Completion gate

- The prototype is runnable and all normal controls are reachable at readable scale.
- Editing/scrolling never accidentally pans or draws; the toolbar names its mode and does not claim unsupported actions.
- A written contract resolves the mobile full-size editing path and identifies preservation invariants for the host.
- Evidence is explicitly prototype evidence; unresolved product choices keep the decision milestone open rather than masquerading as production approval.

## First bounded slice

Add a standalone fixture comparison beside the canvases; do not mount the production app or call the SDK.

## Open decisions

- Default station/board navigation/editing model and where full-size mobile editing lives. The same prototype resolves both, rather than separate architecture debates.

## Evidence and design references

- [Current visual library](../../design-system-2026-10-07/index.html)
- [Interaction questions and settled rules](../../design-discussion-2026-10-07.md)
- [Live-view contract](../../live-board-elements/spec.md)
