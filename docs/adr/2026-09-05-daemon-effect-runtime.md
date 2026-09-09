# One daemon Effect runtime

Date: 2026-09-05
Status: implementation integrated; final acceptance remains open

## Decision

Effect owns daemon orchestration through the EFF-02–05 owner inventory.
One daemon runtime owns startup, feature scopes, background work and ordered
shutdown. Pure data, backoff policies and domain decisions stay ordinary TypeScript. Authored
contexts and the SDK retain plain `async`/`await`; native Rust and the external
Pi extension do not join this runtime.

The [complete supervisor comparison](../../backlog/research/2026-09-05-effect-supervisor-comparison.md)
is the evidence for this choice. Independent Astra Medium decision review on
2026-09-05 supports the revised implementation and found no substantive
correctness issue. The requested production-timer regression and report count
reconciliation are complete in the comparison evidence. The runtime report also
records the single cleanup pass and clean independent slice review. The owner
implementations are integrated. The
[finish inventory](../../backlog/research/2026-09-06-runtime-finish-inventory.md)
(2026-09-09) accounts for every owner row and names the gates: on Linux the
runtime, state and transport suites, the `check-runtime` ownership gate, types
and dependency boundaries pass (one pre-existing transport header case fails
under Bun 1.3.11). EFF-04.4 and EFF-05.4 remain open for the gates that only
other hosts can supply — the Mac matched resource comparison re-run on the
final source identity, native/device acceptance including server-closed sealed
pipes, and the SSH pool and provisioner against a real devbox. Slice receipts
alone do not close those.

## Integrated owner inventory

At main `9ededafe`, the daemon supplies the following common-runtime owners:

| Boundary | Owned work |
| --- | --- |
| Bootstrap and machines | Startup rollback, discovery, remote convergence, hosting coordination and SSH pool drain |
| Contexts | Activation scopes, loops and managed work |
| Sessions and conversation | Session retirement, conversation work, mailbox waits and terminal attachment readers |
| Phone and wire | Gateway work, connection streams and accepted RPC/channel handlers |
| Durable publication | Serialized writer work, context publication, inbox projection and local-host preparation |

Shutdown drains `services`, `hosting`, `sessions`, `merger`, then `writer`.
The SDK, protocol and renderer-facing packages expose no Effect contract.
The historical supervisor measurements below cover that comparison only, not
the full integrated inventory.

## Why

The first checkpoint retained manual coordination beside Effect. The bounded
revision instead uses one request queue, scoped races and joined finalization;
automatic reconnect attempts no longer allocate public Promise waiters. It
preserves synchronous admission, generation fences, cleanup-failure parking and
actual resource drain. Domain backoff and custody decisions remain explicit.

The cost is measurable. In seven matched 300-cycle pairs on the packaged
Bun 1.3.5 runtime, revised reconnect and stop p95 are approximately 0.354 ms and
0.057 ms, versus 0.042 ms and 0.005 ms. Churn CPU is approximately seven times
higher. The sampled additional retained heap is about 2.47 MiB and RSS about
37 MiB. Median idle CPU is 5.606 ms/sec versus 4.487 ms/sec, with overlapping
observed ranges; this does not establish equivalence. A tenfold churn probe does
not show proportional retained-heap growth. These measurements
support a bounded cost for per-machine supervision, not a speed improvement or
a claim that RSS differences are leaks. The report retains fixtures, raw data,
runtime identity and the limitations of this comparison. Earlier Bun 1.3.2
measurements remain labeled in the report; that executable lacks the PTY API
required by the sidecar build and is not the packaged-runtime evidence.

## Ownership rules and completion

- Create and dispose the runtime at daemon bootstrap. Do not allocate a runtime
  per SDK call or wrap existing manual owners without replacing coordination.
- Close admission synchronously, drain dependent scopes, and keep the state
  writer available until durable custody and retirement work finish.
- Foreign Promise/callback boundaries must connect interruption to actual
  abort, close or kill operations and join their observed cleanup. Fiber
  interruption alone does not prove a reader or subprocess has stopped.
- Preserve bounded unclean outcomes and primary-error precedence. A cleanup
  failure must not be reported as successful shutdown or permit a new owner to
  overwrite uncertain custody.
- EFF-02 records bootstrap/supervision/discovery ownership; EFF-03 records
  context activation and managed work; EFF-04 records remote ownership, sessions,
  conversation and waits/attachments in its four passes. EFF-05 tracks phone,
  wire and writer lifetimes, transitional-adapter removal and matched lifecycle
  measurements. Integrated ownership does not complete the outstanding
  EFF-04.4 and EFF-05.4 acceptance work: the Mac matched comparison,
  native/device and real-devbox gates named in the finish inventory.

The production supervisor retains only the chosen implementation. The original
is preserved as a reproducible comparison fixture extracted from its recorded
commit, not a permanent runtime switch. This extends the existing
[resource ownership decision](2026-09-04-runtime-ownership.md).
