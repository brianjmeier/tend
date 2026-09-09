# EFF-04 — Migrate session, terminal and stream orchestration

ID: EFF-04
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: [EFF-02](02-runtime-and-supervision.md)
Spec: [Effect runtime direction](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Session subprocesses, terminals, subscriptions and stream consumers must follow
the same lifecycle model rather than introducing another set of manual owners.

## Outcome

The inventoried session/terminal/stream owners use shared Effect orchestration
with explicit adapters for real resource release and plain public contracts.

## Acceptance criteria

- [x] Refine and split the inventoried owners into concrete implementation
  slices before work; include remaining scheduler/queue lifetimes where owned here.
- [x] Adopt runtime ownership for background work and subscriptions, replacing
  redundant coordination and preserving domain state machines explicitly.
- [x] Connect cancellation to actual abort/kill/close operations and await
  cleanup with existing bounds and failure semantics.
- [ ] Preserve terminal custody, pending-spawn retirement, stream ordering,
  coalescing, slow-consumer behavior and reconnect/resynchronization contracts.
- [ ] Verify normal operation, overload, disconnect and repeated lifecycle
  transitions; reuse PERF-03/04 fixtures as they become available.
- [x] Keep wire/SDK/UI types unchanged and update the owner completion checklist.

## Open questions / prerequisites

The [runtime sweep](../../research/2026-09-05-runtime.md) identifies four reviewable
owner passes: remote hosting/generation ownership; terminal/session custody;
conversation subprocess/requests/streams; mail waits/PTY attachments/transport
readers. EFF-02 supplies the common runtime before these passes start. Keep pure
domain transformations outside Effect. Coordinate conversation changes with
agent integration and session surfaces, and hosting/session changes with WF-02.
Distinct files may progress in parallel after the runtime contract settles;
shared host/catalogue files have one integration owner. Existing behavior tests
stay the public test surface. Full PERF fixtures arrive later.

## Comments

2026-09-05 — Adoption is selected. Keep the four implementation passes named
above: remote hosting/generation ownership; terminal/session custody;
conversation subprocess/requests/streams; mail waits/PTY attachments/transport
readers. The
[comparison inventory](../../research/2026-09-05-effect-supervisor-comparison.md)
names the concrete files and preserved contracts. Each pass consumes EFF-02's
runtime and returns for review before the next; EFF-05 retains the remaining
phone/wire/writer inventory and final removal of transitional execution paths.

2026-09-05 — Resource adapters remain responsible for real cleanup; fiber
interruption alone is insufficient.

2026-09-05 — The bounded conversation subprocess/request/subscription pass is
implemented and awaiting independent review. The
[conversation completion map](../../research/2026-09-05-effect-conversation-ownership.md)
records its ownership decisions, actual child/IO joins, failure behavior, FIFO and
epoch preservation, and verification. Required service-scope wiring now reaches
conversation construction. This does not close terminal, mail, PTY, transport
reader, or integrated performance evidence; the ticket remains open.

2026-09-09 — Criteria 1–3 and 6 are closed by the landed slices; 4 and 5 stay
open. Criterion 1: the four passes were split and delivered as reviewable
slices — [remote coordination](../../research/2026-09-05-effect-remote-coordination.md),
[session polling](../../research/2026-09-05-session-poll-ownership.md)
(`b1e272f`), [terminal custody](../../research/2026-09-05-terminal-custody-ownership.md)
(`711dfcc`), [mail waits](../../research/2026-09-05-effect-wait-attachment-ownership.md)
(`8eaebe2`), [conversation](../../research/2026-09-05-effect-conversation-ownership.md)
(`5e5d9b3`), [PTY attachments](../../research/2026-09-05-effect-pty-attachment-ownership.md)
(`eb6fb3f`), SSH connections (`f7ba2c1`), durable writes and phone transport
(`b0f9a77`), server and channel retirement (`436a549`),
[forwarded conversation streams](../../research/2026-09-06-effect-forwarded-conversation-ownership.md),
background publication owners (`9ededaf`); the queue lifetimes owned here
(remote ownership, remote hosting, inbox) run as scope-owned worker fibers.
Criterion 2: every owner in the four groups takes a `DaemonScope` or the
runtime, and the pending sets, timer registries and result waiters those
slices replaced went with them. Five owners still keep a
`stopped`/`stopping` boolean beside `scope.accepting` (`remote-contexts`,
`inbox`, `board-presence`, `daemon-server`, `pi-rpc-client`); each mirrors
its scope's close, is named on that owner's pending checklist row and in the
inventory's audit findings, and retires with the EFF-05.1 adapter
unification — the tick rests on the scope adoption, not on those flags.
Criterion 3: each slice has red/green evidence that interruption reaches the
real kill, abort or cancel and that the drain joins observed exit or reader release under the existing
bounds and primary-error precedence. Criterion 6: wire/SDK/UI types are
unchanged (no Effect import outside `apps/daemon`), and the owner completion
checklist is `docs/daemon-runtime-ownership.md` with the
[finish inventory](../../research/2026-09-06-runtime-finish-inventory.md)
recording scope/phase, joined resource, evidence command and remaining
limitation per owner. Criterion 4 (EFF-04.4) still holds the native/device
and real SSH devbox gates; criterion 5 waits for PERF-03/04 fixtures and the
Mac matched comparison on the final source. The adapter unification the
checklist marks pending (owners keeping their own `Effect.async`/timers
instead of `foreign-work.ts`) is tracked under EFF-05.1.

## Sweep implementation guidance

> *This was generated by AI during triage.*

Apply the [delivery contract and product decisions](../../sweep.md) and the
[implementation passes](../../implementation-passes.md). The
[research brief](../../research/2026-09-05-runtime.md) supplies current evidence,
recommended ownership, failure/recovery behavior and meaningful verification.
Product choices explicitly marked pending remain unresolved; technical proposals
are engineering starting points. Existing tests do not verify unbuilt features.
