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

- [x] A `schemaVersion` on the document and a single migration ladder from
  each older version; decoder-side backfills move into it.
- [x] The writer keeps the last N accepted documents; on decode failure the
  daemon renames the bad file aside, starts from the newest decodable one and
  logs the refusal reason and the file names (CS-01 makes that visible).
- [x] A document written by a newer build is refused with the two versions
  named, not treated as corrupt (pairs with CS-04).
- [x] Tests: unknown key, truncated JSON, newer-version document, and a
  successful migration from the oldest supported version.
- [x] `docs/architecture.md` §2 records the version and the quarantine rule.

## Open questions / prerequisites

PERF-02 evaluates persistence growth and SQLite; this ticket stays on the JSON
document and must not pre-empt that decision.

## Comments

2026-09-09 — Opened from the core stability audit.

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-05`.

Decisions:

- The version lives on the file, not the value. `state-document.json` wears a
  `schemaVersion` (now 1) and a `buildId` (`TEND_BUILD_ID`) envelope in front
  of the document; the in-memory `StateDocument` and the wire snapshot carry
  neither. Version 0 is the unversioned file every earlier build wrote.
- One ladder, `STATE_DOCUMENT_MIGRATIONS` in
  `apps/daemon/src/state/state-document-version.ts`, one rung per version,
  applied to the raw parsed JSON before the strict decoder. The 0 → 1 rung
  carries the three backfills that used to happen elsewhere: `updatedRevision`
  0 for a context written before recency (the plan's §7 rule), first-sighting
  session clocks (`bootstrap/daemon-sidecar.ts`'s boot write, now removed with
  `sessions/session-clocks.ts`), and kept inbox attention by kind (`3743843d`,
  formerly inside `decodeKept`). The decoder now requires `updatedRevision`
  and a kept row's `needsYou`; the clocks stay optional in the type because
  the runtime type allows their absence, but no code backfills them any more.
- N = 3 kept generations (`state-document.json.1`…`.3`), matching the daemon
  log's three. Each commit shifts them by rename and hard-links the standing
  file to `.1` before the atomic replacement, so the current name exists at
  every instant and the write path (temp + fsync + rename + dirsync) is
  unchanged. A failed shift is logged and the commit proceeds.
- Quarantine: an undecodable file (bad JSON, truncated, unknown key, any
  decoder refusal) is renamed to `<name>.rejected-<ISO stamp>`; the walk
  continues newest-first through the generations and boots from the first
  that decodes, else empty. Every step is a `daemonLog` line naming the
  reason and both file names. A permission or I/O error on a file is still a
  boot failure, never a quarantine. Whatever opening changed (migration,
  recovery, quarantine to empty) is committed at once as one revision under
  this build's version, so a first sighting is stamped exactly once and the
  next boot reads the current file as itself.
- A newer `schemaVersion` raises `StateDocumentNewerError` naming both schema
  versions and both build ids; the file stays in place, no generation is
  consulted (booting from older state would fork what the newer build wrote)
  and the daemon exits 1 through the fatal path. Only the integer is compared;
  build ordering is CS-04's.
- The remote state migration (`machines/remote-state-migration.ts`) reads the
  legacy document through the same ladder and writes the rewritten one under
  the envelope, so a moved daemon never re-migrates.
- PERF-02 is untouched: still one JSON file, same writer.

Tests: `state/state-document-version.test.ts` (the ladder: every 0 → 1
rule, newer-version refusal with both versions and builds, envelope
strictness, round trip), `state/state-writer.test.ts` (unknown key,
truncated JSON, invalid JSON, newer version left in place, permission error
still fatal, three kept generations, boot from the newest decodable
generation, missing current with kept generations, migration from the oldest
supported document committed once and restored as itself),
`bootstrap/daemon-sidecar.test.ts` (a real daemon boots past a corrupt file
with the refusal in `daemon.log`; a newer build's file exits 1 naming the
versions). The CFG-04 fixture tests now go through the ladder and assert the
strict decoder refuses the unversioned file.

Verification (all in the worktree):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (full run, detached): 2759 pass, 71 fail, every failure in the files known
  to fail identically on the clean base checkout in this sandbox
  (`machine-ssh` 27, `desktop-preview` 19, `packaged-daemon.behavior` 15,
  `remote-hosting` 3, one each in `walking-skeleton`,
  `remote-daemon-process-identity`, `machine-provisioner`,
  `conversation-host`, `context-hosting`, `context-discovery`,
  `agents/source`). An earlier full run also showed `conversation-host >
  accepted kill stays successful when source cleanup fails`; `bun test
  apps/daemon/src/conversations apps/daemon/src/agents` fails that test the
  same way on `/home/user/tend`, so it is environmental too.
- `bun test apps/daemon/src/state apps/daemon/src/sessions
  apps/daemon/src/bootstrap/context-failure-isolation.test.ts` and
  `bun test apps/daemon/src/bootstrap/daemon-sidecar.test.ts -t "state
  document"`: 0 fail.
- `bun run check-deps` (boundaries + runtime ownership): green.
- `bun run check-types:core`: green.
- No Rust touched; Cargo gates not run.

One existing test changed meaning: `context-failure-isolation.test.ts`
pinned "an invalid `state-document.json` exits before health is served"; it
now asserts the quarantine (health served, empty board, the bad file kept
whole under its rejected name). The `source-publication-authority.json`
case is unchanged. Nothing left undone.

