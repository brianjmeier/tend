# NIGHT-06 — Put a worker's WAIT decision where Brian can answer it

ID: NIGHT-06
Status: ready-for-agent
Project: [NIGHT-DOUBLE — Double decision flow](../projects/double-decision-flow/spec.md)
Type: feature
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Related: [NIGHT-05](05-explain-double-dispatch-per-opportunity.md)

## Problem

THE-4792, THE-4560, THE-4769 and THE-4822 ended with prose decisions for Brian but zero pending program requests. They appeared settled under Done and their questions required reading long transcripts. Resting still counts as a double signal under Day's current rules; no formal request is not, by itself, a reason to assert that no double could be assigned.

## Outcome and ownership

Authored Workers/Day give a WAIT result a structured, attributable decision record with recommendations and a direct worker link. The agent brief supplies an explicit scoped fallback when its MCP route is unavailable. Core does not parse prose to invent a decision.

## Acceptance criteria

- [ ] A WAIT report files one idempotent bounded decision/ask, naming affected tickets, recommendations, who must decide and the session/input revision.
- [ ] The same scoped authored action works through MCP and the normal CLI fallback, without becoming a human caller.
- [ ] Day and Workers show Awaiting your decision separately from completed drafts and ordinary inactive turns, including when a feed read failed.
- [ ] Preserve issuer-reviewed grant and action authority; explicitly distinguish what a double may recommend/answer through a granted action from approvals reserved for Brian.
- [ ] A callback or reply cannot retarget another session, duplicate the ask, silently approve a security decision or replay stale input.
- [ ] Verify the four recorded prose-WAIT cases and THE-5689's distinct program questions dialog; expose an unsupported action as a held reason.

## Evidence

[Actual waiting worker screen](../ui-walkthrough.md), [opportunity matrix](../evidence/2026-10-07/doubles.md). Human decisions remain unanswered; this filing grants no new authority.

## Comments

2026-10-07 — The desired outcome is discoverable decisions, not automatic approval.

2026-10-07 — Brian clarified that a double should decide whether a Fable
recommendation proceeds to build. [NIGHT-12](12-require-double-build-decision.md)
owns that gate. This ticket remains the structured decision/question surface;
making WAIT visible alone does not satisfy the full Night handoff.

2026-10-07 — The double's meaning is already implemented: it impersonates
the user under scoped authority. NIGHT-12 now covers integrating that existing
reply path, not an additional reviewer or a question about the role's identity.
