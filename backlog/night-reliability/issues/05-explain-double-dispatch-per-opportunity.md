# NIGHT-05 — Record why each double opportunity was dispatched or held

ID: NIGHT-05
Status: ready-for-agent
Project: [NIGHT-DOUBLE — Double decision flow](../projects/double-decision-flow/spec.md)
Type: feature
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)
Blocked by: [NIGHT-04](04-bound-worker-feed-and-show-read-failure.md)

## Problem

There were no active or archived double-for refs, durable claims or double grants for this Night. The fifteen original roots and separate builder have recorded resting/dialog signals inside its AFK window; six retired children are excluded. Zero Catch up counters do not distinguish no candidate, unreadable feed, claim refusal, grant failure or send failure.

## Outcome and ownership

Authored Day records a bounded per-window candidate/dispatch trace and presents why a double did or did not act. Core continues to carry opaque authored data and ordinary grants.

## Acceptance criteria

- [ ] For each signal retain source freshness/age, eligibility result, reason, claim/epoch identity, assigned double ID, grant result, send result and settlement/retirement.
- [ ] Use bounded retention and idempotent stage receipts; no full worker brief, transcript, credentials or private calendar contents in the diagnostic index.
- [ ] Show zero doubles with a concrete reason and affected count, instead of suggesting AFK alone proves coverage.
- [ ] Integration fixtures cover fresh resting and dialog signals, unreadable feed, missing authority, grant/send refusal, restart, Back and duplicate ticks.
- [ ] Audit each created double through its own bounded transcript and decision trail; where none was created, show the individual suppressed opportunity.
- [ ] Do not expand double permissions or auto-answer human-required approvals to make an empty counter disappear.

## Evidence

[Per-opportunity matrix and gates](../evidence/2026-10-07/doubles.md), [sanitized state reading](../evidence/2026-10-07/doubles-evidence.json).

## Comments

2026-10-07 — Distinct from NIGHT-04: fixing feed size enables candidates; this ticket explains the later dispatch stages.
