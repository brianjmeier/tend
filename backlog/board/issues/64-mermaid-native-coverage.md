# BD-64 — Map every remaining Mermaid type to editable Board elements

ID: BD-64
Status: ready-for-agent
Type: research
Priority: P2
Created: 2026-09-26
Spec: [Board](../spec.md)
Blocked by: [BD-60](60-mermaid-native-only.md) (native-or-refusal is the product contract)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

BD-53's pinned Mermaid 12.0.0 inventory has 37 registered diagram IDs. The existing flowchart converter, BD-54–57 and BD-62 cover only a few families. Some remaining types need bars, arcs, charts, nested frames, lanes or time scales that Board cannot currently express as editable semantic elements. A one-time SVG-to-path decomposition would make pixels selectable without making the diagram's people, events, labels and relations meaningfully editable.

## Outcome

Audit every BD-53 inventory row against the native Board geometry and input model. For each type, record:

- the smallest supported Mermaid syntax subset that can become distinct selectable elements;
- the element/connector types and generic geometry additions needed;
- stable identity, source read-back and revision rules after manual edits;
- what Mermaid syntax must get a specific pre-write refusal;
- a visual fixture and interaction proof that distinguishes true editability from a vectorized block;
- whether legacy BD-53 blocks of that type can convert without losing source, links or hand changes.

File one bounded implementation ticket per independently shippable type or shared geometry primitive, ordered by real Board use. Sequence is already BD-62; ER, class, state and mindmap are BD-54–57. No new package, renderer fallback or wire shape is authorized by this research ticket alone.

## Acceptance criteria

- [ ] A table covers all 37 registered Mermaid 12.0.0 IDs in BD-53, their alternate headers, and ZenUML as a separate explicit unsupported case, with current native support, proposed converter and reason where an element mapping is not yet honest.
- [ ] The next two implementation slices are small enough to review independently and have concrete edit, undo, export, safety and refusal proofs.
- [ ] The action catalogue and agent guidance advertise only converters that have shipped. Unsupported types remain explicit refusals under BD-60, not single-block insertions.

## Comments

2026-09-26 — Filed so the newer native-elements ruling has a complete coverage plan beyond the existing four converter tickets and the first sequence follow-up.
