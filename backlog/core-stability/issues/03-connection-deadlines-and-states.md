# CS-03 — Put a deadline on every connection wait and name the states

ID: CS-03
Status: done
Type: task
Created: 2026-09-09
Blocked by: [CS-01](01-diagnostics-and-fatal-errors.md)
Spec: [Core stability](../spec.md)

## Problem

Five waits have no deadline, and each one parks a machine, the phone line or a
conversation forever with no `reconnecting` frame: the native line's
`head_rx.await` (`connection/line.rs:308`, no client ping, so a Wi-Fi→LTE roam
hangs every fetch and the keeper never redials), the board-stream header fetch
(`transport/daemon-channel-client.ts:693-695`), the proxied conversation stream
(`:663-679`, masked by 60 s keepalive blanks from `daemon-server.ts:1337`), the
relay dial with no hello timeout (`phone/relay-link.ts:248-370`) and the relay's
wait on the home's head (`apps/relay/relay-core.ts:857`). Protocol refusals
collapse to "unreachable" without a log (`daemon-channel-client.ts:932`), and
local errors are reported as "The machine is unreachable."
(`machine-provisioner.ts:982`). Zed, VS Code and T3 users' loudest complaint is
"it said disconnected and offered nothing"; Tend today says nothing at all.

## Outcome

No wait on a peer is unbounded. The connection has named states that the desk
and phone render, missed heartbeats are tolerated before a line is declared
dead, and a stall becomes a visible reconnect rather than a silent hang.

## Acceptance criteria

- [x] Every site above races a deadline through one shared wrapper (CS-06's
  `withDeadline`) and reports a transport failure that the supervisor sees;
  the native line gets a per-request deadline, a body idle timeout and a
  periodic ping from the writer task; the relay answers 504 when the home does
  not.
- [x] One typed connection state per machine and per phone line —
  connected, heartbeat-missed{n}, reconnecting{attempt}, reconnect-failed,
  exhausted, daemon-not-running — carried in the frame the renderer already
  reads (`state/snapshot-merge.ts:214-217`) and in the phone's status.
- [x] Liveness declares dead after several missed heartbeats (5 s interval,
  dead at 4–5 misses, configurable), never one; the redial schedule has a long
  grace window and re-arms on wake-from-sleep and network-path change from the
  Rust shell.
- [x] Refusals and skew are logged once per streak and surfaced as their own
  state detail; local artifact, validation and plan errors carry a `cause`
  instead of "unreachable".
- [x] The LineKeeper dials outside its mutex and shares one in-flight dial;
  the relay-link enters a terminal failed state on `refused` instead of
  redialing forever; `machines.upload` forwards under a body-sized deadline.
- [x] `docs/architecture.md` §10 and `docs/mobile-connections.md` describe the
  states, the heartbeat numbers and the fact that reconnect restarts a stream
  from a whole snapshot (today's text implies catch-up).

## Open questions / prerequisites

Per-stream sequence numbers with replay (VS Code's PersistentProtocol, Eternal
Terminal) would let a reconnect resume instead of re-snapshotting. Decide after
the deadlines land whether the conversation stream needs it; the board stream
restarts whole by design.

## Comments

2026-09-09 — Opened from the core stability audit. External evidence: Zed
`crates/remote/src/remote_client.rs`, VS Code `ipc.net.ts`, T3 Code #3054.

2026-09-10 — Implemented on `claude/core-stability-workflow-v27316-cs-03`
(stacked on CS-06). Six commits, each with the tests that failed before it:

- `packages/protocol/src/{timers,deadline}.ts` are the one clock seam and
  the one deadline; `runtime/timers.ts` and `runtime/deadline.ts` re-export
  them, so the relay (which may not take the daemon runtime) races the same
  `withDeadline`. `expired` may return the aborted work itself so its own
  settlement is the answer; `armDeadline` is the event-shaped face (a
  greeting, a pong) whose release is synchronous. `connection-state.ts` is
  the union — connected, heartbeat-missed{missed, of}, reconnecting{attempt,
  reason?}, reconnect-failed{attempt, reason}, exhausted{attempts},
  daemon-not-running — with its sentences, the heartbeat policy and the
  reconnect grace; `native/tend-shell/src/connection/state.rs` mirrors it and
  both run `connection-state-cases.json`.
- The five sites: the board stream's header fetch (`withDeadline`,
  `requestTimeoutMs`), the forwarded conversation stream's reads (the
  `idleReadTimeoutMs` bound; a silent source is cancelled by the owner's
  drain), the relay dial (`RELAY_LINK_HELLO_DEADLINE_MS`, 15 s), the relay's
  wait on the home's head (`RELAY_HEAD_DEADLINE_MS` 30 s, two hours and a
  minute for `sessions.await`, then `504 home-timeout` and an abort to the
  home), and the native line (`LineDeadlines`: a 30 s head deadline with
  the same parked exception, a 5 min body idle bound, and the writer task
  pinging every 5 s, dead at the fourth unanswered ping). `machines.upload`
  forwards under `uploadDeadlineMs` (shared with the provisioner). Every
  refusal the channel client raises is a `MachineUnavailable` with the
  unchanged sentence plus `reason` and `cause`; the supervisor reads the
  reason into the state.
- The merger carries the typed state behind the `reconnecting` frame: the
  detail is `describeConnectionState`'s sentence. A first drop still reads
  `The machine "…" is unreachable.` (attempt 1 without a reason), so the
  desk's existing pin is kept; a dropped stream reads `… unreachable.
  Reconnecting (the connection dropped).`; later attempts count. The renderer
  decodes the frame unchanged (`{kind, detail}` exactly), which is why the
  union rides the detail rather than a new frame key. `HomeLinkStatus` gains
  `connection`; the mobile shell answers `line_state`.
- Heartbeat numbers: 5 s, dead at 4 misses (`DEFAULT_HEARTBEAT_POLICY`),
  bounded 1–60 s and 2–20 when configured. Configured through the shell's
  `settings.json` (`heartbeat: { intervalMs, missesBeforeDead }`), which
  rides the daemon's argv (`--heartbeat-interval-ms`, `--heartbeat-misses`)
  and survives a save from the settings form; the desktop decoder passes
  the key through (one allowance in `apps/desktop/src/tauri-client.ts`).
  SSH masters and commands carry `ServerAliveInterval=5`,
  `ServerAliveCountMax=4` from it (`sshLivenessOptions`).
- Re-arm: `connections.rearm` (desktop only; `wake`, `network-path`,
  `manual`) re-arms every machine supervisor (the pause is cut through a
  marker queue the retry races, the ladder and the attempt count start
  over) and the home link (a pending redial goes now, a connected link is
  probed at once). The Rust shell's `desktop/rearm.rs` reads sleep off the
  clock (a 5 s tick that took more than 35 s) and a network-path change off
  the address the kernel routes from (a UDP socket connected to a public
  address, no packet sent), on a thread started in `setup`; the detectors
  are pure and unit-tested. Wired on every desktop platform the shell builds
  for (macOS, Linux, Windows) by that mechanism; the native notifications
  (`NSWorkspaceDidWakeNotification`, `nw_path_monitor`) are not wired — they
  would need macOS-only crates this sandbox cannot compile, and the clock
  and route readings cover the same events a few seconds later.
- `LineKeeper` dials outside its lock through one `Shared` future so
  concurrent requests that find the line dead await the same dial (interop
  test `requests_that_find_the_line_dead_share_one_dial`); a late dial
  after retirement closes its line. The relay-link enters a terminal
  `exhausted` state on `refused` and does not redial until `connect()`
  (a new relay, a rotation, a person's hand).

Decisions on the open questions and the design:

- Per-stream sequence numbers with replay: not in this pass. The board
  stream restarts whole by design; the conversation stream restarts from
  its own `hello` and epoch/revision, the reader keeps the last transcript
  visible and re-anchors, and the field complaint ("it said disconnected
  and offered nothing") is answered by the deadlines and the named states.
  Replay would need per-stream ack bookkeeping on both daemons and a ring
  buffer per open stream; decide again if CS-07's fault harness shows a
  visible gap between a drop and the re-snapshot (a lost progress event a
  person would notice). The docs now say a reconnect restarts a stream from
  a whole snapshot.
- The relay link keeps its 30 s probe cadence rather than the 5 s policy
  interval: the relay is a hibernating Durable Object that bills each wake
  and its own silence bound is 60 s; what the ticket asks for — several
  misses, never one — is applied to that cadence (a late pong is
  `heartbeat-missed`, the next probe goes at once, the fourth hangs up).
- The native line's pinger declares dead only once the peer has answered
  at least one ping (`pong_seen`): a carrier that never answers
  protocol-level pings is not torn down every twenty seconds for it; the
  per-request deadlines still bound every wait there.
- `exhausted` on a machine is narration past the five-minute grace, not
  a stop: the redial keeps its cap indefinitely (a lid closed overnight must
  find its machines in the morning). On the relay link it is the terminal
  refusal.
- A tolerated heartbeat miss shows no frame on the desk (the state is
  carried in the phone status); a typed `connected` keeps a
  `provisioning` machine provisioning until its first snapshot, and the
  reconnect frame stays until the recovered stream publishes (the existing
  law; the supervisor resets its counters on open and the merger flips on
  publish).
- `daemon-not-running` is minted by the provisioner when the host answered
  every probe but the started daemon never answered its socket
  (`awaitStarted`), and by the native line for the relay's `4502`.
- The audit's `daemon-channel-client.ts:932` and
  `machine-provisioner.ts:982/1126/1745/1957/1193` citations were verified
  against the current tree (lines moved after CS-06): the refusal collapse
  and the artifact/validation/health-decode collapses are the ones fixed;
  the provisioner's other `unavailable()` sites are remote command failures
  and keep the bare sentence.
- Two coordinator narration pins changed on purpose (`remote-contexts.test.ts`):
  the reconnect frame now names the drop and the attempts.

Verification (worktree root; `CARGO_TARGET_DIR` the shared cache):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  — 2835 pass, 44 skip, 74 fail across 192 files (821 s, the machine
  shared with cargo builds). Seventy-two are the environment set below;
  the other two were checked one by one: `machine-ssh.test.ts`'s real
  `ssh -G` probe pinned `ServerAliveCountMax=3` (the ticket's change; the
  pin now says 4 and passes alone), and `walking-skeleton.test.ts`'s
  "lost authenticated self-archive response replays exactly" fails
  identically on the clean base checkout alone (a second walking-skeleton
  environment failure beside the listed one).
- `bun run check-deps` — boundaries pass (591 modules); runtime ownership
  pass (147 daemon modules, 3 standalone runtimes, 1 pending owner; rules
  A–D, 49 carried sites in 30 allowances).
- `bun run check-types:core` — pass. `bun test apps/desktop/src/tauri-client.test.ts apps/mobile/test` — 143 pass.
- `cargo check --lib --tests` — pass; `cargo test` — lib 154 pass, interop
  14 pass (four new: the 504 head deadline, the body idle bound, a paused
  home found dead at the policy's misses, the shared dial), release_version
  2 pass; `cargo clippy --lib --tests` — the warning list diffed against
  the clean base checkout is identical.
- Environment-only failures, identical on the clean base checkout at
  `/home/user/tend`: `machine-ssh.test.ts` (27), `desktop-preview.test.ts`
  (19), `packaged-daemon.behavior.test.ts` (15), `remote-hosting.test.ts`
  (3), and the one-each set (walking-skeleton, remote-daemon-process-identity,
  machine-provisioner "login environment", conversation-host,
  install-context-types, context-hosting, context-discovery, agents/source);
  `packaged-daemon.behavior`'s "native cancellation joins owned cleanup"
  fails on the base alone too and is counted in its set.

Left undone: the native wake/path notifications on macOS (above); a
launcher UI for `line_state` (renderer polish, out of scope — the command
is there); replay (decided against, above).

2026-09-10 — Adversarial review on the same branch (one fix commit,
`fix(shell,relay,daemon): the wake is read off the wall clock…`, then the
ticket). Findings, each with the decision taken:

- **Blocker, fixed — the wake detector never saw a sleep.** `rearm.rs`
  compared `Instant`s across its five-second tick, but `Instant` is
  `CLOCK_UPTIME_RAW` on macOS and `CLOCK_MONOTONIC` on Linux, neither of
  which counts while the machine sleeps: a lid closed for an hour read as an
  ordinary tick and `connections.rearm(wake)` never went on the two
  platforms the daily driver runs on. The detector now reads the time the
  monotonic clock did not see (the wall clock's elapsed minus the monotonic
  one's) and keeps the late-tick reading for a counter that runs through
  sleep (Windows); an NTP step backwards is nothing. Unit tests for both.
- **Major, fixed — a line that never ponged could not die.** The pinger's
  `pong_seen` guard meant a roam inside the first five seconds, or a hop
  that swallows protocol pings, left the sealed line alive forever with
  every request timing out at thirty seconds and no redial — the audit's
  own complaint, bounded but not cured. Unanswered pings beside a request
  that timed out on the line are now a dead line too (`timed_out`, set by
  a head or body timeout, cleared whenever the peer speaks: a pong, a head,
  a chunk). A hop that swallows pings but answers requests is still left
  alone, which was the guard's point.
- **Major, fixed — a phone's large upload was cut off at thirty seconds.**
  The home forwards `machines.upload` to its machine under
  `uploadDeadlineMs` (sixty seconds plus two per MiB: ninety-two for the
  16 MiB bound), but the relay's and the sealed line's head deadline for it
  was the flat thirty, so an upload that used to succeed now answered 504
  mid-forward. Both give an upload the hop's thirty plus that body-sized
  budget (`relayHeadDeadlineMs(method, path, bodyBytes)`,
  `LineDeadlines::head_for(method, path, body_bytes)`), tested on both
  sides.
- Minor, fixed — a relay socket that never greeted was closed as `1001 the
  carrier is retiring` rather than `4408`, because losing the socket
  retired its generation (whose close admission closes the socket) before
  the explicit close ran; the closer's reason now rides into the close
  handler, and the machine-link test pins the code.
- Minor, fixed — a re-arm while a machine's stream was healthy left a
  marker in the supervisor's queue that skipped the first pause after a
  drop hours later; only a pause already under way is cut (an attempt in
  flight pauses on the reset ladder's first rung anyway). Test added; it
  fails without the guard.
- Minor, fixed — `describeMachineFailure` was exported and tested but never
  called: the gateway's `deployDaemon` already logs every deploy failure's
  cause chain (`MachineUnavailable.cause` is `Error.cause`), which is where
  the artifact, validation and plan causes are read. Removed.
- Recorded, not changed — a machine never reads `heartbeat-missed`: its
  heartbeat is the SSH master's `ServerAlive` probing, which the daemon
  cannot count, so a tolerated miss is silence on the desk and the fourth
  is the master's exit narrated as a dropped stream. The criterion's
  `heartbeat-missed{n}` is real for the phone line and the home link only;
  a daemon-level ping over the channel would be a new protocol and is not
  in this ticket. `docs/architecture.md` §10 says so now.
- Checked and left — the conversation stream's idle bound (5 min) sits
  above the server's 60 s keepalive; the board header fetch composes the
  handlers' signal with its own through `AbortSignal.any`; the relay link's
  `connect()` after a terminal refusal while the socket is still open is a
  no-op on `open()` and the close that follows redials; the LineKeeper's
  shared dial installs nothing over a newer generation and closes a line
  opened after retirement; `connections.rearm` is on the shell's UDS
  allowlist by the RPC namespace and refuses phones and agents.

Review verification (worktree root; `CARGO_TARGET_DIR` the shared cache):

- `bun test apps/daemon packages/protocol apps/relay tooling packages/tend`
  on the implementer's tree before the fix: 2838 pass, 44 skip, 71 fail
  across 192 files (827 s), every failure in the environment set above
  (machine-ssh 27, desktop-preview 19, packaged-daemon.behavior 15,
  remote-hosting 3, and one each in walking-skeleton, context-hosting,
  context-discovery, remote-daemon-process-identity, machine-provisioner
  "login environment", conversation-host, agents/source).
  On the fixed tree: 2839 pass, 44 skip, 72 fail across 192 files (821 s),
  the same set plus walking-skeleton's "lost authenticated self-archive
  response replays exactly", which is a timing flake and not the branch's:
  run alone six times it fails three of six in this worktree and three of
  six on the clean base checkout, in the same pattern.
- `bun run check-deps` — boundaries pass (591 modules); runtime ownership
  pass (147 daemon modules, 3 standalone runtimes, 1 pending owner; rules
  A–D, 49 carried sites in 30 allowances). `bun run check-types:core` — pass.
- `cargo check --lib --tests` — pass; `cargo test` — lib 156 pass (two new:
  the timeout-evidence dead rule, the wall-clock wake), interop 14 pass
  (the paused-home test now passes under the tightened rule), release_version
  2 pass, 0 fail; `cargo clippy --lib --tests` — 16 warnings, none in
  `line.rs` or `rearm.rs` (the pre-existing `mobile.rs`, `uds.rs`,
  `desktop/mod.rs`, `launch_agent.rs`, `preferences.rs`, `daemon_identity.rs`
  set).
- `bun test apps/desktop/src/tauri-client.test.ts apps/mobile/test` — 143 pass.

2026-09-16 — Closed in the backlog sweep: every acceptance criterion above is checked, the work is merged on `main` and the review verification is recorded here; the index had still read ready-for-agent.
