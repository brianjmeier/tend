# CH-06 — Remove a queued prompt

ID: CH-06
Status: needs-info
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)
Difficulty: XS
Model: Brian (human)
Effort: low

## Problem

Queued prompts show as chips, but removing one is blocked on pi upstream
(D7: "queue removal (blocked on pi upstream)").

## Outcome

A queued prompt can be withdrawn before it runs.

## Acceptance criteria

- [ ] Track the pi upstream change; when it lands, add the verb and the chip
  affordance.

## Open questions / prerequisites

Needs the pi version that supports queue removal; not actionable until then.

## Comments

2026-09-09 — Opened from LD-06 (D7).

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-info**.
Ranked **#108 (P3)** in the 2026-09-22 prioritization.
Assignment: XS · Brian (human) · low effort — Blocked on an external upstream dependency, not code in this repo; someone needs to check pi's current release notes before any implementation is possible.

Definition gaps:

- The single acceptance criterion ('track the pi upstream change') is not independently checkable by an agent; this checkout has no vendored pi version to inspect, and the ticket names no re-check owner or date

Proposed acceptance criteria:

- [ ] Confirm the currently installed pi version's release notes for queue-removal support before re-triaging

Needs Brian:

- Whether/when to re-check pi's upstream for the queue-removal capability

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
