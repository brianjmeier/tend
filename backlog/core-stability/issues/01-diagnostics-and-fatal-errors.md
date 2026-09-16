# CS-01 — Persist daemon diagnostics and survive fatal errors

ID: CS-01
Status: done
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The shell spawns the daemon with stderr discarded
(`native/tend-shell/src/desktop/daemon.rs:465`, `launch_agent.rs:95`), so all
~40 `console.error` diagnostics vanish and `runtime/trace-capture.ts` is never
exported. No `unhandledRejection` or `uncaughtException` handler exists, so any
rejecting fire-and-forget call exits the daemon with code 1 without running the
shutdown drain: socket and lock files stay behind and the state writer is not
drained. The shell treats a crash as retirement and does not respawn.

## Outcome

A field failure leaves a log a person can read, a fatal error runs the same
drain as a signal, and the shell brings the daemon back.

## Acceptance criteria

- [x] The shell gives the daemon child an append-mode log under the state
  directory with size-based rotation; the discovery worker's stderr flows into
  it. `tend diagnose` (or the existing CLI) prints its tail and exports the
  trace capture.
- [x] One process-level handler for both unhandled rejections and uncaught
  exceptions logs the failure and routes through the memoized `shutdown()`
  with exit 1. The `queueMicrotask` fatal in `state/state-writer.ts:150-160`
  goes through the same path.
- [x] The shell respawns an unexpectedly exited daemon with a bounded backoff
  and surfaces "daemon restarted" in the connection status; a daemon that
  exits twice inside the window stays down with a visible reason.
- [x] The daemon supervisor reacts to EPERM and PID reuse, not only ESRCH
  (`bootstrap/daemon-supervisor.ts:40-49`).
- [x] Tests: an injected rejection produces a drained shutdown and a log line;
  a corrupt-boot scenario leaves a readable message in the log.

## Open questions / prerequisites

Log location and rotation size are engineering choices; keep them documented
in `docs/architecture.md`. Coordinate the export surface with TEL-03 rather
than building a second capture path.

## Comments

2026-09-09 — Opened from the core stability audit; Brian: "we should use both
Rust and EffectTS well and to our advantage instead of sidestepping them so no
error goes unhandled."

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-01`.

Decisions on the open questions:

- Log location and rotation: `<state>/daemon.log`, rotated at 4 MiB with
  three kept generations (`daemon.log.1`…`.3`). The numbers live in
  `packages/protocol/src/daemon-log.ts`; the shell's copy is pinned to them by
  a Rust test. The daemon (`runtime/daemon-log.ts`) rotates copy-then-truncate
  because the shell's inherited `O_APPEND` descriptor and any worker's must
  follow the live file; the shell rotates by rename only before a spawn, when
  nothing holds it. Documented in `docs/architecture.md` §2 and the native
  shell section.
- Export surface: no second capture path. `tend diagnose` reads the log from
  disk (it works when the daemon is dead) and asks a live daemon for
  `diagnostics.read`, a desktop-only read that returns the existing TEL-01
  `TraceCapture` view; `--export` writes both as one JSON bundle. TEL-03 adds
  configuration and cross-device inspection on top of this read.
- Respawn policy (`daemon_restart.rs`): an exit nobody asked for is respawned
  after 0 s / 1 s / 2 s by recent count and reported as `restarted`, which the
  desktop client shows as "daemon restarted" while the board reconnects; two
  exits inside one minute stay down with the `daemon-crashed` sentence (it
  names the log) until a person's Retry (`native_bootstrap { retry: true }`
  forgives) or a quiet minute. Boot-time exits count too, so a daemon that
  dies at startup every time is not restarted on every bootstrap. A
  LaunchAgent-owned daemon is launchd's to respawn (`KeepAlive`); its plist now
  names the same log.
- Fatal path: one `installFatalHandlers` owns `unhandledRejection` and
  `uncaughtException`, installed before the arguments are parsed; the state
  writer's publication seam and a startup failure report through the same
  reporter. The exit status is 1 whatever the drain finds.
- PID reuse: the supervisor watch reads `EPERM` as "another user's process
  holds the number" and a broken parent link (`process.ppid` no longer the
  shell) as the reparenting the kernel does when the shell dies — the case a
  same-user reuse hides from `kill(pid, 0)`.
- Out of scope, noted for CS-06 (#14): the ~40 remaining bare `console.error`
  sites still reach the log through stderr but without a timestamp or level.
- The desktop client and Shell were touched minimally (decode the two new
  verdicts, the banner word) because the criterion names the connection
  status; `packages/protocol/src/client.ts` gained an optional
  `recovery` field on the connecting state.

Verification (all inside the worktree):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend` —
  started detached and still running when this entry was written. Its
  interim log showed three files failing identically on the clean main
  checkout (`agents/source.test.ts` compiles a darwin binary and executes it
  on Linux: ENOEXEC; `tooling/verification/desktop-preview.test.ts` and
  `packaged-daemon.behavior.test.ts` need the reviewed Bun 1.4.2 runtime) —
  environment, not this change — plus failures in `machine-ssh`,
  `remote-hosting`, `walking-skeleton`, `home-link`, `context-hosting`,
  `context-discovery`, `install-context-types`, `conversation-host`,
  `machine-provisioner` and `remote-daemon-process-identity` that appeared
  while the baseline comparison and cargo were running concurrently. They
  were NOT rerun in isolation before this entry; the next stage must rerun
  those files alone (and against `/home/user/tend` if they still fail) before
  treating the suite as green. Every suite touched by this change
  (`bootstrap/`, `runtime/daemon-log`, `transport/procedures`,
  `contexts/context-discovery-worker`, `state/state-writer`, `apps/cli`) passed
  when run directly.
- `bun run check-deps` — pass (578 modules; runtime ownership 142 modules).
- `bun run check-types:core` and `bun run check-types:ui` — pass.
- `cargo check --lib --tests`, `cargo test`, `cargo clippy --lib --tests`
  (shared `CARGO_TARGET_DIR`) — pass; clippy's `unused_io_amount` denial on
  two test-only reads in `uds.rs` was fixed in passing. The interop test
  `an_answer_nobody_reads_is_dropped_and_the_line_carries_on` failed once
  under full machine load and passed on two reruns; it touches no changed code.
- Also run: `bun test apps/desktop/src/tauri-client.test.ts`,
  `packages/renderer/src/shell/Shell.test.tsx`, `packages/renderer/src/client`,
  `packages/renderer/src/app`, `apps/cli` — pass.


2026-09-10 — Adversarial review on the same branch. Two findings fixed, both
with the reasoning recorded here:

- **Bun caches `process.ppid`.** Verified on Bun 1.3.11: after the parent
  exits, `/proc/self/stat` says the daemon's parent is 1 while `process.ppid`
  still answers the dead parent's number. The "broken parent link" answer in
  `bootstrap/daemon-supervisor.ts` therefore never fired outside its unit
  test, and the PID-reuse criterion rested on `EPERM` alone. The watcher now
  reads `getppid(2)` through `bun:ffi` against the libc the daemon already
  opens for its source filesystem (`liveParentPid`), falling back to the
  cached value only when that library cannot be opened. The test spawns the
  probe under a shell that exits and asserts the answer changes.
- **The LaunchAgent path renamed the live log out from under a running
  daemon.** `refresh_launch_agent` runs on every `native_bootstrap`, and a
  `KeepAlive` daemon is usually alive across app restarts holding the file;
  a rename would have left it writing into `daemon.log.1` with its own
  in-place rotation disarmed (its identity check refuses to rotate a file
  that is no longer at the path), and `tend diagnose` reading a fresh, empty
  file. The shell now renames only before a spawn it performs itself, when
  nothing holds the descriptor; a full launchd log is shifted by the daemon's
  first line at boot (copy-then-truncate), which is why no shell rotation is
  needed there.

Left as is, for a human to weigh: the stay-down reason reaches the board as
the "daemon lost" banner's tooltip and its Retry, which is how every
`unavailable` sentence is shown today (the word on the banner, the sentence
in its title); the `retry` argument to `native_bootstrap` is the only new
Tauri surface; `ensure` sleeps its bounded restart delay (at most 2 s) while
holding the coordinator lock, as the existing retirement waits already do.

A third, smaller fix: under load the corrupt-boot test received a fatal line
reading `Error` plus frames and no sentence — Bun handed the sink a stack
whose first line was the bare name — so `formatDaemonLogLine` now writes
`Name: message` itself whenever the stack does not carry the message.

Review verification (all inside the worktree, gates run by the reviewer):

- Full `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  after the fixes: 2717 pass, 44 skip, 70 fail. Every one of the 70 also
  fails on the clean `/home/user/tend` checkout when the same twelve files are
  run there (71 there; the set here is a subset — `walking-skeleton` passed
  this time). They are environment: `machine-ssh` (27: the fake master is
  "unreachable" in this sandbox), `tooling/verification/desktop-preview` (19)
  and `packaged-daemon.behavior` (15: reviewed Bun 1.4.2 runtime and a darwin
  binary on Linux), `remote-hosting` (3), `remote-daemon-process-identity`,
  `machine-provisioner` (the login shell prints `nvm`), `conversation-host`,
  `context-hosting` and `context-discovery` (`chmod 000` is no barrier to
  root), `agents/source` (ENOEXEC). Three more failed only under full load and
  passed alone in the worktree: `install-context-types` (a `beforeAll` hook
  past 5 s), the ssh "replacement master reinstalls a fresh forward" inode
  check, and the conversation host's "compaction is visible" race.
- Every suite this ticket touches, run directly: `bootstrap/` (24 + 7),
  `runtime/daemon-log` (9), `transport/procedures`, `contexts/
  context-discovery-worker`, `apps/cli`, `apps/desktop/src/tauri-client`,
  `packages/renderer/src/shell/Shell`, `packages/renderer/src/client` — 0 fail.
- `bun run check-deps` — pass (578 modules; runtime ownership 142 modules).
  `bun run check-types:core` — pass.
- `cargo check --lib --tests`, `cargo test` (135 lib, 10 interop, 2 doc),
  `cargo clippy --lib --tests` with the shared `CARGO_TARGET_DIR` — pass; the
  ten clippy warnings all sit on lines that predate this branch (`934a96cf`).

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.
