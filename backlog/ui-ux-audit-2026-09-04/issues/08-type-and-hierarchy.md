# UX-08 — Verify hierarchy, type scaling and contrast

ID: UX-08
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

The established typography and tokens have tests, but their behavior with large text, long titles and native phone/tablet layouts remains unverified.

## Outcome

Implement Fable’s shared visual-system and Appearance proposals, retaining readability and navigation across supported appearances and sizes.

## Acceptance criteria

- [ ] TDA-07, TDA-13, TDA-20, TDA-30–32 and TDA-38–40: implement the shared typography, dark surfaces, separators, empty pages, Appearance settings and filters.

- [ ] Inventory legacy type/color/radius/shadow consumers; map by semantic role and handle copied-context compatibility before removing aliases. Simplify muted/faint without weakening required contrast.
- [ ] Verify long tool arguments, complete model identity, dark human-turn separation and machine-fact typography with CFG-01/CA-02. Preserve meaningful distinctions between page empty states and empty transcripts.

- [ ] Capture light/dark, long-title and enlarged-text states on desktop, native phone and tablet surfaces.
- [ ] Check clipping, overlap, hierarchy and access to important status/actions at narrow widths.
- [ ] Measure relevant rendered contrast combinations and distinguish actual evidence from token-test coverage.
- [ ] Preserve the established authorship voices and separate shared-renderer issues from authored-view issues.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX08 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).
