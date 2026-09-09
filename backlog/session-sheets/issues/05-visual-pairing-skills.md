# SS-05 — Teach and verify visual pairing through agent skills

ID: SS-05
Status: needs-triage
Type: task
Priority: unprioritized
Blocked by: [CFG-03](../../configuration/issues/03-user-owned-guidance.md), SS-01–04 and WB-04–05 for final integrated verification; incremental guidance starts with each primitive
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Motivation

[Visual pairing with the agent](../motivation.md) governs this ticket.
This is a required part of the pairing experience, with implementation details
still to decide together.

## Problem

Agents can have correct tools and still default to taking a prompt, delegating extensively and returning a finished result. The product needs guidance that makes the tools a shared engineering conversation.

## Outcome

Ship discoverable agent skills that help the human and agent pair through the board, chat, code and browser prototypes, and demonstrate that the loaded guidance produces that behavior.

## Acceptance criteria

- [ ] Inspect and build on the existing Tend board skill; choose the smallest coherent skill structure without contradictory guidance or duplicating SDK semantics.
- [ ] Make workflow guidance selectable and replaceable through user configuration, without patching Tend or editing generated files; preserve user-owned guidance across restart/update. Separate primitive usage rules from pairing preferences, following the [configuration proposal](../../configuration/spec.md).
- [ ] Teach reading the board and current selection, choosing an effective medium, showing a focused prototype/code example, asking for useful feedback and incorporating human-authored code.
- [ ] Teach preserving board context and human focus, distinguishing current and stale evidence, handling unavailable surfaces and respecting the human’s chosen degree of delegation.
- [ ] Deliver guidance with each primitive as it becomes usable; prove it is available to and loaded by the supported agents and documents only real capabilities.
- [ ] Run the complete pairing demonstration in the motivation document with an agent using the shipped skills: board discussion, visible browser prototype, code feedback, human code contribution and revision in response.
- [ ] Evaluate whether the human remains involved and the agent correctly uses their contributions; record failures and repair the primitive or guidance rather than counting successful tool calls alone.
- [ ] Verify that tool authorship/authority still comes from the shared SDK and that the skills do not invent workflows or bypass capability restrictions.

## Open questions / prerequisites

Develop guidance with each SS-01–04/WB-04–05 slice and distribute it through CFG-03. Pi is the supported program in this delivery. Test the five-step motivation scenario with actually loaded guidance, scoring exact references, preserved human focus, correct response to human code and whether feedback changes the next proposal. Final completion requires every interaction path. Tools come from context actions; skills neither add permissions nor create automatic workflow authority.

## Design reference and collaboration

Build collaboratively with Fable 5.1. Brian confirmed artifact access during
implementation; the [feature spec](../spec.md) links the reference and records
which earlier proposals the pairing motivation supersedes.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

2026-09-05 — Brian clarified that the purpose is to stay involved and pair with
the agent through visual engineering discussion, including human-authored code
and skills that teach agents how to use the primitives effectively.

2026-09-05 — Brian clarified “no forks → configuration”: contexts do not have
to own every customization, and pairing must not become fixed core policy.
