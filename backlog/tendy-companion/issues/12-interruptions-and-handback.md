# TENDY-12 — Define user-controlled interruptions and immediate handback

ID: TENDY-12
Status: needs-triage
Project: [TD-ATTENTION — User-controlled interruptions and handback](../projects/interruptions-handback/spec.md)
Type: prototype
Created: 2026-10-06
Priority: P2 — preserve existing Day/Needs me behavior first
Blocked by: TENDY-03, TENDY-06
Spec: [Tendy](../spec.md)

## User intent

Brian wants Tendy to bring what needs him and let him act immediately, rather
than making him check every station. The person defines interruptions through
a combination of today's Day behavior and Needs me. Tendy's many instances
must make the exact work and owner clear without a global singleton inbox or
an invented core priority model.

## Prototype scope

Map the existing authored request/interruption rules before proposing changes.
Show one actionable question, one failed/unavailable tending assignment and
one optional proposal across Today and a session surface. Keep optional work
reviewable without turning every suggestion into an interruption.

Use meaningful authored facts to name why the person is needed. Distinguish
seen/opened, answered, dismissed, deferred and completed; opening is not an
answer or permission. Show current work/context, original instance conversation
and one existing owner-validated action with truthful pending/outcome states.

## Acceptance

- Rule examples are explainable and editable by the person; existing away
  behavior and explicit independent tending remain distinguishable.
- A ready proposal does not open panes, steal focus or move board geometry.
- Answers target the exact current request/owner; changed or unavailable work
  has a repair/review path and retains unsent input.
- Paused tending remains paused; responding to a question cannot silently
  Resume every rule or grant an instance broader authority.
- No duplicate interruptions for overlapping rules or multiple views; explain
  which source caused attention without conflating it with coverage/liveness.
- Capture light/dark, keyboard, mobile and reduced-motion prototypes; record
  which parts are simulated versus validated existing actions.

## Open choices

Where interruptions appear; grouping and deferral; focus/quiet rules; escalation
when a deterministic end condition returns unresolved work; how team ownership
is shown. These remain design work. No user answer is required to preserve the
confirmed user-controlled policy or today's behavior.

## Comments

2026-10-06 — Filed as a later product design slice. It does not delay the first
inherited assistant proof or authorize notifications/messages to other people.

### 2026-10-07 — NIGHT-aware notice and handback specimens

[NIGHT integration](../night-integration-2026-10-07.md) preserves result access
before the morning report, source-attributed held choices, separate coverage
and freshness, retained recipient/draft and minimized presence. Open/Clear do
not answer an underlying decision or start a double. Existing NIGHT tickets
own their structured records and runtime proof; these are local designs only.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.
