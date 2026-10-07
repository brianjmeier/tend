# Guarded work review and uncertain outcomes

Project: TD-REVIEW
Status: needs-triage
Kind: authored action contract
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

The person can compare a proposed placement with current facts, apply exactly what was reviewed, and recover an uncertain original result without duplicate work.

## Current state and ownership

Authored Day placement/proposal mutation owner and review presentation; calendar sync remains the existing calendar owner.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-09](../../issues/09-guarded-work-review.md)

## In scope

- Exact proposal identity/version/content and relevant occupancy/constraint basis checked inside the existing serialized mutation owner.
- Changed-basis refusal with no write and Review updated placement, plus retained proposal/draft/context.
- Separate local plan applied, calendar sync pending/failed and original invocation recovery after response loss.

## Out of scope

- Renaming today’s relocating Take into an exact guarantee, promising external calendar locks/conflict freedom or a hidden apply endpoint.
- Generic host semantics, a universal transaction system, granting more authority or adding a stale-write guard to Goals by implication.

## Dependencies and sequence

[TENDY-07](../../issues/07-live-goals-today-board.md). Dependency gates are milestone-specific; see sequence below.

- Select one explicit reviewed-placement basis and recovery receipt contract.
- Prove changed relevant facts refuse without write; unrelated edits do not invalidate the review.
- Prove response-loss/restart recovery and local-plan versus calendar outcome states.

## Completion gate

- An accepted apply commits exactly the reviewed candidate under its owner once.
- Changed basis yields no write and a reviewable refreshed comparison.
- Unknown outcomes resolve the original invocation before another attempt; calendar state is separately attributed.

## First bounded slice

One authored placement comparison/refusal fixture and serialized action contract, before generalizing to another workflow.

## Open decisions

- Pattern name, comparison placement and deliberate draft/context attachment. Calendar safety stays with CAL-01 and its existing project.

## Evidence and design references

- [Intended release behavior](../../release-shape.md)
- [Guarded review ticket](../../issues/09-guarded-work-review.md)
