# NIGHT-12 — Route Night build decisions through the existing double

ID: NIGHT-12
Status: ready-for-agent
Project: [NIGHT-DOUBLE — Double decision flow](../projects/double-decision-flow/spec.md)
Type: bug
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Blocked by: [NIGHT-04](04-bound-worker-feed-and-show-read-failure.md)
Related: [NIGHT-05](05-explain-double-dispatch-per-opportunity.md), [NIGHT-06](06-make-wait-decisions-visible-and-structured.md), [NIGHT-08](08-open-last-night-results-before-morning-report.md)

## Creation context

Brian expected doubles to decide what gets built when Fable considered work
buildable, then clarified the existing definition: a double is an agent that
impersonates him. [The authored glossary](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/docs/glossary.md#double--the-agent-that-impersonates-the-user)
and Day's implementation define that user-impersonation role; its identity is
not a choice between a readiness Worker and another reviewer.

The requested work has Fable medium specification questions per ticket,
another Fable medium wait/build assessment, Opus medium on Claude Code for
builds, and GPT 6.1 Sol xhigh on Pi for model compliance refusals, never Codex.

The constructed brief permitted direct Fable BUILD-to-Opus delegation.
No double sessions, claims or grants were recorded. Ten resulting drafts did
not prove the expected user-impersonation decision path ran. The existing
double feature was not missing: the unreadable feed prevented claims, and
the direct handoff did not surface the intended decision for it to answer.

## Outcome and ownership

Wire Night's user-facing build/wait decisions to the existing Day double,
using its scoped user grant, mandate, issuer review and reply/answer actions.
The ordinary Fable assessment Worker remains distinct from the agent
impersonating Brian. Do not add a new reviewer role, redefine double, or
replace its impersonation with a generic model recommendation.

Own trusted authored Day/Workers integration. Core continues to provide
generic sessions, requests, grants and receipts without Night semantics.

## Acceptance criteria

- [ ] Preserve the requested Fable medium specification and independent
  Fable medium assessment, Opus medium Claude Code build, and permitted Pi fallback.
- [ ] A build proposal or unresolved choice intended for Brian is exposed
  through the worker's existing question/rest path with its evidence and
  recommendations, so its double can respond as him under the existing mandate.
- [ ] For this requested Night decision flow, the builder proceeds from an
  attributable authorized double reply/decision; an ordinary Fable assessment
  cannot silently impersonate the user or bypass the expected handoff.
- [ ] Missing assignment, unreadable feed or unavailable authority leaves the
  affected decision visibly held. Do not manufacture a double decision.
- [ ] Reuse the existing user-impersonation identity and issuer-reviewed actions;
  preserve human-only permission, secret and confirmation cases. A double's
  model selection is configuration, not its definition or a new authority grant.
- [ ] Model-level compliance refusal uses GPT 6.1 Sol xhigh on Pi for the
  affected work role. Record it separately from transport failure and
  tool/issuer-review denial; no fallback bypasses an authorization rejection.
- [ ] A scoped CLI route may preserve the actor/action when MCP is unavailable.
  Native in-session agents cannot silently substitute for the required
  independent Worker or for the user's double.
- [ ] Persist the link between window, task, assessment, double/claim/grant,
  its reply or held result, admitted builder and output. Restart/retry cannot
  duplicate a build or apply a response to changed work.
- [ ] Last night distinguishes worker assessment from user-impersonation
  decision, and shows who answered, effective models, fallback and held reasons.
- [ ] An isolated Night-shaped integration test runs the implemented double:
  first-person response, issuer review, BUILD and HOLD, no assignment, refused
  authority, retry/restart and window end. It fails if the expected reply is
  bypassed, even when a draft PR is eventually produced.

## Evidence and distinction

[The monitor](../evidence/2026-10-07/night-monitor.md) and
[double audit](../evidence/2026-10-07/doubles.md) establish the absence of
recorded doubles. Existing implementation is in
[Day's runtime](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/runtime.ts)
and [dispatch](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/doubles/dispatch.ts).
NIGHT-04 repairs the feed, NIGHT-05 explains dispatch, and NIGHT-06 presents
decisions. This ticket proves their integration into the requested Night flow.

## Comments

2026-10-07 — Initially filed with an unnecessary second-Fable/double role-mapping
question. Brian corrected it: the double already impersonates him. The
question is removed; scope is integration of the implemented mechanism,
not defining another actor. No live worker or authority was changed.
