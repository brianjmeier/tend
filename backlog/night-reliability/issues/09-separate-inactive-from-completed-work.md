# NIGHT-09 — Separate an inactive conversation from completed work in Workers

ID: NIGHT-09
Status: ready-for-agent
Project: [NIGHT-RESULTS — Last night results](../projects/last-night-results/spec.md)
Type: bug
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Related: [NIGHT-06](06-make-wait-decisions-visible-and-structured.md), [NIGHT-08](08-open-last-night-results-before-morning-report.md)

## Problem

The current Workers Done 41 group contains both a completed draft report and THE-4792's WAIT report with four questions. Both wear settled and a green dot. Day meanwhile calls the same existing workers unavailable because it cannot read their feed. These labels mix program rest, terminal report receipt and work outcome.

## Outcome and ownership

Authored Workers uses truthful lifecycle names and separate explicit outcomes; Day's result view supplies cohort/result context. A positive revision or resting program never proves a ticket is done.

## Acceptance criteria

- [ ] Inactive/settled conversation state is visibly distinct from completed draft, awaiting decision, reported failure and returned supervised result.
- [ ] Group headings and counts do not classify a WAIT report as Done solely because the program is idle.
- [ ] A direct session link remains available when the authored feed is unreadable; an unavailable remote shows last-observed state and reason rather than a fictitious current outcome.
- [ ] A Night cohort filter narrows the 45-worker list using authored lineage, not display-name parsing in core.
- [ ] Keyboard/screen-reader labels state the status and action; truncated titles can be expanded; decision controls have visible labels.
- [ ] Compare the two captured worker reports against the same list on desktop and phone.

## Evidence

[Five-step walkthrough](../ui-walkthrough.md), especially steps 1–3. Own the Workers and Day authored views; shared renderer receives plain facts.

## Comments

2026-10-07 — This is a truth/meaning correction with a visual proof, not a cosmetic rename alone.
