# NIGHT-RESULTS — Last night results

ID: NIGHT-RESULTS
Status: ready-for-agent
Primary tickets: NIGHT-08, NIGHT-09
Canonical source: main 26301a3e980b2bdddfd7bd233268c574a19d5c37

## Current evidence

At 07:54 the recorded Last night entry said 00:19–07:00 and fifteen started
but could not open before the 08:00 narrative report. The
[walkthrough](../../ui-walkthrough.md) shows a settled prose-WAIT Worker and a
draft report both grouped under Done. The
[monitor](../../evidence/2026-10-07/night-monitor.md) preserves the exact
worker/PR mapping: ten drafts, four waiting first-stage workers and THE-5689's
separate program request. Four workers do not mean four total questions;
THE-4792 alone has four.

## Outcome

Once a Night window exists, its raw result ledger can be opened without a
model, narrative report or successful feed read. Narrative due/generating/
failed is a separate enrichment. Session lifecycle and explicit work outcomes
remain distinct in Day and Workers.

## In scope

- [NIGHT-08](../../issues/08-open-last-night-results-before-morning-report.md):
  cohort identity, per-item outcome/evidence/decision links, observation
  limits, double facts and a usable raw ledger before and after narrative.
- [NIGHT-09](../../issues/09-separate-inactive-from-completed-work.md):
  Inactive, Awaiting your decision, Draft reported, Returned, Reported failure
  and unknown/stale outcome projection; accessible full names and authored
  cohort filtering.

## Out of scope

New model sweeps merely to read results; automatic review/merge/approval;
inferring outcomes from arbitrary JSON/prose in core; counting starts as
success; disabled worker doors caused solely by a failed authored feed.
Candidate tracing belongs NIGHT-05 and decision admission NIGHT-06/12.

## Responsible modules

- Authored [Night facts](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/night.ts),
  [Day draw](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/draw.ts),
  [presentation](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/presentation.ts)
  and [view](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/tend.view.tsx).
- [Report data](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/report.ts)
  and [report view](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/day/report-view.tsx)
  enrich the ledger, never own its admission.
- [Workers view](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/tend.view.tsx)
  and [row projection](https://github.com/get-theo-ai/ai-sharing/blob/main/brian-setup/tend/contexts/workers/view-model-rows.ts).
  Generic runtime first-turn/rest gating remains NIGHT-03.

## Dependencies

- Complete fresh/stale/failed projection requires
  [NIGHT-04 M2/M3](../bounded-worker-feed/spec.md#ordered-milestones).
  The first ledger slice can use durable cohort identities and explicitly
  unknown observations before the feed repair finishes.
- Coverage details consume [NIGHT-05 M1](../double-decision-flow/spec.md#ordered-milestones);
  explicit waiting/outcome labels consume NIGHT-06 M2. Unknown historical
  per-tick reasons are never filled in to satisfy the UI.
- NIGHT-12 supplies later build-decision provenance. Ledger admission and
  NIGHT-12's reply gate are independent; neither waits on the other's complete
  project or on TENDY-03/new design approval.

## Ordered milestones

1. **M1 — Raw ledger door (NIGHT-08).** Use the persisted window and cohort
   identities. Open before 08:00 and during missing/failed narrative without
   creating a session; known worker doors retain exact identities.
2. **M2 — Honest outcomes (NIGHT-09).** Separate conversation inactivity,
   structured WAIT, reported draft, returned result, failure and unobserved
   state. Preserve the different units of starts, workers and questions.
3. **M3 — Source and coverage receipts (NIGHT-08).** Render observation time
   only when retained; feed/connection limits and unknown last success are
   explicit. Show assigned/answered/held/suppressed double facts only when
   recorded.
4. **M4 — Accessible complete flow (NIGHT-08/09).** Verify ledger before
   sweep, completed sweep, failed sweep, stale connection and narrow layout;
   traverse to existing worker, result, PR and decision with full accessible
   names.

## Concrete done gate

The fifteen-start fixture accounts for ten draft reports, four waiting
workers and one program request without declaring fifteen successes.
Before the narrative, the person can open the raw ledger and THE-4792's exact
worker; narrative failure and unreadable feed preserve those doors. The same
WAIT and draft reports have truthful distinct labels in desktop/phone Workers.
Screenshots/ARIA plus independent cohort/session/PR reads establish the flow.

## Small first slice

Make Open last night depend on the existing window, not the morning report.
Show a raw cohort list with known worker links, narrative due time and explicit
unknown observations; add a pre-sweep/no-agent regression.

## Open decisions

Select the bounded outcome projection and where narrative enrichment sits in
the existing Day review surface. Decide how to present unknown observation
times without implying freshness. These are composition choices, not authority
or double-definition decisions.

## Design and evidence references

[Night result design](../../../tendy-companion/design-system-2026-10-07/screens/21-night-results.html),
[Today integration](../../../tendy-companion/design-system-2026-10-07/screens/11-today.html),
[Workers integration](../../../tendy-companion/design-system-2026-10-07/screens/12-workers.html),
[five-step walkthrough](../../ui-walkthrough.md).
The canvases are proposed optional references; their existence is not runtime
or accessibility completion evidence.
