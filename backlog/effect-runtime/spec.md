# Consistent daemon orchestration with Effect

Direction agreed with Brian, 2026-09-05: expand Effect into a consistent daemon
orchestration model, beginning with a complete remote-supervisor comparison.
That comparison is a firm decision gate: continue and finish the migration if
it earns its place, otherwise remove Effect. Indefinite partial adoption is
not an acceptable end state. This backlog records intended work, not an
implemented architecture change.

## Why

The follow-up in [Evaluate Tend tech stack](thread://01a06f96-aab1-77a0-b026-b05ba0b27edc?hostId=local)
and a separate source review found four production Effect imports. Resource
scopes help discovery subprocesses, but much of the daemon still implements
cancellation, completion signals, wakeups, timers and joined shutdown manually.
The Effect schedule adapter currently has only test callers. We pay for two
execution approaches while receiving limited benefit from Effect.

This project improves lifecycle correctness, consistency and maintainability.
It does not promise faster rendering. Runtime overhead and resource behavior
must be measured through the performance project.

## Intended boundary

| Responsibility | Standard after successful adoption |
| --- | --- |
| Daemon asynchronous orchestration: supervision, resource lifetimes, cancellation, retries, queues and stream lifetimes | Effect, with one explicit runtime/ownership hierarchy |
| Pure transformations, domain rules and plain data | Ordinary TypeScript |
| Public SDK, authored contexts/configuration and user work | Plain async/await and existing public contracts |
| React rendering and browser interaction | Ordinary React/TypeScript |
| Native resources and external libraries | Explicit adapters that preserve their actual cleanup/cancellation semantics |

Convert at explicit application or foreign-library boundaries, not through
scattered independent `runPromise` calls inside a lifecycle. A migrated owner
must actually use Effect to own its asynchronous work; wrapping the existing
Promise state machine adds no value. Reuse scopes/services at the right lifetime
rather than creating a runtime per SDK call. Pure helpers need no Effect wrapper.

The existing [runtime ownership rule](../../docs/daemon-runtime-ownership.md) keeps Effect inside
the daemon and the authoring surface plain. The
[runtime ownership ADR](../../docs/adr/2026-09-04-runtime-ownership.md) defines
owners and durability boundaries that the migration must preserve. Record the
chosen execution model in a new ADR after EFF-01; if removal wins, explicitly
revise the runtime ownership guidance rather than leaving stale rules.

## First proof and decision criteria

Convert the complete [remote supervisor](../../apps/daemon/src/machines/remote-machine-supervisor.ts)
behind its existing interface and behavior tests. Its handwritten attempt
completion, interruptible backoff, wake signaling, lifecycle loop and joined
stop are concrete candidates for replacement. Include runtime setup and every
adapter when comparing complexity; a smaller headline file is insufficient.

Preserve explicit domain rules: cleanup failure parks automatic retry; repeated
pre-open failures trigger the existing redeploy policy; snapshots are prepared
before publication; shutdown fences late publication. Effect does not decide
those policies. A canceled fiber must not leave its subprocess or stream alive.

The decision requires passing behavior/race tests, simpler ownership and less
bespoke coordination overall, understandable failure/cleanup behavior, and
acceptable measured latency, CPU and resource cost. Check reconnection, idle
overhead, shutdown and repeated start/stop under the same fixtures. Preserve
bounded teardown and error precedence; a timeout alone does not prove cleanup.

If the comparison wins, adopt the boundary above, enumerate every remaining
owner and finish EFF-02–05. If it fails, discard the experiment, close expansion
tickets with the decision, and use EFF-05's removal path to replace the few
existing uses and remove the dependency. Do not keep an experimental second
implementation or unused adapters in production. Brian's preference for
expansion is settled; the gate protects it with evidence, not an endless pilot.

## Migration invariants

- Authority, session custody, identity, wire formats and authored workflow
  semantics stay with their existing owners. Effect is execution machinery.
- Managed work retains synchronous admission/retirement and exactly-once
  teardown, including reentrant retirement during authored `start`.
- Arbitrary Promises cannot be canceled by wrapping them. Adapters must invoke
  real abort/kill/close hooks and handle work that ignores cancellation.
- Accepted durable writes still publish only after commit. Shutdown closes
  admission before draining; the writer stays available until dependents finish.
- External work and cleanup retain documented bounds and failure reporting.
  Do not hide cleanup errors or restart a resource whose ownership is uncertain.
- Tests exercise interfaces and behavior, not a required internal fiber layout.
  Keep existing regression scenarios and extend only for new risks.

## Coordination with performance and telemetry

Resolve EFF-01 before substantial telemetry implementation. Signal vocabulary
and benchmark fixtures can be designed earlier; the first performance probes
must work without waiting for Effect adoption or the telemetry project.

Use [PERF-01](../performance/issues/01-responsiveness-baseline.md) for comparable
measurements where available, and keep the supervisor comparison runnable on
its own. Feed failure/overload scenarios into PERF-03/04 rather than duplicating
their infrastructure. Effect tracing can implement the daemon portion of
[telemetry](../telemetry/spec.md), but diagnostic correlation still spans
non-Effect browser/native/remote boundaries. Keep its signal contract independent
of Effect internals and measure instrumentation overhead separately.

## Tickets and completion

- [EFF-01 — Convert the remote supervisor and decide adoption](issues/01-supervisor-and-decision.md)
- [EFF-02 — Establish daemon runtime ownership and integrate supervision](issues/02-runtime-and-supervision.md)
- [EFF-03 — Migrate context activation and managed work](issues/03-context-lifetimes.md)
- [EFF-04 — Migrate session, terminal and stream orchestration](issues/04-session-and-stream-lifetimes.md)
- [EFF-05 — Finish the chosen runtime model and remove transitional machinery](issues/05-complete-runtime-decision.md)
- [EFF-06 — An Effect-native pi client: the child as an acquired resource](issues/06-effect-native-pi-client.md)

Migration tickets remain needs-triage until the owner inventory and gate define
their precise boundaries; split further if an owner needs its own delivery
slice. Completion means every inventoried orchestration owner follows the chosen
model, transitional paths are removed, public boundaries remain plain, docs
match the implementation and behavior plus performance evidence supports it.

## Decision (2026-12-04)

Removed, on his word ("prune effect then"), after two prototypes and a debate
([verdict](../review-2026-12-04/evidence/effect-verdict.md)). One file used
Effect, as a scope engine; plain TypeScript keeps its behavior. AGENTS.md says
the daemon is plain TypeScript; `bun run check-runtime` keeps rules A, B and D.
EFF-04 to EFF-06 are wontfix.
