# EFF-02: one daemon runtime and acquisition hierarchy

Implementation evidence, 2026-09-05. EFF-01 adoption was accepted for this slice;
this report does not claim a merge or waive independent review / cleanup gates.

## Ownership decision

`runtime/daemon-runtime.ts` creates one bootstrap-owned Effect runtime. Its root
scope closes dependency layers in this order: independent services (including
remote hosting), ordinary hosting, sessions, snapshot merger, state writer.
Local hosting and sessions retain their existing independent shutdown layer.
Each acquisition installs its one idempotent finalizer immediately. Both failed
startup and normal shutdown use this hierarchy; the separate startup owner arrays
and normal `stopDaemonLifecycle` list are removed.

Effect parallel finalizers do not synchronously run every legacy Promise owner's
`stop()` before returning. A small callback index therefore initiates those same
finalizer promises synchronously within the currently closing layer. It does not
join cleanup or encode another ownership order. Effect scopes alone join the
finalizers and advance dependency layers. This is an internal migration adapter;
there is no author API change or feature-internal EFF-03/04 migration.

Disposal closes admission before waiting, interrupts admitted Effect jobs, joins
boot (including late acquisitions), and then closes the root scope. A completed
job removes its child scope during normal operation. Once disposal starts it
leaves that scope attached until root cleanup observes its outcome. A regression
test first demonstrated that removing the scope during interrupted cleanup lost
the cleanup failure; the corrected implementation retains and reports it.

Remote supervisors and discovery workers use the explicitly supplied runtime.
Standalone test callers have one runtime per test/world lifetime with joined
teardown. There is no global fallback or runtime created per discovery/SDK call.
Supervisor shutdown closes its legacy admission and joins deployment/readers;
discovery retains its subprocess and scratch-directory brackets.

## Bootstrap and fixture repairs

The same drain now owns machine files, inbox, the parent-process watcher, the
background revive sweep, and the post-boot editor-installer child. Revive stops
between items and its admitted item is joined. The installer is killed and reaped.

Pre-wire recovery order is preserved. Endpoint identity capture/removal remains
unchanged. The existing five-second unclean-exit bound remains outside the root
scope drain, so a stuck finalizer cannot suppress process exit.

Acceptance worlds use the same runtime hierarchy for restart, normal close, and
failed boot. Failed outer acquisition also removes the temporary root and restores
its environment/spawn changes. Cleanup attempts every world and restores process
state even if an owner rejects; failures are aggregated instead of swallowed.

## Verification (Bun 1.3.5)

- Lifecycle/runtime/supervisor/discovery group: **65 pass, 342 assertions** across
  9 files. Includes shutdown during boot, late acquisition, dependency order,
  reentrant disposal, startup + cleanup failures, interrupted cleanup failures,
  stopped admission, bounded shutdown, actual Unix socket reader and child exit,
  discovery scratch removal, watcher retirement, revive joining, installer exit.
- Mechanically affected build/discovery/hosting/coordinator/routing/server,
  skeleton, Linux-launcher and example-template callers: **405 pass, 2,753
  assertions** across 11 files.
- Acceptance outer-acquisition and failing-owner cleanup: **2 pass, 9 assertions**.
- Core types: pass after final changes. UI types passed in the combined run.
  Example types were blocked by the parallel board-authoring slice's then-missing
  helper modules; the lead owns the combined final check.
- Dependency boundaries: pass, 308 source modules. `git diff --check`: pass.

Real socket/process tests ran with host access after the sandbox refused Unix
socket listeners (`EPERM`). No test was skipped or weakened for that restriction.
Logs: `/private/tmp/tend-eff02-lifecycle.log`, `tend-eff02-callers.log`,
`tend-eff02-world.log`, `tend-eff02-final-types.log`.

## Additional mechanical test/support paths

Besides matching tests for the production paths, explicit runtime ownership
required changes to `examples/contexts/templates.test.ts`,
`tooling/build/linux-runtime-launcher.test.ts`,
`apps/daemon/src/test-support/context-discovery-memory-harness.ts`,
`apps/daemon/src/machines/{remote-hosting,remote-routing}.test.ts`,
`apps/daemon/src/phone/phone-skeleton.test.ts`,
`apps/daemon/src/test-support/walking-skeleton.test.ts`,
`apps/daemon/src/transport/daemon-server.test.ts`, and
`tests/acceptance/world.ts` with `world.test.ts`.

Independent correctness review found no remaining substantive issues after the
joined-cleanup and slow-consumer repairs below. Integrated final-code verification
passes 3,055 tests (66 skipped), all type checks, 308 dependency boundaries, the
sidecar build, and 33 opt-in acceptance tests (one skipped). See the
[integration baseline](2026-09-05-integration-baseline.md) for logs and limitations.
Backend Claude cleanup still awaits sharing authorization; no merge is claimed.
No commits, pushes, dependency
installs, external mutations, or installed Tend configuration changes were made.

## Bounded keepalive follow-up

The real portable Pi scope probe completed its assertions quickly but kept the
parent alive for **62.61 seconds**. Its board/conversation heartbeat timer was
cleared only by `TransformStream.flush()`, which cancellation and source errors
bypass. Closing stdin alone did not resolve the delay.

Three regression tests reproduced the orphaned 60-second timer on consumer
cancellation, source error, and server stop. The repair is confined to
`apps/daemon/src/transport/daemon-server.ts` and its matching test:

- The heartbeat wrapper owns its source reader. Cancellation closes heartbeat
  admission synchronously, joins source cancellation and pending reads, then
  releases the lock. Source failure preserves the primary wire error.
- Server stop joins both active stream drains and already-admitted proxy
  acquisition. A late proxy is cancelled without publishing a stream. Cleanup
  failure in one stream cannot skip another stream's drain.
- Pull-based reading preserves bounded backpressure; proxy bytes and envelope
  sequence remain untouched. Normal EOF retains the final bytes. Both board
  arms and proxied conversations share the same wrapper.
- Bun's listener force-close is initiated before explicit response-stream
  closure, preserving the prior RPC drain behavior. Reversing that order made
  the existing admitted-procedure shutdown test hang in Bun 1.3.5; the final
  implementation passes that regression while still closing heartbeat/source
  admission before the first await.

Final verification on Bun 1.3.5: **66 server tests pass, 773 assertions**;
core types and whitespace checks pass. The seven additional stream cases cover
cancellation, source error, normal EOF, server stop, both board arms, late proxy
acquisition, and cancellation-failure aggregation. Logs:
`/private/tmp/tend-keepalive-red.log`, `tend-keepalive-server.log`, and
`tend-keepalive-types.log`.

The lead reran the real Pi scope probe against the repair: **exit 0 in 2.46
seconds**, with the same plain/unbound/bound tools, Alpha→Beta identity, and
200/400 authorization results, without a model prompt. Evidence:
`/private/tmp/tend-portable-pi-scope-fixed.log` (baseline:
`/private/tmp/tend-portable-pi-scope-drain.log`). This repairs the concrete stream
lifetime defect; it is not a claim that EFF-04 has been migrated or completed.

### Slow-consumer envelope ordering

Independent review identified a second concrete keepalive defect. A board source
had already encoded opening sequences 0/1/2, but a full output queue held only
hello while status/snapshot remained upstream. A heartbeat appended sequence 3
ahead of those upstream frames. The red regression observed
`hello:0 → keepalive:3 → status:1` with a captured heartbeat and real stream queues.

The bounded repair allocates/emits a heartbeat only while a source read remains
outstanding and the output has demand. Buffered source frames therefore drain
before the envelope factory allocates a heartbeat sequence. A stalled consumer
retains one timer, not a growing heartbeat queue. The source's snapshot coalescing
and envelope factory remain authoritative; proxy bytes are neither parsed nor
rewritten. The existing cancellation and joined-drain behavior is unchanged.

Four new proofs cover opening-frame order, 100 paused heartbeat ticks plus 100
snapshot updates followed by the latest coalesced snapshot in contiguous order,
actual 20ms timer scheduling with a paused consumer, and local conversation
hello/snapshot/heartbeat ordering. Existing quiet board/proxy heartbeat tests
remain green. The real-timer test complements the deterministic capture, so the
proof does not depend solely on impossible synchronous timer interleavings.

Final verification: **70 daemon-server tests pass, 784 assertions**; core types
and whitespace checks pass. Logs: `/private/tmp/tend-keepalive-order-red.log`,
`tend-keepalive-order-proofs.log`, `tend-keepalive-order-server.log`, and
`tend-keepalive-order-types.log`. Scope remains the server, its tests, and this
report; this does not claim completion of the broader EFF-04 migration.

## Single cleanup pass and final review

One Claude Code `/simplify` pass consolidated owner registration and admission
checks, reused the scope's joined close Promise, and changed scheduler-failure
retries from recursion to an iterative Effect loop. Activation and loop admission
now consult the scope directly, enforcing root shutdown immediately even while an
earlier layer drains. Independent Astra review confirmed that this follows the
approved synchronous admission contract and preserves acquired-resource joins,
disposal order and failure propagation. No actionable regression remained.

Packaged Bun 1.3.5 verification: **78 pass, zero failures, 378 assertions** across
runtime, supervisor, sidecar, boot-revive, activation, loops and managed work.
All core/renderer/example types pass; dependency boundaries pass across 315
modules; `git diff --check` passes. Logs:
`/private/tmp/tend-runtime-single-simplify-verified.log` and
`/private/tmp/tend-single-simplify-{types,deps}.log`. This is final slice evidence;
it does not close the remaining runtime migration inventory or claim a merge.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
