# Captured source staging and canonical create

The daemon-local journal durably admits captured source, stages it privately,
and exposes an internal create-only operation that moves the recorded tree into
the admitted canonical root and activates its prepared generation through the
existing host. Private-stage receipts remain historical staging evidence;
canonical-create receipts include an accepted activation fingerprint and revision.
There is no production SDK caller or implicit publication authority.

## Decisions

- An opaque instance-owned scope capability is backed by the complete persisted
  scope authority: origin, source machine/root, destination directory identity,
  and permitted create/replace operations. Request IDs bind to normalized input
  and the original immutable capture. Existing request IDs never recapture.
- Admission and progress use the existing atomic owner-file writer. New root
  entries receive parent-directory barriers; recovered records receive a journal
  directory barrier before new progress. Any failed progress write fences the
  owner until reconciliation, regardless of the error's class or value.
- Prepared facts retain declaration ID/title, machine and adapter IDs, view build
  status, Bun version and optional artifact generation. Closures are never
  persisted. Rebuild-for-use prepares again and compares declaration facts;
  build versions are diagnostic, allowing revalidation under a changed build.
- Durable create and move intents precede filesystem effects. Exact recorded
  identities permit adoption. Unknown or competing occupants are retained and
  refused. A failed progress write disarms automatic tree cleanup before the
  operation returns. The moved-but-unreceipted state can reconcile on restart.
- Capacity is finite: 64 admissions, 256 MiB decoded capture content, 384 MiB
  aggregate encoded admissions, 96 MiB per encoded admission, and 1 MiB per
  progress record. At most one operation runs; concurrent admission is refused,
  so there is no retained queue of source payloads. The cache contains admission
  metadata, byte counters and progress; only the active capture is loaded.
  Unfinished entries also retain their prepared config/controller/view and an
  accepted activation receipt across same-process reconciliation. These bounded
  transient values are discarded on completion or close, never persisted as closures.
  Reading validates file kind, owner, mode and size before allocating the buffer.
- Unknown journal files, including crash temporaries, fail closed and remain on
  disk. There is no automatic receipt eviction or orphan scavenger in this proof.
- Runtime disposal owns startup immediately, joins active work, and refuses late
  admissions or returned prepared configs after stop. Explicit close is idempotent.

## Verification

The focused journal suite has 19 passing tests and 56 assertions. It includes
an actual captured compiler preparation and reopen/rebuild, original-capture
retry, changed authority/input refusal, independent request-key/tree binding,
64-record exhaustion across restart, oversized and unknown-file refusal,
failed-write custody retention, moved-tree restart, competing-entry preservation,
SDK Unicode/SSH facts, directory barriers, busy refusal, and held startup,
preparation and rebuild shutdown paths. Relevant fixes were first reproduced
with failing behavior tests.

`bun run check-types:core` passes. `bun run check-deps` passes across 315 modules.

A separately compiled Bun executable exercises 100 complete open/stage/close/
reopen/rebuild/close cycles with an explicitly injected preparation dependency. This checks journal
and FFI descriptor lifetime; the test suite separately covers actual compilation.
Descriptor count was 6 before and 6 after all 100 cycles (delta 0).

## Boundaries and remaining integration work

No production caller, SDK endpoint, replacement protocol or remote contact is
wired. Canonical create uses the existing host's reservation and activation
boundary; boot composition restores unfinished reservations before discovery.
The journal assumes one cooperating process owner and stable private
root ancestry for owner-file path writes; its in-process owner lock is not a
cross-process lease. New filesystem custody/enumeration remains limited to the
validated macOS arm64 implementation. Linux portable custody and operational
orphan recovery are outside this slice.

Destination identity is checked during create publication and recovery; replace
expectations remain admitted staging facts and create refuses replacement input.
The later production caller must supply the existing validated scope authority.
A staged receipt
alone must never be treated as proof of usable current code: rebuild-for-use
checks the retained tree and declaration again.

## Single cleanup pass and final review

One Claude Code `/simplify` pass consolidated request/stage derivation, immutable
metadata comparisons, private-directory validation and tree-custody release.
The active operation Promise now carries both the busy fence and close join;
its settlement clears admission before caller continuations. The independent
Astra review found no actionable regression in final source or the cleanup delta.

Packaged Bun 1.3.5 after the pass: journal/filesystem/captured-build suites
**53 pass, zero failures, 189 assertions**. All core, renderer and example types
pass; dependency boundaries pass across 315 modules; `git diff --check` passes.
The descriptor proof was rebuilt from final source and again completed 100
stage/reopen/rebuild cycles with **6 → 6 descriptors, delta 0**. Logs:
`/private/tmp/tend-journal-single-simplify-verified.log`,
`/private/tmp/tend-journal-single-simplify-fd.log`, and
`/private/tmp/tend-single-simplify-{types,deps}.log`.

## Original composition decision — implemented below

Canonical create will remain owned by this journal and the existing hosting
admission. A fresh attempt must keep its single evaluated config/controller/view
pair through staging and installation. Recovery may prepare the original durable
capture again and compare declaration facts, including under a changed framework
or Bun build as the existing rebuild-for-use contract permits. This does not
promise identical newly compiled bytes across a crash, and does not require a
second artifact store. Completed request replay returns its historical receipt
without recapture or reactivation.

An uncertain canonical move needs a bounded journal-owned reservation for its
destination before ordinary discovery can see it. Hosting must exclude that name
from ordinary evaluation, remote synchronization and pruning while retaining its
identity claim and any existing active generation. Unrelated contexts must keep
polling, reloading and serving actions. Restore reservations before boot discovery;
release only after evidence reconciles publication/activation or proves canonical
custody was never transferred. A substituted or ambiguous tree remains intact
and blocks only its destination. Corrupt journal authority/inventory retains the
existing startup refusal.

The next proof must cover moved-but-unreceipted recovery, activation followed by
a failed receipt write without duplicate same-process activation, competing
claim preservation, independent unrelated contexts and shutdown joins. It needs
a create-only journal transition plus hosting recovery support and the boot
ordering seam. Public catalogue wiring, replacement and remote transfer remain
subsequent work. These decisions are a plan, not capabilities of the staging
proof or the current installation callback.

## Integrated create-only operation

`journal.create(scope, requestId, input, capture)` now carries one fresh prepared
config, controller and view through private staging, reserved canonical movement,
host activation and durable completion. Admission retains the original capture;
same-process reconciliation preserves its transient generation and accepted host
receipt by exact immutable admission metadata. A failed completion write therefore
retries receipt persistence without another activation. Completed replay returns
the historical receipt even after canonical edits or deletion and after restart.

The new durable phases are `canonical-move-intent`, `published`, and `completed`.
Move intent records the exact ready-stage tree before a no-replace canonical move.
Recovery accepts only matching-stage/absent-destination or absent-stage/matching-
destination evidence. The latter resyncs both parents before recording publication.
Substituted, ambiguous or competing entries remain intact with the destination
reserved. Existing filesystem custody release prevents shutdown cleanup from
deleting moved or uncertain trees.

The host accepts an already-published recorded tree only with its owning
reservation. It verifies identity, captured bytes and directory inventory before
activation, then shares ordinary claim/fingerprint checks and the existing
activation/pin/loop owners. It never reevaluates the fresh prepared controller.
A rejected installer call remains fenced for that request in the same process:
the host may have committed before rejecting, and no snapshot comparison proves
the missing answer. Restart may rebuild the original capture and compare semantic
prepared facts under the established build-change policy.

`reconcileDaemonBeforeServing` now accepts the admitted journal's
`restoreReservations()` barrier before its first discovery. The entire journal is
validated before reservation restoration; corrupt authority/inventory refuses boot.
Valid destination conflicts stay isolated while unrelated contexts run. This is
real internal composition, with no invented sidecar-wide scope/root settings or
new runtime, artifact store, registry, dependency, replacement or SSH transfer.

The integrated tests use the real filesystem, captured compiler, host, pins,
writer and runtime. They cover exact action/view activation, historical replay,
prepared/terminal progress failures before and after durability, move and published
crash boundaries, rename before parent sync, lost host answer, competitor inode/ID,
unrelated actions, and joined shutdown. Baseline:
/private/tmp/tend-canonical-create-before/. Logs:
/private/tmp/tend-canonical-{red,first-green,integration,affected,final}.log and
/private/tmp/tend-canonical-final-{types,deps}.log. The final combined
journal/generation/hosting/pin/boot/remote-hosting gate passes **227 tests,
1,070 assertions, zero failures**. Core, UI and example type checks pass;
dependency boundaries pass across 315 modules; `git diff --check` passes.

### Coordinator verification after canonical-create cleanup

The scoped cleanup and independent delta review are complete. Fresh coordinator
checks pass **227 tests, 1,057 assertions, zero failures** across journal,
generation, hosting, pin, boot and remote-hosting in 184.06 seconds. Core, UI
and example type checks pass. Logs: `/private/tmp/tend-canonical-post-cleanup-root.log`
and `/private/tmp/tend-canonical-post-cleanup-types.log`. This proves the internal
canonical-create composition; public `contexts.load` integration remains underway.

### Isolated custody PR candidate

The 27-file candidate based on merged main `e7b92f46` contains the internal
custody/create prerequisites and six proof reports. Public `contexts.load`,
atomic replacement, frontend changes and the acceptance harness migration are
excluded. Plain `bun test` passes 3,157 tests with 65 existing environment skips,
zero failures and 15,284 assertions across 257 files (471.76 seconds). All three
TypeScript projects, dependency boundaries (309 modules), desktop, mobile web
and sidecar builds pass. The full-suite log is
`/private/tmp/tend-context-custody-candidate-tests.log`. Independent Astra Medium
review found no unresolved issues in the exact assembled source and reports.

### Rebased and signed-foundation verification

After PR #2, the isolated candidate's complete suite passes 3,181 tests with
66 existing environment/platform skips, zero failures and 15,540 assertions
across 259 files (560.37 seconds). Log:
`/private/tmp/tend-context-custody-rebased-authorized-tests.log`.
The source-only sandbox attempt was stopped after temporary socket/process
permission failures; this successful rerun used the established test environment.

A freshly packaged, signed debug foundation daemon started with empty disposable
roots, answered `/v1/health`, exited zero on SIGTERM and removed its socket and
lock. Evidence: `/private/tmp/tend-custody-signed-startup-4pne2lw5/` and
`/private/tmp/tend-custody-native-build.log`. This proves foundation startup and
shutdown, not execution of publication FFI under hardened signing. The separate
public-load integration eagerly exercises that adapter and is blocked on a
confirmed Bun FFI executable-memory signing requirement; no public-load or
replacement completion is claimed here.
