# Native mobile station editing

Project: TD-MOBILE
Status: needs-info
Kind: native platform completion
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

Phone and tablet can edit the actual station component at usable scale through the existing isolated host without losing its draft or layout.

## Current state and ownership

Existing mobile isolated view/bridge and shared renderer input boundaries; desktop/native connection owners retain their established transport responsibilities.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-08](../../issues/08-isolated-mobile-live-views.md)

## In scope

- Implement the full-size editing path selected by TENDY-13, reusing the proven generic binding and mobile bridge.
- Actual phone/tablet text input, touch selection/scroll, arrangement/resize where supported, keyboard dismissal and viewport changes.
- Source refresh, model outage, bridge refused/unknown results, reconnect and frame/draft/placement continuity.

## Out of scope

- Scaled desktop forms as completion evidence, responsive browser screenshots as packaged/native proof, or inventing enrollment/manual pairing.
- Restyling eight stations, redesigning sealed transport, new tending policy or another default-navigation debate.

## Dependencies and sequence

[TENDY-05](../../issues/05-integrate-live-view-contract.md), [TENDY-07](../../issues/07-live-goals-today-board.md), [TENDY-13](../../issues/13-station-board-interaction.md). Dependency gates are milestone-specific; see sequence below.

- Keep the generic Chromium/isolation proof as partial evidence. Actual scaled Goals editing remains unusable.
- Wait for TENDY-13’s resolved editing contract and 05/07 host milestones, not whole TD-HOST completion.
- Complete one actual Goals phone flow, then tablet/keyboard/reconnect and packaged/native input proof.

## Completion gate

- Real OS keyboard and touch interactions keep readable controls and reachable actions at the selected editing scale.
- Draft, focus, source binding and persisted board placement survive refresh, keyboard/viewport change and reconnect.
- Independent action/persistence proof accompanies actual device/native captures, with precise platform skips.

## First bounded slice

One isolated phone Goals edit/save/refusal flow using the selected full-size host, before broadening to the tablet.

## Open decisions

- The editing placement is owned by TD-INTERACTION; this project validates and implements that decision rather than choosing it independently.

## Evidence and design references

- [Mobile ticket evidence](../../issues/08-isolated-mobile-live-views.md)
- [Design/platform specimens](../../design-system-2026-10-07/screens/19-platform.html)
- [Handoff limitations](../../HANDOFF.md)
