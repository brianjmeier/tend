# NIGHT-08 — Open Last night results even before its narrative report exists

ID: NIGHT-08
Status: ready-for-agent
Project: [NIGHT-RESULTS — Last night results](../projects/last-night-results/spec.md)
Type: feature
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Blocked by: [NIGHT-04](04-bound-worker-feed-and-show-read-failure.md)

## Problem

At 07:54 the Reviews row said Last night 00:19–07:00, 15 started, but Open last night was disabled because no morning report read the night yet. This was before the scheduled 08:00 narrative sweep, so the capture does not establish a failed sweep. It establishes that Brian cannot inspect completed Night results when the window ends without visiting workers one by one.

## Outcome and ownership

An always-openable authored Last night result view appears when the window exists. The narrative report is a later enrichment, with its due/generating/failed state shown separately.

## Acceptance criteria

- [ ] At Night end show one cohort summary and per-item outcomes: active, draft/reported result, waiting on a decision, program request, failure or unknown/stale.
- [ ] The captured case can account for ten drafts, four prose-WAIT items and existing THE-5689's program request; it does not treat 15 started as 15 still running.
- [ ] Each item links directly to its existing worker, report/result reference and relevant decision; keep a last-observed timestamp and connection/feed limits.
- [ ] Show doubles assigned/answered/held/suppressed with reasons from NIGHT-05; zero is informative.
- [ ] Before 08:00, Open last night opens the raw ledger and says when the narrative report is due; report failure leaves the ledger usable.
- [ ] Do not infer result meaning from arbitrary JSON or prose in core, automatically merge PRs, or start a new agent merely to read the ledger.
- [ ] Screenshot/interaction proof covers ended Night before its sweep, completed sweep, failed sweep, stale connection and phone layout.

## Evidence

[Reviews and worker/PR screenshots](../ui-walkthrough.md). Own authored Day night/report/presentation views and their structured result inputs.

## Comments

2026-10-07 — Prefer this as the main Night review entry rather than adding another dense generic dashboard.
