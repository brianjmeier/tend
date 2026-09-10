# CS-05 — Version and quarantine the state document

ID: CS-05
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The state document decoder is strict-keyed with no schema version and no
backup or quarantine (`state/state-document.ts:1170-1190`,
`state/state-writer.ts:110-125`). An unknown key after a downgrade or a
truncated file prevents boot with no message that reaches a person. Migration
happens ad hoc at the decoder (inbox attention in `3743843d`, session clocks in
`daemon-sidecar.ts:456`), which is the pattern that makes the next field a
boot risk. The write path itself is sound.

## Outcome

The daemon boots from the newest decodable document, keeps the bad one aside,
says loudly what it did, and migrates by version rather than by guesswork.

## Acceptance criteria

- [ ] A `schemaVersion` on the document and a single migration ladder from
  each older version; decoder-side backfills move into it.
- [ ] The writer keeps the last N accepted documents; on decode failure the
  daemon renames the bad file aside, starts from the newest decodable one and
  logs the refusal reason and the file names (CS-01 makes that visible).
- [ ] A document written by a newer build is refused with the two versions
  named, not treated as corrupt (pairs with CS-04).
- [ ] Tests: unknown key, truncated JSON, newer-version document, and a
  successful migration from the oldest supported version.
- [ ] `docs/architecture.md` §2 records the version and the quarantine rule.

## Open questions / prerequisites

PERF-02 evaluates persistence growth and SQLite; this ticket stays on the JSON
document and must not pre-empt that decision.

## Comments

2026-09-09 — Opened from the core stability audit.
