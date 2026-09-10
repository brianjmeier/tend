# Core stability audit

Audit date: 2026-09-09. Six read-only scouts examined Tend core — `apps/daemon`,
`native/tend-shell`, `packages/protocol`, `packages/tend`, `apps/relay` — plus
the public source of T3 Code, Zed remote, VS Code Remote-SSH, Mosh, Eternal
Terminal and Coder. Extensions, authored contexts and renderer polish were out
of scope. Brian's direction: the core must be stable, clean and documented
enough to launch; use Effect and Rust to their advantage so no error goes
unhandled; hunt duplication because DRY code is easier to stabilize; more
packages are acceptable.

Gates at audit time: `check-runtime` pass (141 modules, 5 pending owners),
`check-deps` pass (576 modules), `bun test apps/daemon` 2248 pass / 45 skip /
0 fail. This is a field-resilience audit, not a broken build.

Tickets: [Core stability](../core-stability/spec.md) (CS-01…CS-07) and
[Launch decoupling](../launch-decoupling/spec.md) (LD-01…LD-06).

## 1. Daemon lifecycle and observability

- **Daemon stderr is discarded in production.** `native/tend-shell/src/desktop/daemon.rs:465`
  and `launch_agent.rs:95` spawn the sidecar with `Stdio::null()`; the daemon
  has ~40 `console.error` sites and no other sink; `runtime/trace-capture.ts`
  is unread (TEL-03). A field failure leaves nothing to read.
- **No process-level handler.** No `process.on("unhandledRejection")` or
  `uncaughtException` in production. Verified on Bun 1.4.2 that either exits 1
  immediately, bypassing the SIGTERM/SIGINT shutdown owner
  (`bootstrap/daemon-sidecar.ts:180-195`): socket and lock left behind, writer
  not drained. The shell treats a crash as retirement and does not respawn
  (`daemon.rs:584`). ~25 bare `void f()` calls can reject into this path
  (`phone/relay-link.ts:317`, `phone/sealed-door.ts:154`,
  `daemon-sidecar.ts:202/205/213/534`).
- **State document has no schema version and no quarantine.**
  `state/state-document.ts:1170-1190` refuses unknown keys;
  `state/state-writer.ts:110-125` turns invalid JSON or refusal into a boot
  error with no backup. A downgrade after a build that wrote a new key bricks
  boot silently. The write path (temp + fsync + rename + dirsync) is sound.
- **Activation retirement is silent.** `contexts/context-hosting.ts:643,659,667,1573,1578,1594,1598`
  `void activation.retire()`; cleanup failures surface only at dispose.
- **Compaction timeout publishes idle while pi may still be compacting**
  (`conversations/conversation-host.ts:1770-1790`); same race class as
  `bceab4ee`. `finally` awaits `writeSummary`, masking the original error.
- `conversations/pi-rpc-client.ts:290-306` re-counts the whole buffer per
  chunk on a pending line (O(n²) on a large tool result).
- Structural hotspots: conversation paging/stream pressure churned across
  `2b3ff6ae → 4fec1566 → 859cfeca → 2ea0def7 → bceab4ee` within days, and
  `4fec1566` is marked temporary; the truth about what a consumer has lives in
  the pager index, the stream dirty flag and the renderer.

## 2. Connection layer

Architecture as implemented: one SSH ControlMaster per `user@host`
(`machines/machine-ssh.ts`, ServerAlive 5 s × 3, redial ladder 100 ms → 30 s,
master-generation fence on exit 255), per-machine supervisor
(`machines/remote-machine-supervisor.ts`, redeploy after 3 failed opens),
channel client with 5 s unary and 5 min stream idle bounds
(`transport/daemon-channel-client.ts`), `reconnecting` frame via
`state/snapshot-merge.ts:214-217`. Phone: native `LineKeeper`/`SealedLine`
(`native/tend-shell/src/connection/line.rs`) → relay → `phone/relay-link.ts`
and `phone/sealed-door.ts`; AES-GCM counter-nonce seal per direction.

Missing deadlines, each a silent permanent hang with no `reconnecting` frame:

| Site | What hangs |
| --- | --- |
| `connection/line.rs:308` `head_rx.await` | every phone fetch after a Wi-Fi→LTE roam; `is_dead()` stays false so the keeper never redials |
| `transport/daemon-channel-client.ts:693-695` | board-stream header fetch; machine parks, `failedOpens` never increments |
| `transport/daemon-channel-client.ts:663-679` + `daemon-server.ts:1337` | proxied conversation stream has no idle bound and 60 s keepalive blanks mask a dead tunnel |
| `phone/relay-link.ts:248-370` | no dial/hello timeout; "connecting" forever |
| `apps/relay/relay-core.ts:857` | relay awaits the home's head unbounded (`relay.ts:72` idleTimeout 0) |

Other findings: version skew is equality-only so a newer remote is downgraded
and two desktops on different builds ping-pong redeploy one machine
(`machines/machine-provisioner.ts:1196-1199, 2505, 2575-2582`); the D037
cutover has no rollback after `stopLegacy()` (`remote-maintenance-cutover.ts:52-63`)
while the rollback-capable `remote-service-cutover.ts:76-113` has no production
caller; `KillMode=process` orphans daemon children on every unit restart
(`remote-user-service.ts:373`); every `ProtocolRefusal` collapses to
`unavailable()` without a log (`daemon-channel-client.ts:932`); local errors are
reported as "The machine is unreachable." (`machine-provisioner.ts:982, 1126,
1745, 1957, 1193`); discovery-worker reap has no KILL escalation
(`runtime/disposable-subprocess.ts:36-40`); the LineKeeper holds its mutex
across the whole dial ladder (`line.rs:360`); the Worker never expires an
unauthenticated socket (`worker.ts:90-92`); `GET /v1/session/nonce` is unrated
and the 4096-entry FIFO is evictable (`phone-gateway.ts:1113`,
`device-sessions.ts:228-232`).

Verified sound: master-generation fence, lock-lease drain, `RETIRE_DAEMON`
TERM→KILL with exact PID, ledger self-poisoning, seal fingerprint check, nonce
spent on attempt, revoke ending in-flight answers. Board streams restart from a
whole snapshot by design.

Doc drift: `docs/architecture.md:1105-1116` implies snapshot catch-up on
reconnect (code restarts the stream); §2 claims `requestBodyBound` daemon-wide
(the socket RPC arm has none, `daemon-server.ts:1143-1152`); `:1013` says
reconnect adopts without restarting (only when buildId matches).

## 3. Error model

Counts (daemon / relay / Rust production): bare `void call(` 131 / 5; without
any catch 25 / 1; `.catch(() => undefined|{})` 134 / 4 (~20 discard a scope's
cleanup failure); `Effect.promise` 41 vs `Effect.tryPromise` 6; `Effect.async`
10 (7 outside `runtime/`); raw `setTimeout` 45 / 4; `stopped` booleans 69 in 30
files; non-null `!` 135; process handlers 0. Rust: `Mutex::lock().unwrap()` 8,
all in `connection/line.rs` (a panic while parsing a hostile control frame
poisons every later request); `let _ =` on Result 36; `.ok()` swallowing 15;
`Stdio::null()` stderr 2; `unsafe` 3 (commented, fine); `panic!` 0.

Proposed mechanical rules: (A) refuse `void`/silent catch on a
`DaemonScope` close/retire/stop; (B) statement-level `void call()` must be
owned; (C) ratchet `Effect.promise`/`Effect.async` outside `runtime/` through
allowances; (D) bootstrap must install both process handlers; Cargo `[lints]`
with `clippy::unwrap_used = deny`, `expect_used = warn`,
`let_underscore_must_use = deny`, `let_underscore_future = deny`,
`unused_must_use = deny`.

## 4. Duplication

jscpd over daemon, protocol, tend and relay: 175 files, 59,092 lines, 37
clones, 0.70 % duplicated lines. Literal copy-paste is low; the duplication is
structural. Top consolidations, tagged by the stability finding they serve:

1. Deadline wrapper — 14 hand-rolled `Promise.race` + `setTimeout` sites → `runtime/deadline.ts` (+ JS twin for mobile bootstrap).
2. `Timers` type declared 5× → `runtime/timers.ts`.
3. `refuse`/`expectKeys`/`expectString` decoder primitives in ~12 files → `packages/decode`.
4. Health + hello identity decoding in 5 TS sites and `daemon.rs:293-380` → `protocol/daemon-identity.ts`, mirrored in Rust.
5. Stream envelope writer ×2 and reader ×2 → `protocol/stream-envelope.ts`.
6. Serial Effect Queue worker ×5 → `runtime/serial-worker.ts`.
7. Owned-operation wrapper + `stopped` flag (33 modules) → `runtime/owned-operation.ts`.
8. TERM→KILL ladders ×5 → extend `runtime/disposable-subprocess.ts`; one Rust ladder.
9. Backoff ladders hand-rolled in 5 places despite `runtime/backoff-schedules.ts` → move to protocol.
10. Heartbeat / TTL reaper in 5 shapes → `runtime/liveness.ts`.
11. Stable-regular-file check re-implemented ×2 → import the existing module.
12. Atomic write re-rolled in 7 TS and 3 Rust sites → `owner-file.ts` and new `atomic_file.rs`.
13. `speakably` ×13, `messageOf` ×4, `throwFailures` ×4 → `protocol/errors.ts`.
14. 45 raw `console.error("[tend] …")` and 5 reporter shapes → `runtime/report.ts`.
15. Rust: 8 identical issue structs → `issue.rs`; UDS HTTP head parsing ×2 → `http_head.rs`.
16. Hop-header tables ×3, WebSocket wrapper types ×6, port re-declarations ×3, relay fence pairs.

Extraction map for the factory-closure files (each 1.5k–3k lines holding
40–80 inner closures): context-hosting (world computation, activation hooks,
pin restore, source installation, reconcile loop); machine-provisioner (shell
scripts 91-980, transaction lock, artifact stage, converge phases);
session-host (conversation verbs, adapter custody, lifecycle dispatch, archive,
alive poll); conversation-host (transcript read, child custody, summary
reconcile); relay-core; phone-gateway; `desktop/mod.rs` (stream slots,
settings commands, detached windows); `desktop/daemon.rs` (health, retire,
launch). Desktop and mobile share `crate::connection` correctly; seal.rs ↔
seal.ts and `request_limits` are intentional mirrors, but `line.rs` ↔
`seal-client.ts` framing has no cross-language vector test.

## 5. Architecture, docs and release readiness

Sound: `check-deps` passes; all 58 repo paths cited in `docs/architecture.md`
exist; the `tend` SDK entry leaks no `apps/` or `effect` internals.

- No release has ever been cut (no `v0.0.1-alpha.*` tag); `docs/releases.md`
  says signing is pending (REL-01); `release.yml` needs all five platforms plus
  TestFlight green before uploading anything.
- `README.md:16` says alpha.2 is current; code is alpha.16. `AGENTS.md:66`
  still names the 0.1.8 install. Bun pins drift (README 1.3.5, release 1.4.2).
- `packages/tend`, `packages/protocol`, `packages/boards` have no
  `package.json`; protocol has no barrel; no stability statement. The only
  versioning is exact-build matching on `TEND_BUILD_ID`.
- The terminal is an SDK interface with shipped `zellij` and `tmux` adapters
  (`packages/tend/src/terminals.ts`); a context picks one. The README's
  scrollback and mouse-mode sections read as if zellij were required, and
  nothing tells a new user to install one. `pi` is an undocumented
  prerequisite with no minimum version.
- `DEFAULT_RELAY_URL` (`phone/relay-link.ts:19`) is a Worker on Brian's
  Cloudflare account. The pipe door is end-to-end sealed; the browser page door
  terminates TLS at the relay; `wrangler.toml` enables Workers observability.
  One Durable Object holds every home's socket.
- "devbox" appears in user-facing strings (`remote-maintenance-bootstrap-ssh.ts:105-366`,
  `remote-user-service-upgrade.ts:92-166`); Brian-attributed comments in
  `wire-vocabulary.ts:116`, `conversation-state.ts:442`, `composer-recents.ts:2`,
  `procedures.ts:557`, `provision-transaction-recovery.ts:286`. Personal
  hostnames and paths appear only in tests.
- Bundle id `dev.michiadas.tend` anchors remote state paths; renaming is a
  migration.
- The ADR `2026-09-07-explicit-diagnostic-context.md` says pending but
  `658d6d37` implemented it; no ADR covers the `2b3ff6ae` paging change.
  `docs/agents/issue-tracker.md` still names `.scratch/` as the ticket home.

## 6. What comparable products do

| Product | Heartbeat | Reconnect | Resumption | Skew |
| --- | --- | --- | --- | --- |
| Zed remote | 5 s, dead after 5 misses | 3 attempts (widely reported as too few) | state machine Connecting→HeartbeatMissed{n}→Reconnecting→ReconnectFailed→Exhausted / ServerNotRunning; proxy attaches by pid file, fails fast with a distinct exit code | binary named by version, `version` check, upload on mismatch |
| VS Code Remote-SSH | 5 s keepalive, 20 s unacked timeout | waits [0,5,5,10,10,10,10,10,30] s; 5 min short grace, 3 h server grace | every message id+ack; replay unacked on reconnect; ReplayRequest on gaps | client refuses mismatched server |
| T3 Code | ServerAlive 15 × 3; WS keepalive one-miss false-positived on WireGuard (#3054) | separate connection supervisor | nohup server with pid/port/managed files; kills only launcher-managed servers | warn in UI, one-click update |
| Mosh / Blink | ≤3 s | stateless roaming: server retargets to the newest authentic source address | diff from last acked screen state | — |
| Eternal Terminal | — | per-direction sequence numbers | SequenceHeader + CatchupBuffer replay | ConnectRequest carries protocol version |
| Coder reconnecting-pty | per-connection heartbeat | multi-attach | 64 KiB ring buffer replayed to every attacher | — |

Lessons adopted into the tickets: split transport-down from session-dead with
typed states; tolerate several missed heartbeats; per-stream sequence numbers
with replay rather than re-snapshot where it pays; never drop user input across
a drop; attach-or-spawn with pid identity and a fail-fast exit code; ordered
version compare with refuse-downgrade; log-attached readiness timeouts of at
least 60 s (T3 #2770); re-arm reconnect on wake and network-path change; an
in-process mock transport with `simulate_disconnect` (Zed `transport/mock.rs`).
