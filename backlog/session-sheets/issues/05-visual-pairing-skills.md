# SS-05 — Teach and verify visual pairing through agent skills

ID: SS-05
Status: needs-info
Created: 2026-09-09
Type: task
Project: session-sheets
Priority: unprioritized
Blocked by: [CFG-03](../../configuration/issues/03-user-owned-guidance.md), SS-01–04 and WB-04–05 for final integrated verification; incremental guidance starts with each primitive
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Opus 5.5
Effort: high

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

Develop guidance alongside SS-01–04 and WB-04–05. Use the role and toolkit skills described in [What a Tendy reads](../../../docs/agents/guidance.md). Keep the pairing preference replaceable (CFG-03). A skill grants no tools. The [completion proof](../../success.md#ticket-completion-map) calls for a real Pi session, not a Pi-only feature.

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

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#109 (P3)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Genuinely blocked on six other tickets and CFG-03 (itself only partially done -- CFG-03's first three criteria landed per its own 2026-09-09 comment, but its SS-05/CA-04/WF-05 integration criterion is exactly what this ticket needs and is still open). When unblocked, this is skill/guidance authoring plus an evaluative research demonstration with real ambiguity in what counts as success -- Opus territory (research/ADR-adjacent, per the rubric).

Definition gaps:

- 'Choose the smallest coherent skill structure' has no criterion for how to judge 'smallest coherent' -- unverifiable as written.
- The five-step demonstration (motivation.md) has no defined scoring rubric beyond prose ('score exact references, preserved human focus...'); no pass/fail threshold is stated.

Proposed acceptance criteria:

- [ ] Build on packages/tend/src/agent-guidance.ts's existing TEND_BOARD_SKILL/TEND_PAIRING_SKILL (already referenced by apps/daemon/src/agents/source.ts and covered by apps/daemon/src/agents/source.test.ts) rather than starting from nothing -- the ticket's 'inspect and build on the existing Tend board skill' criterion should name this file directly.
- [ ] Define the five-step demonstration's pass condition as: each step completes with the referenced evidence (board shape id, file range, page selector) unchanged in the agent's response, and record one failing repair per unmet step rather than an aggregate score.

Needs Brian:

- Whether Pi remains the only supported agent program for this delivery (ticket states this as given) still holds given SDK-03/AG-01 (Claude Code/Codex/OpenCode support) are separately in progress and not yet blocking this ticket.

Still waits on: CFG-03, SS-01, SS-02, SS-03, SS-04, WB-04, WB-05.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

### 15 December 2026 — What is missing

The shipped `visual-kit` skill already teaches board composition. `bun run guidance` lists it for roles that pick `board.note` or `board.describe`. Pointing at an element of a board page is not proof of picking an element in a live browser or referring to an exact revision of code the person just wrote.

Before the integrated trial, identify the working, user-selectable skill and the calls on main that carry those browser and file references beside the board. Record the supporting tickets or commits here. Until those paths exist, keep the guidance for each available action with that action.

All five steps in [the demonstration](../motivation.md#demonstration-that-proves-the-goal) must pass. Record the exact references at each handoff, whether focus stayed with the person, and the change the Tendy made in response to the person’s code. A lost reference, stolen focus or an ignored contribution fails that step even if the tool succeeded.
