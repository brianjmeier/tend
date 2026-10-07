# Shared UI and station visual rollout

Project: TD-ROLLOUT
Status: needs-triage
Kind: future production adoption
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

Adopt the approved design language in shared UI and eight station views while retaining their actions, density, meaning and native exceptions.

## Current state and ownership

Kit design tokens/presentational components and renderer chrome; each of the eight authored station views keeps its own behavior owner.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-15](../../issues/15-shared-kit-station-rollout.md)

## In scope

- Shared token/voice mapping and droppable kit controls, navigation, rows, conversation, menus, settings, files and board/time presentation.
- Separate station slices for Today, Workers, Pull Requests, Backlog, Shells, Tunnels, Pantry and Retrospective.
- Named normal/focus/selected/pending/refused/empty/unavailable states, light/dark/long-content/narrow layouts and accessible targets.

## Out of scope

- Changing station workflows or grants, a simultaneous all-station PR, rebuilding native/code/terminal/QR semantics, or treating scarf colors as status.
- Live-view/gesture migrations, policy activation, Night data repair, source publication or deployment.
- A component name as an independent project; the 96-family list is coverage, not 96 queues.

## Dependencies and sequence

[TENDY-14](../../issues/14-design-language-library.md). Dependency gates are milestone-specific; see sequence below.

- R1: shared foundations/tokens and minimal controls, then their source-matched contrast/state checks.
- R2: shared navigation/conversation/forms/files as small PRs; coordinate exact files with TD-PRESENCE.
- R3: Today and Workers, each its own station PR and before/after behavior proof.
- R4: Pull Requests and Backlog, independently scoped station PRs.
- R5: Shells, Tunnels, Pantry and Retrospective, one station per PR.
- Only encountered host-facing behavior waits on the resolved interaction contract; restyling existing forms does not require completing all host portability.

## Completion gate

- The shared coverage ledger maps each adopted visual family to actual source and evidence.
- All eight station slices use the approved language without changing owner/action semantics or removing native exceptions.
- Contrast/design-system and meaningful behavioral checks pass with light/dark/narrow before/after evidence; actual app assets/targets are measured.
- Each PR targets the feature branch; merging/releasing remains a separate action, not implied by filing this project.

## First bounded slice

A shared-token and one-control-family production slice when implementation resumes; the current request only files its scope.

## Open decisions

- Production token values, density and any encountered state/contrast gaps are normal implementation decisions within the approved direction.

## Evidence and design references

- [Component library coverage](../../design-system-2026-10-07/README.md)
- [Shared component ledger](../../design-system-2026-10-07/screens/20-coverage.html)
- [Approved decisions](../../session-tending-decisions-2026-10-06.md)
