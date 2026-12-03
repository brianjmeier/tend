# UX-08 — Verify hierarchy, type scaling and contrast

ID: UX-08
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Fable 5.1
Effort: high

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

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#86 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Fable 5.1 · high effort — Touches shared kit tokens plus many call sites across renderer surfaces (cross-package migration), with real risk of breaking copy-owned examples — high-ambiguity frontend work.

Out of date:

- No TDA-07/13/20/30-32/38-40 implementation commits found beyond incidental unrelated matches (TDA-13/40 only appear in an unrelated Inbox commit, af3831bf/cc9662bb/23b3878c, not this ticket's work).

Definition gaps:

- 'Inventory legacy type/color/radius/shadow consumers' is a discovery step with no defined completion criterion (how many consumers, what counts as migrated vs intentionally-kept-for-compatibility).
- No numeric contrast ratio target is stated (e.g. WCAG AA 4.5:1) — 'measure relevant rendered contrast combinations' has no pass threshold.

Proposed acceptance criteria:

- [ ] State a numeric contrast target (e.g. WCAG AA 4.5:1 for text) to check rendered combinations against.
- [ ] Define 'migrated' for the legacy-token inventory as: no remaining non-aliased references outside explicitly preserved copy-owned examples, with the list of preserved exceptions named.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
