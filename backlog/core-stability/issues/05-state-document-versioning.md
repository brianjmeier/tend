# CS-05 — Version and quarantine the state document

ID: CS-05
Status: done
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
  log's three. Each commit writes and syncs the replacement in its temp,
  then shifts the generations by rename and renames the standing file to
  `.1`, then renames the temp into place (`writeOwnerFile`'s
  `beforeReplace` hook is that one instant). Every file has exactly one
  name: never a copy, never a hard link. A failed shift is logged and the
  commit proceeds.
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


2026-09-10 — Adversarial review on the same branch.

Findings and what changed:

- **Major, fixed.** The first cut kept `.1` as a *hard link* to the standing
  file before the atomic replacement. That leaves `state-document.json`
  with two links for the whole temp-write-and-fsync window of every commit,
  and permanently whenever the write after the link does not land (ENOSPC,
  a kill between link and rename). The remote user service's systemd
  `ExecStartPre` (`VALIDATE_MIGRATION_AUTHORITY`, `file_links = 1`) and the
  state migration's `validateOwnedFile`/`readPrivateFile` (`nlink !== 1`)
  refuse exactly that, so one unlucky commit could stop a remote daemon
  from ever starting again under systemd. The generation is now kept by
  rename inside a new `beforeReplace` hook of `writeOwnerFile`, run after
  the replacement is durable in its temp and before it takes the name: the
  shift happens only for a write that will land, every file ever has one
  name and one inode, and the current name is absent only between two
  adjacent renames — a window the opener already covers by walking to
  `.1`. Tests: `owner-file.test.ts` (the hook's instant; a throwing hook
  leaves the target and removes the temp), `state-writer.test.ts` (`nlink`
  1 and four distinct inodes across current and `.1`–`.3`; a commit that
  cannot serialize shifts nothing).
- **Minor, fixed.** A quarantine logged the refusal only *after* the rename
  to `.rejected-<stamp>`; a rename that failed took the reason with it and
  surfaced as a bare `ENOTDIR`/`EACCES`. The reason is now spoken first and
  a failed rename fails the boot naming both the refusal and the rename
  error (`state-writer.test.ts`: the rejected name held by a directory).
- **Minor, fixed.** The remote state migration's path through the ladder
  (`rewriteRemoteStateDocumentV1`, the published file's envelope, the
  newer-version rethrow) had no test; three were added to
  `remote-state-migration.test.ts`.

Left as is, for a human to weigh:

- `openStateWriter` still runs before `claimDaemonLock` in
  `bootstrap/daemon-sidecar.ts` (pre-existing order). Quarantine and the
  open-time commit are side effects that now happen before the lock, so a
  second daemon instance racing a running one could, in the microsecond
  window between the two renames of a commit, read a missing current file,
  boot from `.1` and commit the previous revision over the running daemon's
  file (its next commit repairs it). Moving the lock ahead of the writer
  would close this, but it changes boot rollback order and is outside this
  ticket.
- The generations and `.rejected-*` files in a legacy remote root
  (`/tmp/tend-daemon-<uid>/state`) are neither migrated nor retired by the
  remote state migration (`LEGACY_STATE_ENTRIES` is exact by design); they
  are left behind as litter.
- `.rejected-<stamp>` files are never pruned.
- The permission-failure test in `state-writer.test.ts` is a no-op when
  the suite runs as root (as in this sandbox).
- Two generic decisions the reviewer agrees with but that a human should
  know: a *generation* at a newer schema than this build, reached only
  because the current file was quarantined, is a boot failure like a newer
  current file; and session clocks stay optional in `SessionRecord` while
  nothing in the daemon creates a record without them any more.

2026-09-10 — Second adversarial review on the same branch.

Findings and what changed:

- **Major, fixed.** The generation shift moved `.1` to `.2` *before*
  renaming whatever stood at the current name into `.1`, so anything at
  the document's path was parked in a generation slot — a directory
  included. `context-hosting.test.ts:1087` blocks a commit exactly that
  way (a directory at the document path) and expects `host.reload` to
  reject; on this branch the directory went to `.1`, the replacement
  landed, and the test failed in the full run under the name "the walking
  skeleton > a persistence failure commits neither a retained receipt nor
  its activation" — which the earlier verification counted as the
  environmental `walking-skeleton` failure. It is not environmental (the
  file only fails to *load* in isolation here, because of a Bun macro; in
  the full run it loads and that test ran). In production the same path
  turns a loud persistence failure into a directory the next shifts trip
  over (`EISDIR`, a warning per commit) and a recovery walk cannot read.
  The shift also pushed a hole through the generations when the current
  name was absent (the instant between the two renames, recovered at open
  from `.1`), dropping `.3` for nothing. `saveStateDocumentFile` now
  `lstat`s the standing document first: absent shifts nothing (the kept
  ones already are the previous accepted documents); anything that is not
  a regular file is logged and left for the replacement's rename to refuse
  as it always did; only a regular file is kept as `.1`. Tests in
  `state-writer.test.ts`: a directory at the name (commit rejects, nothing
  moved, `.1` untouched, one warning), a missing current name (no hole,
  `.3` kept), and the open-time recovery leaving its source generation in
  place. `docs/architecture.md` §2 records the rule.
- **Minor, fixed.** The permission-failure test is a no-op as root (how
  this sandbox runs the suite), so nothing proved that a read error is a
  boot failure rather than a quarantine. Added: a directory at the
  document's name fails the open with the read's own error, sets nothing
  aside and consults no generation.

Checked and found sound: the 0 → 1 rung reproduces the deleted
`backfillSessionClocks` exactly (same `createdAt ?? stamp`,
`lastActiveAt ?? createdAt ?? stamp`, archive included) and both spawn
paths (`conversation-host.ts`, `session-host.ts`) stamp `createdAt` at
spawn, so nothing creates an unclocked record now that the boot write is
gone; the identity commit at open really commits (`createDurableDocument`
saves any non-`undefined` revise); `sessions/inbox` is imported by the
ladder for `declaredAttentionOf` and imports the writer as a type only, so
no cycle; the remote migration's published-authority walk accepts the
generations (0600, one link) and its exact-manifest check covers the
staging directory only; the daemon log is bound before `openStateWriter`
runs, so every quarantine line lands in `daemon.log`; `check-deps` and
`check-types:core` green; no Rust touched.

Verification (in the worktree, after the fixes):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (full, detached): 2763 pass, 71 fail. The 71: `machine-ssh` 27,
  `desktop-preview` 19, `packaged-daemon.behavior` 15, `remote-hosting` 3,
  and one each in `remote-daemon-process-identity`, `machine-provisioner`,
  `conversation-host`, `context-hosting` ("an unreadable context source" —
  root reads it), `context-discovery` ("an unreadable root" — same),
  `agents/source`, and `install-context-types` (an unnamed 6 s timeout
  that passes in isolation on both this tree and `/home/user/tend`, with
  other agents' suites running beside it). `pi-rpc-client` failed once the
  same way in the pre-fix run and passes in isolation on both trees. The
  same run before the fix: 2763 pass, 76 fail — the five extra being the
  `context-hosting` persistence-failure test, three new generation tests
  that the fix makes pass, and that `pi-rpc-client` flake.
- `bun run check-deps` and `bun run check-types:core`: green.
- No Rust touched; Cargo gates not run.

For a human to weigh, in addition to the earlier list: a newer-schema
document exits 1 on every boot, and the shell's restart policy (CS-01)
will keep relaunching a downgraded daemon until the build is put back or
the file moved — the message names both builds, but nothing stops the
loop; that is CS-04's pairing to close.

2026-09-10 — Review fixes on the same branch (third review's three findings).

- **Fixed: a #101-era document was quarantined as corrupt.** PR #101
  (CS-04) stamps the writing build on the document itself as
  `writerBuild`; this branch read an unversioned file as version 0 and
  handed everything but `schemaVersion`/`buildId` to the strict decoder,
  which refused `writerBuild` as an unknown key — so a normal upgrade set
  the board aside as `.rejected-*` and booted from an older generation or
  empty. `restoreStateDocument` now reads a version-0 file's `writerBuild`
  as the build that wrote it (it is the envelope's `buildId`, the same
  fact) and the 0 → 1 rung drops the stamp before decoding; the rung's
  summary names it. #101's downgrade safety survives through the envelope:
  the refusal is now "newer by schema, or newer by build at a schema this
  build knows", both `StateDocumentNewerError` naming both versions and
  both builds, file left in place, no generation consulted. The build
  order is CS-04's: `packages/protocol/src/build-version.ts` and its table
  test are copied verbatim from `origin/claude/core-stability-workflow-
  v27316-cs-04` so the two PRs converge on one module (whichever merges
  second carries an identical file); a build id that is not a version
  (`dev`, `test`) orders nothing and the document is read. Fixture
  `state/fixtures/writer-build-before-envelope.json` is a #101-era
  document; tests in `state-document-version.test.ts` ("a document from
  the build that stamped writerBuild (#101)": the reviewer's reproduction,
  the fixture read by a newer build, the older build's refusal, the round
  trip, a non-identity stamp; "is refused by build order at the current
  schema too") and `state-writer.test.ts` ("a document the writerBuild
  build wrote (#101)": migrated once and committed under the envelope with
  the stamp gone; refused under an older build and left in place). Test
  fixtures that had named `0.0.1` as a writing build now name
  `0.0.1-alpha.1`: a release outranks `TEND_BUILD_ID`'s prerelease, which
  is the rule working. `docs/architecture.md` §2 says both are compared.
- **Fixed (P1): the lock is claimed before the document is opened.**
  `bootstrap/daemon-sidecar.ts` now prepares the private state directory
  (`prepareStateDirectory`, exported from the writer and idempotent at
  open — the direct launch's lock lives inside it), claims and captures
  the PID lock, and only then opens the writer; a boot that fails after
  the lock rolls back through the same drain and removes it, as the
  newer-build test already asserted. This closes the "left as is" item
  from the first review. Regression in `daemon-sidecar.test.ts`: "a
  startup the daemon lock refuses leaves the state document untouched" —
  a real daemon against a live PID lock and an unversioned revision-42
  document exits 1 naming the lock, the file is byte for byte what it
  was, the lock is intact, no generation and nothing set aside (before
  the fix the log showed the migration and the file was schema 1,
  revision 43, exactly the reviewer's reproduction). §3's boot order in
  `docs/architecture.md` is updated.
- **Fixed (P1): the current name never goes absent.** The generation shift
  renamed `state-document.json` to `.1` before the replacement took the
  name, and the remote unit's `VALIDATE_MIGRATION_AUTHORITY` preflight
  requires that exact file, so a crash between the two renames left a
  remote that could not start beside a valid backup. `saveStateDocumentFile`
  now reads the standing document's bytes, shifts `.1`→`.2`→`.3` by
  rename, writes the copy into `.1` through `writeOwnerFile` (exclusive
  temp, fsync, rename into the slot, dirsync), and only then does the
  replacement take the current name in one rename. Every file still has
  one link and its own inode (the preflight's and the migration's
  `nlink = 1`), a commit that cannot write still shifts nothing (the hook
  runs after the replacement is durable in its temp), and the earlier
  "absent between two adjacent renames" window is gone rather than
  admitted by the preflight. The cost is one more synced write per commit,
  for the generation. Regression in `state-writer.test.ts`: "keeping a
  generation never takes the current name away" — a concurrent `lstat`
  loop across forty commits sees no ENOENT (54 before the fix), `.1` never
  carries the inode that stood at the current name, and the copy reads
  as the previous accepted document. `docs/architecture.md` §2, the
  store's header and `owner-file.ts`'s hook comment say copy, not rename.

Verification (in the worktree, after the fixes):

- `bun test apps/daemon/src/state apps/daemon/src/bootstrap
  apps/daemon/src/machines/remote-user-service.test.ts packages/protocol`:
  374 pass, 0 fail (24 files).
- `bun test apps/daemon/src/contexts apps/daemon/src/transport` (the boot
  order changed): 598 pass, 49 fail — the same 49 the identical command
  fails on the clean `/home/user/tend` checkout (which fails one more, a
  `connections.rearm` redial test): 46 are `procedures.test.ts` /
  `daemon-server.test.ts` cases dying on "Cannot access
  `createSessionBoards` before initialization" in `session-host.ts`, a
  module load-order cycle this combined command trips and the full suite
  does not, plus the known root-reads-anything `context-discovery` case,
  the `install-context-types` timeout and a `context-load` receipt test;
  `procedures.test.ts`, `daemon-server.test.ts` and `context-load.test.ts`
  run alone on this branch: 177 pass, 0 fail. The `context-hosting`
  walking-skeleton test that a shared sandbox log showed failing in
  isolation (`boardImageAssets is not defined`, the Bun macro noted in the
  second review) fails the same way alone on the clean checkout.
- `bun run check-deps` (boundaries + runtime ownership) and
  `bun run check-types:core`: green.
- No Rust touched; Cargo gates not run.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
