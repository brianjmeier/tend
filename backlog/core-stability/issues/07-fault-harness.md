# CS-07 — Fault-injection harness for reconnect and restart

ID: CS-07
Status: done
Type: task
Created: 2026-09-09
Blocked by: [CS-03](03-connection-deadlines-and-states.md)
Spec: [Core stability](../spec.md)

## Problem

No test exercises a real socket drop end to end: supervisor tests use fakes,
none of the five hang scenarios has a test, version skew has only a fail-closed
test, the D037 cutover has a single happy path, and nothing proves the
`reconnecting` frame appears and clears. Recent fixes to reconnect and stream
pressure were verified by hand on Brian's machines.

## Outcome

A repeatable harness that drops, stalls, roams and restarts the pieces between
a client and a daemon and asserts what the person sees and what survives.

## Acceptance criteria

- [x] An in-process mock transport for the channel client and the native line
  with `simulateDisconnect`, `stallHeaders`, `stallBody`, `dropHello` and
  `changeAddress`; reconnect tests assert the typed state sequence and that
  drafts, pending requests and terminal output survive (Zed
  `transport/mock.rs` pattern).
- [x] A real-socket variant over a loopback SSH master or a Unix socket that
  kills the master, the forward and the daemon in turn and asserts the
  `reconnecting` frame appears and clears within the schedule.
- [x] Cases for: newer and older remote build (CS-04), corrupt and newer state
  document (CS-05), TERM-ignoring child, unit restart with live children,
  relay refused and relay home-away, unauthenticated Worker socket expiry.
- [x] A short smoke variant runs in CI; the long variant is what PERF-04 runs
  for hours.
- [x] `tooling/verification/` documents the command and what each case
  proves.

## Open questions / prerequisites

The real-socket variant needs a Linux runner with sshd or a Unix-socket
stand-in; say which the CI job uses.

## Comments

2026-09-09 — Opened from the core stability audit.

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-07`
(stacked on CS-03). Five commits: the mock transport and the desk's
reconnect cases, the native line's mock door and cases, the real-socket
variant, the named cases with the relay core's authentication grace, and
the CI job with the verification document. `tooling/verification/fault-harness.md`
gives the commands and says what every case proves; the summary here.

- `tooling/verification/fault-harness/mock-channel-transport.ts` sits
  behind the channel client's Unix `fetch` with `simulateDisconnect`,
  `stallHeaders`, `stallBody`, `dropHello`, `changeAddress` and
  `setBuildId`. `reconnect.test.ts` drives the real client, the real
  machine supervisor and the real merger through it and pins the typed
  state sequence, the frame sentences, the real ladder (100, 200, 400 ms),
  that every session's card slots stand unchanged under the frame and
  after recovery, and that a request during a drop is refused within its
  deadline rather than parked. `native/tend-shell/tests/mock_door/mod.rs`
  is the native line's counterpart (a loopback WebSocket door speaking the
  home's half of the seal, ported to `seal.rs` as `HomeSeal`);
  `tests/fault_harness.rs` pins the keeper's states and every deadline.
- `real-socket.test.ts`: a real remote Tend daemon (the sidecar as a
  process) behind a forwarded Unix socket, read by the real desk pieces
  with the real redial schedule; the daemon, the master and the forward
  are killed in turn and the reconnecting frame appears and clears within
  the schedule (about 200 ms after the restarted piece answers). The
  Unix-socket stand-in (`forward-stand-in.ts`, one process as master, its
  listener as the forward) is what CI runs; the loopback OpenSSH variant
  (ControlMaster with a `-L` socket forward, cancelled and installed
  through the control socket) runs where `ssh 127.0.0.1 true` succeeds
  and is otherwise skipped by name with the printed reason — here:
  `connect to host 127.0.0.1 port 22: Connection refused`.
- `cases.test.ts`: the corrupt and the newer-build state document through
  `openStateWriter`, a draft surviving the writer's restart, a
  TERM-ignoring and a polite child under `stopByLadder`, a
  `KillMode=process` restart against a daemon-shaped parent
  (`owned-child-parent.ts`), the relay refusing a home, a phone's line
  closed `home-away` before and during, and the hosts door's grace.

Decisions on the open questions and the design:

- CI uses the Unix-socket stand-in; the loopback SSH variant self-skips.
  `.github/workflows/fault-harness.yml` runs the Bun cases and the native
  line's cases on every pull request (the Linux toolchain the release job
  provisions builds the crate) and takes a `soak_minutes` input on
  `workflow_dispatch` for the long variant (`TEND_FAULT_HARNESS_SOAK_MINUTES`
  repeats the three kills for that long and prints the worst frame and
  clear times; a one-minute run here: 186 cycles, worst frame 37 ms,
  worst clear 249 ms). PERF-04 runs that for hours.
- CS-04 and CS-05 have not landed on this branch, so their cases pin what
  the code does today rather than what those tickets will make it do: a
  newer and an older remote build both read `skew` and are refused alike;
  a corrupt document refuses with the file named and nothing is renamed
  aside; a document carrying keys this build does not know is refused as
  corrupt with the key named; a KILLed daemon's owned child is orphaned
  and nothing adopts it. Each row in the document says which ticket flips
  it. No minimum of those modules was built here: the cases need only the
  code paths that exist.
- "Drafts, pending requests and terminal output survive": the terminal
  output is every session's card slots in the last merged snapshot, which
  the mock-transport cases prove stand under the frame; the draft rides
  the conversation stream and the state document, never the board
  snapshot, so it is proven through the writer's restart; a pending
  request is refused within its deadline and answered once the daemon is
  back — CS-03 decided against replay, and the harness pins that a
  request is never parked rather than that it is replayed.
- The real-socket daemon is the remote kind (`--machine-id` and an
  absolute `--state-directory`) hosting nothing, with the desk declaring
  the context it expects: a hub daemon's merged stream carries its own
  `machinePins`, which the strict channel client refuses, and syncing a
  context over `host.sync`/`host.activate` from the harness is the
  coordinator's own path with its own suites. The merger narrates the
  machine's state on the declared context exactly as it does for a
  machine that has not answered.
- The `unauthenticated Worker socket expiry` case moved the authentication
  grace into `relay-core` (`authGraceMs`, armed in `session()`, cleared on
  authentication or close): the Bun relay armed its own timer in
  `relay.ts` and the Durable Object armed none. Both runtimes now expire a
  silent socket `4401 auth first` through the one code path; `relay.ts`
  keeps only the option.
- Two findings fixed on the way, each with a test that fails without it:
  the board stream's idle bound raised a protocol refusal, so a silent
  tunnel read as "the daemon refused the connection" (now `deadline`, as
  the conversation stream's bound already did); and the native line's
  `heartbeat_missed` could read the policy's own count in the tick before
  the line ended — a `heartbeat-missed{4, 4}` the union and the desk's
  decoder refuse — so it is capped below it. The handshake's ten seconds
  were a constant no test could shorten; `LineDeadlines` carries it.
- The mock transports live beside the harness (tooling) and in the crate's
  integration tests, not in production modules; `HomeSeal` is the one
  production addition (the home half of a seal the mobile shell never
  plays), kept in `seal.rs` because it is the mirror of `seal.ts`'s
  `homeSeal` and its round-trip test pins the two Rust halves together.
- The audit's citations were checked: `daemon-channel-client.ts:693`
  (the header fetch) and the idle bound are exercised by the stall cases;
  `worker.ts:90-92` is the expiry above; `remote-user-service.ts:373`
  still renders `KillMode=process`, which the restart cases assume;
  `line.rs:308`'s wait is now the head deadline the mock door's stall
  case ends.

Verification (worktree root; `CARGO_TARGET_DIR` the shared cache):

- `bun test tooling/verification/fault-harness` — 25 pass, 7 skip (the
  OpenSSH variant, by name), 0 fail. `bun test
  tooling/verification/fault-harness/real-socket.test.ts` with
  `TEND_FAULT_HARNESS_SOAK_MINUTES=1` — EXIT 0, 186 cycles.
- `bun test apps/daemon/src/transport/daemon-channel-client.test.ts
  apps/daemon/src/machines/remote-machine-supervisor.test.ts
  apps/daemon/src/machines/remote-contexts.test.ts` — 152 pass;
  `bun test apps/relay/relay.test.ts apps/relay/worker-home-fence.test.ts
  apps/relay/worker-machine-enrollment.test.ts` — 83 pass, 1 skip.
- `bun run check-deps` — boundaries pass (594 modules); runtime ownership
  pass (147 daemon modules, 3 standalone runtimes, 1 pending owner; rules
  A–D, 49 carried sites in 30 allowances). `bun run check-types:core` — pass.
- `cargo check --lib --tests` — pass; `cargo test` — lib 157, fault_harness
  6, interop 14, release_version 2, 0 fail (`an_answer_nobody_reads…` hit
  its flood deadline once under load and passed alone, as recorded on
  CS-02 and CS-06); `cargo clippy --lib --tests` — the warning list is the
  base checkout's (`desktop/mod.rs`, `mobile.rs`, `uds.rs`, …), none in a
  changed file.
- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (detached full run) — 2864 pass, 51 skip, 72 fail across 195 files
  (850 s). All 72 are the environment set that fails identically on the
  clean base checkout: `machine-ssh.test.ts` (27), `desktop-preview.test.ts`
  (19), `packaged-daemon.behavior.test.ts` (15), `remote-hosting.test.ts`
  (3), and one each in walking-skeleton, remote-daemon-process-identity,
  machine-provisioner ("login environment"), conversation-host,
  install-context-types, context-hosting, context-discovery and
  agents/source. No test was modified or skipped for this; the seven new
  skips are the OpenSSH variant's, by name.

Left undone: nothing the ticket names. The OpenSSH variant has not run
anywhere yet (no sshd in this sandbox and none on GitHub's runner); its
suite reports itself skipped by name until a runner with a loopback sshd
runs it.

2026-09-10 — Review (adversarial pass on the branch above). The diff was
read end to end against the ticket and the repo law; the gates were rerun
from scratch. Findings, each fixed on the branch with its test:

- `owned-child-parent.ts` printed the child's pid before installing its
  SIGTERM handler. The harness signals the moment it reads that line, so
  a parent descheduled between the write and `process.on` died at the
  default disposition and the `KillMode=process` TERM case failed with
  exit 143 — seen once here under load (a cargo build beside the run),
  then 5/5 clean. The handler now stands before the pid is announced.
  The TERM-ignoring and polite children had the same shape (a fixed
  150 ms sleep for Bun to boot and trap the signal); they now print
  `ready` once the handler stands and the case waits for it.
- The soak case passed empty when `TEND_FAULT_HARNESS_SOAK_MINUTES` was
  unset — a green line that proved nothing. It is `test.skipIf` now, so
  the smoke run reads 24 pass, 8 skip (the OpenSSH variant's seven and
  the stand-in's soak), never a pass for the wrong reason.
- The loopback OpenSSH variant waited for its forward with
  `Bun.file(path).size >= 0`, which is true before the file exists; the
  wait was a no-op and `-O check` could race the master. It waits on
  `existsSync` now. (The variant still self-skips here and on GitHub's
  runner; the fix is for the runner that can run it.)
- `HomeSession.expireAuthentication` stayed on the relay core's surface
  after the grace moved inside it, with no caller left in either runtime;
  removed, and the closure is declared before the timer that names it.
- Checked, not changed: reverting the board stream's idle-bound hunk fails
  `a stream that says hello and then falls silent` (it times out waiting
  for a `deadline` failure), so that fix is proven by its test; the
  `heartbeat_missed` cap is pinned by the `Some((3, 4))` unit assertion
  in `line.rs` and the mock door's paused-home case; `failedOpens >= 3`
  in the supervisor is what the moved-forward case relies on; the
  Worker's door reaches the grace through `core.homeOpened` unchanged,
  so the core-level manual-clock case covers it (a Durable-Object-level
  case with the fake `ctx` the fence tests use would be stronger — left
  for a human to weigh). The CS-04/CS-05 pins and the reading of
  "pending requests survive" as "refused within the deadline, never
  parked" (CS-03's decision against replay) stand as recorded above.

Gates, rerun from a clean state on this worktree:

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  (detached, no filter) — 2864 pass, 51 skip, 72 fail across 195 files
  (830 s), before the review's edits. The 72 are the environment set
  above (`machine-ssh` 27, `desktop-preview` 19,
  `packaged-daemon.behavior` 15, `remote-hosting` 3, one each in
  walking-skeleton, remote-daemon-process-identity, machine-provisioner,
  conversation-host, context-discovery, agents/source) with one
  load-dependent swap: `context-hosting`'s "an unreadable context source
  stays framed…" failed here where the implementer's run had
  `install-context-types` fail once instead. Neither file is on this
  branch's diff; the `contexts` directory run alone fails three
  `context-load` cases that pass alone in this tree and on the clean base
  checkout, and `context-hosting.test.ts` cannot run as a single file in
  either tree (Bun's `boardImageAssets` macro fails at load). Recorded as
  environment, not modified.
- `bun test tooling/verification/fault-harness` after the edits — 24
  pass, 8 skip, 0 fail; with `apps/relay/relay.test.ts` and the two
  Worker suites — 0 fail. `cases.test.ts` 8/8 clean under load.
- `bun run check-deps` — boundaries pass (594 modules); runtime ownership
  pass (147 modules, 49 carried sites in 30 allowances). `bun run
  check-types:core` — pass.
- `cargo check --lib --tests` — pass; `cargo test` — lib 157, fault_harness
  6, interop 14, release_version 2, 0 fail; `cargo clippy --lib --tests`
  — warnings only in `launch_agent.rs`, `desktop/mod.rs`, `uds.rs`,
  `mobile.rs`, `daemon_identity.rs`, `preferences.rs`, none on this
  branch's diff.

Left for a human: whether `HomeSeal` should stay a production item in
`seal.rs` (nothing outside tests constructs one; an integration test
cannot see a `cfg(test)` item, so the alternative is a feature or a
`testing` module); whether the unit-restart case should one day run the
real sidecar with a real session child instead of the daemon-shaped
parent; the OpenSSH variant has still run nowhere.


2026-09-10 — Review fix (P2, `fault-harness.yml:56`): the native job failed
on a clean runner before either test target ran, because tauri-build
(`build.rs`) refuses the crate until every `externalBin` and `resources`
entry in `tauri.conf.json` and the `frontendDist` directory exist —
`binaries/tend-daemon-x86_64-unknown-linux-gnu` was missing. Added
`tooling/build/prepare-native-placeholders.ts` (`bun run
prepare:native-placeholders`): it reads the set from the config for the
host triple, writes the smallest file that satisfies each (an executable
shell stub, `{}`, an empty resource, an index page) and keeps any path
that already holds bytes, so a real sidecar build is never replaced;
tested in a temp directory. The job runs it after `bun install`, and its
`CARGO_TARGET_DIR` and cache path are now the repository's `.cache/cargo`
(`.cargo/config.toml`, as the release workflow sets it) rather than a
second target directory under the crate. The GTK/WebKit packages come from
the existing `setup.sh linux-x64` step. Verified here with the placeholders
deleted, the script run, `cargo check --lib --tests` with the build script
forced to re-run, `cargo test --test fault_harness --test interop` (6 and
14, 0 fail), `bun test tooling/build` (21 pass), `bun run check-deps` and
`bun run check-types:core`.

2026-09-10 — Integration outcome. `main` was brought into this branch after
CS-01 through CS-06 had merged (including CS-05's review fixes and CS-04's
reconciliation); the merge itself was clean, but three cases had pinned
"what the code does today" for CS-04 and CS-05 and flipped once those
landed, as the document said they would:

- `reconnect.test.ts`: the newer/older loop became two cases. An older
  remote build (`0.0.1-alpha.1`) still reads `skew` and keeps the output; a
  newer one (`0.0.1-alpha.99`) is adopted on the hello (CS-04's
  same-or-newer rule): the stream reconnects, the state returns to
  `connected`, no skew failure is recorded. The case waits for the drop to
  be seen before it waits for the second open, so a stop cannot race the
  first stream's reset.
- `cases.test.ts`: a corrupt document no longer refuses boot — it is set
  aside as `<name>.rejected-<stamp>`, the log names both file and reason,
  and the writer commits an empty document; a truncated file after an
  accepted write is set aside the same way and the daemon boots from the
  kept `.1` generation (CS-05). A document a newer build wrote is refused
  by the one `StateDocumentNewerError` — on a newer `schemaVersion`, or at
  the current schema on CS-04's build order — with both versions and both
  builds named, the "Run Tend X or newer, or restore state written by
  Tend Y" remedy, and the file left in place, nothing set aside. A build
  id that is not a version (a dev checkout's hash) orders nothing, and
  that document is read.
- `fault-harness.md`: those rows, and the KILLed-unit row now says the
  orphaned child is CS-04's deliberate decision (no adoption; the drain
  reaps and the next boot reports and revives), not a gap.

`bun test tooling/verification/fault-harness`: 24 pass, 8 skip (the SSH
variants self-skip here), 0 fail; each file alone and the
`--test-name-pattern` variants the document lists agree.

2026-09-10 — CI failure on the merged head (`fault-harness.yml`, native
job): `interop::the_native_proxy_carries_uploads_and_bounds_ordinary_bodies`
panicked with "a head and a body, got 0 bytes" twelve seconds in, and the
door logged `connection closed before message completed`. The Rust sources
had not changed since the passing run (`git diff bdcfa829 HEAD -- native/`
is empty); the runner was slower. Mechanism, reproduced deterministically
here by pinning the test and three busy loops to one CPU: the test's
`http()` helper set a flat ten-second read timeout on the client socket,
the upload is fourteen megabytes of base64 sealed frame by frame in an
unoptimized test build and unsealed by the home, and on the loaded CPU the
head came after the client had given up — `read_to_end` returned
`WouldBlock` at 10.19 s with nothing read, the client dropped the socket,
and the door reported the client's close. The door's own rule for that
request (thirty plus sixty seconds and two per MiB, 118 s here, CS-03) was
never near; only the fixture's wait was wrong for the body it sent. Fixed
in the fixture: `http_within(address, request, wait)` carries the wait, and
the upload exchange waits `head_deadline_for("POST",
"/v1/rpc/machines.upload", body.len())` plus five seconds, so the only
thing that can end the wait early is the door's own answer (a 504 would
still fail the status assertion); the small exchanges keep ten seconds,
and the panic now names the wait and the read's end. Under the same
one-CPU constraint the test went 0/4 before and 10/10 after; the full
`cargo test --test fault_harness --test interop`, `cargo test` and
`cargo clippy --lib --tests` pass.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.
