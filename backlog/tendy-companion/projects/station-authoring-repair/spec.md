# Reviewable station authoring and repair

Project: TD-AUTHOR
Status: needs-triage
Kind: bounded research/prototype
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

Show one inspectable built-in selection and one staged repair of a broken authored station using current public actions and authority.

## Current state and ownership

Authored assistant source/stage/replace capability and owned fixture source; existing builder, stock and customization projects retain their platform scope.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-11](../../issues/11-station-authoring-and-repair.md)

## In scope

- Inventory existing source, staging, validation, publication and granted tools before proposing expansion.
- A broken fixture with before/after source, preserved state, tests and rollback/return path; separate fresh isolated built-in selection.
- Document exact capability gaps and an isolated proof plan.

## Out of scope

- Automatic live publication, a new builder-specific SDK route, universal repair agent, stock packaging/customization ownership duplication or team publishing policy.
- Treating inherited conversation proof as a grant to replace station source.

## Dependencies and sequence

[TENDY-06](../../issues/06-prove-inherited-assistant.md), [TENDY-10](../../issues/10-board-station-portability.md). Dependency gates are milestone-specific; see sequence below.

- Cross-check Context Builder, context-authoring and AL-01/02; adopt their existing work rather than duplicating launch tickets.
- Prototype the one broken fixture repair and one stock selection path.
- Record the bounded proposed implementation/amendment and publication/recovery proof plan.

Read-only capability inventory can begin before the portability milestone.
The later live staged-host demonstration consumes the named 06/10 evidence.

## Completion gate

- Existing actions versus genuinely missing capability are explicit.
- One reviewable fixture demonstrates state compatibility, source validation, publication boundary and safe recovery.
- Research conclusions and residual policy choices are recorded; no production builder completion is inferred.

## First bounded slice

Read-only capability inventory followed by an isolated staged fixture repair; no installed station mutation.

## Open decisions

- Default source/rules visibility, minimal package, repair versus replacement and team source publication remain research questions.

## Evidence and design references

- [Station authoring ticket](../../issues/11-station-authoring-and-repair.md)
- [Inherited powers inventory](../../current-tending-policy.md)
