# Isolated macOS desktop preview

Use the harness as the supported entry. Do not open the inner `.app` directly:
without its seeded settings, native production defaults select daily contexts.
This is a controlled debug UI verification build, not release performance evidence.
It leaves `HOME`, the installed application, daily contexts and LaunchAgents alone.

From the repository root, build with the already cached toolchain (no GUI launch):

```sh
BUN_INSTALL_CACHE_DIR=/absolute/path/to/verified-bun-cache \
/opt/homebrew/bin/bun run tooling/verification/desktop-preview.ts build
```

Preview builds require macOS and the reviewed Bun 1.4.2 executable with PTY
support. The selected cache must contain the verified official Linux runtime
as `bun-linux-x64-baseline-v1.4.2`; without an override it defaults to
`~/.bun/install/cache`. Use a separate cache for this version to preserve older
runtime evidence. Verify the official release archive against its signed
checksum before placing the extracted executable in that cache. Bun 1.4.2
retains `baseline` as a compatibility alias for its x64 Nehalem/SSE4.2 binary
([upstream requirements](https://github.com/oven-sh/bun/blob/bun-v1.4.2/docs/installation.mdx)).

The preview keeps an exact runtime pin for reproducible QA. The general sidecar
build requires Bun 1.4.2 or newer: the former PTY-only check admitted runtimes
whose native WebSocket shutdown and callback retention failed verification.
Project dependencies and offline Cargo dependencies must already be installed.
The harness runs the existing mobile, sidecar and desktop pipelines,
then a debug-only Tauri app bundle with Cargo `--locked --offline`. Compiler
flags that could disable debug assertions are removed; production config is not edited.

After Tauri signing and bundle copying, build runs the **packaged daemon** from
`Contents/MacOS/tend-daemon` before recording final artifact hashes or reporting
success. This catches signing/FFI startup failures that source-Bun tests and
pre-sign compilation cannot catch. It verifies the daemon signature, records
its SHA-256 and signing metadata, and passes the Linux artifacts from that same
bundle. No app window opens for this check.

The gate prints a separate fresh `/private/tmp/tend-packaged-daemon-<random>`
evidence directory. Its state, empty contexts and temporary files are private
and canonical. The child receives only a fixed system PATH, its private TMPDIR,
and loopback gateway/relay settings; credential and runtime-preload environment
variables are not inherited. Local state is selected by the explicit private
socket path, without using the installed app's configuration.
The daemon also receives the harness PID through its existing supervisor flag,
so an abruptly lost harness does not intentionally leave a detached daemon.

Readiness requires HTTP 200 and a bounded ready-daemon identity response within
10 seconds. The gate then sends SIGTERM and joins the exact child and both output
pipes within 6 seconds. A forced SIGKILL fallback, nonzero exit, or leftover
socket/lock makes the check fail. `launch.json`, `process.json`, `stdout.log`,
`stderr.log` and `result.json` preserve evidence; startup errors remain visible
alongside cleanup errors. Each output log is capped at 1 MiB and overflow fails
the check while the pipe continues draining. Successful preview builds also
record the result in `packaged-daemon.json` under the preview root.

To repeat the gate against an already signed disposable bundle:

```sh
/opt/homebrew/bin/bun run tooling/verification/packaged-daemon.ts '/private/tmp/tend-preview-XXXXXX/Tend Preview.app'
```

`packaged-daemon.behavior.test.ts` uses explicit real child fixtures to prove
readiness, early SIGKILL, startup timeout, forced shutdown, nonzero exit and
leftover-lock handling. Those fixtures are lifecycle evidence, not proof of a
signed product executable; the build gate supplies the latter.

The command prints a fresh `/private/tmp/tend-preview-<random>` root. It creates:

- In that root: `contexts/` (empty, disposable), `state/` (private mode `0700`
  `XDG_STATE_HOME`), `tauri.preview.json`,
  `preview.json`, ownership/build/run records and logs, and `Tend Preview.app`.
- `~/Library/Application Support/dev.tend.qa.<8-hex>/`: a fresh private directory
  containing `.preview-owner.json` and `settings.json`. The settings name only
  the disposable contexts and start with System appearance. Native launch later
  stores its socket, lock, daemon state and board preferences here.
- Existing ignored build outputs: `apps/mobile/web/dist`, `apps/desktop/dist`,
  `native/tend-shell/binaries`, and `.cache/cargo` (including the debug bundle).

The app-data derivation matches Tauri 2.11.5 `path/desktop.rs`:
`app_config_dir = dirs::config_dir / identifier`, and
`app_local_data_dir = dirs::data_local_dir / identifier`; both dirs functions use
`~/Library/Application Support` on macOS. A short fresh identifier also separates
window-state and WebKit data and keeps the Unix socket under its 104-byte limit.
The debug `NativeState::refresh_launch_agent` returns Shell before any launchctl
or plist operation. The existing debug second-instance flag prevents handoff.

After review and once native UI verification is possible, use the printed root:

```sh
/opt/homebrew/bin/bun run tooling/verification/desktop-preview.ts start /private/tmp/tend-preview-XXXXXX
```

Start and cleanup share an exclusive `start.lock` admission file. Competing
operations refuse while start is validating, recording ownership or waiting for
its child to exit. If recording fails after spawn, start terminates and joins
that exact child before releasing admission.

Start rechecks identifier/profile, captured artifact hashes, ownership, seed,
context directory, the owned canonical private `state/` directory and process
state. Missing or invalid settings, escaped paths, symlinks, permissive state
permissions and running owners refuse launch. The app and its supervised daemon
receive `XDG_STATE_HOME=<preview-root>/state` even if the caller has a different
value; `HOME` remains unchanged. Authored context state under
`$XDG_STATE_HOME/tend/` therefore stays inside the disposable preview root.
The child uses only loopback gateway and relay addresses. No default relay is
contacted. Keep contexts disposable;
if needed, add only reviewed test fixtures beneath the printed `contexts/`.
Confirm bootstrap settings and socket match the manifest before driving UI.
Do not use directory completion or change settings to daily-driver paths.

Quit the application after verification: closing its window only hides it.
The harness waits for its process and records output. Then:

```sh
/opt/homebrew/bin/bun run tooling/verification/desktop-preview.ts cleanup /private/tmp/tend-preview-XXXXXX
```

Cleanup refuses live build/app/daemon PIDs or mismatched ownership. It never
kills a PID or calls launchctl. An admission file left by an abruptly terminated
harness is refused conservatively; review its ownership before any manual recovery.
Cleanup removes the exact owned app-data directory and private `state/`
directory, retaining the staged app, fixtures, manifest and evidence. Its
`cleanup.json` records both removed paths. After cleanup, start refuses the
missing seed; create a fresh build for another isolated instance. A version 1
manifest from before private state isolation cannot start with this harness;
cleanup still accepts it and records `stateHomeRemoved: null`. Existing preview
roots should be cleaned up, then rebuilt before another UI run.
The root and identifier-specific WebKit caches can be retained as evidence;
this command does not search for or delete system caches.

Focused proof (all app-data fixtures are under `/private/tmp`, never real Library):

```sh
/opt/homebrew/bin/bun test tooling/verification/desktop-preview.test.ts
```
