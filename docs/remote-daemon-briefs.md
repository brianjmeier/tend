# Daemon homes — implementation briefs

Companion to `remote-daemon-plan.md`. One brief per phase; each is written to be
handed to an implementing agent verbatim. Contracts here are binding; anything
not specified follows the existing conventions of the file being edited.

Decisions locked 2026-07-17: direct per-home bridges (no hub), ssh-ensure
supervision, local daemon stays mandatory, remote state root `~/.tend/`.

## Shared vocabulary

- **homeId**: `"local"` or `"ssh:<host>"` where `<host>` is a literal SSH alias.
  Host validation everywhere: non-empty, ≤ 64 chars, `^[A-Za-z0-9][A-Za-z0-9_.-]*$`
  (no `@`, no whitespace — user/port/identity live in ssh config, never here).
- The TS daemon is never home-aware. All federation lives in the Rust shell and
  the UI client layer.
- Local behavior with zero remote homes configured must be byte-identical to
  today — every existing test keeps passing unmodified unless a contract in
  this document explicitly changes it.

## Phase 1 — daemon-home model + remote connect

Goal: settings hold remote homes; the shell maintains an autossh unix-socket
forward + health probe per home; the UI runs one canvas stream per home and
renders a merged canvas with home affiliation. Remote daemon is started
manually in this phase (spawn-over-ssh is phase 3).

### Rust (`src-tauri`)

1. `settings.rs` — `TendSettings` gains `#[serde(default)] pub remote_homes: Vec<String>`
   (camelCase `remoteHomes` on the wire). Validation added to `validate_settings`:
   each entry matches the host rule above, entries unique, ≤ 8 homes. Old
   settings files (field absent) load as empty vec — pin with a test.
2. New `homes.rs` module owning remote-home runtime:
   - Forwarded socket path: `<app-local-data>/homes/<host>.sock` (host already
     charset-safe; create the directory).
   - Tunnel command (pure function, unit-tested on argv):
     `ssh -N -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=2 -o StreamLocalBindUnlink=yes -L <local.sock>:.tend/tend.sock <host>`
     Notes: plain `ssh`, not autossh (not installed everywhere); our ensure loop
     is the retry mechanism.

     **Corrected 2026-07-27 — this brief was wrong, and the code obeyed it.** It
     said the relative remote path `.tend/tend.sock` resolves against the remote
     home directory, and told the implementer not to guess an absolute `$HOME`.
     **sshd resolves a relative remote socket path against its own working
     directory, `/`.** So every home forwarded to `/.tend/tend.sock` and no
     daemon home has ever worked. Measured against a real sshd one variable at a
     time: relative gets the connection closed with no reply; absolute answers
     `status: ready`; and relative starts working the moment a symlink exists at
     `/.tend` — the path, not the syntax.

     Four phases and a green cargo suite missed it because the *local* bind
     succeeds either way, so `ExitOnForwardFailure` never trips: the tunnel
     stays alive and healthy-looking while the probe is refused, and the ensure
     loop reports `home-daemon-unreachable` for a daemon answering perfectly
     well on the far side. `homes.rs` now asks the host once per run
     (`echo "$HOME"`) and forwards absolutely.

     Spawn like `daemon.rs::daemon_command` (process_group(0), null stdio,
     fixed PATH). Before spawning, remove a stale `<local.sock>` file.
   - Ensure state machine per home (pure, unit-tested):
     probe Connected → Joined; tunnel child dead → (re)spawn tunnel →
     Spawned (grace 5s, reuse the `last_spawn_attempt` pattern); tunnel alive
     + probe Refused past grace → Unavailable with issue code
     `home-daemon-unreachable` ("The Tend daemon on this host is unreachable.");
     tunnel repeatedly dying → issue code `home-tunnel-unavailable`
     ("The SSH tunnel to this host is unavailable."). Probe reuses
     `daemon.rs::probe_tend_health` unchanged.
3. `lib.rs`:
   - `NativeState` gains a `HomeManager` (map host → tunnel child + spawn time +
     forwarded socket path) and per-home canvas-stream cancellations
     (`Mutex<HashMap<String, Arc<AtomicBool>>>`; key = homeId; today's single
     slot becomes the `"local"` entry — replace-and-cancel semantics preserved
     per home).
   - `resolve_socket_path(state, home: Option<&str>) -> Result<PathBuf, BridgeIssue>`:
     `None`/`"local"` → `state.socket_path`; `"ssh:<host>"` where host is in
     current settings' `remote_homes` → forwarded socket path; anything else →
     `BridgeIssue::invalid_request()`-equivalent (reject unknown homes — the
     webview must not be able to point the bridge at arbitrary paths).
   - `native_daemon_request`, `native_canvas_stream` gain optional
     `home: Option<String>` (absent = local). No allowlist changes in `uds.rs`.
   - `native_bootstrap` response gains `remoteHomes: [{ host, status, issue? }]`
     (statuses `joined | spawned | unavailable`, issue codes above; empty array
     when none configured). Existing `daemon` field stays exactly as-is (local).
     Ensure runs for every configured home on bootstrap.
   - New command `native_home_ensure(host) -> { host, status, issue? }` so the
     UI can re-ensure one home without a full bootstrap (used by per-home
     recovery and phase 4).
   - Attachments stay local-only this phase: attachment commands do NOT gain a
     home parameter yet.
4. Tests (in addition to those named above): bootstrap serialization including
   `remoteHomes`, unknown-home rejection for both bridge commands, stale-socket
   cleanup before tunnel spawn, settings round-trip with and without the field.

### UI (`ui/src`)

1. `client.ts`:
   - `TendSettings` gains `readonly remoteHomes: readonly string[]`.
   - `TendCanvasContext` gains `readonly home?: string` (a homeId; absent =
     local). Contexts from a remote home always carry it.
   - `TendClientState` gains `readonly homes?: readonly TendHomeView[]` with
     `TendHomeView = { readonly id: string; readonly host: string; readonly status: "connected" | "connecting" | "unreachable"; readonly issue?: { code, message } }`
     (remote homes only).
2. `tauri-client.ts` — the federation core:
   - Decode `remoteHomes` in bootstrap and settings (update `hasExactKeys`
     lists; settings update payload passes `remoteHomes` through).
   - One canvas stream per home. Local stream keeps today's lifecycle,
     including overall `unavailable` on failure. Remote streams are isolated:
     failure/close marks that home `unreachable` and schedules per-home
     recovery via `native_home_ensure` + stream restart (reuse the existing
     backoff constants; cap attempts, then stay `unreachable` until `retry()`
     or a later phase's periodic re-ensure). A remote home failing must never
     change overall `status`.
   - Merged snapshot: `snapshot.contexts` = local contexts (in today's order)
     followed by each remote home's contexts in `remoteHomes` order, each
     remote context frozen with `home: "ssh:<host>"`. Merged `revision` must
     strictly increase on every publish from any home (monotonic counter, not
     the per-home revision).
   - Entity→home routing map rebuilt from each merged snapshot (contextId →
     homeId, sessionId → homeId, attachmentId → homeId). Every daemon RPC
     (`mutateSession`, `invokeContextAction`, `sendSessionInput`, artifacts,
     `inspectArchivedSessions`) resolves its entity's home and passes `home`
     to `native_daemon_request` (omit for local). `inspectArchivedSessions`
     queries every connected home and concatenates. `startContextBuilder`
     stays local-only this phase.
   - Attachment port: for sessions on a remote home, `attach` must immediately
     emit the existing `attachment-unavailable` failure event without invoking
     native (terminals arrive in phase 2).
3. `App.tsx` + `styles.css`: contexts with `home` render the existing execution
   badge slot with the host name (same visual treatment as the current
   `execution: ssh` badge; when both exist, `home` wins). A remote home that is
   `unreachable` renders one quiet mono line in the canvas (not a dialog, not
   a stamp — stamps are phase 4) naming the host.
4. `visual-fixtures.ts`: add a state with one remote home (connected) and one
   unreachable, for the visual harness.
5. Tests: multi-home merge order + monotonic revision; per-home isolation
   (remote stream close ⇒ home unreachable, overall ready, local contexts
   untouched); RPC home routing (fake invoke asserts `home` argument); remote
   attachment fails fast; settings round-trip with `remoteHomes`; badge render;
   decode rejection of a remote context whose home is not in `remoteHomes`.

### Manual live check (Fable, post-review)

Start a second daemon locally (`bun run src/daemon-sidecar.ts` with scratch
dirs), point a fake "remote" home's forwarded socket path directly at it by
adding `ssh:localhost`-style test settings ONLY via the visual harness mocks —
the real live check against dev-brian happens once phase 3 lands and the box
is up. Phase 1 correctness is proven by the test suites.

## Phase 2 — terminals over ssh

Goal: attaching to a session that lives on a remote home opens a PTY running
ssh to the remote Zellij session.

1. `attachment.rs`: `native_attachment_attach/write/resize/detach` gain
   optional `home`/`host` (same validation as phase 1; unknown host → issue).
   Attachment ids become home-scoped internally (key = `(homeId, attachmentId)`)
   so equal ids on two homes cannot collide.
   Remote spawn (pure function on argv, unit-tested):
   `ssh -t -o BatchMode=yes <host> -- sh -lc 'ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-$(id -u) exec zellij attach <attachment_id>'`
   — `sh -lc` because zellij is not on non-interactive PATH on the devbox
   (`~/.local/bin`); login shell resolves it. Quote via the existing
   argv-building conventions (attachment ids are already charset-restricted;
   still single-quote inside the `sh -lc` string). The remote listing check
   mirrors the local one over `ssh <host> -- sh -lc 'ZELLIJ_SOCKET_DIR=... zellij list-sessions --no-formatting'`;
   the borderless pre-attach attempt runs remotely the same way.
2. Verify (and pin with a cross-referencing test or comment) that the TS
   daemon's Zellij spawn (`src/zellij.ts`) and the Rust attach agree on
   `ZELLIJ_SOCKET_DIR` so a daemon-created session is attachable.
3. `tauri-client.ts`: attachment port routes by the session's home (drop the
   phase-1 fail-fast); passes `host` to native. UI unchanged otherwise.
4. Tests: argv snapshots for remote attach/list/borderless; home-scoped
   registry collision test; TS routing test (remote session attach passes
   host, local passes none).

## Phase 3 — provisioning + supervision

Goal: one action sets up (or repairs) a remote home end to end; the ensure
loop can respawn a dead remote daemon.

1. `scripts/build-sidecar.ts`: accept a target list; `tauri:build` produces
   `tend-daemon-x86_64-unknown-linux-gnu` (bun target `bun-linux-x64`) and
   `tend-daemon-aarch64-unknown-linux-gnu` alongside the darwin binary, bundled
   as tauri `resources` (not `externalBin`). Dev builds skip linux targets
   unless asked (`--all-targets`).
2. New `src-tauri/src/provision.rs` + command `native_home_provision(host)`,
   async, reporting stage-by-stage results
   `{ host, stages: [{ id, ok, detail? }] }` with stages:
   `probe-ssh` (`ssh -o BatchMode=yes <host> true`), `detect-arch`
   (`uname -sm`, map to a bundled binary; unsupported → fail), `create-root`
   (`mkdir -p ~/.tend/bin ~/.tend/contexts`), `push-binary` (stream the binary
   over stdin: `ssh <host> 'cat > ~/.tend/bin/tend-daemon.new && chmod +x ~/.tend/bin/tend-daemon.new && mv ~/.tend/bin/tend-daemon.new ~/.tend/bin/tend-daemon'`),
   `start-daemon` (see 3), `verify-health` (probe through the forwarded socket).
   Never delete anything remote. Re-provision is the repair path (idempotent).
3. Remote daemon start (also used by the ensure loop when tunnel is alive but
   probe says Refused past grace):
   `ssh <host> -- sh -lc 'cd ~ && setsid ~/.tend/bin/tend-daemon --socket-path ~/.tend/tend.sock --contexts-directory ~/.tend/contexts --repository-path "$HOME" --registry-path ~/.tend/session-registry.json < /dev/null >> ~/.tend/daemon.log 2>&1 &'`
   Guard with the daemon's own `<socket>.lock` convention: check
   `~/.tend/tend.sock.lock` pid liveness before spawning; never kill anything.
   Version gate: if health probe returns a `protocolVersion` other than the
   shell's expected value, surface issue `home-daemon-outdated` and let
   provisioning (binary re-push) be the fix — no automatic re-push in the
   ensure loop.
4. Settings UI: remote homes section — list of hosts with status dot, add
   (validated text field), remove (local removal only; never touches the
   remote), and a "Set up" button per home running provisioning with staged
   progress in the dialog. Mono machine voice; no hand font (this is machine
   state, not agent writing).
5. Tests: argv/pipeline snapshots per stage (no live ssh in tests — command
   construction is pure and the runner is injected), lock-check logic, arch
   mapping, ensure-loop integration (tunnel alive + refused past grace →
   start-daemon command issued exactly once per grace window), UI staged
   progress rendering from fixture results.

## Phase 4 — offline polish

1. Retain the last snapshot per remote home; while unreachable, keep rendering
   its contexts with a hand-voice `unreachable` stamp (same stamp family as
   `needs you`) and suppress their actions (buttons disabled, terminals show
   the existing failure copy). Remove the phase-1 mono placeholder line.
2. Periodic re-ensure for unreachable homes (30s cadence, only while the window
   is visible — reuse `MAIN_WINDOW_VISIBILITY_EVENT` wiring) replacing the
   capped phase-1 recovery; `retry()` still forces an immediate pass.
3. Reconnect reconciliation: on a home's first snapshot after unreachable,
   diff sessions whose `activity` became `requires-attention` while away and
   surface them with the existing attention affordance (chip/pulse), plus a
   margin note "while you were away" (hand voice) on the affected context.
4. Tests: stamp + disabled actions while unreachable; reconciliation diff
   (fixture: session flips to requires-attention during outage → attention
   surfaced on reconnect); re-ensure cadence gated on visibility.

## Phase 5 — retire `kind:"ssh"`

Blocked on: phases 1–3 live-verified against dev-brian (needs the box started).

1. **Done.** `examples/contexts/pr-medics/` is a plain local-execution context;
   the relay and the ssh hop are gone from the tree and one bash program reads
   the native capability file. A test runs that program against a fake `gh` and
   a fake agent socket. What is live-only: the same program on a real devbox
   home, against real GitHub.
2. **Done.** The Context Builder never mentions ssh; it says a context belongs
   on the machine its work belongs on, added from Settings → Remote homes. The
   host list and the configured-target list went with the prompt text. Schema
   support stays (existing contexts keep working) — removal is a later cleanup
   once no context uses it.
3. Docs: update `remote-daemon-plan.md` status, `agent-boards-plan.md` remote
   note, HANDOFF.md; memory update.

## Phase 6 — simplification + test hardening

A closing quality pass over everything phases 1–5 touched. No new features; no
behavior changes except where a test proves current behavior wrong.

1. **Simplification sweep** (Rust `homes.rs`/`provision.rs`/`lib.rs`/
   `attachment.rs`, TS `tauri-client.ts`/`App.tsx` settings section). Hunt for:
   duplicated ssh argv/quoting logic between homes, provision, and attachment
   (extract one shared remote-command builder if three call sites agree);
   per-home state that could collapse into fewer maps; decoder duplication;
   dead phase-1 scaffolding superseded by later phases (e.g. the mono
   placeholder line removed in phase 4, transitional guards). Every
   simplification must keep the full suite green with zero test edits, except
   tests that named a helper that no longer exists — those may be mechanically
   repointed, never weakened.
2. **Test audit** — review the tests phases 1–5 added against behavior, not
   implementation: kill assertions on private structure that a refactor would
   break for the wrong reason; make sure each brief-mandated behavior still has
   exactly one obvious home. Verify the suite catches the review regressions
   found along the way (tunnel-latch deadlock, removed-home tunnel leak) with
   explicit tests if they don't already exist.
3. **Coverage gaps to close** (write these tests if missing):
   - merged-canvas ordering when a remote home reconnects mid-session
   - settings save that adds AND removes homes in one write (stream reconcile)
   - provisioning stage failure at every stage boundary (parameterized)
   - attachment routing after a home flips connected → unreachable → connected
   - Rust: ensure-loop start-daemon issued at most once per grace window even
     under interleaved native_home_ensure calls (lock the concurrency story)
4. **Gate parity**: confirm `bun test`, `check-types`, `cargo test`,
   `cargo check` all green; report final counts vs the phase-5 baseline.
