# NIGHT-10 — Validate an approval record before it can poison the ask store

ID: NIGHT-10
Status: ready-for-agent
Project: [NIGHT-ASKS — Ask store safety](../projects/ask-store-safety/spec.md)
Type: bug
Priority: high
Created: 2026-10-07
Spec: [First Night reliability](../spec.md)

## Problem

Workers stored a 2,247-character generated replacement question while QUESTION_CHARS is 2,000. Every later ask-store read decoded the invalid record and failed, including the ordinary answer API. Recovery required an explicitly approved backup and bounded display-question repair. This must not become a deploy step.

## Outcome and ownership

Authored Workers validates the complete record before atomic persistence and gives the person a supported, bounded recovery route. The reviewable full change detail remains available separately from its short question.

## Acceptance criteria

- [ ] Exact-limit and over-limit questions, malformed options/answers and generated replacement descriptions are validated on write before the store changes.
- [ ] Rejecting one invalid new record leaves every existing ask readable and answerable, with no partial write.
- [ ] The short display question never silently discards approval identity, fields, granted action, source hashes or full review detail.
- [ ] A supported human recovery route can inspect/repair an invalid display field while preserving immutable approval semantics and prior answers, with a backup/audit receipt.
- [ ] Agents do not get a raw shared-file repair permission or bypass a rejected approval.
- [ ] Prove the original long-question failure and later normal decline/approve sequence using isolated real persistence.

## Evidence

[Approval recovery and exact bounds](../evidence/2026-10-07/deployment-gaps.md). Own Workers ask record/replacement helpers, not Tend core workflow code.

## Comments

2026-10-07 — Existing live repair was explicitly authorized; this ticket addresses prevention and supported recovery.
