# Design language and specimen library

Project: TD-DESIGN
Status: done
Kind: design deliverable
Updated: 2026-10-07
Program: [Tendy project map](../../projects.md)

## Outcome

One portable, source-grounded reference for the approved Tendy language across eight stations and the visible shared UI.

## Current state and ownership

Design artifacts and review records under backlog/tendy-companion; no application owner is changed.

This charter adopts the canonical tickets below. Their IDs, status and historical
evidence stay authoritative; the project does not create a duplicate queue.
Current work is backlog scoping. Future application work is described here,
while Brian's design-only instruction remains in force.

- [TENDY-14](../../issues/14-design-language-library.md)

## In scope

- Approved palette, ordinary station geometry, rounded local Leaf Tray, distinct poses and 32/24/16 starting markers.
- The 22 local HTML boards, 96 public visual families, 126 sections and 385 specimens; source inventory, generators, local assets and evidence.
- Historical debate/alternatives, approval record and NIGHT-aware result/notice examples, with proposals clearly labelled.

## Out of scope

- Production CSS/token adoption, animation assets, new runtime behavior, granting, native release and station migration.
- Closing NIGHT implementation tickets or treating responsive mockups as device proof.

## Dependencies and sequence

None required to start the bounded slice.

- TENDY-14: design delivery is complete in d93b8c012; preserve its dated evidence and source bases.
- Later corrections to specimen integrity remain small artifact changes; production rollout is TD-ROLLOUT.

## Completion gate

- All designed boards and portable assets are committed, indexed and source-mapped.
- Astra UI review, independent semantic review, rendering/asset/navigation checks and discussion/spec records are retained.
- Design completion is reported independently of open production gates.

## First bounded slice

No implementation PR. Maintain the committed reference; use it as input to the separate production projects.

## Open decisions

- No blocking visual-direction question: palette, local leaf, no Talk pill and distinct reactions are settled.

## Evidence and design references

- [Local HTML library](../../design-system-2026-10-07/README.md)
- [Design decisions](../../design-discussion-2026-10-07.md)
- [NIGHT design integration](../../night-integration-2026-10-07.md)
