# Runtime finish inventory

Audit date: 2026-09-09 (the file name keeps the 2026-09-06 identity that
`tooling/verification/runtime-resources.md` links). This is the EFF-04/EFF-05
closure inventory: one row per owner group of the
[comparison inventory](2026-09-05-effect-supervisor-comparison.md#owner-inventory-and-closure-scope),
each audited against the historical source at PR #76 commit
`5b5bf69228ba0f88a6e98a49923a8c469717cd02`
(`docs/daemon-runtime-ownership.md`, `tooling/check-runtime-ownership.ts`,
`runtime/foreign-work.ts`). Per-file **done/pending** status lives in the
[owner checklist](../../docs/daemon-runtime-ownership.md#owner-checklist) and is
not repeated here; this file records what each owner actually joins, where its
evidence is, and what still limits its closure.

Evidence was run on Linux x64, Bun 1.3.11, uid 0, in a worktree — not the
packaged Bun 1.3.5 on macOS that the earlier slice reports used. Counts below
are from this audit unless a row says "not run in this audit"; those rows cite
the suite and command only.

## Owner rows

Paths are relative to `apps/daemon/src/`. "Phase" is the layer the owner's
scope or phase-level stop is registered in by `bootstrap/daemon-sidecar.ts`
(`services`, `hosting`, `sessions`, `merger`, `writer`).

| Owner group | Owning scope and phase | Foreign resource the adapter actually joins | Evidence suite and command | Remaining limitation |
| --- | --- | --- | --- | --- |
| `bootstrap/{daemon-sidecar, daemon-sidecar-lifecycle, daemon-boot, daemon-lock, daemon-supervisor, boot-revive}` | `daemon-sidecar` creates the one runtime; `createDaemonShutdown` drives `runtime.dispose` from the memoized SIGTERM/SIGINT owner. Phase-level `runtime.own(stop, phase)` registers `mergedSnapshots.stop()` (`merger`), `hosting.stop()` (`services` local / `hosting` remote), `remoteContexts.stop()` and `remoteHosting.stop()` (`services`); the parent watcher and the revive sweep register in `services`; the post-boot installer child goes through `startOwnedSubprocess(runtime, …)`. | The signal → drain hand-off; the parent `process.kill(pid, 0)` interval; the revive sweep's between-item sleep; the installer child's kill and `exited`. The 5 s owner-drain grace (`OWNER_DRAIN_GRACE_MS`, unref'd) sits outside the root drain by design: it is the unclean-exit bound, not a join. `daemon-boot`/`daemon-lock` are a pure rollback barrier and synchronous lock/PID checks. | `daemon-sidecar.test.ts`, `daemon-supervisor.test.ts`, `boot-revive.test.ts`, `daemon-boot.test.ts`, `daemon-lock.test.ts` — `bun test apps/daemon/src/bootstrap` (not run in this audit). | Grace timer, parent watcher and revive sleep are raw `setTimeout`/`setInterval` boundaries (checklist: adopt `foreignCallback`). Signal delivery on a packaged sidecar is Mac acceptance evidence, not covered here. |
| `contexts/{context-discovery-worker-client, context-discovery, context-build}` + `runtime/disposable-subprocess` | Discovery runs as a `services` job through `runtime.runPromise`; the worker child and its scratch directory are one `useBoundedSubprocess` bracket; `context-build` takes the runtime and a build deadline. | The discovery worker child: kill on interruption or budget, `child.exited` reaped, scratch directory removed in the same bracket (`SubprocessExceededBudget` on the deadline). | `context-discovery-worker.test.ts`, `context-discovery.test.ts`, `context-build.test.ts` — `bun test apps/daemon/src/contexts` (not run in this audit); `disposable-subprocess.test.ts` is in the runtime run below. | The worker client's own `Effect.promise` reader adapters and the build deadline's raw `Timers` boundary are still to move to `foreign-work.ts`. On Linux the source-tree enumeration in `context-source-filesystem.ts` is macOS arm64 only, so `tend.contexts.load` refuses; Linux evidence for contexts is the unit suites. |
| `contexts/{context-activation, managed-work, loop-host, context-hosting, context-pin}` | `context-hosting` derives its activation scopes from `runtime.scope("hosting")`; each activation is a child, each loop a child of the activation; `hosting.stop()` is the phase-level stop above. `context-pin` is a pure receipt. | Authored runs and narration through `foreignPromise(…, "settled")`; loop waits and the managed-work teardown bound through `foreignCallback` (PR #76); `Effect.sleep` for scheduler recovery. Activation retirement no longer keeps a `trackRetirement` seam — the parent scope joins the drain. | `context-activation.test.ts`, `loop-host.test.ts`, `managed-work.test.ts`, `context-hosting.test.ts`, `context-pin.test.ts` — `bun test apps/daemon/src/contexts` (not run in this audit; PR #76 ran the activation/loop/managed-work suites at its gate). | The hosting source-poll timer and reload hand-off are raw `Timers` boundaries (checklist: adopt `foreignCallback`). |
| `machines/{remote-machine-supervisor, remote-contexts, remote-context-ownership, remote-hosting, remote-ownership, remote-routing}` | Coordinator and remote-hosting controller each take `runtime.scope("services").child(beginShutdown)`; their FIFO request queues are allocated once through `runtime.runSync(Queue.unbounded)` and served by an owned worker fiber; the supervisor's lifecycle is `runtime.runFork` with a `Queue.sliding(1)` request queue. `remote-ownership`/`remote-routing` are pure custody and routing. | The supervisor's abort-and-join adapter (`Effect.async` + `AbortController`) cancels the real channel `fetch` and joins the `ReadableStream` cancellation; per-operation `AbortController`s in the coordinator cancel collectors, lookups and ledger writes and the owned fiber still joins the foreign Promise when it ignores the abort; `Effect.sleep` is the reconnect backoff. | `remote-machine-supervisor.test.ts`, `remote-contexts.test.ts`, `remote-context-ownership.test.ts`, `remote-hosting.test.ts`, `remote-ownership.test.ts`, `remote-routing.test.ts` — `bun test apps/daemon/src/machines` (not run in this audit). | The supervisor and request owners keep their own `Effect.async`/`Effect.promise` adapters rather than `foreign-work.ts` (checklist pending, EFF-04 remote pass); `createSshMachineGateway` and `createRemoteContextCoordinator` keep a `stopped` boolean beside their scope (see the audit finding). Deployment through the SSH provisioner is fixture-driven; no real devbox has been exercised on this candidate. |
| `machines/{machine-ssh, machine-provisioner, provision-lock-lease, provision-lock-holder, provision-lock-runner, provision-transition-runner, provision-activation, machine-endpoint-ledger}` (+ `provision-lock-command`, `provision-gate-seal`) | The SSH pool takes a `DaemonScope` and forks its lifecycle into it; inside that fiber it captures `Effect.runtime` to derive executors for pool callbacks (allowlisted). The provisioner takes a scope (`scope.child(beginShutdown)`) and runs each deployment as `scope.runFork(Effect.uninterruptible(Effect.promise(convergeDeployment)))`. | ControlMaster and command children: `SIGTERM`/`SIGKILL` and the joined `exited`; owned control/forward socket paths removed only after observed exit; the provisioner's `lifetimeAbort` signal cancels deployment steps and the lock lease's `acquire`/`runRemote`; the lease releases its one or two locks in reverse order after every in-flight command settles. | `machine-ssh.test.ts`, `machine-provisioner.test.ts` (+ `-adversarial`, `-glibc`), `provision-lock-lease.test.ts`, `provision-lock-command.test.ts`, `provision-gate-seal.test.ts`, `provision-transition-runner.test.ts`, `provision-activation.test.ts`, `machine-endpoint-ledger.test.ts` — `bun test apps/daemon/src/machines` (not run in this audit); the `ssh` workload of `tooling/verification/runtime-resources.ts` (Mac only). | The runtime capture in `machine-ssh` is the largest pending row: hand the pool a `DaemonScope` and route its process/tunnel waits through the adapter. `lifetimeAbort` stands beside the scope instead of being its `closeAdmission`. Real OpenSSH against a devbox remains unexercised; the harness maps fixture commands to local programs. |
| `machines/{machine-files, remote-state-migration, remote-maintenance-bootstrap-ssh, remote-user-service, remote-user-service-upgrade}` | `machine-files` takes `runtime.scope("services")`; its mutation queue is `Effect.runSync(Queue.unbounded)` (allowlisted) served by an owned fiber; the two maintenance entry points create their own `createDaemonRuntime()` (allowlisted standalone runtimes) and own `pool.stop()` in a scope of that runtime. `remote-state-migration`/`remote-user-service` are pure records. | Transfer-lease sweep timer, upload/claim/release file mutations, and for maintenance the SSH pool of the standalone runtime. | `machine-files.test.ts`, `remote-maintenance-bootstrap-ssh.test.ts`, `remote-user-service-upgrade.test.ts`, `remote-state-migration.test.ts`, `remote-user-service.test.ts` — `bun test apps/daemon/src/machines` (not run in this audit); the `publication` workload of `runtime-resources.ts` (Mac only). | Queue allocation should come from the scope's fiber and the sweep timer from `foreignCallback` (EFF-05 maintenance pass). The standalone maintenance runtimes are a decision, not a limitation: one-off remote utilities never join daemon restart policy. |
| `sessions/{terminal-runtime, session-host, tend-handle}` | The session host takes `runtime.scope("services")` locally or `runtime.scope("sessions")` on a remote daemon; its polling child owns one fiber; terminal operations are children of the terminal runtime's scope with `operationScope.own(...)` installed before the foreign synchronous `spawn`. `tend-handle` rides managed work. | Terminal adapter spawn/stop with the 5 s adapter deadline; pending-spawn custody and the final orphan reconciliation pass (`mapConcurrent`); the 2 s alive poll; the handle's `AbortController` aborts through managed-work teardown. | `session-host.test.ts`, `terminal-runtime.test.ts`, `tend-handle.test.ts` — `bun test apps/daemon/src/sessions` (not run in this audit). | The poll and adapter deadlines are raw `Timers`/`Effect.async` boundaries (checklist pending, EFF-04 terminal pass). |
| `conversations/{conversation-host, conversation-stream, conversation-state, pi-rpc-client}` | The host takes `runtime.scope("services")`; one feature scope owns admitted operations, process incarnations and subscriptions; the RPC client's `scope.own` kills and joins the Pi child, with `Effect.sleep(KILL_ESCALATION_MS)` for TERM → KILL and per-request `requestScope.runFork(Effect.sleep(timeoutMs))` deadlines. `conversation-stream`/`conversation-state` are pure. | The Pi child's `exited`, stdout/stderr reader cancellation and lock release, stdin end and every admitted flush; correlated request settlement. | **Run in this audit:** `bun test apps/daemon/src/conversations/conversation-host.test.ts` → 0 pass, 1 fail, 1 error on Linux (Bun 1.3.11). The file fails at load: `ReferenceError: readRepositorySource is not defined` raised from `agents/source.ts:20`, the `read-source.macro` call, when the test's import graph reaches that module; Bun counts the load error as the file's one failed test, so none of its lifecycle tests execute here. The same result comes from the `apps/daemon` cwd and from the `origin/main` checkout. `bun test apps/daemon/src/conversations` → 47 pass, 1 fail, 1 error across 7 files (`conversation-history`, `conversation-host`, `conversation-proxy`, `conversation-state`, `conversation-stream`, `launch-files`, `pi-rpc-client`); the one error is that same load failure and every other file passes. The macro is not broken outright: `agents/source.test.ts` and a direct import of `conversation-host.ts` load `agents/source.ts` expanded on this machine. | The host's lifecycle proofs are not Linux evidence in this audit; the conversation slice ran them on Mac. An independent Linux review of this slice reported the single-file command loading and running — 42 pass, 1 fail, the failure being "accepted kill stays successful when source cleanup fails and reconciliation retries it" on both this branch and `origin/main` `7ba9428` — which this audit could not reproduce: every run here fails at load. That kill-reconciliation failure is recorded as reported, not verified, and is a Linux behaviour for the delivery lane to run down rather than a load failure to write off. `spawnPiRpc` keeps a `stopping` boolean beside its scope (see the audit finding); the child-exit and settlement waits keep their own `Effect.promise` adapters (checklist pending). |
| `sessions/{session-mail, terminal-attachments, board-presence, inbox}` | Each takes a caller scope and derives children: a child per parked mail wait owning its timer and abort listener; a child per attachment lease owning the attach client; presence and inbox own a `work` child per operation; the inbox reconciliation queue is `Effect.runSync(Queue.unbounded)` (allowlisted) served by `scope.runFork`. | Mail timers and abort listeners; the PTY attach client's TERM → 5 s KILL and observed exit, the 5 s lookup deadline and the 20 s heartbeat; the presence sweeper timer; inbox reconciliations joined before the merger closes. | `session-mail.test.ts`, `terminal-attachments.test.ts`, `terminal-attachments.pty.test.ts`, `board-presence.test.ts`, `inbox.test.ts` — `bun test apps/daemon/src/sessions` (not run in this audit); presence and inbox are in the Mac `publication` workload. | Timers are raw (`setTimeout`/`setInterval`/injected `Timers`) rather than `foreignCallback`; the inbox queue should come from the scope's fiber; `createInboxHost` and `createBoardPresence` keep a `stopped` boolean beside their scope (see the audit finding). The PTY suite needs a controlling terminal and a real child; not run here. |
| `transport/{daemon-server, daemon-channel-client, answer-frames, attachment-routes}` | The server takes `runtime.scope("services")` and derives `conversationProxies`, `streams` and `handlers` children; each accepted RPC is `handlers.child(cancel)` + `owner.runFork(Effect.promise)`; the channel client derives a child per request with its `AbortController` and deadline; `answer-frames` derives a child per flight with `flight.cancel` as `closeAdmission`. `attachment-routes` is pure framing. | `Bun.serve` stop (`serverStopping`) with force-closed canvas connections; accepted response readers cancelled and unlocked; forwarded conversation `fetch` aborted and its reader joined; RPC budget and retry timers. | **Run in this audit:** `bun test apps/daemon/src/transport` → 172 pass, 1 fail, 1,180 `expect()` calls across 5 files (`daemon-server`, `daemon-channel-client`, `answer-frames`, `attachment-routes`, `procedures`). The failure is `daemon-server.test.ts` "diagnostic carrier uses actual Bun UDS duplicate and delimiter-whitespace normalization": the tab-padded header case under Bun 1.3.11. No runtime change touches it and PR #76 does not touch transport; it is pre-existing on main in this environment. | Budgets, readers and RPC cancellation use raw `AbortController`/timers and own `Effect.promise` (checklist pending, EFF-04 wait/attachment pass); one stream owner inside `startDaemonServer` keeps a `stopped` boolean beside its scope (see the audit finding). The `streams` workload (clean client-disconnected path) is Mac evidence; server-closed active/refused pipes remain a separate failing acceptance requirement. |
| `phone/{phone-gateway, sealed-door, seal-client, device-sessions, relay-link, home-link-timers, phone-app}` | The gateway takes `runtime.scope("services")` and derives `answers`, `sealedDoors`, `transitions` and `durableScope` children; its transition queue is `Effect.runSync(Queue.unbounded)` (allowlisted) served by a `transitions` child fiber. `sealed-door`, `device-sessions` and `relay-link` take the gateway's scope; the door allocates its receive/send queues inside its own owned fibers. `machine-endpoint` (`machines/`) takes a `services` scope for the remote daemon's outbound carrier. `phone-app` is a pure asset table. | The listener's stop with a 1 s close bound; WebSocket send/close per sealed door; device-lease heartbeat reaper; relay redial/heartbeat/deadline timers and the dialled socket. | `phone-gateway.test.ts`, `phone-gateway-arm.test.ts`, `sealed-line.test.ts`, `device-sessions.test.ts`, `home-link.test.ts`, `seal.test.ts`, `relay-identity.test.ts`, `phone-app.test.ts` — `bun test apps/daemon/src/phone` (not run in this audit); the Mac `streams` workload. | Lease, dial and close timers are raw (checklist pending, EFF-05 phone pass); the gateway queue should come from the scope's fiber. Native/device acceptance (the mobile shell over a real relay) is outside this audit. See the `seal-client` finding below. |
| `state/{durable-document, state-writer, owner-file, snapshot-merge, daemon-snapshot-projections}` | The writer takes `runtime.scope("writer")` and derives one child whose `beforeDrain` lets the in-flight commit land; `durable-document` derives a child and serves its request queue (`Effect.runSync(Queue.unbounded)`, allowlisted) from `scope.runFork`. `owner-file`, `snapshot-merge` and the projections are pure. | Serialized fsynced writes and post-commit subscriber publication, drained last so every producer above can still record its retirement. | **Run in this audit:** `bun test apps/daemon/src/state` → 103 pass, 0 fail, 399 `expect()` calls across 7 files. | The queue allocation should come from the writer's fiber (EFF-05 writer pass); no durability-policy change is implied. |
| `runtime/{map-concurrent, backoff-schedules}` (+ `daemon-runtime`, `foreign-work`, `disposable-subprocess`) | Not owners. `map-concurrent` is bounded Promise admission (callers: `session-host`, `terminal-runtime`); `backoff-schedules` is a pure `DelayPolicy`/`Backoff` face. `daemon-runtime` is the one runtime, `foreign-work` the one adapter, `disposable-subprocess` the kill-and-reap bracket. | None — pure TypeScript by decision. The unused `scheduleFrom` Schedule face was removed on 2026-09-06 (`41bec66`); no caller remains. | **Run in this audit:** `bun test apps/daemon/src/runtime` → 34 pass, 0 fail, 105 `expect()` calls across 4 files (`daemon-runtime`, `backoff-schedules`, `disposable-subprocess`, `foreign-work`). `bun run check-runtime` → 137 daemon modules checked, 3 standalone runtimes, 5 pending owners, no violation. | None. |
| `agents/pi-extension` | Out of scope by the [ADR](../../docs/adr/2026-09-05-daemon-effect-runtime.md): it runs inside the external Pi host, imports no private Tend module, and keeps its own reconnect/refresh/replay ladders. | Its `execFile`/HTTP requests and their abort/retry are the Pi host's lifetime, not the daemon's. | `agents/pi-extension.test.ts` (not run in this audit). | None for this runtime; it stays ordinary TypeScript. |

## Audit findings

- **`phone/seal-client.ts` is the phone's side of the seal.** Its only importers
  are `phone/sealed-line.test.ts`, `phone/phone-gateway-arm.test.ts` and
  `tooling/verification/runtime-resources.ts`; no production daemon module loads
  it. It is the reference for the launcher's native port and runs under a
  browser-shaped socket, so it stays outside the daemon runtime and must not
  take a `DaemonScope`. Its handshake timer belongs to the phone. The checklist
  row is corrected accordingly; `phone/home-link-timers.ts` is the pure timer
  contract those doors take and is done by definition.
- **`provision-lock-{command,holder,runner}.ts` and `provision-gate-seal.ts` are
  shell script text** — exported string constants and wrappers with no
  timer, process or Promise. They have no lifetime to own.
- **`provision-lock-lease.ts` is a caller-owned bracket**: acquire one or two
  locks in order, run the operation with the lease's `AbortSignal`, wait for
  in-flight commands, release in reverse, keep the primary error ahead of
  release failures. Its `AbortController` is the lease's cancellation fact, not
  a timer (the earlier checklist note named a timer that does not exist). It is
  called from `convergeDeployment`, which the provisioner runs inside
  `scope.runFork(Effect.uninterruptible(Effect.promise(…)))`, so the
  provisioner's scoped fiber already joins it. Done; the checklist row is
  corrected.
- **`runtime/map-concurrent.ts` and `runtime/backoff-schedules.ts` stay pure
  TypeScript.** The `scheduleFrom` face the checklist still mentioned was
  removed in `41bec66`; the note is corrected.
- **`agents/pi-extension.ts` is out of scope by the ADR** and remains so.
- **Five owners still keep a `stopped`/`stopping` boolean beside their scope**,
  where the [ownership rule](../../docs/daemon-runtime-ownership.md) says
  `scope.accepting` is the one admission fact: `machines/remote-contexts.ts`
  (`createSshMachineGateway`, `createRemoteContextCoordinator`),
  `sessions/inbox.ts` (`createInboxHost`), `sessions/board-presence.ts`
  (`createBoardPresence`), `transport/daemon-server.ts` (a stream owner inside
  `startDaemonServer`) and `conversations/pi-rpc-client.ts` (`spawnPiRpc`,
  `stopping`). Each is set from its scope's `closeAdmission` or stop, so it
  mirrors the scope rather than contradicting it, but it is a second copy of
  the fact. Each owner's pending checklist row now names it; EFF-04 criterion 2
  is ticked on the scope adoption and on the pending sets, timer registries
  and result waiters the slices removed, not on these flags, which retire with
  the EFF-05.1 adapter unification.
- **`runtime.own(stop, phase)` is the intended phase API, not a migration.**
  Bootstrap relies on it for the owners that build their own scopes from the
  runtime and expose a plain `stop()` (`hosting`, the remote coordinator, the
  remote-hosting controller, the snapshot merger, the boot-time parent watcher
  and revive sweep, the context-load, source-publication and journal owners).
  Its one difference from `runtime.scope(phase).own(stop)` is deliberate and
  tested: a phase keeps taking custody after it begins closing
  (`daemon-runtime.test.ts` "joins boot and retires late acquisition before
  releasing its writer"), whereas a scope refuses admission once closing. The
  "legacy" wording in `daemon-runtime.ts` described the synchronous callback
  index, which serves scoped and phase-level owners alike (`addOwner` is shared),
  so the word is dropped; no pass retires `runtime.own`.

## Matched resource comparison and the gates that remain

`tooling/verification/runtime-resources.md` describes a Mac-only matched
comparison whose receipts (`comparison.json`, worker JSON, memory-only sidecars,
the heap census packet) live under `/private/tmp/tend-runtime-final-20260906a`
and `/private/tmp/tend-stream-heap-diagnostic-20260906` on the lead's machine.
They are not in the repository and were not available to this audit, so this
inventory records their status, not their numbers: both comparison receipts
retain a **failed** status for the baseline SSH EOF-reader defect, and the
memory-only stream result shows growth after observer release — neither is a
no-leak or plateau claim. The harness is bound to macOS (`/private/tmp/trr-`
fixture root, `/usr/sbin/lsof`, Homebrew Bun 1.3.5) and to a frozen source
identity; it must be re-run against the final reviewed source before EFF-05.6
closes.

Results observed on Linux in the original audit (Bun 1.3.11, PR #76 source):

- `bun test apps/daemon/src/runtime` — 34 pass, 0 fail, 105 assertions, 4 files.
- `bun test apps/daemon/src/state` — 103 pass, 0 fail, 399 assertions, 7 files.
- `bun test apps/daemon/src/transport` — 172 pass, 1 fail (pre-existing header
  whitespace case under Bun 1.3.11, see the transport row), 1,180 assertions,
  5 files.
- `bun run check-runtime` — 137 daemon modules, 3 standalone runtimes, 5
  pending owners, no violation.

Run on Linux but not passing:

- `bun test apps/daemon/src/conversations` — 47 pass, 1 fail, 1 error, 7
  files: `conversation-host.test.ts` fails at load (see the conversations
  row); alone it reports 0 pass, 1 fail, 1 error.
Type and dependency checks were separately reported clean by the closing
commit; they are not runtime-suite results.

Gates that remain open, and which ticket criterion holds each:

| Gate | What it needs | Held by |
| --- | --- | --- |
| Mac matched comparison | `runtime-resources.ts compare` on the final source identity, in a reserved quiet window, with the baseline SSH EOF-reader defect interpreted separately from current retirement | EFF-05.6 |
| Native/device | The mobile shell and native seal port against a real relay; PTY attachments on a device; server-closed active/refused sealed pipes, which bounded unclean reporting does not satisfy | EFF-04.4, EFF-05.4 |
| Real SSH devbox | Pool, provisioner and lock lease against OpenSSH on the devbox instead of the fixture runner; Brian's standing instruction not to connect during preparation still applies | EFF-04.4, EFF-05.4 |
| Pending checklist rows | The rows `docs/daemon-runtime-ownership.md` marks pending and the five allowances in `tooling/check-runtime-ownership.ts`, each replaced by `foreign-work.ts` or a scope-owned queue | EFF-05.1 |
| Linux-specific | `conversation-host.test.ts` fails at load here (`agents/source.ts` reached unexpanded through the test's import graph while a direct import of `conversation-host.ts` loads), so the host's lifecycle proofs, and the kill-reconciliation failure an independent Linux run reported, are unverified on Linux; and the macOS-only source-tree enumeration behind `tend.contexts.load` | Delivery lane, not a runtime gate |

## Integration update — 2026-09-09

The rows above preserve the original audit and its source identity. They are
not an inventory of newly rerun tests on the integration commit. Since that
snapshot, #69 added the verified Linux x64 source-enumeration implementation;
`tend.contexts.load` is no longer blanket-refused on Linux x64. TypeScript
completion retains its separate Darwin arm64 process-retirement gate. #71
moved source polling into an owned fiber; its timer adapter remains an explicit
foreign boundary. #84 made the resource harness portable and passed one
untimed publication, streams and SSH-stand-in cycle in isolated Linux Docker.
That is not a matched comparison or real SSH proof.

The integration review preserves the open gates above. Focused checks do not
establish full Linux closure: for example, a source-identical contexts.load
restart recovery test still exceeds its five-second deadline on both main
`9b8440f3a1ab886ef0d0a488d2915a321796d1c4` and the #78/#84 candidate in local
Linux amd64 emulation. Actual device, real SSH and matched resource evidence
remain separate work. The restart test deadline and its daemon implementation
were unchanged.

*2026-09-23: there is no Inbox on main. The native surface was removed on 2026-09-13 (`0830cbb9`), and Brian removed the concept from the backlog. The Inbox references above are history; see [IR-01](../inbox-revisit/issues/01-a-place-for-what-needs-you.md).*
