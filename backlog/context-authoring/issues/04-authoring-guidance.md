# CA-04 — Teach and verify context authoring for humans and agents

ID: CA-04
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: [CA-02](02-editable-examples.md), [CA-03](03-context-preview.md)
Spec: [Easier context authoring](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

Context authors and builder agents must currently assemble scattered knowledge
about design, host surfaces and verification. Better primitives need guidance
that makes them useful in practice.

## Outcome

Concise human documentation and editable agent skills teach one public authoring
workflow: choose source, customize, preview, discuss and verify.

## Acceptance criteria

- [ ] Teach resilient authored draw handling, visible related-session routes on phone, proportional rows, accessible choice controls and refusal feedback using the merged audit examples; avoid private renderer imports and core workflow policy.

- [ ] Document the supported import/copy path, source ownership, draw/action types,
  design patterns, host sizing/scrolling, sidebar presentation and troubleshooting.
- [ ] Teach agents to use the shipped examples and preview tools, preserve user
  edits, verify multiple surfaces and explain remaining limitations honestly.
- [ ] Include a visual pairing loop: show the context, discuss behavior and design
  with the user, and incorporate their code or feedback before claiming success.
- [ ] Demonstrate the same CA-01 tasks through the human-facing UI and an ordinary Pi session using the shipped guidance;
  compare effort and corrective iterations, including deliberate custom design.
- [ ] Integrate the material with CB-01 when its builder template is available;
  the skill must also work in an ordinary authoring session without it.
- [ ] Keep guidance editable and avoid teaching private source patches or opaque
  generation as the normal way to configure Tend.

## Open questions / prerequisites

Guidance can be drafted alongside the tools; completion requires their working
examples and previews. Choose packaging/discovery with CB-01 without creating a
dependency cycle or overwriting user-owned skills.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#64 (P2)** in the 2026-09-22 prioritization.
Assignment: S · Sonnet 5 · medium effort — Documentation plus skill-writing with concrete existing examples to teach from; bounded once CA-02/03 land, low architectural ambiguity.

Definition gaps:

- 'Demonstrate the same CA-01 tasks through the human-facing UI and an ordinary Pi session' has no defined success threshold (e.g., time/iteration parity vs. CA-01 baseline) beyond 'compare effort.'

Proposed acceptance criteria:

- [ ] Report the CA-04 task-completion times/iterations against the CA-01 baseline table in the same units, in the closing comment.

Still waits on: CA-02, CA-03.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.
