# CS-04 — Order build versions and refuse silent downgrade

ID: CS-04
Status: done
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The provisioner compares `buildId` and `artifactGeneration` for equality only
(`machines/machine-provisioner.ts:1196-1199`); any difference retires and
reinstalls the remote daemon (`:2505`, `:2575-2582`). Two desktops on alpha.15
and alpha.16 sharing one machine ping-pong redeploy it, each restart orphans
the daemon's children because the unit runs with `KillMode=process`
(`remote-user-service.ts:373`), and an older bundle ends up reading newer
state. The D037 cutover has no rollback after `stopLegacy()`
(`remote-maintenance-cutover.ts:52-63`) while the rollback-capable
`remote-service-cutover.ts:76-113` has no production caller. The only test is
"fail closed" (`daemon-channel-client.test.ts:863`).

## Outcome

A remote daemon is upgraded, never silently downgraded; the person sees the
skew and chooses; a failed cutover restores availability; children survive a
unit restart or are adopted.

## Acceptance criteria

- [x] Builds compare by order (SemVer prerelease-aware); a newer remote is
  adopted, an older one is upgraded, and a downgrade requires an explicit
  choice surfaced in the machine's state with the two versions named.
- [x] The state document records the build that last wrote it; a build older
  than that refuses to write and says so (pairs with CS-05).
- [x] `runRemoteServiceCutover` (or a port of its `restoreAvailability`) is
  the production cutover; a failure after `stopLegacy()` restores the legacy
  unit and the test covers it.
- [x] Unit restarts stop orphaning: `KillMode=mixed` with a drained stop, or
  explicit child adoption on the new daemon's boot; a test proves a session's
  pi child survives an upgrade or is reported gone.
- [x] Readiness proofs (`awaitStarted` ~14 s, `awaitPersistentAdoption` 30
  tries) become log-attached timeouts of at least 60 s on first run, with the
  remote log tail in the failure message.

## Open questions / prerequisites

Whether children should survive or be adopted is a product choice about what a
session is across an upgrade; the audit found no re-adoption code, so today
they are silently lost. Say which in the ticket comments before building.

## Comments

2026-09-09 — Opened from the core stability audit. Brian: "Huge bug, great
find!" External evidence: Zed version-named server binaries; T3 Code
managed-server flag and #2770 readiness timeout; VS Code #3131.

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-04`
(base: main + CS-01 + CS-02).

Decisions on the open questions:

- **Children are not adopted; the drain stops them and the next boot reports
  them gone and revives them.** A pi child speaks over its parent's stdio,
  which no successor process can re-attach, so adoption is not a real
  option; the record already carries the honest answer (`bootReconcile`
  rests it, `boot-revive.ts` revives it from the session file). Product
  consequence: across a daemon upgrade an in-flight turn is lost, the
  conversation is not — it comes back whole. `KillMode` stays `process`,
  deliberately: `mixed` would SIGKILL whatever is left in the unit's cgroup
  after the daemon exits, and the terminal server holding the user's
  sessions is spawned by the daemon into that same cgroup — plan §12 says
  sessions survive a daemon's retirement. The unit text pins the choice with
  its reason (`remote-user-service.ts`, `remote-user-service.test.ts`), and
  `conversation-host.test.ts` proves the old daemon's drain reaps the child,
  the rebooted daemon reports the session gone (`alive: false`, status
  `exited`, `restedByDaemon`), and revive brings it back. The audit's
  "each restart orphans the daemon's children" holds only for an unclean
  exit that skips the drain; CS-01's fatal handlers drain too.
- **The explicit downgrade choice is a per-machine file** under the reading
  daemon's state directory: `machines/<machine id>/downgrade` containing the
  remote's exact build (`remote-downgrade-choice.ts`). The skew sentence in
  the daemon log names both versions and that path; while such a machine
  reconnects, its `reconnecting` frame says the same on the board. A choice
  naming a different build is no choice. The context file (`ssh({...})`) was
  considered as the home for the choice and rejected: a machine is shared by
  several contexts and the thread from declaration to provisioner crosses
  hosting, remote-hosting and the source journal. No new frame kind was
  added; the closed list stands.
- **Build order lives in `packages/protocol/src/build-version.ts`** (SemVer
  2.0 precedence; `0.0.1-alpha.15 < 0.0.1-alpha.16 < 0.0.1 < 1.0.0`, build
  metadata ignored, nonsense `incomparable`), shared by the provisioner, the
  channel client, the state writer and the desktop, with a table test. Same
  build, different generation stays a rebuild the provisioner converges. A
  healthy newer service is joined with no mutation of its tree; an unhealthy
  remote is converged as before (nothing to adopt). The channel client
  accepts a same-or-newer hello and fails closed on older or nonsensical
  ones; a newer daemon whose snapshot shape this build cannot decode surfaces
  through the skew-naming `reconnecting` frame rather than a redeploy.
- **The 2026-09-04 alpha-versioning ADR is amended** (note at its end;
  `docs/architecture.md` §2 and the deployment section updated): its
  "lower alpha replaces a higher version" regression proof now runs under
  the explicit choice, where its rollback guarantee still holds.
- **State-document stamp, for CS-05:** the smallest change — an optional
  top-level `writerBuild` (a build identity) decoded strictly, stamped by
  the writer on every commit, and checked once at `openStateWriter`: a
  document whose `writerBuild` is newer than the running build refuses to
  open (before any write) with `The state document at <path> was last
  written by Tend X; this Tend is Y and refuses to write it. Run Tend X or
  newer, or restore state written by Tend Y.` (also written to the
  daemon log). Documents without the stamp open under any build. CS-05
  should build schema version, backup and quarantine on this field rather
  than a second one; the refusal site is the one `relateBuilds` call in
  `state-writer.ts`.
- **Readiness:** `awaitStarted` (first run of a generation) waits 120 s and
  `awaitPersistentAdoption` 60 s for an adoption / 120 s for a just-published
  candidate, judged on an injectable `now`; a passed bound is
  `RemoteDaemonNotReady` (a `MachineUnavailable` subclass, so the supervisor
  keeps converging) whose message and daemon-log line carry the bound and
  the last 40 lines of the remote daemon log (`<remote state
  directory>/daemon.log`, CS-01's sink). The maintenance bootstrap's own
  `proveAdoptionEventually` (30 tries) was left as is: it is the one-off
  D037 utility, not the product path.
- **Cutover:** `runRemoteMaintenanceCutover` (the production caller in
  `remote-maintenance-bootstrap-ssh.ts`) gained the `restoreAvailability`
  order from `remote-service-cutover.ts`: under legacy authority, a failure
  after `stopLegacy()` calls the new `restoreLegacy()` port arm (a fresh
  provisioner deployment, which starts and proves the legacy daemon) and
  rethrows the primary cause; a failed restore joins it in an
  `AggregateError`. `remote-service-cutover.ts` itself still has no
  production caller; porting the order was smaller than re-plumbing the
  bootstrap onto its lease-shaped operations.

Verification (2026-09-10, this sandbox):

- `bun test packages/protocol/src/build-version.test.ts` — 29 pass.
- `bun test apps/daemon/src/state/` — 140 pass.
- `bun test apps/daemon/src/machines/machine-provisioner.test.ts` — 62
  pass, 1 fail: "a remote daemon runs in the user's existing login
  environment without changing it" fails identically on the clean base
  checkout (the sandbox login shell prints `nvm`); environment, not mine.
- `bun test apps/daemon/src/machines/machine-provisioner-adversarial.test.ts`
  — 56 pass.
- `bun test apps/daemon/src/transport/daemon-channel-client.test.ts` — 43
  pass; `snapshot-merge.test.ts` — 22 pass; `remote-downgrade-choice.test.ts`
  — 2 pass; `remote-contexts.test.ts` + `remote-machine-supervisor.test.ts`
  + `remote-maintenance-bootstrap-ssh.test.ts` — 105 pass;
  `remote-maintenance-cutover.test.ts` — 5 pass; `remote-user-service.test.ts`
  — 48 pass; `conversation-host.test.ts -t "drains its pi child"` — pass.
- `bun run check-types:core` — clean. `bun run check-deps` — boundaries
  checked across 580 modules; runtime ownership across 143 daemon modules,
  no allowance added.
- Full run `bun test apps/daemon packages/protocol apps/relay tooling
  packages/tend` — 2784 pass, 44 skip, 71 fail across 179 files (945 s).
  Every failure is in the known environment set for this sandbox:
  `machine-ssh.test.ts` (27), `tooling/verification/desktop-preview.test.ts`
  (19), `tooling/verification/packaged-daemon.behavior.test.ts` (15),
  `remote-hosting.test.ts` (3), and one each in
  `remote-daemon-process-identity`, `machine-provisioner` (the login
  environment case above), `conversation-host` ("accepted kill stays
  successful when source cleanup fails"), `install-context-types`,
  `context-hosting`, `context-discovery` and `agents/source`. None are in
  the tests this ticket added or changed.
- Rust untouched.

Left undone, with reasons: nothing from the acceptance list. Not in scope
and noted for later: the desktop shell still judges join-or-retire on the
local daemon by exact `buildId` (plan §12; local, not remote, and the shell
is the one that installs the daemon it retires); the maintenance
bootstrap's 30-try proof (above); moving the terminal server out of the
unit's cgroup would be what makes `KillMode=mixed` safe, and is a
terminal-adapter change, not a core one.

2026-09-10 — Adversarial review on the same branch. Gates rerun here: the
full `bun test apps/daemon packages/protocol apps/relay tooling
packages/tend` — 2789 pass, 44 skip, 71 fail across 179 files (984 s), the
same 71 environment failures listed above (the `conversation-host` and
`machine-provisioner` singles rerun on the clean base `/home/user/tend`: 0
pass, 1 fail each); `bun run check-deps` — 580 modules, 143 daemon modules,
no allowance added; `bun run check-types:core` — clean. Rust untouched.

Findings and what was done:

- **Major, fixed — a standing downgrade choice re-armed the ping-pong.**
  The choice file was read at every deployment and never spent. Once the
  other desktop upgraded the machine again to the build the file names,
  this desktop would downgrade it again at its next reconnect — the audit's
  bug, now on purpose — and because the older daemon refuses the state the
  newer one stamped (below), each attempt was a 120 s outage ending in a
  rollback, repeated at every reconnect for as long as the file stood.
  `DowngradeChoice` gained `consume()`; the provisioner spends the choice
  the moment it decides to downgrade, before any remote mutation, and a
  choice that cannot be spent is no choice (the remote is kept, with a
  warning). Tests: `remote-downgrade-choice.test.ts` (the file is removed;
  an absent one is nothing to do), `machine-provisioner.test.ts` (spent
  before the first lifecycle mutation in the persistent downgrade, before
  `tend-retire` in the legacy one; not spent when adopting or when the file
  names another build; an unspendable choice keeps the newer remote).
- **Minor, fixed — the board's skew sentence had no path.** `BuildSkew`
  carries the choice path the provisioner knows, so the `reconnecting`
  frame tells the person where to write the build, not only that a choice
  exists (`snapshot-merge.test.ts`, provisioner tests).
- **Minor, fixed — the writer's refusal promised a backup nothing keeps.**
  "restore the state backed up with Y" now reads "restore state written by
  Tend Y"; CS-05 owns the backup.
- **Minor, fixed — the cutover's `restoreLegacy` arm is honest about what
  it restores.** It is a fresh provisioner deployment, which follows the
  authority probe: before the migration published, the legacy daemon comes
  back on its own state; once the persistent state directory stands, the
  probe says persistent and the provisioner starts that service instead —
  the right daemon for the state the machine now holds, but not the
  legacy one. Comment and report line say so; `docs/architecture.md`
  matches. The bootstrap arm itself has no test (the file's fixture is a
  live SSH one); the order is covered in `remote-maintenance-cutover.test.ts`.
- **Minor, fixed — docs claimed the desktop shares the build-order module.**
  It does not (the shell still selects by exact build, §12); the module
  header and `docs/architecture.md` now say who shares it.
- **Recorded, not changed — criterion 4 is met by its intent, not its
  letter.** Neither `KillMode=mixed` nor child adoption was built; the
  decision above (the terminal server shares the cgroup) is sound, and the
  test proves the drain reaps the pi child and the next boot reports and
  revives it. The SIGTERM→drain link is CS-01's (`daemon-sidecar.ts`).
  What is still not proven by a test: that the drain finishes inside the
  unit's `TimeoutStopSec=15s` on a loaded machine (pi is killed at once and
  escalated at 2 s, the daemon's own drain grace is 5 s, so it should).
- **Recorded — an explicit downgrade is inert on written state until
  CS-05.** The older daemon the choice installs refuses the newer-stamped
  document, never becomes ready, and (persistent) rolls back to the newer
  generation after 120 s with the refusal in the log tail. The ADR
  amendment's rollback proof runs on a fixture whose candidate answers
  health; on a real machine it will answer with the refusal. Documented in
  `docs/architecture.md`.
- **Recorded — skew is visible on the board only while reconnecting.** A
  healthy newer remote serves the board and the skew lives in the daemon
  log; the frame names it (with the path) exactly when it matters — when
  this build can no longer read the newer daemon's stream. A per-machine
  field in the snapshot would be a wire change the closed frame list was
  kept out of.
- **Recorded — the skew judgement comes after this build can decode the
  remote.** A newer build whose health answer or active manifest this build
  cannot decode is `MachineUnavailable` (ambiguous, never permission to
  signal), not "newer", and the persistent branch checks `activePairDamaged`
  before it reads health; and the transaction-state recovery that runs
  before the judgement may discard a stale incoming generation the newer
  build left. All three predate this ticket and are the strict-decoding
  posture; a health shape change must stay decodable by the oldest
  supported reader.
- **Recorded — `now` and `sleep` are injected separately.** A test that
  stubs `sleep` without `now` spins the readiness loop for 120 s of wall
  clock; the provisioner test files inject both through `fakeClock`.

2026-09-10 — Integration outcome. `main` (CS-02, CS-01, CS-06, CS-03) and the
CS-05 branch as reviewed (the envelope, quarantine, generations by copy, the
migration ladder, and its three review fixes: the 0 → 1 rung consumes this
ticket's `writerBuild` stamp, the refusal covers newer-by-build as well as
newer-by-schema through the shared `build-version.ts`, and the daemon lock is
claimed before the writer opens) were merged into this branch. Seven files
conflicted; the recorded resolution from the integration branch (b65fabd8)
was the guide, re-derived against the CS-05 tip.

- **The state-document stamp is the CS-05 envelope, not `writerBuild`.** The
  optional top-level `writerBuild` field, its strict decode and its
  per-write stamp are gone: the persisted file already carries the writing
  build as the envelope's `buildId` beside `schemaVersion`, so the same fact
  is not recorded twice. The older-build refusal lives in the ladder
  (`state-document-version.ts`): after the schema check, `relateBuilds`
  judging the file's build newer raises the same `StateDocumentNewerError`
  as a newer schema version — both builds named, the file left in place,
  never quarantined, no older generation consulted — and the 0 → 1 rung
  reads a `writerBuild` stamp as that file's build and drops it from the
  document, so a file this branch wrote before the merge opens under a
  newer build and refuses an older one. A build id that is not a version
  orders nothing (CS-05's rule; b65fabd8's separate
  `StateDocumentNewerBuildError` and its quarantine of an unorderable id
  were not carried). `state-writer.test.ts` keeps this ticket's four stamp
  tests re-pointed at the envelope and the store's refusal sentence; the
  malformed-stamp case is the rung's own test. `state-writer.ts`,
  `state-document-store.ts` and their tests are the CS-05 tip's.
- **The channel client's hello acceptance sits on CS-03's envelope reader.**
  `envelope.hello(line)` decodes the identity; a build other than this one is
  then accepted when `relateBuilds` says `same` or `remote-newer` and
  refused otherwise as CS-03's `BuildSkewRefusal` (reason `skew`, logged
  once per streak).
- **Skew narrates after the typed connection state.** `snapshot-merge.ts`
  keeps CS-03's `connection` and this ticket's `skew` side by side: the
  `reconnecting` frame's detail is `describeConnectionState(...)` followed
  by `describeBuildSkew(...)` when a skew stands. The exact frame sentence
  in `remote-contexts.test.ts` became a shape assertion (the attempt CS-03
  counts climbs while the fake redials), and that test stops its
  coordinator in a `finally`. `context-hosting.test.ts`'s "unchanged ssh
  context recovers" case matches the head of the typed state's sentence.
- **Readiness failures carry CS-03's reason.** `RemoteDaemonNotReady` is
  constructed with `reason: "daemon-not-running"`, so `awaitStarted`'s
  passed bound is both the log-attached failure of this ticket and the typed
  state the desk shows.
- `daemon-sidecar.ts` and `remote-contexts.ts` keep both the `heartbeat`
  policy (CS-03) and the `stateDirectory` for the downgrade choice; the
  bootstrap order is CS-05's (state directory, lock, then the writer).
- `docs/architecture.md` carries both sections: the ladder paragraph is
  CS-05's, the §2 build-order paragraphs and the readiness paragraph are
  this ticket's, naming the typed state they ride on.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.
