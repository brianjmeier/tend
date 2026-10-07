# NIGHT-12 — Require the double's decision before a recommended build starts

ID: NIGHT-12
Status: needs-triage
Type: feature
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Blocked by: [NIGHT-04](04-bound-worker-feed-and-show-read-failure.md)
Related: [NIGHT-05](05-explain-double-dispatch-per-opportunity.md), [NIGHT-06](06-make-wait-decisions-visible-and-structured.md), [NIGHT-08](08-open-last-night-results-before-morning-report.md)

## Creation context

Brian clarified after the first Night: “what I expected was for the doubles
to decide what gets built if Fable says something could be build.”
The original request specified Fable medium for each ticket's spec questions,
another Fable medium for wait/build assessment, Opus medium on Claude Code
for building, and GPT 6.1 Sol xhigh on Pi for model compliance refusals,
never Codex.

The launch brief instead let a second Fable delegate Opus on BUILD directly.
No double sessions, claims or grants were recorded. Ten drafts are outputs,
not proof that Brian's intended double-led decision process happened.
Fixing the unreadable feed alone does not enforce this missing handoff.

## Outcome and ownership

Trusted authored Day/Workers records the separate roles and gates a build on
an attributable double decision. A Fable readiness recommendation cannot
stand in for the double acting on Brian's behalf. Core supplies ordinary
scoped sessions, requests, grants and receipts without Night semantics.

## Role mapping to settle before implementation

The separate Fable medium decider could itself be the double, or a double
could review that Fable's assessment. Brian established double ownership of
the decision; he did not explicitly request an additional actor beyond the
two Fable passes. Resolve this mapping before implementation. Do not silently
add a third decision-stage agent, another approval layer or extra model cost.
The simplest proposed match is for the second Fable to serve as the double
under its scoped Night mandate.

## Acceptance criteria

- [ ] Each ticket has a Fable medium specification result and an independent
  Fable medium wait/build assessment with questions, proposed answers and evidence.
- [ ] Record the agreed role mapping, effective models and who acts for Brian.
  The double gets the task's mandate and standing decisions and records BUILD
  or HOLD/WAIT with its reason; the independent Fable may fill that role if agreed.
- [ ] Only a recorded authorized BUILD decision admits the Opus medium
  Claude Code builder. No direct Fable-to-Opus handoff bypasses this gate.
- [ ] Missing double assignment, unreadable input, an unavailable stage or
  an unanswered human-required decision leaves the build visibly held; it
  never silently becomes permission for a worker to build itself.
- [ ] Preserve existing issuer-reviewed grants and human-only permission,
  secret and confirmation cases. This ticket grants no blanket approval rights.
- [ ] A model-level compliance refusal uses GPT 6.1 Sol xhigh on Pi for the
  affected role. Distinguish it from transport failure or tool/issuer-review
  denial; do not bypass an authorization denial by switching models.
- [ ] A scoped CLI route may preserve the same actor and action when MCP is
  unavailable; native in-session agents cannot silently replace the required
  independent worker or double. Record any explicitly approved plan revision.
- [ ] Persist task/window, specification, assessment, double session/grant,
  decision, builder and result identities so retry/restart cannot duplicate
  a build or apply an old decision to changed work. Do not start new builds
  after the Night window ends.
- [ ] Last night shows who assessed, who decided, the effective models,
  fallback reason and why a held item did not build.
- [ ] Isolated integration proof covers BUILD, HOLD, missing double, refusal
  fallback, forbidden authorization bypass, restart/retry and Night end.
  A test fails if a builder starts before its double decision.

## Evidence and distinction

[The recorded run](../evidence/2026-10-07/night-monitor.md) and
[double opportunity audit](../evidence/2026-10-07/doubles.md) establish the
missing doubles. NIGHT-05 explains dispatch; NIGHT-06 makes questions visible.
This ticket enforces the newly clarified decision handoff and verifies the
process, not just the number of resulting PRs.

## Comments

2026-10-07 — Filed after Brian confirmed the expectation gap. Double ownership
is explicit; the role mapping above is still a triage question. No live agent
was resumed, steered or granted additional authority.
