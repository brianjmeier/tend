# PTY attachment ownership — EFF-04 bounded pass

Date: 2026-09-05
Status: single cleanup complete; review corrections verified; independent re-review pending

The daemon's existing `DaemonScope` now owns each terminal attachment from command
lookup through actual attach-client retirement. `startDaemonServer` and
`createTerminalAttachments` require a caller-provided scope. All 29 server
construction sites use their existing service runtime or an explicitly joined
test runtime. The attachment route factory forwards that required option through
its existing derived parameter type.

## Ownership decisions

A feature scope owns a child for every admitted lease. The child registers its
acquisition latch before invoking either the trusted command lookup or the foreign
synchronous spawn boundary. Shutdown during spawn, including reentrant shutdown
or an immediate backend `end`, still takes custody of the process returned by
that call. The finalizer waits for acquisition to settle and then joins `stop()`.

Admission, output, heartbeat, and abort-listener closure happen when retirement
begins. A held lookup is cancelled immediately; its later completion cannot spawn
a process. Normal lookup retains its five-second deadline. The deadline is cleared
when lookup finishes. Stream cancellation, explicit close, and feature/root close
join the same child retirement.

The lease map remains the identity and capacity index. A lease is removed only
after successful process retirement, so the existing 16-global/8-per-device bounds
remain charged while processes are being reaped. Failed custody retains its lease
and fails explicit and root shutdown; unrelated resources still use the runtime's
normal sibling drain. No second retiring set or independent shutdown flag remains.

The native PTY backend keeps its existing TERM → five-second KILL escalation and
waits for the subprocess's observed exit. A signal or a grace timer is not an exit
receipt. Attachment ownership does not kill the durable terminal session: it owns
only the attach client. Command validation, device isolation, wire frames, byte
bounds, terminal sizing, and heartbeat cadence are unchanged.

## Evidence

The initial root-shutdown regression failed with zero process stops. The stream
cancellation regression failed because cancellation resolved while the process's
stop promise remained held. Both pass with scope ownership.

Focused behavior tests cover root-only shutdown, a held and late command lookup,
the real five-second lookup deadline, cancellation and explicit-close joins,
synchronous end and reentrant root shutdown during spawn, failed retirement and
retained identity, 16-global/8-per-device retiring capacity, and 40 successful reuse
cycles. The repeated-cycle test verifies all process stops and retirement of the
actual feature owner; it is lifecycle evidence, not a heap benchmark.

A private real Bun child installs TERM and HUP handlers before its ready handshake.
The PTY test closes its terminal, observes the child's TERM marker, waits at least
4.9 seconds for escalation, and verifies the child PID is gone before `stop()`
resolves. The measured final run took 5016.97 ms. Existing real PTY input, output,
and resize coverage also passes. The child and marker directory are retired in
teardown.

Verification used Bun 1.3.5 with `TEND_TEST_NO_INSTALL=1` on every test command:

- Caller regression: 210 tests, 1640 assertions, zero failures across eight files.
- PTY, sidecar, and acceptance lifecycle/publication: 41 tests, 247 assertions,
  zero failures across six files.
- Core, UI, and examples TypeScript checks passed.
- Dependency boundaries passed across 322 source modules.

The first HTTP route attempt could not bind its temporary Unix socket under the
sandbox. Its approved rerun passed. Real fixtures use private temporary paths;
no daily-driver configuration, installed Pi, model service, dependency installation,
build, publication, or full-suite run was part of this bounded pass.

## Changed paths and review boundary

Production behavior changes are in `apps/daemon/src/sessions/terminal-attachments.ts`.
`apps/daemon/src/transport/daemon-server.ts` requires and forwards the scope;
`apps/daemon/src/bootstrap/daemon-sidecar.ts` supplies the actual service owner.

The remaining source changes are caller wiring and focused evidence in:

- `apps/daemon/src/sessions/terminal-attachments.test.ts`
- `apps/daemon/src/sessions/terminal-attachments.pty.test.ts`
- `apps/daemon/src/transport/daemon-server.test.ts`
- `apps/daemon/src/transport/attachment-routes.test.ts`
- `apps/daemon/src/machines/remote-routing.test.ts`
- `apps/daemon/src/contexts/context-load.test.ts`
- `apps/daemon/src/conversations/conversation-proxy.test.ts`
- `apps/daemon/src/phone/phone-gateway-arm.test.ts`
- `apps/daemon/src/phone/phone-skeleton.test.ts`
- `apps/daemon/src/test-support/walking-skeleton.test.ts`
- `tests/acceptance/world.ts`
- `tests/acceptance/fixtures/lifecycle/daemon.test.ts`
- `tests/acceptance/remote-source-publication.test.ts`

This report is the seventeenth path. Its baseline was captured before any edits,
including the four caller files shared with the independently reviewed conversation
pass. The exact before/after patch excludes earlier work already present in those
files. The rebuild-plan vocabulary and authoring contract remain unchanged; this
report records the internal custody decision without introducing an SDK concept.

The bounded design has no unresolved product question. The single authorized
Claude cleanup is complete; independent re-review of the corrections below remains
before acceptance. Forwarded
readers, framed answers, phone ownership, and the broader EFF-04 integration gates
remain separate work; this pass does not close EFF-04.


## Independent review corrections — 2026-09-06

The review identified two failed-retirement paths that needed correction. Server
shutdown previously awaited attachment retirement before joining admitted RPC
handlers; a failed attachment could therefore report completed shutdown while a
gateway procedure was still running. The existing `Promise.allSettled` drain now
joins the server stop, attachment retirement, and every admitted RPC handler
independently, preserving failure aggregation. Synchronous admission closure and
the single published shutdown promise remain intact.

Attachment retirement now reports its failure once inside the lease finalizer,
then rethrows the original error. The internal injectable diagnostic callback
permits behavior tests without replacing global logging; its own exception cannot
replace the custody failure. Abort and backend-end callbacks return no promise,
so foreign event dispatch does not reinterpret an owned retirement rejection as
an event-handler failure. Awaiting close, cancellation, and shutdown still receive
the original rejection, and failed lease identity remains reserved.

Five new regressions failed against the captured production baseline: shutdown
finished before the held gateway handler, and abort/backpressure/end diagnostics
were absent. The abort cases additionally exposed Bun's propagation of a rejected
promise returned by an abort listener. After correction, all five passed with 38
assertions, including the reporter-throws case and repeated close/stop/root joins.

The affected server, HTTP attachment, runtime, attachment unit, and real PTY suites
then passed 112 tests with 969 assertions in 35.91 seconds. The real TERM-resistant
child retired in 5015.69 ms. Core, UI, and examples type checks and all 322-module
dependency boundaries passed; scoped diff whitespace checks passed. All test
commands retained `TEND_TEST_NO_INSTALL=1`. No additional cleanup, full suite,
build, native run, or external mutation was performed for these corrections.

The correction baseline contains only the current server source/test, attachment
source/test, and this report. The other twelve PTY paths remain outside this
correction. The exact five-file bundle is retained at
`/private/tmp/tend-eff04-pty-review-fixes-after-20260906` for board re-review.


Integrated verification completed on 2026-09-06 in the isolated PTY candidate
based on Conversation commit `0b81448fd5b9daeaa02d0ebfa42a7d72b7c37ab1`.
Independent review approved the final seventeen-file snapshot and its exact
assembly, including the five corrected files and twelve unchanged reviewed files.
Fresh core, UI and examples type checks, dependency boundaries, and desktop,
mobile and sidecar builds passed. Enabled acceptance passed 44 tests with 400
assertions. The full suite passed 3,466 tests, skipped 68, and failed none, with
17,394 assertions across 275 files in 745.61 seconds. Both test runs used Bun
1.3.5 with `TEND_TEST_NO_INSTALL=1`; the full suite had `TEND_ACCEPTANCE` unset.
All seventeen reviewed hashes and the retained EFF-04, no-install policy, package
and lock inputs stayed unchanged through verification. Only this final proof
paragraph was appended afterward; the original reviewed report remains in the
frozen snapshot and final gate evidence. Logs and hash manifests are retained at
`/private/tmp/tend-pty-ownership-gates-20260906a` and
`/private/tmp/tend-pty-ownership-full-20260906a`. No additional cleanup was
performed. Broader lifecycle and transport-reader work remains separately tracked;
this verified PTY slice does not close EFF-04.
