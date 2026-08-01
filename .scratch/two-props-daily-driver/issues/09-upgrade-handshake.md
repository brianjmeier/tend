# 09 — Painless upgrades: old-daemon retirement

Type: task
Status: open

## Question

Make installing a new build replace the old daemon automatically — no manual
`pkill -TERM` ritual, no silently-missing routes.

## Spec

Most of the handshake exists: `/v1/health` carries `buildId: TEND_BUILD_ID`
(`src/daemon-host.ts:848`); the Rust probe decodes it but deliberately never
compares (`src-tauri/src/daemon.rs:198-203`); the daemon writes a pid lock at
`${socket}.lock` (`{version:1, pid, uid}`, `daemon-host.ts:142-181`); launchd
has no KeepAlive (a TERMed daemon stays down); `tauri-plugin-single-instance`
closes same-build shell races; the renderer already publishes
`LOCAL_BUILD_SKEW_ISSUE` ("Quit Tend and open it again to replace it") — copy
this ticket makes true.

Add, in `src-tauri/`:

1. **`wire_vocabulary.rs`**: `tend_build_id()` parsing
   `export const TEND_BUILD_ID = "…"` from the `include_str!`'d
   `wire-vocabulary.ts` (OnceLock, panicking-reader style) + cargo test pinning
   it to `env!("CARGO_PKG_VERSION")` — closes the ring with the existing
   `wire-contracts.test.ts` pin to `tauri.conf.json`.
2. **Probe verdict**: `SocketProbe::Connected(BuildVerdict)` with
   `Match | Mismatch`, computed in `probe_tend_health`; **absent buildId ⇒
   Mismatch** (a daemon too old to name its build is precisely the one to
   replace). Update the ":198 shape-only" comment — the shell now acts on skew.
3. **`ensure_action`**: `Connected(Match)` → Join; `Connected(Mismatch)` →
   `Replace`, except within the spawn grace window or when a replace was
   already attempted for this mismatch → Join (adopt; renderer names skew;
   prevents kill loops). Track attempted-replace beside `last_spawn_attempt`,
   cleared on clean Join(Match).
4. **`retire_daemon(socket_path) -> bool`**: read `${socket}.lock`,
   strict-parse (exact keys, version 1, pid > 0), require `uid == getuid()`,
   `libc::kill(pid, SIGTERM)` (ESRCH ⇒ already dead ⇒ retired), poll probe
   ~100ms up to ~1.5s, then SIGKILL + ~500ms. Still connected → false →
   adopt-as-today. `libc` dep, one `unsafe` in one helper; pid-reuse window
   documented in the comment.
5. **Sidecar TERM handler** (`src/daemon-sidecar.ts`, independently shippable):
   `process.once("SIGTERM", …)` interrupting the main fiber so Effect scope
   finalizers run (context cleanup, Bun server stop, socket+lock unlink), with
   a ~3s hard-exit backstop. Today TERM skips all finalizers.

Safety: sessions are Zellij server processes, not daemon children; registry +
companions are on disk; the new daemon's reconcile re-adopts. Retirement = the
same event as a daemon crash, which the system already survives. Renderer:
zero changes.

## Tests

cargo: `ensure_action` table (Match/Mismatch × grace/attempted) · probe fixture
(existing UnixListener-thread pattern) answering a different well-formed
buildId → Mismatch; absent buildId → Mismatch · `retire_daemon` units: missing
/ malformed / wrong-uid / dead-pid lock, and a live `sleep 30` target (TERM
lands, returns true) · `tend_build_id()` parses + equals CARGO_PKG_VERSION.
bun: sidecar TERM → exit 0, socket+lock unlinked.

Manual: install a build with a bumped TEND_BUILD_ID over a running old daemon →
auto-retire, no manual pkill. Remaining documented step: quit the old *app*
before installing (pre-handshake shells join anything).

## Comments

**2026-08-01, from ticket 06:** `SessionRecord` gained `launch` and the record
schema rejects excess properties, so a pre-06 daemon REFUSES a post-06
`session-registry.json` — downgrading past 06 means the older build cannot see
its own sessions. This is exactly the class of skew this ticket handles:
retirement must be forward-only (retire the OLD daemon, never hand a new
registry to one), and the failure mode if an old daemon somehow starts against
a new registry should be checked while implementing.
