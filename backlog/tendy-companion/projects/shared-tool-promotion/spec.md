# Shared MCP and tool promotion

Project: TD-TOOLS
Status: needs-triage
Kind: explicitly deferred P3 capability
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

A selected upstream MCP/tool can be inspected, prepared, shared through one owned instance and removed through a reviewable supported path.

## Current state and ownership

Generic catalogue/client/resource lifecycle after any explicit SDK amendment; authored assistant supplies guidance, not hidden authority.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-02](../../issues/02-promote-mcp-or-tool.md)

## In scope

- Resume the bounded existing proposal only after capability/authority/ownership gaps are recorded.
- Deterministic inspection/planning/application/verification/undo with explicit server identity, lifecycle, credentials and exact caller scope.
- One first server/tool fixture and ordinary agent access through the existing catalogued MCP surface.

## Out of scope

- AL-05 modern MCP delivery diagnostics, the initial Tendy/NIGHT release, installing arbitrary dependencies, per-call subprocesses or unrestricted credential sharing.
- Model-controlled policy, new power hidden behind mascot UI or tool promotion as a prerequisite for the other projects.

## Dependencies and sequence

None required to start the bounded slice.

- TENDY-02 remains deferred; its first work is inventory, not immediate install/publish.
- Choose one source/custody/access/lifecycle contract and identify any required catalogue amendment.
- Prove one prepare/use/remove/recovery fixture before generalizing.

## Completion gate

- One owned instance has bounded lifecycle and explicit access/credential custody.
- Preparation, normal calls, verification, removal and failure/recovery are independently proven.
- Any needed SDK surface is separately decided; no provider/program-specific secret route is introduced.

## First bounded slice

When resumed, compare current capabilities against one concrete upstream tool and document the smallest missing seam.

## Open decisions

- Source preparation, exact authority, credential custody and lifecycle contract are deferred.

## Evidence and design references

- [Deferred proposal](../../mcp-promotion.md)
- [Canonical ticket](../../issues/02-promote-mcp-or-tool.md)
