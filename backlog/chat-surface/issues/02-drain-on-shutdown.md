# CH-02 — Drain an in-flight turn on daemon shutdown

ID: CH-02
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)
Difficulty: M
Model: Opus 5.5
Effort: high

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

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#10 (P0)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Daemon shutdown-path lifecycle work coordinating with the runtime owner and requiring restart-timing correctness (CS-07 fault harness); concurrency/lifecycle-sensitive, per rubric routes to opus.

Definition gaps:

- The bounded grace period's duration and where it is configured is unspecified (only a generic pi-process drain bound, DRAIN_BOUND_MS in pi-rpc-client.ts, and CS-01's single shutdown path exist today, not a turn-level UX grace)
- No durable 'interrupted by restart' marker or resend-affordance exists yet anywhere in conversation-host.ts, chat-session.ts or Transcript.tsx — this is genuinely unbuilt, not partially built

Proposed acceptance criteria:

- [ ] Name the grace duration's config location and default value explicitly (e.g. a constant beside DRAIN_BOUND_MS)
- [ ] Name where the durable 'interrupted by restart' marker is stored (transcript entry vs session record) so CS-07's harness test has something concrete to assert on

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
