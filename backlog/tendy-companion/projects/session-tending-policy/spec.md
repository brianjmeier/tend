# Per-session tending policy

Project: TD-POLICY
Status: needs-triage
Kind: authored policy and migration
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

One session can be tended independently of AFK under an agreed enforceable limit, with persistent Pause overriding every activation rule.

## Current state and ownership

Trusted authored Day/session-tender policy and legacy AFK claim/epoch migration; core keeps generic grants/session operations.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-03](../../issues/03-session-tending-controls.md)

## In scope

- Explicit per-session intent and rule sources, deterministic/bounded end conditions and visible actual coverage.
- Fencing late claim/grant/send work at Pause/expiry; honest in-flight outcomes and no model-driven renewal.
- Preserve identity/history/authority, legacy away bounds and independent agreements on Back, without duplicate effects from overlapping rules.

## Out of scope

- Redefining the implemented double, repairing NIGHT’s existing feed/decision integration, new blanket grants or core workflow rules.
- Stopping the underlying worker merely because tending pauses; automatically enabling a background session; an indefinite default.
- Companion styling or deciding the interruption surface.

## Dependencies and sequence

None required to start the bounded slice.

- Inventory current source/grants/epochs and agree the smallest deterministic condition representation.
- Prove A enabled while present, B untended when backgrounded, bounded expiry and persistent Pause across restart.
- Prove Back/migration and overlapping rules plus late admission/recovery races.

## Completion gate

- Assignments end through an enforceable condition/bound without self-extension.
- Pause survives restart and suppresses all rule sources until explicit Resume; admitted outcomes remain attributable.
- Legacy coverage/migration and distinct instance authority are proven in isolated real persistence/action evidence.

## First bounded slice

One authored per-session agreement with a deterministic time/attempt bound and persistent Pause, using the current generic SDK.

## Open decisions

- Condition/preset representation, observable completion events and recovery/handback behavior. Accepted Pause and bounded termination do not need reopening.

## Evidence and design references

- [Accepted policy decisions](../../session-tending-decisions-2026-10-06.md)
- [Existing tending inventory](../../current-tending-policy.md)
- [Existing NIGHT repair separation](../../night-integration-2026-10-07.md)
