# EFF-04 first slice: remote coordinator and ownership queue

2026-09-05. This is the first remote coordination slice, not completion of EFF-04.
Terminal/session custody, conversation requests/streams and the other inventoried
owners remain separate passes. Independent review and the lead's integration gate
follow this slice. The later verification entries record the authorized single
`/simplify` pass and independent review.

## Scope and decisions

Changed the coordinator portion of `apps/daemon/src/machines/remote-contexts.ts`,
its test, `remote-context-ownership.ts`, the new focused
`remote-context-ownership.test.ts`, and this report. The SSH gateway implementation
in the same file is unchanged. No caller constructor, public SDK, dependency or
runtime API change was needed.

Each admitted coordinator operation now has a preregistered scoped fiber and its
own AbortController. Closing admission starts cancellation synchronously; the
owned fiber still joins the actual foreign Promise when a collector, lookup or
ledger write ignores cancellation. Normal operation errors settle only the
caller's Promise. The manual activeOperations Set and shared abort controller
are removed.

Shutdown memoizes its public Promise before any supervisor, gateway or abort
callback can reenter it. It starts supervisor stops in canonical machine order
and gateway cancellation before awaiting them or pending producers. Readiness and
the operation scope drain first, then ownership closes its queue, then the parent
scope can finish joining the worker. It never waits for the parent scope from
inside that parent's drain. Singleton shutdown errors retain identity; multiple
supervisor errors precede the gateway error deterministically. Root disposal now
also retains a coordinator cleanup failure already reported by explicit stop.

The ownership module uses one FIFO Effect Queue and an owned worker instead of a
Promise tail. The worker is protected from parent interruption until it handles
the close sentinel; otherwise root closure could strand an accepted write or its
reply. After producer drain, close fences enqueue synchronously and appends that
sentinel. All accepted requests settle first, and later requests refuse
immediately. Per-request failure does not kill the worker or poison the next
write. Queue shutdown is the worker's Effect finalizer. Queue creation uses the
existing runtime once; offers during shutdown need no runtime entry call.

Restore is an owned queued request. Coordinator readiness custody and shutdown
callbacks are installed before ledger opening can run or synchronously reenter
root disposal. Suspended-only restoration still returns local readiness without
awaiting connectivity, while its existing supervisor recovers retained session
routing and attachments without restoring context authority.

Declarations, source-intent generations, retirement receipts and suspended/domain
maps stay plain data. Their durable publication and stale-generation guards are
unchanged. The earlier suspended-ownership/domain edits visible in the complete
working-tree diff predate this runtime slice.

## Verification

Bun 1.3.5. Focused queue lifecycle tests were observed red before implementation.
Existing coordinator behavior then passed, with deliberate cleanup failures also
asserted at root disposal. Additional proofs cover:

- Root and explicit stop during held restore and durable ownership writes.
- Stop reentry from an operation's abort callback returning the same Promise.
- Root interruption with a held first queue write and an accepted second write;
  both replies settle in FIFO order before worker exit, while late enqueue refuses.
- A failed write followed by a successful write, preserving the original error.
- Failed restore settling readiness while still permitting worker cleanup.
- Ledger opening synchronously reentering root shutdown before its Promise returns.
- Immediate create, admit sync, and root shutdown before readiness resumes.
- Existing suspended readiness/routing, stale activation receipts, durable-write
  failure, and supervisor-then-gateway failure ordering scenarios.

The focused coordinator/queue group passed 73 tests with 374 assertions. The two
additional early-startup tests passed with 8 assertions; the failed-restore queue
test also passed in the later caller run. The first core-type check passed.
Dependency boundaries passed across 312 source modules, and scoped whitespace
checks passed. Independent code review found no remaining actionable issue.

The first broad run reached 178 passing tests; nine socket-backed tests were
blocked by sandbox EPERM. The six-file rerun with local Unix-socket access then
encountered the concurrent captured-compiler migration: it reached 165 passing
tests and 23 failures while `context-source-build.ts` was not yet present and
discovery workers could not start (`/private/tmp/tend-eff04-final.log`). The final
core-type run likewise reported only the two new imports of that missing module
(`/private/tmp/tend-eff04-types.log`). These are transient integration failures,
not a successful final caller gate. Once the compiler module existed, the lead's
six-file caller rerun passed **188 tests, 866 assertions**, zero failures in
15.73 seconds (`/private/tmp/tend-eff04-caller-rerun.log`). The subsequent combined
run passes 3,122 tests, all types and dependency checks, and desktop/mobile/sidecar
builds. Those are historical source-tree results; assembled checks are in the
[candidate verification and historical-evidence distinction](2026-09-05-runtime-candidate-verification.md).

No full acceptance, live provider, native or whole-repository result is claimed
by this slice's author.

## SSH gateway follow-on slice

`createSshMachineGateway` now receives the existing daemon runtime at its one
production construction site. Its scope owns resolution producers and shutdown;
root disposal alone closes admission and retires the gateway. Each lookup is
registered before entering the SSH pool. Scope closure rejects its public reply
promptly, while its uninterruptible producer retains the actual pool Promise
through settlement. A late connection still cannot install a machine.

Shutdown memoizes its public Promise before invoking any cancellation or
provisioner callback. Canonically sorted provisioners relinquish their work
first, then the pool cancels and joins connection custody, then the gateway joins
lookup producers. Single failures retain identity; multiple failures retain
provisioner-before-pool ordering. Canonical machine sharing, artifact readers,
client caching, transport generation handling, and pool/provisioner algorithms
remain unchanged. This is internal daemon ownership under the existing runtime
ADR; no public SDK or domain vocabulary change is introduced.

Behavior-first regressions exposed missing root-driven gateway retirement and
synchronous stop reentry before implementation. The final eight gateway tests
pass with 37 assertions, including prompt refusal during a held lookup, root
cancellation with the underlying lookup still held, late-return fencing,
reentrant stop identity, exact single failure identity, ordered aggregate
failures, and existing master-start/forward cancellation ordering.

The four-file caller gate (remote contexts, SSH pool, provisioner, daemon sidecar)
passes **222 tests, 977 assertions**, zero failures in 12.58 seconds under Bun
1.3.2 (`/private/tmp/tend-gateway-callers-authorized.log`). Its first sandboxed run
was blocked by Unix-socket EPERM; the rerun had local socket access. Core types,
313-module dependency boundaries and scoped whitespace checks pass. Independent
source review found no actionable issue. Whole-repository integration remains
the lead's final gate; this slice makes no native/live-provider claim.

## Remote hosting FIFO follow-on slice

The remote hosting controller now owns one protected Effect queue worker in the
runtime's services phase. Construction registers the worker without filesystem
I/O. The first `ready`, accepted operation, or stop enqueues one cached recovery;
accepted sync/activation transactions follow in FIFO order, then a stop sentinel.
Closing admission happens synchronously and stop memoization precedes callback
reentry. The worker drains accepted transactions and shuts its queue down without
waiting on its own owner. Recovery failure retains its exact Promise error for
ready, accepted callers, and explicit stop; root disposal reports that failed
owner. An individual transaction failure does not poison later work or stop.

Filesystem validation, digests, manifests, promotion receipts, replay, rollback,
and recovery algorithms are unchanged. The sidecar passes its runtime, and the
migration fixtures do likewise. This is internal lifecycle ownership under the
existing runtime ADR, with no public SDK or glossary change.

Two behavior-first regressions failed against the previous implementation:
root shutdown accepted a new sync and returned while a staging rename was held.
Both now pass. Coverage also checks lazy recovery, cached recovery failure across
queued callers, immediate disposal before the producer's first turn, explicit
FIFO sync/activation success, stop reentry identity, and continuation after a
failed transaction. Three existing hostile-filesystem cases now explicitly assert
their expected recovery failures during runtime disposal.

The real-host root-shutdown case deliberately characterizes the existing compiler
admission boundary: a previously accepted activation cannot start new compiler
work once the runtime closes. It settles its failure and restores the staged
generation before shutdown completes. Explicit controller stop still permits
that queued activation to succeed. This slice does not promise successful new
activation during root retirement or change hosting/compiler APIs.

The seven-file caller gate covered 281 tests. Six files passed outright; the
initial run had 278 passes and three daemon-sidecar failures caused solely by
sandbox Unix-socket EPERM (`/private/tmp/tend-hosting-callers.log`). Rerunning the
complete sidecar file with local socket access passed all **19 tests, 106
assertions**, zero failures in 7.19 seconds
(`/private/tmp/tend-hosting-sidecar-authorized.log`). Thus all 281 selected caller
tests are covered by passing runs. Core types, 313-module dependency boundaries,
and scoped whitespace checks pass. Independent review and the lead's full
integration gate remain separate from these slice checks.

Independent read-only review of the final source, tests, and evidence found no
actionable issue. It confirmed lazy recovery ordering, original error identity,
non-poisoning request settlement, sentinel closure without self-join, and the
explicit-stop versus real-host root-stop distinction. No reviewer edits or
additional test runs were required.

The lead's combined gateway/hosting/filesystem integration gate also passes:
**3,137 tests, 66 skipped, zero failures**, all core/UI/example types,
313 dependency boundaries, desktop/mobile-web/standard sidecar builds and
10 Tend-only opt-in acceptance tests. These are historical source-tree results; assembled checks
and remaining gates are recorded in the [candidate verification and historical-evidence distinction](2026-09-05-runtime-candidate-verification.md).

## Provisioner transaction lifetime follow-on slice

Each provisioner now requires a caller-owned `DaemonScope`, creates its own child
scope, and registers a protected Effect fiber before entering convergence. The
fiber joins the existing transaction Promise through rollback and exact lease
release. It records the raw outcome and settles the public deployment Promise;
ordinary deployment failures therefore do not create another scope failure.
Explicit stop captures the active attempt, memoizes before abort callbacks can
reenter it, closes the scope, and projects the captured non-cancellation failure.
The gateway's existing ordered stop aggregator remains the sole shutdown failure
reporter and still stops the pool only after provisioners relinquish custody.

The gateway passes its existing scope. Standalone SSH maintenance creates and
finally disposes a short-lived runtime-owned scope. The constructor needs only
`DaemonScope`; no unused runtime argument or new runtime API was introduced.
Transaction commands, scripts, locks, seals, rollback, adoption and provision
algorithms are unchanged. Existing lifetime-first races still hand unresolved
master/spawn/forward and abort-ignoring calls back to the SSH pool. Success-first
holder acquisition retains exact release custody. This is internal ownership
under the existing runtime ADR; the rebuild glossary and public SDK are unchanged.

Two regressions first failed: root disposal ignored a provisioner absent a
manual stop finalizer, and a stop reentered from an abort listener returned a
different Promise. Both pass now. Immediate root disposal and reentry from the
first SSH call verify registered ownership even before the fiber launch returns.
The runtime starts that first call synchronously, so this test claims no delayed
first worker turn. Existing single-flight and lifetime-custody tests remain green.
The real gateway's release fixture now covers explicit/root shutdown crossed
with pool success/failure, holds exact release, proves the pool remains open,
and verifies root reports exactly one gateway failure with original release
error identity and ordered pool failure aggregation.

The final five-file caller gate passes **256 tests, six existing platform-specific
skips, zero failures, 1,369 assertions** in 8.91 seconds
(`/private/tmp/tend-provisioner-final.log`). The initial sandboxed run's 11
socket-dependent failures were inspected and resolved by the approved local
Unix-socket test rerun; the complete final gate ran with that access. Core types
(`/private/tmp/tend-provisioner-types-final.log`), 313-module dependency boundaries
(`/private/tmp/tend-provisioner-deps.log`), and scoped whitespace checks pass.
Independent review and the lead's full integration gate remain separate checks.

Independent read-only review of the frozen provisioner slice found no actionable
issue. It confirmed nested gateway ownership through rollback/exact lease release,
reentrant stop memoization, one gateway shutdown-error reporter, unchanged
lifetime-first delegation to the pool, and maintenance shutdown ordering. The
reviewer inspected the final report and caller evidence; no edits or additional
test runs were required.

## SSH pool lifetime follow-on slice

The pool now requires a caller-owned scope and registers a protected shutdown
fiber at construction. Closing that scope automatically requests shutdown;
there is no stop signal that depends on an otherwise unregistered sender.
Explicit stop memoizes its Promise before callbacks can reenter it. The worker
replaces the outer pool's Promise.allSettled drain with Effect-owned parallel
connection and identity drains, preserves existing connection-order first-error
selection, and stores that raw outcome for the caller's stop finalizer.

Lookup admission closes synchronously when stop is requested. Without a
`beforeStop` dependency, transport admission also closes synchronously before
stop returns. With a dependency, existing connections remain usable until that
barrier settles, so provisioners can finish exact lease release. The gateway
starts and caches all provisioner stops before invoking callbacks, supplies a
fulfillment-only barrier, and remains the sole ordered failure reporter. Pool
shutdown still precedes joining gateway lookup producers. A failing barrier
always proceeds through actual transport cleanup: its original error is kept,
followed by the original first pool error when both fail.

Both standalone SSH entrypoints register `scope.own(() => pool.stop())` before
connection acquisition and dispose their runtime in the enclosing finally.
Maintenance also provides its provisioner-release barrier on root-only shutdown,
retaining its preexisting suppression of provisioner-stop failure. Root disposal
therefore reports actual pool cleanup failure through the caller's finalizer;
it cannot silently succeed merely because the protected worker captured it.
Standalone entrypoint cleanup now uses the selected runtime AggregateError
boundary, with the original failure retained as its member. Direct pool.stop
keeps its original raw error selection. Acquisition failure also reaches finally.

Three regressions first failed: standalone root disposal left an idle pool open,
ignored an admitted identity lookup that held its underlying runner, and stop
reentered from an identity abort callback returned another Promise. They pass.
Additional tests cover a root-only caller finalizer reporting exact retirement
failure after a held command drains; maintenance root release ordering and its
existing suppression; immediate no-barrier admission refusal; lookup fencing
while existing transport completes cleanup; and barrier failure with both
successful and failed resource retirement. The gateway's real held-release and
ordered single-reporter tests remain green.

This is a pool-level ownership slice, not completion of the SSH migration.
Command controllers and drain Sets, per-connection process/start/reconnect/forward
registries, deadlines, the runner, TERM/KILL retirement, endpoint custody, and
wire/SDK surfaces remain unchanged. Their eventual replacement requires separate
bounded work preserving the dependency and error-reporting boundaries above.
No runtime API, glossary concept, or independent architecture decision changed.

The final six-file caller gate passes **269 tests, six existing platform-specific
skips, zero failures, 1,405 assertions** in 9.00 seconds with approved temporary
Unix-socket access (`/private/tmp/tend-pool-final.log`). Core types
(`/private/tmp/tend-pool-types-final.log`), dependency boundaries across the current
314 modules (`/private/tmp/tend-pool-deps.log`), and scoped whitespace checks pass.
The red evidence is `/private/tmp/tend-pool-red.log`; final focused characterization
is `/private/tmp/tend-pool-characterize-final.log`. Independent review and the
lead's whole-repository integration gate remain separate checks.

Independent read-only review of the frozen pool source, tests, report and final
269-pass evidence found no actionable issue. It confirmed automatic scoped stop,
memoization and admission ordering, dependency-preserved cleanup transport,
standalone root failure reporting, and the gateway's sole ordered reporter.
No reviewer edits or additional test runs were required.

## Single-pass cleanup verification, 14:30 UTC

The authorized Claude Fable pass covered the seventeen scoped machine files.
Independent code review found no actionable issue in the actual cleanup delta.
The runtime memoizes `scope.close()` before callbacks and closes admission
synchronously; gateway/coordinator/hosting stops now return that Promise directly.
Provisioner failure projection and ownership FIFO admission remain explicit.

The coordinator reran all nine affected suites with packaged Bun 1.3.5:
397 pass, 6 platform skips, 0 failures, 2,004 assertions. Evidence:
`/private/tmp/tend-remote-single-simplify-verified.log`. These are scoped results;
the combined suite will run after the acceptance fixture and hosting work freeze.
