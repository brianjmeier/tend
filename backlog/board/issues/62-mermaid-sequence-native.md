# BD-62 — A sequence diagram becomes editable participants and messages

ID: BD-62
Status: ready-for-agent
Type: task
Priority: P2
Created: 2026-09-26
Spec: [Board](../spec.md)
Blocked by: [BD-60](60-mermaid-native-only.md), [BD-58](58-arrow-ends-and-dash.md) (dash and heads), [BD-63](63-bound-offset-anchors.md) (participant-relative message and lifeline anchors)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

`sequenceDiagram` is a common Mermaid input but today becomes one opaque BD-53 block. BD-60 will refuse it until a converter can make its participants and messages independently editable.

## First supported subset

Accept `sequenceDiagram`, explicit `participant` and `actor` declarations with optional display names, directed and dashed messages between named participants, short message labels, and self-messages. Make participant headers native boxes, lifelines native lines, and messages native arrows with explicit endpoints and labels. [BD-63](63-bound-offset-anchors.md)'s generic relative anchors bind lifelines and messages to their participants at the correct vertical positions, so dragging a participant keeps its connections attached. Use [BD-58](58-arrow-ends-and-dash.md)'s heads/dash. Layout participants in declaration order and messages in source order, with deterministic spacing and label clearance. A comment is ignored and returned in `unsaid`.

Reject `alt`, `opt`, `loop`, `par`, activation bars, notes, links/callbacks, autonumber and directives until there is an honest native mapping for each. Name the first unsupported construct and write nothing. Do not flatten a whole diagram into SVG paths.

## Identity and revision

Participant IDs come from explicit Mermaid aliases. A message ID uses its ordered participant pair and ordinal among that pair's messages; repeating or reordering messages between the same pair can change identity, and the source lens must say so. The native source reader reconstructs the accepted syntax from shapes; a revision changes only source-owned labels, participants and message set. It preserves hand positions, colours, links and routes on surviving IDs, and refuses a hand edit it cannot spell. The Board stores shapes alone, not a second source copy (D047).

## Acceptance criteria

- [ ] A three-participant, five-message sequence compiles to separately selectable/editable boxes, lifelines and bound message arrows. Moving a participant moves its attached lifeline and message endpoints; editing a message label changes only that arrow.
- [ ] Solid/dashed and one-way/two-way supported message spellings map to the expected native end/dash fields. A self-message gets a visible self-loop, not a zero-length arrow.
- [ ] Source read-back and an unchanged revision are stable. A hand move and hand route survive a label-only revision. A foreign endpoint or unspeakable shape refuses with its ID and points to `board.patch`.
- [ ] Every unsupported construct refuses before a write, with a concrete reason. Budgets and ID collisions refuse the whole diagram.
- [ ] SVG/PNG export and desktop/iPad visuals show the same messages; each participant and message can be selected independently.

## Comments

2026-09-26 — Filed as the first new diagram-type converter after the existing BD-54–57 queue, subject to BD-60's native-only insertion contract.
