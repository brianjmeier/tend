# CS-02 — Make the error model mechanical in Effect and Rust

ID: CS-02
Status: done
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The runtime-ownership gate catches rogue runtimes but not lost errors. The
audit counted ~138 `.catch(() => undefined)` sites of which ~20 discard a
scope's cleanup failure, 25 bare `void` calls with no observer, 41
`Effect.promise` against 6 `Effect.tryPromise`, 69 `stopped` booleans beside
scopes, and in Rust eight `Mutex::lock().unwrap()` on the seal line's hot path
plus 36 `let _ =` on a `Result`. Each is a place a failure can vanish.

## Outcome

Every scope close, fire-and-forget call and foreign boundary reports its
failure to an owner, and a gate refuses new instances of the patterns that
swallow one.

## Acceptance criteria

- [x] Fix the top instances from the audit's ranked list: the `void serve`
  calls in `phone/relay-link.ts:317` and `phone/sealed-door.ts:154`; the
  swallowed scope closes in `transport/daemon-server.ts:603/607/1249`,
  `phone/phone-gateway.ts:643-645/1243/1319`,
  `conversations/conversation-host.ts:933/1191/1255/1863`,
  `conversations/pi-rpc-client.ts:362/389`; the six `void activation.retire()`
  in `contexts/context-hosting.ts` and `sessions/session-host.ts:1019`; the
  dropped connect failures in `machines/remote-contexts.ts:806/811`; the
  polling loop in `remote-source-publication-relay.ts:109`; the unbounded
  `beforeDrain` in `pi-rpc-client.ts:221-222`.
- [x] Rust: `connection/line.rs` mutexes recover from poisoning or use
  `parking_lot`; the seal-failure branch at `:194` records a close reason;
  `proxy.rs:64` logs serve errors; `preferences.rs:83` and `mobile.rs:30` stop
  reading a poisoned lock as "no preferences".
- [x] Extend `tooling/check-runtime-ownership.ts` with rules A–D from the
  audit: no silent close/retire/stop on a `DaemonScope`; a bare `void call()`
  must be owned; `Effect.promise`/`Effect.async` outside `runtime/` ratchet
  through allowances; bootstrap must install both process handlers.
- [x] Add Cargo `[lints]`: `clippy::unwrap_used = deny`, `expect_used = warn`,
  `let_underscore_must_use = deny`, `let_underscore_future = deny`,
  `unused_must_use = deny`, with per-site allows that carry a reason.
- [x] `docs/daemon-runtime-ownership.md` gains the error-reporting rule beside
  the ownership rule; the owner checklist lists the new gate.

## Open questions / prerequisites

The ~30 "pre-observe a deferred" idioms and `lstat` existence probes are
acceptable and should be allowlisted by shape, not by file. Rule C's allowance
list should match the pending rows EFF-04/05 already track so the two gates
ratchet together.

## Comments

2026-09-09 — Opened from the core stability audit.

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-02`
(commits `b6ad176` shell, `243f0d9` daemon, `01a2c2d` gate and docs).

Decisions on the open questions. The gate (`tooling/check-runtime-ownership.ts`,
rules A–D beside the runtime rule) allowlists shapes in code, never per file:
a drain joined inside `catch`/`finally` (primary-error precedence; the parent
scope retains the drain failure), a pre-observed promise
(`void x.promise.catch(() => undefined)`, `void running.catch(() => {})`), an
existence probe (`void lstat(p).catch(() => undefined)`), and a fiber holding
a pre-observed deferred (`Effect.promise(() => settled.promise)`). Everything
else rides `errorModelAllowances`: one row per file and pattern with its exact
count and its checklist justification; a new site fails with every line, a
removed site leaves the count stale, and rule C's rows sit beside the owner
checklist's EFF-04/05 pending rows so both ratchet together. The tree carries
55 sites in 35 rows (1 silent drain, 18 unowned void, 36 foreign boundaries);
every row's reason names where the failure actually goes.

Listed sites: `void serve` in relay-link/sealed-door, the daemon-server
stream/RPC owners, phone-gateway's publishers and request owners,
conversation-host's four scope closes, pi-rpc-client's two, the seven
`activation.retire()` in context-hosting (new `reportRetirementFailure` seam),
session-host's `owned.retire()`, remote-contexts' two boot connects (and its
transport invalidation), and the publication relay's poll loop (now
`foreignPromise` + `catchAll`, reported and latched) all report to an owner.
`beforeDrain` in pi-rpc-client is bounded at kill escalation + 3 s
(`drainBoundMs` for tests) and reports `ForeignWorkUnjoinedError`; custody of
the exit stays with the exit observer, and an exit-observation failure still
reaches `closed` (the existing test caught the first draft losing it). Beyond
the list, the same one-line handling went to answer-frames, session-mail,
terminal-runtime's accepted-spawn close, object-encoding's external abort,
remote-maintenance-bootstrap-ssh's provisioner stop, bootstrap's `shutdown()`
calls, boot revive and the types installer, and session-host's `runArrival`
(whose rejection when hosting had stopped was a real unhandled rejection).

Rule D: bootstrap installs both handlers through `createFatalErrorHandler`
(`daemon-sidecar-lifecycle.ts`): report, run the memoized `shutdown()`, exit
1 via `fatal.exitCode(code)`. CS-01 supersedes the report with the persisted
daemon log; only the handler shape is required by the gate, so merging is a
matter of keeping `process.on("unhandledRejection"|"uncaughtException")` in
`daemon-sidecar.ts`.

Merge outcome (integration with CS-01): CS-01's `installFatalHandlers` is
the one process-level handler and the placeholder `createFatalErrorHandler`
is gone with its tests. The handlers are installed inside the lifecycle
module on the `process` bootstrap hands it, so rule D now follows that one
hop: a bootstrap call that passes `process` to a function imported from a
sibling daemon module is inspected for both `process.on(...)` installs
(`check-runtime-ownership.test.ts`, "follows one call that hands process to
an imported installer"). Every `shutdown()` call site in bootstrap and the
fatal handler's own drain keep a `.catch` reporting to the daemon log, so
rule B holds without an allowance.

Rust: `[lints]` as specified plus `clippy.toml` exempting `#[cfg(test)]`
unwrap/expect; `tests/interop.rs` and `tests/release_version.rs` carry the
same allowance explicitly (clippy's test exemption does not reach integration
test helpers). `line.rs` takes every lock through a poison-recovering
`locked()` (`PoisonError::into_inner`, no new dependency), records the
writer's seal failure as the line's end before the socket closes (the first
recorded reason stands, and the close is logged with it); `proxy.rs` logs a
failed connection serve; `preferences.rs` and `mobile.rs` recover from a
poisoned lock instead of answering nothing. Every remaining `let _ =` is a
per-site `#[allow(..., reason = ...)]` or now handles its result. One
limitation: `#[tauri::command]` on an async command with reference inputs
(tauri-macros 2.6.3, `command/wrapper.rs`) emits `let _: &dyn
AsyncCommandMustReturnResult = &_check;` inside a module-level `const _`
spanned to the return type; no attribute on the command or on
`generate_handler!` reaches it, so `connection/mod.rs` and `desktop/mod.rs`
carry a module-level allow with that reason. CS-06's split of
`desktop/mod.rs` should move the async commands into a leaf module so that
allow shrinks to it. Pre-existing clippy warnings unrelated to the new lints
(dead mobile code on Linux, `manual_range_contains`, unused imports) are
untouched.

Not done: a behavior test for the context-hosting retirement reporter
(inducing an `activation.retire()` rejection needs a failing scope finalizer
the hosting test surface cannot reach; the gate test pins the shape) and for
remote-contexts' boot-connect report (the supervisor's initial `connect()`
resolves `undefined` on a plain failure and rejects only from a parked
cleanup error). `runtime/report.ts` and `runtime/owned-operation.ts` are left
to CS-06; every reporter here is the module's existing `report` option or a
`[tend]` stderr line.

Verification (worktree `/home/user/wt/cs-02`):
- `bun test tooling/check-runtime-ownership.test.ts` — 22 pass, 0 fail.
- `bun run check-deps` — boundaries 576 modules; runtime ownership 141
  modules, 3 standalone runtimes, 5 pending owners, error model rules A–D,
  55 carried sites in 35 allowances.
- `bun run check-types:core` — clean.
- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (detached, full run) — 2825 tests across 176 files: 2709 pass, 44 skip,
  72 fail, EXIT=1 after 1030 s.
  Every failure is identical on the clean main checkout at `/home/user/tend`
  (each failing file was re-run there and here; the failing names match
  exactly) and is environmental: `agents/source.test.ts` compiles a darwin
  binary (ENOEXEC on Linux); `tooling/verification/desktop-preview` (19) and
  `packaged-daemon.behavior` (15) need the packaged Bun 1.4.2 runtime;
  `machine-ssh.test.ts` (27), `machine-provisioner.test.ts` (1) and
  `walking-skeleton.test.ts` (1) need a real `ssh`/login environment;
  `context-discovery`, `context-hosting`, `install-context-types` and
  `conversation-host` (1 each) assert unreadable-path or permission facts
  this root-owned sandbox does not honour; `remote-hosting.test.ts` (3) and
  `remote-daemon-process-identity.test.ts` (1) assert atime/mode facts this
  filesystem does not preserve. No test was modified or skipped for this.
  `daemon-sidecar.test.ts` "remote manifest startup failures happen before
  server publication" runs seven daemon spawns inside one 5 s test budget and
  timed out once while cargo was compiling on the same machine; the branch's
  startup-failure exit latency measured equal to main (0.56–0.66 s) and the
  file passes in the full run and on its own.
- `native/tend-shell`: `cargo check --lib --tests` clean; `cargo clippy --lib
  --tests` 0 errors (14 pre-existing warnings, the same set as main; main's
  clippy also had 2 `unused_io_amount` errors in `uds.rs` tests, fixed here);
  `cargo test` 131 + 10 + 2 pass, including the new poisoned-lock tests in
  `line.rs`, `preferences.rs` and `mobile.rs`.

2026-09-10 — Adversarial review on the same branch (commits `7e25266` shell,
`7f21f95` daemon, `ca52e7c` gate, this one docs). Every acceptance box above
stays ticked: each listed site was re-traced in the diff, the gate run
against the clean `main` tree flags every one of them (48 violations, none
of which remain here), and the new behavior tests fail on the code they
replace. Findings and what was done:

- **Major, fixed — the Cargo lint was off for almost the whole crate.** A lint
  allowed at a module's top is inherited by every module it declares, so the
  file-level `#![allow(clippy::let_underscore_must_use)]` in `connection/mod.rs`
  and `desktop/mod.rs` switched the denied lint off for `line.rs`, `proxy.rs`,
  `seal.rs` and all of `desktop/`; a bare `let _ = fs::remove_file(..)` added
  to `line.rs` compiled clean under `cargo clippy --lib --tests`. Both files
  now re-deny the lint on each `mod` they declare (the probe fails again, and
  the tauri-macros claim was verified: removing the allow errors on the three
  async commands' return types), so the allowance covers the two files alone.
  `docs/daemon-runtime-ownership.md` says so beside the Cargo lints.
- **Major, fixed — a second `ended` skipped `fail_all`.** Keeping the first
  reason by returning early meant a request admitted between the writer's
  seal failure and the reader's close frame inserted into `pending` after the
  first drain and waited forever for its head. Every end now marks the line
  dead and fails what it finds; the first reason still stands and is logged
  once. Test: `a_flight_admitted_between_two_ends_is_failed_with_the_first_reason`.
- **Minor, fixed — the relay reported the pass its own shutdown aborted.** The
  `catchAll` now latches the failure but speaks it only while the relay is
  accepting (a rejection after the relay's own abort is the acknowledgement,
  as `foreign-work.ts` states). Test: "a pass the relay's own shutdown aborted
  is not reported as a failure".
- **Minor, fixed — rule A stopped at an array literal.** `await
  Promise.all([scope.close(), owner.stop()]).catch(() => undefined)` silenced
  two drains neither rule saw. The chain walk now climbs through
  `Promise.all`/`allSettled`/`race`/`any` to the combinator's chain; no site in
  the tree changes (allowances unchanged at 55 in 35 rows).
- Verified, no change: `underPrimaryError`'s claim holds — a failed child
  drain rejects the child's `drained` promise, whose registration finalizer
  fails the parent's own drain (`daemon-runtime.ts`); the pre-observed shapes
  in the tree (`recovery`, `reconnect`, `start`, `shutdownDrain`, `ready`,
  `owned.retirement`, `cleanup`) are each awaited or returned elsewhere; the
  pi client's bounded `beforeDrain` frees the request owners while the exit
  observer keeps custody of the exit, and its test fails without the bound.
- Left as recorded above: `.catch(<identifier>)` is treated as handled (no
  no-op identifier handler exists in the tree); rules A/B do not look inside
  `runtime/` (no silenced drain there today); the two reporters without a
  behavior test stay pinned by the gate alone.

Verification of the review (worktree `/home/user/wt/cs-02`):
- `bun test tooling/check-runtime-ownership.test.ts` — 23 pass, 0 fail.
- `bun run check-deps` — boundaries 576 modules; runtime ownership 141
  modules, 55 carried sites in 35 allowances. `bun run check-types:core` clean.
- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (detached full run, `EXIT=1`) — 2713 pass, 44 skip, 73 fail. 71 are the
  environmental set above, each re-run on clean `main` at `/home/user/tend`
  with the same failing names (`source`, `context-discovery`,
  `machine-provisioner`, `remote-daemon-process-identity`, `remote-hosting` ×3,
  `install-context-types`, `machine-ssh` ×27, `desktop-preview` ×19,
  `packaged-daemon.behavior` ×15; `context-hosting` and `conversation-host`
  cannot be run alone in either tree — a Bun macro import fails outside the
  full run — but both failing tests `chmod` a path to `0` and this sandbox
  runs as uid 0). The other two are load flakes with fixed deadlines, not
  branch failures: `daemon-sidecar` "remote manifest startup failures happen
  before server publication" (eight daemon spawns in one 5 s budget; under
  the same load it failed on clean `main` and passed here, 5.4 s each) and
  `sealed-line` "a link without a seal key closes a phone's pipe unopened"
  (3 s connect deadline; failed 1 of 3 on the branch under load, 0 of 4 on
  the branch and 0 of 4 on `main` afterwards). No test was modified or skipped.
- `native/tend-shell` (shared `CARGO_TARGET_DIR`): `cargo check --lib --tests`
  clean; `cargo clippy --lib --tests` 0 errors, the same 5 + 13 pre-existing
  warnings; `cargo test` 132 unit tests pass (including the new late-flight
  test). `tests/interop.rs` "an_answer_nobody_reads_is_dropped_and_the_line_carries_on"
  is a parallel-run flake with a 5 s deadline: it failed 1 of 2 branch runs
  and 1 of 3 runs on clean `main`, and passes alone every time; it never ends
  the line, so the `ended` change does not reach it.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.
