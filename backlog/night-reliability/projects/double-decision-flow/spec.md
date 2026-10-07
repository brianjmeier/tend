# NIGHT-DOUBLE — Double decision flow

ID: NIGHT-DOUBLE
Status: ready-for-agent
Primary tickets: NIGHT-05, NIGHT-06, NIGHT-12
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

The [audit](../../evidence/2026-10-07/doubles.md) found no active/archived
double refs, durable claims or double grants. Resting/dialog opportunities
were present; an unreadable feed prevented eligibility under deployed code.
Four roots reported prose WAIT, and THE-4792 alone contained four questions.
Historical per-tick claim/grant/send reasons were not retained.

A double already [impersonates Brian for one Worker](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/docs/glossary.md#double--the-agent-that-impersonates-the-user)
through its existing scoped user grant, mandate, issuer review and first-person
reply path. Its definition is settled. The independent Fable readiness Worker
is a different actor. The double's model selection is configuration; it
neither defines that role nor grants new authority.

## Outcome

Each eligible opportunity has an attributable bounded trace. WAIT and BUILD
proposals surface as explicit decisions. The intended builder proceeds from
the existing double's authorized reply as Brian; a Fable readiness result
cannot silently substitute for that user-impersonation decision.

## In scope

- [NIGHT-05](../../issues/05-explain-double-dispatch-per-opportunity.md):
  freshness, eligibility, claim/epoch, assigned double, grant, send, settlement
  and retirement receipts with concrete observed held/suppressed reasons.
- [NIGHT-06](../../issues/06-make-wait-decisions-visible-and-structured.md):
  idempotent bounded WAIT decisions, recommendation/owner/input identity,
  known worker links and actor-preserving scoped MCP/CLI fallback.
- [NIGHT-12](../../issues/12-require-double-build-decision.md): the existing
  question/rest and reviewed-answer path gates the builder, with BUILD/HOLD
  provenance, effective models, fallback and replay fencing.

## Out of scope

New reviewer roles; redefining double; blanket permission expansion; answering
human-only permission/secret/confirmation cases; arbitrary prose parsing in
core; silently replacing required independent Workers with in-session agents.
TENDY-03's future per-session agreements are separate work and do not gate
repairing existing away/Night doubles.

## Responsible modules

- [Existing double runtime](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/runtime.ts),
  [claims](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/claims.ts),
  [dispatch](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/dispatch.ts),
  [gate](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/gate.ts) and
  [store](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/store.ts).
- [Day station](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/station.ts),
  [Night workflow](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/night.ts)
  and [Workers station](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/station.ts).
- [Ask actions](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/asks-actions.ts) and
  [answer presentation](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/lib/ask-answer.tsx)
  are coordination seams; shared ask-store write validation belongs to
  NIGHT-10, not a second implementation here.

## Dependencies

- NIGHT-05 and NIGHT-12 fresh-input proofs require
  [NIGHT-04 M2/M3](../bounded-worker-feed/spec.md#ordered-milestones).
  Their malformed/unreadable-input held cases can be implemented earlier.
- NIGHT-12's builder-admission milestone requires NIGHT-05's stage receipts
  and NIGHT-06's attributable decision identity, both owned here.
- New records using the shared ask store require
  [NIGHT-10 M1](../ask-store-safety/spec.md#ordered-milestones), validated
  atomic writes. This does not wait for its later human recovery UI.
- NIGHT-08 consumes these receipts. Its complete results view is not a
  prerequisite for the reply/build gate; the gate can be verified through
  the existing Day/Workers decision view and independent durable receipts.

## Ordered milestones

1. **M1 — Opportunity trace (NIGHT-05).** Bound retention and stage IDs.
   Prove fresh resting/dialog, unreadable input, missing authority and
   claim/grant/send refusals. Unknown historical stages stay unknown.
2. **M2 — Structured WAIT and answer surface (NIGHT-06).** Record affected
   tickets, recommendations, required actor, session and input revision once.
   Prove the four prose-WAIT workers and THE-5689's distinct program request.
3. **M3 — Authorized build/wait handoff (NIGHT-12).** Preserve Fable medium
   specification and independent Fable medium assessment, then the existing
   double's reviewed first-person decision before Opus medium on Claude Code.
   A model-level compliance refusal may use GPT 6.1 Sol xhigh on Pi for that
   work role; never Codex and never a fallback around tool/issuer denial.
4. **M4 — Replay, restart and window end (NIGHT-05/06/12).** Fence stale
   input and changed work, duplicate ticks/replies/builds, Back and retirement;
   retain truthful outcomes of admitted work and visible held cases.

## Concrete done gate

An isolated Night-shaped integration test actually runs the implemented
double through its scoped issuer-reviewed action. It proves BUILD and HOLD,
first-person attribution, no assignment, refused authority, actor-preserving
CLI fallback, duplicate/restart replay and window end. It fails if a builder
is admitted directly from Fable's recommendation even when a draft PR appears.
Canonical NIGHT-05/06/12 acceptance remains the completion checklist.

## Small first slice

Persist one bounded opportunity receipt for a known fresh resting Worker and
one explicit unreadable-feed receipt, then show their reasons. Introduce no
new authority; this makes the current gate inspectable before broad handoff
changes.

## Open decisions

Choose bounded trace retention and the decision-record projection/short
question format. Document the exact existing granted action that answers
each supported dialog; unsupported or human-only cases stay held. There is
no open question about what a double means.

## Design and evidence references

[Canonical Night contract](../../spec.md),
[opportunity evidence](../../evidence/2026-10-07/doubles-evidence.json),
[decision walkthrough](../../ui-walkthrough.md),
[proposed Night actor/result canvas](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html).
Design approval is optional and cannot postpone the legacy functional gate.
