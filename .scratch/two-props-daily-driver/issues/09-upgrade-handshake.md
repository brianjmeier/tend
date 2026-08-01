# 09 — Painless upgrades: old-daemon retirement

Type: task
Status: resolved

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

## Answer

Shipped, both commits on `claude/two-props-daily-driver` (unpushed):

- **`6a2cd29c`** — `fix(tend): a daemon asked to leave tidies up before it goes`.
  The sidecar's entrypoint runs the daemon with `Effect.runFork` and
  `process.once("SIGTERM", …)` interrupts that fiber, so the scope finalizers
  run; `SHUTDOWN_BACKSTOP_MILLISECONDS = 3_000` hard-exits if one hangs. A
  fiber observer keeps the old start-failure behavior (`console.error` + exit 1)
  and skips it on an interrupt.
- **`9982c217`** — `feat(tend): a new build retires the old daemon instead of
  adopting it`. `wire_vocabulary::tend_build_id()` (OnceLock, panicking reader)
  + `BuildVerdict` on `SocketProbe::Connected` + the `ensure_action` table +
  `retire_daemon` + `libc` as a direct dependency. Also the registry-downgrade
  test below.

**Measured before/after on the TERM handler:** the pre-handler entrypoint,
spawned and TERMed, exited **143** and left **both** the socket and the pid lock
on disk. After: exit **0**, both unlinked. The bun test asserts exactly that.

**The `ensure_action` table as shipped** (`probe`, within-grace, replace-already-
attempted → action):

| probe | grace | attempted | action |
|---|---|---|---|
| `Connected(Match)` | any | any | Join (clears both flags) |
| `Connected(Mismatch)` | yes | — | Join (adopt) |
| `Connected(Mismatch)` | no | yes | Join (adopt) |
| `Connected(Mismatch)` | no | no | **Replace** |
| `Refused` | yes | — | WaitForSpawn |
| `Refused` | no | — | Spawn |
| `Ambiguous` | any | any | Fail |

Replace sets `replace_attempted`, retires, and falls into the existing Spawn
arm; a retire that answers false returns `Joined` — adopt-as-today. Only
`Connected(Match)` clears `last_spawn_attempt` and `replace_attempted`, because
clearing them on an adopted mismatch would make the next ensure retire again,
forever. The `EnsureState` mutex is held across the retirement on purpose: two
bootstraps racing would otherwise both signal the same pid, and the second would
be aiming at a number the kernel may already have reused.

**`retire_daemon`.** Reads `${socket}.lock` (the suffix, not
`with_extension`), strict-decodes `{version, pid, uid}` with
`deny_unknown_fields`, requires `version == 1 && pid > 0 && uid == getuid()`,
`SIGTERM`s, polls the health probe every 100 ms for 1.5 s, escalates to
`SIGKILL` for another 500 ms. **The socket is the verdict, not the process
table** — it returns true when nothing answers health there any more, false
while something does. Two `unsafe` calls (`kill`, `getuid`), adjacent, under one
comment. The pid-reuse window is documented on `daemon_lock_pid`: the daemon
unlinks its own lock in a finalizer (which is what `6a2cd29c` makes true on
TERM), `uid` must be ours, and the file is only read after a health probe
answered on the socket beside it.

**Homes are untouched behaviourally.** `home_ensure_action` matches
`Connected(_)`, so a home running another build still joins; retiring a process
on someone else's box through a tunnel is not this ticket's, and its fix is the
renderer's `home-daemon-outdated`. Pinned by a new test.

**Registry-downgrade check (ticket 06's comment).** Reproduced in
`src/session-registry.test.ts`: a registry carrying one record with a property
the reading build has never heard of fails `load` with `SessionRegistryError`
— **the whole file, not the one record**, so an older build loses sight of every
session including the ones it wrote itself. It then reports
`registry-unavailable` on `/v1/health`, which `has_valid_health_identity` still
accepts, so the shell joins it and Tend opens empty. Retirement is forward-only
by construction here: the shell only ever ends the daemon on the socket and then
starts its own, and never hands a registry to an older one.

**One thing the manual check needs to know:** `TEND_BUILD_ID` is still `0.1.0`
and has not moved since 06, so a pre-06 daemon and a post-06 shell both say
`0.1.0` and the verdict is `Match` — no retirement. That is the documented limit
of the fingerprint (`wire-vocabulary.ts`: two builds of the same version are
indistinguishable), not a defect introduced here, but it means the manual
install check only proves anything with the version **bumped**.

Gates: **849 bun / 0 fail** (was 847), `check-types` clean,
`build:sidecar` + `build` clean, **110 cargo / 0 fail** (was 101), no warnings in
either cargo profile.

Deviations from the spec, both deliberate:

1. **ESRCH is probe-gated rather than an unconditional true.** The spec says
   ESRCH ⇒ retired; shipped, it stops the escalation and then answers by the
   socket. A lock naming a dead pid beside a socket something else is answering
   is not a retirement, and returning true there would spawn a second daemon
   over a live one. In every case the spec describes the two agree.
2. **The `pid <= 0` rule is pinned one layer down**, on `daemon_lock_pid`
   rather than through `retire_daemon`. `kill(0, …)` signals this process's own
   group and `kill(-1, …)` reaches every process the user owns — a regression
   caught by an end-to-end test there would take the developer's session with
   it. Every other refusal (missing, unparseable, excess key, wrong version,
   wrong uid, string pid) is proven end to end through `retire_daemon`.

`mod wire_vocabulary` is no longer `#[cfg(test)]` — `tend_build_id` is read at
run time. Its three ratchet readers and their `include_str!`s are individually
gated instead, so the shipped shell carries one string and no tables.
