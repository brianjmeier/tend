# ST-15 — Typed verdict tools: one review tool, a verdict the rail checks

ID: ST-15
Status: needs-triage
Type: task
Created: 2026-09-18
Blocked by: [ST-12](12-determinism-line-adr.md)
Spec: [Stations](../spec.md)
Was: new, from Brian's example
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Brian's example for the determinism line: the model must never call approve
when the person wanted request-changes. Where a review's outcome is two or
three free tools (`approve`, `requestChanges`, `comment`), the model chooses a
verb, and a wrong choice reaches GitHub. The adversarial review found the
same shape on the prs presses: `auto-merge` runs `gh pr merge --auto`
(`prs/context.ts`) with no rule check, and the PoC vocabulary could not even
name the real `Press` union.

## Outcome

Review verdicts are one tool with a typed `verdict` parameter; the rail checks
the verdict against state before anything posts; approve and request-changes
never exist as separate tools an agent can pick between.

## Acceptance criteria

- [ ] In the prs context's review lane, one action `review` with `verdict:
  "approve" | "request-changes" | "comment"` and a `reason`; the action
  refuses with a reason when the verdict is not allowed by state (own PR,
  approve on red CI, request-changes with no comment body, a verdict the
  brief did not permit).
- [ ] The lane's brief names the allowed verdicts for this review; the rail
  (`lib/lanes/store.ts` `stops(lane.rules)`) is the check, not the prompt.
- [ ] `autoMerge`, `post` and `push` take the same shape: one tool each with a
  typed intent, checked against `whyNot` before acting; no press reaches
  GitHub from the row without the check.
- [ ] A test per refusal; the audit of every tool in `examples/contexts/brian`
  whose name is a verdict is in the ticket with each one's fate.

## Comments

2026-09-18 — Filed from Brian's ruling of the same day and
`opinions/adversarial-review.md` finding 1 into the Stations project. Needs
triage: whether the rule is a docs/agents guidance line for all authors or
only the prs change.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **needs-triage**.
Ranked **#36 (P1)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Security-relevant rail/tool-surface change (a verb must never be model-chosen) touching the protocol boundary.

Definition gaps:

- Needs a triage decision (docs/agents guidance for all authors vs. prs-only change) before scoping.
- Confirmed current: `auto-merge` in examples/contexts/brian/contexts/prs/context.ts:181-184 is still a free, untyped action wrapping `gh pr merge --auto` with no rule check — the ticket's premise still holds.

Needs Brian:

- Whether the typed-verdict rule becomes docs/agents guidance for all context authors, or applies only to the prs context change.

Still waits on: ST-12.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
