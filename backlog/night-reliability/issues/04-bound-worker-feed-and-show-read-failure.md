# NIGHT-04 — Keep Day's worker feed readable and show a failed read

ID: NIGHT-04
Status: ready-for-agent
Project: [NIGHT-FEED — Bounded worker feed](../projects/bounded-worker-feed/spec.md)
Type: bug
Priority: blocker
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)

## Problem

The live day-workers-v2.json is 2,158,959 bytes. Day reads at most 1,048,576 bytes. A rejected read is swallowed by currentWorkers() into NO_WORKERS, and claimSignals rejects that non-fresh empty feed. Retained Night notes also record approximately 2.07 MiB with 406 archived workers carrying repeated briefs. Day consequently displayed Starting for completed roots, disabled valid worker hops, and provided no double claims.

The reader/fallback/eligibility mechanism is verified against the deployed source and current file. Historical per-tick feed size was not retained, so the exact reason for every Night tick remains an evidence limit.

## Outcome and ownership

Workers publishes a bounded or paged authored feed; Day distinguishes no workers from unreadable or stale data and keeps durable session/request identities usable. Own ai-sharing `brian-setup/tend/lib/day-worker-feed.ts` and its authored Workers/Day consumers. No workflow-specific core path.

## Acceptance criteria

- [ ] A realistic fixture with at least 406 archived workers and long briefs stays within a declared bounded index or uses an explicit supported page protocol.
- [ ] Completed/archived brief history is not repeated in an unbounded live index; detailed history remains available through bounded reads.
- [ ] Oversized, corrupt, missing and stale feeds have distinct visible facts and last successful read time; they never become a healthy empty roster.
- [ ] Actual Night requests/session IDs can still be opened when feed projection fails; an existing worker is not described as gone merely because its feed cannot be read.
- [ ] A Night-shaped integration test proves claims on a fresh resting/dialog feed and an explicit feed-error state on an oversized feed, with no silent dispatch.
- [ ] Verify desktop and phone status/count/navigation against independent session state.

## Evidence

[Double gate trace and exact byte sizes](../evidence/2026-10-07/doubles.md), [UI walkthrough](../ui-walkthrough.md), [original monitor](../evidence/2026-10-07/night-monitor.md).

## Comments

2026-10-07 — First remediation priority: this shared input affects status, navigation, doubles and reports.
