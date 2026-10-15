# Daemon runtime ownership

The internal authoring rule for lifecycle owners inside `apps/daemon/src/`.
It follows the [runtime decision](adr/2026-09-05-daemon-effect-runtime.md)
and the [resource ownership decision](adr/2026-09-04-runtime-ownership.md);
`docs/architecture.md` §6 describes the shutdown order this rule implements.
Authored stations, the SDK, the renderer, native Rust and the Pi extension are
outside it: they keep plain `async`/`await` and never see Effect.

**The rule in one line:** one daemon runtime is created at bootstrap; every
other owner takes a scope from it, closes admission synchronously, cancels the
real thing it started, joins that cancellation under a stated bound, and reports
a cleanup failure instead of claiming a clean stop. `bun run check-runtime`
refuses the alternatives mechanically.

**The error-reporting rule, in one line:** a failure always reaches an owner —
never a `.catch(() => undefined)`, never a bare `void call()`, never a process
that exits without its drain. Every scope close, every fire-and-forget call and
every foreign boundary either delivers its rejection to a reporter or hands the
promise to a scope that will; the same gate refuses the alternatives.

## Taking a scope

`apps/daemon/src/runtime/daemon-runtime.ts` is the only module that creates or
captures an Effect runtime. Bootstrap (`bootstrap/daemon-sidecar.ts`) calls
`createDaemonRuntime()` once, drives `runtime.boot(start)`, and hands owners
their lifetime through the `DaemonScope` contract:

| Call | Meaning |
| --- | --- |
| `runtime.scope(phase)` | A top-level scope in one of the five phases below. Refuses with `DaemonStartupInterrupted` once shutdown has begun, so a boot that is racing shutdown stops acquiring. |
| `scope.child(closeAdmission?, beforeDrain?)` | A nested scope for one activation, request, connection or job. `closeAdmission` runs synchronously the moment the child begins closing — it is where an owner flips its own "retired" fact. `beforeDrain` is awaited before the child's descendants drain (a barrier such as "let the in-flight commit land"), without delaying a descendant that was already closed explicitly. |
| `scope.own(stop)` | Register a stop for a resource this scope holds — a server, a watcher, a subprocess. The stop starts synchronously when the scope begins draining and is joined by the drain; a throw or rejection is a cleanup failure the drain reports. |
| `scope.runFork(effect, closeAdmission?)` | Run background work as a job owned by the scope. Closing the scope interrupts the fiber and joins it; a non-interrupt failure is the job's cleanup failure; a job that finishes on its own detaches immediately. |
| `scope.close()` | Memoized. Closes admission, runs `closeAdmission`, awaits `beforeDrain`, then starts every owned stop and every child's close at once and resolves when all have finished. Sibling failures are preserved (one error, or an `AggregateError` in acquisition order), never collapsed. |
| `scope.onShutdown(listener)` | Hears the runtime's shutdown begin, once (at once when it already has), and returns the way to stop listening. It takes no admission, so a stop already under way can register: it is how an ordinary stop overtaken by shutdown switches to its shutdown bounds. |
| `scope.accepting` / `scope.activeChildren` | The synchronous admission fact and the count of children still pending or failed. Owners consult `accepting` at every commit point instead of keeping a second "stopped" flag. |
| `runtime.own(stop, phase)` | A phase-level stop for an owner that builds its own scopes from the runtime and exposes a plain `stop()` — hosting, the remote coordinator, the snapshot merger, the boot-time watchers. It is the intended phase API, not a migration: unlike a scope, a phase keeps taking custody after it begins closing, so a late acquisition during boot still drains ahead of its dependencies. |
| `runtime.checkpoint()` | Between boot steps: throws once shutdown has begun so partial startup rolls back through the same drain. |
| `runtime.shutdown(timers)` | The bounded drain a signal or fatal error runs: each phase drains by its deadline from the [shutdown budget](#the-shutdown-budget); a phase that overruns is abandoned and the next begins, so the writer always drains. It rejects naming every phase that failed or was abandoned. `runtime.dispose()` is the same drain without deadlines (tests, startup rollback). |
| `runtime.drainProgress()` | The phases still draining and the phases not yet begun. Bootstrap's shutdown names them when it abandons the drain at its grace, so an unclean exit says which phase held it. |
| `runtime.runFork` / `runtime.runPromise` | Services-phase jobs for code that has a runtime but no narrower scope; prefer `scope.runFork`. |

An owner therefore never holds an executor. It receives a `DaemonScope` in its
options, derives children for the lifetimes it manages, and exposes plain
`async` functions (`stop()`, `retire()`, `close()`) that return the scope's
drain. Tests build a fresh `createDaemonRuntime()` and dispose it afterwards.

## The five phases and why the writer drains last

`runtime.dispose()` closes the phases in order: `services`, `hosting`,
`sessions`, `merger`, then `writer`. Within one phase every owner drains in
parallel; the next phase begins only when the previous one has finished.

- `services` — discovery, conversations, remote coordination and supervisors,
  the RPC server, and ordinary hosting on the reading daemon.
- `hosting` — hosting on a remote daemon, closed after the controller that
  reconciles it has retired.
- `sessions` — the session host on a remote daemon, so a session can still
  record its retirement fact while hosting winds down.
- `merger` — merged-snapshot publication, after every producer has stopped.
- `writer` — the durable state writer.

Everything above the writer speaks through it while draining: a loop narrates
its last failure, an activation clears its pin, a session records its
retirement, managed work reports a bounded teardown. If the writer closed
first, those writes would fail after the fact and the drain would report a
clean stop over lost custody. Draining the writer last is what makes a cleanup
failure mean something — it is either written, or reported as a cleanup error
by the scope that could not write it.

A phase that does not drain by its deadline is abandoned, not waited for:
`runtime.shutdown` records it as unclean and begins the next phase, so a stuck
station loop or adapter call never keeps the writer from landing the durable
writes queued behind it. The abandoned owners keep running until the process
exits; the drain only stops waiting for them.

`dispose()` is itself synchronous at the boundary: it marks the runtime as
stopping and closes `services` admission before returning its drain, and it
waits for a boot in progress before closing the root, so partial startup rolls
back through the same phase order.

## The shutdown budget

`apps/daemon/src/runtime/shutdown-budget.ts` is the one source of truth for how
long a stop may take. `SHUTDOWN_GRACE_MS` (5 s) fits inside the tightest
supervisor that sends SIGKILL after SIGTERM — the desktop shell waits 6 s for
the daemon it spawned and SIGKILLs a retiring launchd job after 5 s; systemd's
`TimeoutStopSec` is 15 s. Everything else
is derived from it:

- `PHASE_BUDGET_MS` splits the grace across the five phases (services 1.5 s,
  hosting and sessions 1.25 s each, merger 0.25 s, writer 0.5 s), leaving a
  slice for removing the lock and socket. Deadlines are cumulative from the
  signal, so a phase that drains early leaves its time to the phases after it.
- `OWNER_STOP_BOUND_MS` (1 s) is how long one owner may take to stop during
  shutdown: it fits the smallest phase that holds owners with a slice to
  spare. Every owner that bounds its own stop takes it from here — an authored
  loop pass after its signal aborts (`stations/loop-host`), an admitted RPC
  call the server is still waiting on (`transport/daemon-server`), managed-work
  teardown (`stations/managed-work`), the program check an activation starts
  (`stations/station-hosting`), an agent program's shutdown SIGTERM, SIGKILL
  and process-group retirement (`conversations/child`), and every terminal
  adapter call in flight or started once the sessions drain begins
  (`sessions/terminal-runtime`).

The short bounds apply only to the shutdown drain. Every stop callback a scope
runs — `closeAdmission`, `beforeDrain`, and each `own` stop — receives a
required `StopReason`, `"shutdown"` when the runtime is draining and
`"ordinary"` for any other close. An owner whose grace matters chooses its
bounds from that reason and nowhere else: an agent program put to rest,
archived, switched or refreshed keeps `CHILD_STOP_BOUNDS.ordinary` (SIGKILL
after 2 s, a 5 s drain, 2 s + 3 s for its process group) so Pi or Claude can
save its session; the same stop inside the shutdown drain takes
`CHILD_STOP_BOUNDS.shutdown`, which sums to `OWNER_STOP_BOUND_MS`. A stop
already under way when shutdown begins — a rest still waiting out its grace —
switches to the shutdown bounds at that moment (`scope.onShutdown`): each wait
still running (SIGKILL escalation, the drain, the process group's grace) ends
at the earlier of its ordinary bound and the shutdown bound counted from the
shutdown, so no ordinary stop overruns the sessions phase. The
terminal runtime keeps its 5 s bound for ordinary adapter calls (spawn,
archive, alive checks, an ordinary spawn retirement); when its scope closes for
shutdown, or when shutdown overtakes an ordinary close, it arms one cut at
`OWNER_STOP_BOUND_MS`, and every adapter call
still waiting then — the alive checks the poll drain joins, spawn
retirements, the final orphan pass — fails as unanswered and is reported, so
the sessions phase is never held by a 5 s call.

Bootstrap's `createDaemonShutdown` runs `runtime.shutdown` under the whole
grace as a backstop and exits **0** when every phase drained cleanly — a
planned stop whose loops ended on their signal, or were let go after ignoring
it, is clean. It exits **1** when a phase failed or was abandoned, or when a
fatal error started the drain, and reports the phases by name.

## Cancelling authored work

Authored code is plain `async`/`await` and never sees Effect, so cancellation
reaches it as an ordinary `AbortSignal` on the props it already receives:
`ctx.signal` (`StationProps.signal`). A loop pass gets the signal of its own
run, aborted when the loop stops — the `foreignPromise` that hosts the pass
hands its cancellation signal through. Every other closure (actions, arrival,
lifecycle hooks, reviews) gets the activation's signal, aborted synchronously
when the activation begins to retire, before its owners drain. `tend.manage`
and the verbs that wait (`tend.sessions.await`) already end with the
activation, so authors pass the signal on only to their own `fetch`, timers
and subprocesses. A pass that ignores it is let go at `OWNER_STOP_BOUND_MS`
and logged as `a loop pass ignored its stop signal and was let go: The
<station> loop run did not end within … of its cancellation.` Letting it go is
not a failure: the stop goes on, and the shutdown still exits 0. The
`foreignPromise` join says which it is — `overrun: "released"` (with the work's
name and a report) for authored work the daemon may abandon, `overrun:
"fails"` for owned work whose overrun makes the stop unclean.

An admitted RPC call is let go the same way. An ordinary stop of the server
joins it; a shutdown answers a call still running at `OWNER_STOP_BOUND_MS` as
the daemon unavailable and logs `a call ignored the stop and was let go`. The
server owns the answer, not the work: a station action belongs to its
activation, which on a remote daemon retires in the hosting phase, after the
services phase that holds the server. Work that ends later still writes
through the state writer until the writer phase closes it; a call with an
`invocationId` keeps the answer it stored, so the client's retry reads it.

## The synchronous-admission contract

Closing is a synchronous fact, never an awaited one:

1. `scope.close()` and `runtime.dispose()` flip `accepting` and run every
   `closeAdmission` callback before returning. A caller that checks
   `scope.accepting` after calling close sees `false` with no await between.
2. Every owned stop and every child's close begins synchronously as its
   holder begins draining — within `close()` itself unless a `beforeDrain`
   barrier precedes the drain. An authored teardown that reenters `retire()`
   from inside its own stop observes the same memoized drain, not a second one.
3. Admission is refused in a fixed order: this scope's own closure, then root
   shutdown, then an ancestor's closure. Own and ancestor closure refuse with
   an ordinary `Error`; root shutdown refuses with `DaemonStartupInterrupted`.
4. Late work is fenced at the commit, not at the start: an owner that resumes
   from a foreign wait re-checks `scope.accepting` before it writes.

This is why an owner keeps no timer registry, pending set or `stopped` boolean
beside its scope: the scope already is that fact, and it is consistent with the
daemon's shutdown without any coordination code.

## The foreign Promise/callback adapter

`apps/daemon/src/runtime/foreign-work.ts` is the one way to bring foreign
work — an authored run, a timer, a fetch, a child process, a socket — inside an
owned fiber. Hand-written `Effect.async` and bare `Effect.promise` on something
that can be stopped are what it replaces.

```ts
foreignPromise((signal) => fetch(url, { signal }), { boundMs: 5_000, timers })
foreignPromise((signal) => authoredRun(signal), { boundMs: OWNER_STOP_BOUND_MS, timers, work: "The prs loop run" })
foreignCallback<void>((settle) => {
  const timer = timers.setTimeout(() => settle.succeed(undefined), delayMs)
  return () => timers.clearTimeout(timer)
})
```

Three things hold at every boundary:

- **The work's own outcome is the fiber's outcome.** A synchronous throw from
  `start`/`register` and a rejection are both the typed failure (`E = unknown`);
  nothing is cancelled or joined once the work has spoken, and no cleanup
  problem ever replaces the work's error (primary-error precedence).
- **Interruption cancels the real thing.** `foreignPromise` aborts the
  `AbortSignal` it handed to `start`; `start` wires that to the actual abort,
  close or kill. `foreignCallback` runs the cancel `register` returned. A
  fiber interruption alone never counts as the resource having stopped.
- **The join is bounded and stated.** The interrupted fiber waits for the
  cancelled work to settle (fulfilled or rejected — a rejection after
  cancellation is the acknowledgement, not a failure) or for the cancel's own
  Promise, under the `ForeignJoin` the caller names. `{ boundMs }` releases the
  interruption at the bound and raises `ForeignWorkUnjoinedError` to the
  owning scope, naming the `work` when the caller gives it; a cancel that
  throws or rejects is raised the same way. Both surface as the scope's
  cleanup failure — the drain reports them, it does not swallow them.
  `"settled"` retains custody until the real thing settles; an owner chooses
  it only where an ancestor already bounds the drain, as the phase deadline
  bounds a narration write.

`Effect.sleep` needs no adapter — the clock is the fiber's own. Subprocesses use
`useBoundedSubprocess` (kill and reap in one bracket) or
`startOwnedSubprocess`, both in `runtime/disposable-subprocess.ts`.

## Reporting a failure

The runtime rule says who owns a lifetime; this rule says where its failures
go. A `DaemonScope` already retains a failed child's drain for its parent, so
nothing is lost at dispose — but a daemon that runs for days must speak the
failure when it happens, not at the end. Four rules, each mechanical:

- **Rule A — a scope's drain is never silenced.** `scope.close()`,
  `activation.retire()` and an owner's `stop()` return the drain; write
  `void owner.close().catch(error => report("…", error))`, never a bare
  `void owner.close()` and never `.catch(() => undefined)`. The reporter is
  the owner's own (`options.report`), defaulting to `report` from
  `runtime/report.ts`, an error line through the daemon log. Owned by shape: a drain joined
  inside a `catch` clause or a `finally` block, where the primary error keeps
  precedence and the parent scope retains the drain's failure. A drain inside
  `Promise.all([...])` (or `allSettled`/`race`/`any`) is judged by what
  happens to the combinator's promise.
- **Rule B — a statement-level `void call()` is owned.** A `.catch(handler)`
  or a two-armed `.then` delivers the rejection; a call whose failure is
  recorded somewhere the gate cannot follow carries an allowance saying where.
  Owned by shape, not by file: pre-observing a promise that another path
  awaits (`void settled.promise.catch(() => undefined)`,
  `void running.catch(() => {})`) and an existence probe whose rejection is
  the answer (`void lstat(path).catch(() => undefined)`).
- **Rule C — `Effect.promise` and `Effect.async` are pending, never new.**
  Outside `runtime/`, a hand-written foreign boundary is what
  `foreign-work.ts` replaces; each remaining one is counted against its
  owner's pending row below and ratchets with that row. Owned by shape:
  holding a pre-observed deferred inside a fiber,
  `Effect.promise(() => settled.promise)`.
- **Rule D — bootstrap installs both process handlers.**
  `process.on("unhandledRejection")` and `process.on("uncaughtException")`
  report the failure through the daemon log and run the same memoized
  shutdown a signal runs, exiting 1; a lost rejection never skips the drain.
  The one exception is a failure thrown by a running station's own code: its
  top stack frame is in the bundle that station's live activation was
  evaluated from (`stationOwningFailure` in `stations/station-build.ts`,
  handed hosting's live activations). Hosting's `containFailure` logs it
  against that station and restarts that station alone, once: the version it
  was running is evaluated afresh from its bundle, the same way on every
  machine, and framed `restarted-after-failure`. If the restarted activation
  fails the same way, the station stays stopped, framed
  `stopped-after-failure` with the failure, until the person presses Restart
  (`host.restart`, routed to the machine that runs it), which earns it one
  more automatic restart. Anything else stays fatal: a daemon defect,
  daemon code a station called that threw, code from a version no longer
  running, or a rejection that carries no stack.
  `bootstrap/daemon-sidecar.ts` installs them through `installFatalHandlers`
  (`daemon-sidecar-lifecycle.ts`), handing it `process`; the gate follows
  exactly that one hop into the sibling module and requires both handlers
  there, so neither a direct install nor the delegate can lose one.

## The gate

`bun run check-runtime` (`tooling/check-runtime-ownership.ts`, also run by
`bun run check-deps`) parses every production daemon module outside
`apps/daemon/src/runtime/` and refuses:

- anything that creates, captures or derives a runtime — `Effect.runPromise`,
  `Effect.runSync`, `Effect.runCallback`, `Effect.runtime`, `Runtime.run*`,
  `Runtime.make`, `Runtime.defaultRuntime`, `ManagedRuntime.make`,
  `Layer.toRuntime*`, `createDaemonRuntime` — through any alias or module path;
- anything that detaches background work outside a scope — `Effect.runFork`,
  `Runtime.runFork`, `Effect.forkDaemon`;
- the error-model rules A–D above: a silenced drain, an unowned `void` call,
  a hand-written `Effect.promise`/`Effect.async`, a bootstrap missing a process
  handler.

The allowances in that file are the whole list of exceptions: bootstrap's one
runtime, the two standalone maintenance runtimes
(`remote-maintenance-bootstrap-ssh.ts`, `remote-user-service-upgrade.ts` — the
inventory keeps one-off remote utilities on their own bounded lifetime, never
inside daemon restart policy), and the pending owners below. Every allowance
names the exact patterns it permits and its inventory justification; an
allowance whose pattern no longer occurs fails the gate, so the list only
shrinks.

The error-model rules ratchet by count. An `ErrorModelAllowance` row names one
file, one pattern (`silent drain`, `unowned void`, `Effect.promise`,
`Effect.async`), the exact number of sites it still carries and the checklist
row or decision that justifies them. A site beyond the count fails with every
line listed; a site removed leaves the count stale and fails until it is
ratcheted down; a file with no site left fails until the row is removed. To
own a site, replace it and lower the count in the same change; to add a row,
name the pending checklist row it belongs to — a rule-C row sits beside the
EFF-04/05 pending row of the same file, so the two gates ratchet together.
Shapes are allowlisted in the gate's code, never per file.

The Rust shell carries the same rule through Cargo (`native/tend-shell/Cargo.toml`
`[lints]`): `clippy::unwrap_used`, `let_underscore_must_use`,
`let_underscore_future` and `unused_must_use` are denied and `expect_used`
warns; tests are exempt through `clippy.toml`. A dismissed `Result` is a
per-site `#[allow]` whose `reason` says why nobody is listening; a poisoned
`Mutex` is recovered (`PoisonError::into_inner`), never read as an absence.
The one wider allowance is the file-level `let_underscore_must_use` allow in
`connection/mod.rs` and `desktop/mod.rs`, where `#[tauri::command]` expands an
async command's return-type check into a non-binding `let` no attribute on
the command reaches; a lint allowed on a module is inherited by every module
it declares, so both files re-deny the lint on each `mod` they declare and
the allowance covers those two files alone.

## Owner checklist

One row per file in the
[owner inventory](../backlog/research/2026-09-05-effect-supervisor-comparison.md#owner-inventory-and-closure-scope);
the [finish inventory](../backlog/research/2026-09-06-runtime-finish-inventory.md)
records, per owner group, the scope and phase, the foreign resource actually
joined, the evidence command and the remaining limitation.
**done** means the file takes its lifetime from the daemon runtime and every
foreign boundary it has goes through `foreign-work.ts`, a runtime bracket, or
needs none. **pending** names what a later pass still replaces. Pure
domain/codec files stay ordinary TypeScript and are done by definition.

Both gates read this table. `bun run check-runtime` carries a runtime
allowance for the five owners that still allocate on the default runtime, and
an error-model allowance (rules A–C above, counted per file) for every pending
row that still hand-writes an `Effect.promise`/`Effect.async` adapter or a
fire-and-forget call whose owner the gate cannot follow. Finishing a pending
row therefore means removing its rows from both lists; the gate fails while
either is stale.

| File (`apps/daemon/src/`) | Status | Notes |
| --- | --- | --- |
| `runtime/daemon-runtime` | done | The one runtime; phases, scopes, admission and drains, bounded per phase at shutdown. |
| `runtime/shutdown-budget` | done | The shutdown grace and every stop bound derived from it. |
| `runtime/foreign-work` | done | The foreign Promise/callback adapter (this pass). |
| `runtime/daemon-log` | done | The synchronous diagnostic sink; owns one append descriptor and no runtime work. |
| `runtime/disposable-subprocess` | done | Kill-and-reap bracket; owned post-boot subprocess. |
| `runtime/map-concurrent`, `runtime/backoff-schedules` | done | Bounded admission and pure delay policies over `packages/protocol/src/backoff.ts`; the unused `scheduleFrom` face was removed on 2026-09-06 (`41bec66`). |
| `runtime/timers`, `runtime/deadline` | done | The one injected clock and the one deadline on a foreign wait (CS-06). |
| `runtime/serial-worker` | done | The serialized step loop on a scope-owned fiber; allocates its queue here, the one place a module may, so its owners carry no default-runtime allowance (CS-06). |
| `runtime/liveness`, `runtime/owned-operation`, `runtime/report` | done | The heard-when ledger and sweep chain, the admitted operation, and the reporter on the daemon log (CS-06). |
| `bootstrap/daemon-sidecar` | done | Creates and disposes the runtime; allowlisted as the runtime's owner. Its worker spawn goes through `startOwnedSubprocess`. Installs the one process-level fatal handler (`installFatalHandlers`), which drains through the same memoized shutdown a signal uses. |
| `bootstrap/daemon-sidecar-lifecycle` | pending | Takes the runtime; signal admission and the bounded unclean-exit timer are raw `setTimeout`/`process` boundaries — adopt `foreignCallback`. |
| `bootstrap/daemon-supervisor`, `bootstrap/boot-revive` | pending | Scoped; parent watcher and revive timers are raw boundaries — adopt `foreignCallback`. |
| `bootstrap/daemon-boot`, `bootstrap/daemon-lock` | done | Pure recovery barrier and synchronous lock/PID checks; nothing to own. |
| `stations/station-discovery-worker-client` | pending | Scoped and bracketed through `useBoundedSubprocess`; its own `Effect.async`/`Effect.promise` reader adapters move to `foreignPromise`. |
| `stations/station-discovery`, `stations/station-build` | pending | Scoped; the build deadline timer in `station-build` is a raw `Timers` boundary — adopt `foreignCallback`. |
| `stations/station-activation` | done | Child scope per activation; `trackRetirement` seam retired (EFF-03.R4) — the parent scope joins the drain. Its admission close aborts the activation's `signal`, the one every closure's `ctx.signal` carries. |
| `stations/managed-work` | done | Bounded teardown driver; injected-timer bound through `foreignCallback` (this pass). |
| `stations/loop-host` | done | Authored runs through `foreignPromise` with the run's signal as `ctx.signal`, joined within `OWNER_STOP_BOUND_MS`; narration `"settled"`; timers through `foreignCallback`. |
| `stations/station-hosting` | pending | Scoped; the source poll timer and reload hand-off are raw boundaries — adopt `foreignCallback`. |
| `stations/station-pin` | done | Pure receipt. |
| `machines/remote-machine-supervisor` | pending | Scoped, joined finalization; its `Effect.async` connection/stream adapters move to `foreignPromise`/`foreignCallback`. |
| `machines/remote-stations`, `machines/remote-station-ownership`, `machines/remote-hosting` | pending | Scoped; `remote-station-ownership` and `remote-hosting` serialize through `runtime/serial-worker.ts`; `remote-stations`' own `Effect.promise` request adapters remain (EFF-04 remote pass) and it keeps a `stopped` boolean beside `scope.accepting` — retire it. |
| `machines/remote-ownership`, `machines/remote-routing` | done | Pure custody and routing decisions. |
| `machines/machine-ssh` | pending | Captures the fiber runtime to derive executors for the SSH pool (allowlisted); replace with a `DaemonScope` and route process/tunnel boundaries through the adapter (EFF-04 provisioner/SSH pass). |
| `machines/machine-provisioner` | pending | Scoped; a lifetime `AbortController` and `Effect.promise` deployment steps stand beside the scope — adopt `foreignPromise` with the signal as the cancel. |
| `machines/provision-lock-lease` | done | Caller-owned acquire/operate/reverse-release bracket; its `AbortController` is the lease's cancellation, not a timer, and the provisioner's scoped deployment fiber already joins it. |
| `machines/provision-lock-holder`, `provision-lock-runner`, `provision-transition-runner`, `provision-activation`, `machine-endpoint-ledger` | done | Pure phase ordering, rollback precedence and ledger records. |
| `machines/machine-files` | pending | Scoped; mutations serialize through `runtime/serial-worker.ts` and the lease sweep is a `runtime/liveness.ts` chain; the transfer-lease timers are raw — adopt `foreignCallback`. |
| `machines/remote-state-migration`, `machines/remote-user-service` | done | Pure migration and unit-file records. |
| `machines/remote-maintenance-bootstrap-ssh`, `machines/remote-user-service-upgrade` | done | Standalone maintenance runtimes, allowlisted with their inventory justification. |
| `sessions/terminal-runtime` | pending | Scoped custody before/after commit; spawn/revive and orphan-retirement timers are raw boundaries — adopt the adapter (EFF-04 terminal pass). |
| `sessions/session-host` | pending | Scoped; `Effect.async` hook deadlines and raw timers remain — adopt `foreignCallback`. |
| `sessions/tend-handle` | done | Authored-facing handle; its `await` cancellation rides managed work, whose teardown aborts the signal. |
| `conversations/conversation-host`, `conversations/child`, `conversations/transport-client` | pending | Scoped; the child owner's exit observation and the driver's command-settlement timeouts run on `foreignPromise`/`foreignCallback` over the injected `Timers`; `child` keeps a `stopping` boolean beside its scope — retire it. |
| `conversations/conversation-stream`, `conversations/conversation-state` | done | Pure turn ownership and coalescing. |
| `sessions/session-mail`, `sessions/board-presence` | pending | Scoped; mail waiters, heartbeats and reapers use raw `Timers` — adopt `foreignCallback`; `board-presence` keeps a `stopped` boolean beside `scope.accepting` — retire it. |
| `sessions/terminal-attachments` | pending | Scoped; device lease/PTY child and slow-reader timers are raw boundaries — adopt the adapter. |
| `transport/daemon-server`, `transport/daemon-channel-client`, `transport/answer-frames` | pending | Scoped; request budgets, accepted response readers and RPC cancellation use raw `AbortController`/timers and own `Effect.promise` — adopt `foreignPromise` with the signal as the cancel (EFF-04 wait/attachment pass); a stream owner in `daemon-server` keeps a `stopped` boolean beside its scope — retire it. |
| `transport/attachment-routes` | done | Pure route framing. |
| `phone/phone-gateway`, `phone/sealed-door`, `phone/device-sessions`, `phone/relay-link` | pending | Scoped; the gateway's transitions serialize through `runtime/serial-worker.ts` and device heartbeats are a `runtime/liveness.ts` ledger; WebSocket/lease/dial timers and own `Effect.async` adapters remain (EFF-05 phone pass). |
| `phone/seal-client` | done | The phone's side of the seal (test and tooling importers only); stays outside the daemon runtime and takes its clock from `runtime/timers.ts` (the former `home-link-timers` contract, CS-06). |
| `phone/phone-app` | done | Pure asset table. |
| `state/durable-document` | pending | Scoped; commits serialize through `runtime/serial-worker.ts`; the save inside the step is still a bare foreign boundary (EFF-05 writer pass). |
| `state/state-writer` | done | Writer-phase scope; serialized durable writes with post-commit publication. |
| `state/owner-file`, `state/snapshot-merge`, `state/daemon-snapshot-projections` | done | Pure file records and synchronous projection. |
| `state/state-document-version`, `state/state-document-store` | done | The pure version ladder and the plain file walk (kept generations, quarantine) the writer calls from its own commit; no lifetime of their own. |
| `agents/pi-extension` | done | Runs in the external Pi host; explicitly outside this runtime. |
