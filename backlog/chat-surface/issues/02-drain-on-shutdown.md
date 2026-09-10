# CH-02 — Drain an in-flight turn on daemon shutdown

ID: CH-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)

## Problem

D4 ruled that a daemon restart marks conversations resting and revive resumes
the session file; the only loss is the in-flight turn, visibly recoverable by
sending again. That was acceptable for one user who knows the rule. A stranger
sees a reply stop mid-sentence with no explanation after an upgrade.

## Outcome

A shutdown gives an in-flight turn a bounded grace to settle, and if it does
not, the transcript shows a clear "interrupted by restart" mark with a resend
affordance.

## Acceptance criteria

- [ ] A bounded drain in the sessions phase (a few seconds, configurable),
  joined through the runtime owner; the shutdown latency is measured and
  recorded.
- [ ] An interrupted turn leaves a durable marker the renderer shows, with
  the prompt restored as a draft (D13).
- [ ] Tests through CS-07's harness: restart mid-turn with and without the
  grace expiring.

## Open questions / prerequisites

CS-01 gives shutdown a single path; build the drain on it.

## Comments

2026-09-09 — Opened from LD-06 (D4).
