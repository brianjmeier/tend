# Install handover: installs that never block

Spec of the `install-handover` project. Tickets: `issues/01`–`07` (IH-01…IH-07). Environment, gates, traps and the build workflow: [`build-notes.md`](build-notes.md).
Status: approved by Brian 2026-10-08 (design v9 — v5 with Brian's decisions folded in (§5)
and six adversarial reviews applied). No open questions. Grounded in `claude/session-id-discoverability-44894b` (main
`b5b5c71a9`) and the installed app's logs (read-only).

## The decision

**Prepare everything in the background while the old version serves; cut
over on one press, in seconds; nothing else by hand.**

- *Prepare, silently*: the Rust updater (REL-04) checks, downloads and
  verifies a build from the endpoint its channel names; the shell extracts it
  beside the app, clones the current bundle for rollback, and the staged
  daemon dry-runs the state migration and refuses a build that is not newer.
  Nothing touches `/Applications` or the running daemon.
- *Cut over on `Refresh to install`*: the hold waits for the daemon to be idle
  (conversations and remote work), the bundle is swapped, the old daemon
  drains itself, launchd respawns the new one, and it serves in seconds
  because **the Mac daemon no longer waits for the devbox before serving**.
- Remote daemons keep D042's transaction; while a machine is `updating` its
  rows stay on the board frozen and read-only.
- A station version that builds activates on its own; one that does not
  keeps the running version and shows why. Trees a station carries reach its
  machine through the same transfer as its source, never overwriting what the
  machine changed.
- Rollback is one command and covers the devbox.

Scope: desktop app, Mac daemon, remote daemons, station code. Phone apps and
the relay (`0.0.1-alpha.67+fc89ef849`) are separate artifacts, unchanged.

## 0. Where the time goes, with evidence

**The Mac's 53–79 s** (alpha.78–.85 `starting`→`ready`; the remote boots the
same pass in 8 s; migration 9 ms; drains: alpha.83 1.04 s, alpha.84 136 ms,
alpha.85 dirty — `Shutdown did not finish cleanly`, exit 1, a deploy aborted
mid-flight). Every pre-serve await is local filesystem work
(`daemon-sidecar.ts:287` artifact capture, `:295` lock, `:316` rename
migration, `:320` writer, `:328` adapters, `:336-338` grants/accounts, `:366`
machine files, `:385` `bootReconcile`, `:400` publication authority, `:499`
`reconcileDaemonBeforeServing` = `pass("local")` + `remoteStations.ready()`,
which only *launches* connects (`remote-stations.ts:1295-1299`) + the zellij
alive sweep) except one: `:505` `await publicationRelay?.pollOnce()`.
`pollOnce` (`remote-source-publication-relay.ts:58-66`) awaits
`connectForMachine` = `supervisor.connect()` (`remote-stations.ts:1850-1854`)
= the provisioner's deploy (`remote-machine-supervisor.ts:203-225`): IAP SSH
master (`ConnectTimeout=30`), preflight (`machine-provisioner.ts:265-300`),
`converge` (`:1183-1185`), upload, stop, publish, start, health, forward,
RPCs. The relay loop exists only on the Mac (`daemon-sidecar.ts:476`).

Proof (alpha.82): Mac starts 22:52:18.951; the remote's own log, carried as a
tail in the Mac log, shows SIGTERM 22:53:06.280, `exiting 0` 22:53:08.982,
restart 22:53:17.469, ready 22:53:25.267; Mac `ready` 22:53:35.228. The
alpha.78/.79 windows are filled with `deploying the daemon to dev-brian
failed` retries inside the same wait.

**The devbox's ~150 s** (alpha.83: Mac SIGTERM 13:47:12.974 → ready 13:48:33
→ `agentInfo … connection was closed` 13:48:35/45/51 → `station
reconciliation failed` + `relay recovered after 5 failed passes` 13:49:40;
alpha.85 148 s), in three parts:

1. *Pre-ready deploy ~48 s*: master + preflight + upload. **The old remote
   daemon serves throughout** (D042 stages before it stops the unit); the new
   Mac just cannot read it (`daemon-channel-client.ts:975-978` refuses
   `remote-older`), and today the Mac is blank anyway.
2. *Remote restart ~19 s*: stop → publish → start → ready (above).
3. *Post-ready re-sync ~70 s*: the owner re-publishes every declaration
   (`remote-stations.ts:1202-1210, 1537-1543`), uploading the whole tree of
   each station whose digest the host lacks (a setup mirror changes every
   station) over the one IAP master; the relay is refused meanwhile
   (`admittedOperations !== 0`, `:1891`). Remote actions throw
   `MachineUnavailable` (`remote-routing.ts:352-358`); a remote conversation
   stream proxies to nothing (`daemon-server.ts:1405-1415`) and its reader
   retries on the 250 ms → 15 s ladder, lost banner on the seventh miss
   (architecture §6). `host.sync` channel timeouts (5 in the current log)
   and the forward retired on a missed probe (`14:07:12`) are the known IAP
   saturation (memory `tend-iap-forward-stalls-handoff`), a defect beside
   this design.

What this design does: (1) stops blocking the Mac (S1); (2) stays — one
systemd unit (D028), ~20 s; (1)+(2)+(3) are *shown*: the machine's last
snapshot stays frozen and read-only while `updating` (S5); (3) is measured by
S1's stamps first. An install without a station change uploads nothing
(digests held in `hosted-staging`, `remote-hosting.ts:447`). Pre-staging the
devbox from the prepare step is **deferred**: a live control socket is
`machineUnavailable` and a mid-redial one would be stolen
(`machine-ssh.ts:501, 790-796`), and uploads run inside the remote-side
provision lock (`machine-provisioner.ts:1629-1641, 2281`; 50 attempts); if
part 3 measures as the bulk and the IAP defect is fixed, revisit with a
per-build staging directory outside the lock (`MAKE_ARTIFACT_STAGE`/`UPLOAD_FILE`,
`:705-719`; GC keeps active + 2, `:681-683`).

Pins are not the minute (one pin exists; pins cover only local un-owned
stations with a view, `station-hosting.ts:1940-1957, 1278-1281`).

## 1. Today, grounded (the rest)

| Friction | Where |
| --- | --- |
| Hand-script install; the updater is unreachable | `~/dev/tend/.cache/install-alpha84.sh`. The Rust updater stages, verifies and swaps (`updates.rs:128-215`); `Update::download` verifies minisign before returning bytes (plugin `updater.rs:740`); macOS `install_inner` (`:1288-1373`) extracts to a TempDir, moves the old bundle to another, swaps, deletes both; same mount required (`:1117`). `check()` offers a release only when `release.version > current` by SemVer, metadata ignored (`:576-578`; `version_comparator` hook `:211`); the endpoint loop stops at the first parseable manifest (`:544-546`). `endpoints: []` (`tauri.conf.json:47`); `http` needs `dangerousInsecureTransportProtocol` (`config.rs:143-172`); no `file://`. |
| Same-version re-swap gives no handover | `daemon.rs:159-160` string-compares; `relateBuilds` ignores `+metadata` (`build-version.ts:13-14, 55-78`); `isBuildIdentity` ≤ 64 (`wire-vocabulary.ts:120-124`); the shell reads `TEND_BUILD_ID` out of TS source text (`wire_vocabulary.rs:46-70`); `release.ts:129` matches the literal; the relay appends `+<stamp>` (`relay-core.ts:45-49`); `tauri:build` is three processes (`package.json:38`). |
| Mixed versions refuse the stream | Exact-key decoders (`wire-vocabulary.ts:86-91`; `board-stream.ts:191-203, 430-432, 474`); `daemon_identity.rs:22,41` `deny_unknown_fields`. |
| State migration is one-way; rollback by hand | Every save stamps the writer build (`state-writer.ts:109`, `state-document-store.ts:79-85`); restore refuses a newer writer regardless of schema (`state-document-version.ts:478-487`); the store throws and never consults older generations (`store:131-134`, deliberately); `openStateDocumentFile` drops `writtenBy` (`:88-95, 160-166`); first commits land before `ready` (`daemon-sidecar.ts:316, 385, 757`). |
| Remote re-provision is invisible | Frame today: `Uploading the Tend daemon to dev-brian…` (`snapshot-merge.ts:196-199`); no `updating` kind (`packages/protocol/src/connection-state.ts:17-23`). |
| Stations wait for a press | `readyToRun` (`station-hosting.ts:1454-1461`) runs a ready version only with nothing active or as the reload target — every source edit waits, Desk editor saves included; `pendingVersion` (`:1633-1637`) until `host.reload` (`:3705-3780`). A version that fails to evaluate leaves the running one standing (`:1246-1256`, frame `:1538-1552`); REL-06 replaces a failing running version (`:2182-2210`). Remote owner activates only with nothing active or a receipt to recover (`remote-stations.ts:1573-1603`). |
| `ssh … git pull` on the devbox | Station source rides `host.sync` (`remote-stations.ts:1537-1543`, bounds 4,096 files / 64 MiB `station-discovery.ts:278-279`); the host already keeps a per-file manifest `{path, byteLength, sha256}` for each synced tree (`StationLoadManifest`, `handle.ts:514-517`; `.tend-host.json`, `remote-hosting.ts:28-33, 100`). The pull was for the checkout Pi reads, which no station carries. |
| The hold is a 30 s refusal and "postponed" means press again | `prepareUpdate` takes the lease before the settle loop (`conversation-host.ts:1088-1092`); sends refused meanwhile (`:1076-1078`); gives up at 30 s (`:1093-1096`); the shell reads one 43-byte line under a 35 s timeout (`updates.rs:41, 62-77`); the route 403s any query (`daemon-server.ts:1286-1288`) and awaits `prepare` before any stream exists (`:1294-1297`); `updater.rs:336-347` records the message and returns `Err`. "Idle" counts conversations only (`conversation-host.ts:1079-1082`); recent SIGTERMs aborted remote work (13:47:13, 14:01:17 `host.sync aborted`; 14:45:08 a deploy → exit 1); a deploy is uninterruptible (`machine-provisioner.ts:3376`). |
| Conversations rest across a restart, and come back | `restedByDaemon` + `interruptedTurn` (`conversation-host.ts:4165-4185`); boot revives that set (`boot-revive.ts:10-17`, `daemon-sidecar.ts:757`). |

## 2. Mechanism

### 2.1 Serve before the devbox (S1)

Do not await `publicationRelay.pollOnce()` at `daemon-sidecar.ts:505`;
`start()` (`:506`) runs the same pass on its loop. One line, no new
concurrency. Caveat: owner registration on each remote
(`remote-source-publication-relay.ts:72-74`) moves to the first loop pass, so
for those seconds a hosted agent's `stations.load` answers `pending; retry
the same request id` (`:245-249`). Add one boot line per phase with elapsed
ms, and one line per remote re-sync phase (deploy, restart, each station's
sync/activate with bytes). **Unmeasured until S1 ships.**

### 2.2 One identity: `TEND_BUILD_ID = <version>+<source digest>[.<relay>]` (S2)

- One **source digest**, computed once by `tooling/build/build-id.ts`: `git
  write-tree` against a temporary index of the working tree with a pathspec
  excluding `.cache`, `dist`, `binaries`, `.scratch` + `bun.lock` +
  `Bun.version` + `rustc --version`, 12 hex. `build-id.ts` is the **one
  wrapper** running `build:mobile`, `build:sidecar`, `tauri build` with
  `TEND_BUILD_METADATA` exported to all three (a skewed sidecar is a
  permanent `Mismatch` retire loop, `daemon.rs:62-70, 159-160`). Consumers:
  `build-sidecar.ts` (`--define`), both Vite configs (no `define` today),
  `build.rs` (`env!` + `cargo:rerun-if-env-changed`) replacing
  `wire_vocabulary.rs:46-70`. `wire-contracts.test.ts` and `release.ts:129`
  compare the version part.
- Relay stamp becomes `+<digest>.<stamp>` (one `+`), capped so the id ≤ 64.
- The rule, once: **exact string for in-bundle pairs** (shell↔daemon
  `daemon.rs:160`, desktop renderer↔daemon `board-stream.ts:474`);
  **`relateBuilds` `same` on the version part across devices** (phone — its
  renderer is embedded with its own stamp, `build.rs embed_mobile_app`;
  Mac↔remote already).
- The digest names the gate receipt; editing between test and build refuses
  the publish — the point.
- **The alpha bump stays mandatory**: the plugin offers only a SemVer-newer
  version (`updater.rs:576-578`). `latest.json` carries the full build id in
  `notes`; the shell's `version_comparator` (`:211`) refuses a manifest whose
  full id is not `relateBuilds`-newer than the running one.

### 2.3 One installer: the Rust updater, by channel (S3)

REL-04 stands — driven from Rust, no JS updater, no daemon verb, **no runtime
setting**: the endpoint list is a build-channel property passed as `--config`
by the build wrapper.

| Channel | `plugins.updater.endpoints` | Who builds | Signature |
| --- | --- | --- | --- |
| `dev` (Brian's daily driver, now) | `["http://127.0.0.1:5198/latest.json"]` + `dangerousInsecureTransportProtocol: true` | `bun run release:local` | `~/.tauri/tend.key` (the committed pubkey, `tauri.conf.json:45`) |
| `release` (when the repo is public / OTA ships) | `["https://github.com/brianjmeier/tend/releases/download/updates/latest.json"]` | `release.ts build` in CI (`release.ts:83`) | the same key from Actions secrets (`docs/releases.md`) |

What changes when the repo goes public: `release.ts` passes the GitHub
endpoint in its `--config` (it already turns `createUpdaterArtifacts` on),
the `updates` rolling release is created once by hand (`docs/releases.md`
step 4), and Brian's own machine switches channel only by installing a
`release`-channel build. Nothing else moves: `latest.json` shape,
`version_comparator`, stage, hold, cutover and rollback are identical on both
channels; a `dev` build never consults GitHub, so a stale local manifest or a
stopped local agent can never let a release replace it.

- **One command, `bun run release:local`** (`tooling/release/local-channel.ts`):
  `bun install --frozen-lockfile` → digest → tests (changed-roots shards +
  `test:gate` by default; `--full`; `--untested` writes a receipt marked so;
  Bun ≥ 1.4.2 resolved explicitly, `test-shards.ts:208-211`; `TEND_CHROMIUM`
  named, `wry-main-frame.gate.ts:116`) → receipt → build through
  `build-id.ts` with `createUpdaterArtifacts` and the `dev` endpoint config →
  write `~/dev/tend/.cache/updates/{latest.json, .app.tar.gz, .sig}` if the
  receipt matches the built digest. The three version files stay a hand
  edit; the wrapper refuses a version already published.
- **Serving**: `bun run updates:serve --install` writes a tooling-owned
  LaunchAgent (`dev.michiadas.tend.local-updates`) on `127.0.0.1:5198`;
  one-time, dev machine only.

**The install flow, as decided.** Automatic and silent up to the press:

1. **Check** every ten minutes and on wake (`native_update_check`,
   `updates.rs:266`), and at once after `release:local` publishes (the wrapper
   pokes the shell's socket).
2. **Download** and verify (plugin, minisign).
3. **Stage** (new shell step; nothing touches `/Applications` or the
   daemon): the download writes to `<state>/installs/staged/<build id>/`
   instead of holding 189 MB in memory (`updater.rs:306-309`), and the
   owner gains a `Staged{ build_id, path }` phase that `check()` preserves
   — today `check()` clears the artifact and resets to `Checking` whatever
   the phase (`:202-209`), which would discard a staged build every ten
   minutes; a staged build is replaced only by one `relateBuilds` says is
   newer. Then: extract (`flate2`/`tar` direct deps); clone the current
   bundle to `<state>/installs/previous/Tend.app` with `clonefile(2)`; run
   the staged `tend-daemon --build-id` and refuse unless newer than the
   running daemon (the signature covers the artifact, not the manifest);
   run `tend-daemon --prepare` (2.4) with `PATH = DAEMON_PATH`
   (`daemon.rs:25-26, 249`), 10-minute bound. A failure is the only thing
   that speaks before the press: `Could not prepare alpha.86: <sentence>`
   with Retry.
4. **Ready**: the row appears — `alpha.86 ready` with the button **Refresh
   to install** (glyph `refresh`; every button here carries one, kit `Press`
   takes `icon`, `primitives.tsx:215`). It shows in a **persistent** slot:
   the board's status line beside the connection word (today's `daemon
   restarted` is a transient `Banner`, `Shell.tsx:1806-1815`, not that slot)
   and the Settings row, which names the build id and the test state as a
   word — `alpha.86 ready, untested` when the receipt says so. The person
   decides when; the old version keeps serving indefinitely.
5. **Press** → the waiting hold (`hold-when-idle`, below) → the row reads
   `alpha.86 waits: 1 conversation, dev-brian syncing` with **Switch now**
   (glyph `bolt`) → when idle, the lease is taken, `--prepare` is **re-run
   inside the hold** (9 ms; the stage-time run is early warning, the live
   document has moved since), then `artifact.install` swaps the bundle (the
   plugin's own extract + rename; the staged tree is removed after),
   `commit_install`, `request_restart`. The swap happens only now, because
   after it the old daemon's `process.execPath`
   (`station-discovery-worker-client.ts:52-54`) and `Resources`
   (`machine-provisioner.ts:1905+`) point at the new build: while a lease
   stands, hosting refuses reloads and skips polls and the provisioner
   refuses deployments (`updates.leaseOpen()`, new).
6. **Cutover**: commit → hold closes → the old daemon drains itself
   (`daemon-server.ts:1308-1312` → `daemon-sidecar.ts:711-714`; 0.1–1 s
   observed, a live agent adds 2 s + 3 s, `conversation-host.ts:4151`);
   the relaunched shell's `Mismatch` retire (`daemon.rs:62-70`, 6 s grace
   `:271`) is the fallback. launchd `KeepAlive` respawns from the stable
   plist path (`launch_agent.rs:40-52`); 2.1 makes the boot short. The
   remote re-provisions on its own after that (2.6).

**The waiting hold.** New route `GET /v1/update/hold-when-idle` (no query;
the existing route keeps its 403) streams at once: `waiting <conversations>
<remote operations> <deploy|none>` every 5 s as keepalive, then `ready
<lease>` when idle — the lease is taken *after* the wait
(`conversation-host.ts:1088`), so nobody's send is refused while waiting.
**Idle is one predicate in the sidecar**: conversations idle
(`activeForUpdate`, `:1079-1082`) AND no admitted remote operation
(`remote-stations.ts:1891`) AND no deploy in flight
(`machine-provisioner.ts:3370`); it also backs `updates.leaseOpen()`. The
shell reads chunked lines until `ready` (`updates.rs:62-77` becomes a line
parser; 15 s keepalive timeout); EOF before `ready` is a re-check;
`updater.rs:336-347` gets a `Waiting` phase. **Switch now** is the forced
hold (`prepareForcedUpdate`), which today is wired only on remote daemons
(`daemon-sidecar.ts:710`, `machineId === "local"` omits it; the Mac's
`/v1/update/force-hold` answers `Updates are unavailable`,
`daemon-server.ts:1293`) — S3 wires it on the Mac. A forced hold still cannot
interrupt a deploy in flight (`Effect.uninterruptible`,
`machine-provisioner.ts:3376`); the row says `waiting for dev-brian's
deploy` until it settles.

**What a restart loses**: unsaved Desk editor buffers, an in-flight
`machines.upload` (`procedures.ts:725-731`), any `tend/terminals` child a
station command is running (`terminals.ts:79-83`). Composer drafts survive
(`sessions.draft`); conversations rest and revive; terminals survive.

### 2.4 Prepare: dry-run the Mac migration (S7)

`tend-daemon --prepare` is its own entry (`bootstrap/daemon-prepare.ts`),
dispatched before the lock (`:295`), rename migration (`:316`) and artifact
capture (`:287`): copy `state-document.json` to a private temp,
`restoreStateDocument` it, exit 0; a refusing rung exits 1 with the sentence
and the build is never offered. Only the Mac's document is dry-run; the
remote's migration is covered by D042's predecessor retention and its own
`.before-` slot. `--build-id` prints the id for the stage guard.

### 2.5 Point of no return and rollback, both machines (S7)

Every daemon's store keeps `state-document.json.before-<writtenBy>` taken
**from the raw bytes at open when the file's `writtenBy` differs from this
build** (plumb `writtenBy` out of `restoreStateDocument` into
`openStateDocumentFile`, `:88-95, 160-166`) — before any first commit; own
inode; older `.before-*` slots deleted when a new one is taken. The store's
refusal of a newer writer stays (`:131-134`): rollback is explicit.

`tend rollback`, in order: `launchctl bootout` and wait until `launchctl
print` no longer lists the job; set `state-document.json.1-3` aside and
rename the `.before-` slot over the document (the newer file aside as
`.rolled-back-<build id>`); move `installs/previous/Tend.app` back by path
(never `open -b`); for every machine in `remote-station-ownership-v1.json`
whose last `hello` build is newer than the target, write the downgrade choice
equal to that remote's **current** build id (`remote-downgrade-choice.ts:15`;
`chosen === remoteBuildId`, `machine-provisioner.ts:1197`); `bootstrap`,
relaunch. The rolled-back Mac converges each chosen remote (`:1197-1215`);
the downgrade transaction, under the lock and before starting the old
generation (`retireHeldDaemon` path, `:2286-2320`), restores exactly
`.before-<writtenBy of the remote's current document>` and sets its
generations aside — only when that `writtenBy` is newer than the target
(idempotent; no slot = no-op). Edges: the choice is consumed before
converging (`:1197-1212`), so a failed downgrade spends it and a second
`tend rollback` rewrites it; an unreachable remote keeps its choice. The
command says what is lost before it acts. No automatic rollback:
`daemon-crashed` names the log and the row says `alpha.85 is kept: tend
rollback`. Disk: current + staged ≈ 2 × 189 MB at peak.

### 2.6 Remote daemons: D042, one state, frozen rows (S5)

`connection-state.ts` gains `updating{ from, to }`, set from the provisioner's
`converge` judgment and **cleared when the last owned station on that
machine has activated**. While `updating`, `SnapshotMerger` keeps the
machine's **last snapshot frozen and read-only** — rows and cards stay,
actions refuse with `dev-brian is updating to alpha.86`, no `remote-older`
refusal shows; the new Mac daemon restores that last snapshot from the
ownership ledger's retained bytes until the first fresh one. Words:
`dev-brian · updating to alpha.86`, then `dev-brian · alpha.86 · loading 3
of 7 stations`. The Mac never waits for any of it.

### 2.7 Stations: a version that builds activates (S6, decided)

`readyToRun` (`station-hosting.ts:1454-1461`) only *selects*; replacing a
standing activation is the reload body (`:3705-3790`): `admitReload`
(`:2165-2174`, re-discovers the directory), the duplicate-claim check
(`contested(collectClaims())`, `:3712`, `:1434-1438`), `publishWorld` with
one `reloadTarget`, `persistActivatedPins` (`:3716`), `recordReload`
(`:3783`). So S6 is one function, `activateWhenQuiet(state)`, that runs that
body for a directory whose `ready` differs from its `activation` after a
**2 s quiet window** since the last change; REL-06's
`reloadFailingRunningVersions` (`:2182-2210`) is subsumed and deleted (it
would otherwise race). The History entry is authored by the station
(`Reloaded on its own`, REL-06's words) and carries the file delta
(`StationChangeFiles`, `handle.ts:552`) — an on-disk edit now runs code
within seconds, so the record of *what* ran is the gate that remains. A
contested id refuses with `duplicateStationMessage` as a reload does.

"Builds" is `evaluate` (`:1211-1256`) plus the view build. Today a view
build failure with a standing activation sets `state.viewFailed`, records a
failed view entry and never sets `state.ready` (`:2495-2516`), narrated at
`:1584-1585` — a silently never-activating version. S6 makes it `ready`
with `view: failed` so the reload runs and the frame says `reload-failing:
<the view's failure>`; a `tend.station.ts` that fails to evaluate keeps the
running version standing (`:1246-1256`, `:1538-1552`) — unchanged.

**Hot swap without cutting in-flight work.** `commit()` retires the current
activation *before* installing the next (`:766-771`), so an action mid-flight
gets `retiredActivationError` (`station-activation.ts:55`); S6 uses the
existing `startNext`/`drainPrevious` pair (`:779-791`) — install, then drain
the previous — and `pruneViewHistory` (`:1375-1382`) keeps the previous
fingerprint until the drain ends, so an open desk's `/v1/views/<id>/<fp>`
does not 404 before the renderer remounts on the new `view.fingerprint`
(verify the remount in `RegionView.tsx` in S6). The replaced loop finishes
its in-flight run; sessions keep their station id.

`pendingVersion` leaves `:1633-1637`, the wire decoders, `SettingsPage.tsx`
(`:106, 633-645`) and the CLI; `host.reload` stays as the retry a
`reload-failing` station offers. Remote: the owner calls `host.activate`
whenever `sync.activeFingerprint !== input.fingerprint`
(`remote-stations.ts:1603`; `remote-hosting.ts:1099` stops consulting a
pending record). The hosting daemon runs no quiet window of its own: a synced
version activates when the owner asks. A version that machine refused to start
wears `reload-failing` and is not asked again until a newer version, a move to
another machine, or Reload.
The Workers land flow already activates at land (`installingReservedSource`,
`:2861`), so nothing there changes.

### 2.8 Carried trees: Tend copies the setup over (S8, decided)

**Declaration.** `StationConfig` (`packages/tend/src/station-config.ts:12-60`)
gains one section beside `machine`:

```ts
carries?: readonly { readonly from: string; readonly slot: string }[]
```

`from` is an absolute path, or one relative to the stations root, on the
owner. `slot` is a **name**, not a path (decided): the carried copy is
config, so it lands inside Tend's own state on the station's machine at
`<remote state>/carried/<station>/<slot>/` — the remote state directory is
`~/.local/share/dev.michiadas.tend/state` (`remote-daemon-plan.ts:62, 80`),
beside `hosted-stations` (`:89`) and `hosted-staging` (`remote-hosting.ts:447`).
Nothing outside that directory is ever written, so the devbox's own
`~/dev/ai-sharing` checkout is never touched and the carried copy is not a
repository; the Mac's checkout stays the only one. The machine's dotfile
links (`~/.pi`, `~/.claude`) point at the carried copy; **the setup's own
`.tend-carry` `run:` step sets them** (`ln -sfn "$TEND_CARRY_SLOT/pi"
~/.pi`, idempotent, every apply; the host passes the slot's absolute path as
`TEND_CARRY_SLOT`), so no link target or setup name enters core. The pair
lives in the carrying station's `settings.json` (decided): the station's
`settings` schema (`station-config.ts:26`) names them and its code passes
them to `carries`; a settings save re-declares like any other settings
change. A `local` station with `carries` is refused at `defineStation`
(nothing to carry to); two stations naming one slot are refused as a
duplicate claim.

**The owner-side fence.** `settings.json` lives in the station directory
and rides every replace (`station-hosting.ts:1218`, sits out of the
fingerprint `station-discovery.ts:56-57`), so a landed station change could
set `from: ~/.ssh` and, with S6, carry it — and a carry-back could then
write there. Today's fence is the load authority (`station-load.ts:233`) and
a destination under the stations root only (`:271-282`). So: `from` must
resolve under one of the **daemon's `carryRoots`** (daemon `settings.json`,
the one Tend owns; never a station's), refused at `evaluate` otherwise with
`carry-refused: <from> is outside the carry roots`; a change to `carries`
surfaces as its own frame for one pass (`carry-declared: <from> → <slot>,
2,950 files`) rather than silently activating; the *Allow replace* card and
the History entry name the resolved `from`, the file count and the delta.
Brian's setup root is one `carryRoots` entry. **The slot simplifies the
remote half of the fence**: a carry can only ever write under
`<state>/carried/<station>/<slot>/`, a directory the hosting daemon owns, so
the remote needs no allow-list of its own — only the owner-side `carryRoots`
on `from` remains, and the `run:` step is the one place a carry touches
anything else, under the station's machine terminal like any station
command.

**Collection and bounds.** The tree is **what the manifest lists**, not
"everything minus dot-names": a `.tend-carry` file at `from` names the
subtrees and files to copy (gitignore syntax, allow-list; dot-names allowed
when listed; `!` excludes within a listed subtree). Measured on
`~/dev/ai-sharing`: everything minus `.git`/`node_modules` is 31,151 files /
3,282 MiB; minus dot-directories 3,671 / 29.5 MiB (90 % of the 4,096 bound,
`station-discovery.ts:278-279`); `brian-setup/` alone 2,950 / 23.4 MiB — and
the Mac's `~/.claude` is a symlink into `brian-setup/claude-code/.claude/`,
which holds ~3 GB of runtime state (`projects/`, `history.jsonl`, oauth
locks) beside the config that must travel, so an exclusion by dot-name both
drops what is needed and cannot be lifted wholesale. The manifest is the
setup's to write (e.g. `pi/`, `claude-code/.claude/CLAUDE.md`,
`claude-code/.claude/skills/`, `tend/`, `scripts/`, `!**/node_modules/`).
Symlinks are **skipped and surfaced** (`carry-skipped: 4 symlinks`), not
fatal — today one symlink fails the whole station transfer
(`transferChanged`, `:312-327`). Executable bits are carried (the host
writes `0o600`, `remote-hosting.ts:954`; `brian-setup/scripts/*`,
`pi/agent/bin/*` need `+x`). Bounds stay 4,096 files / 64 MiB per tree;
over bounds wears `carry-refused` with the count; the station still
activates. `node_modules` never travel: a `.tend-carry` may name a
**post-apply command** (`run: bun install --frozen-lockfile` in listed
directories) that the host runs through the station's machine terminal
after a carry that changed a lockfile, surfaced as a frame on failure.

**Fingerprinting cost.** Discovery reads and hashes every byte of every
tree it fingerprints on every 500 ms poll (`station-discovery.ts:196-200`,
`station-hosting.ts:546`) — for a 29.5 MiB carried tree that is ~60 MiB/s
of continuous reads. Carried trees are fingerprinted by `lstat` (size,
mtime, inode) per poll and hashed only when that changes; the hash is what
travels. The tree's digest joins the station's declaration
(`remote-stations.ts` `publish`), so a change re-syncs like a source change;
activation is the first carry.

**Transfer.** The same `host.sync` (`remote-stations.ts:1537-1543`) with a
second payload kind `carry { slot, files }` staged under
`hosted-staging/<digest>` (`remote-hosting.ts:447`; the 4,096 / 64 MiB bound
at `:545` is per generation, so a station and its carry are two
generations); a tree the host holds is never re-uploaded; applied at
`host.activate` after the station's generation promotes.

**Applying, never silently overwriting.** The host keeps a ledger per
slot: `<state>/carried/<station>/<slot>.ledger.json` =
`StationLoadManifest` (`handle.ts:514-517`) of what it last wrote. For each
file, `last` = ledger entry, `now` = the file's current digest on disk:

| on disk | ledger | action |
| --- | --- | --- |
| absent | — | write |
| `now == last` | present | write (ours to change) |
| `now == carried` | any | nothing |
| `now != last`, or no entry and `now != carried` | — | **leave alone; surface** |

Deletions: a ledger path absent from the carry is removed only when `now ==
last`. Files in neither the carry nor the ledger are never touched. Each
write is hash → write temp → `renameat2`-style exchange guarded by
re-`lstat` of the target (same inode and mtime as hashed, else treated as
changed and surfaced — the TOCTOU window becomes a surfaced conflict, never
a silent overwrite). The ledger is a **per-file append journal** written
before each rename and compacted after the last, so a crash leaves no false
conflicts. During an apply the machine's setup is briefly mixed-version; the
apply is ordered files-then-manifest-named-entry-points so a half-applied
tree is still the old entry points. A carry is partial by design: every file
that may be written is, and the conflicts are reported together.

**Surfacing.** The activate receipt carries the conflict list; hosting
narrates `carry-conflict` on the station's frame — `2 files changed on
dev-brian: lessons.md, skills/foo.md` — and opens one request
(`station-requests.ts`, kind `carry-conflict`, input = the paths and both
digests) from the station to the station the setup names for it (Workers in
Brian's). A conflict never blocks the station's own activation or the other
files.

**Back to the Mac: the station update tool (decided).** The machine's
changes travel back the way a station change does today. The tool is
`stations.load` (`handle.ts:584-593`): `source: { machine, directory,
expectedManifest }`, `operation: { kind: "replace", expectedStationId,
expectedSourceDigest }`, `change: { subject, body }`; from a devbox it rides
the publication relay the owner already polls; the owner preflights the
digest (`station-load.ts:271-282`), writes the tree, records the change in
the station's History (`station-change-log.ts`), and the Worker's card holds
the one press — *Allow replace · Refuse* (ADR 2026-09-16). What already
happens, applied to a carried tree:

- *Who proposes.* The `carry-conflict` request wakes a Worker on the
  machine (Workers' existing `stationSource` / `replaceStation` /
  `landReplacement` verbs, `examples/stations/brian/lib/replacement-verbs.ts:3`).
  It reads both sides — the carried bytes are in the staged generation, the
  machine's in the slot — merges in the slot, and calls `stations.load` with
  `source: { machine: <its machine>, directory: <slot path>/<subtree> }`,
  `operation: { kind: "replace", expectedStationId, expectedSourceDigest:
  <the carry digest the machine last received> }` and a `change` message
  naming the files. The proposal is the whole carried set (a replace is a
  closed set of bytes under one digest), collected with the carry's own
  filter (`.git/`, dot-directories, `.tend-carry-ignore` excluded — a
  published tree must be dot-file free, `handle.ts:677`).
- *Who presses.* Brian, once, on the Worker's card: *Allow replace*. The
  owner then writes the files into `from` on the Mac — the checkout is
  dirty, nothing commits, exactly as a station landing today (memory
  `tend-replacement-review-route`); History gets the entry with the Worker's
  message. The next hosting poll sees the tree digest moved, carries it, and
  the machine sees `now == carried` for the files it wrote.
- *True conflict (the Mac also changed the file).* The tool's own rule: the
  owner's preflight refuses a replace whose `expectedSourceDigest` is not
  the tree's current digest (`station-load.ts:239-243, 271-282`); the Worker
  hears the refusal, re-reads the Mac's tree (the next carry brings it,
  leaving the machine-changed files alone again), merges, and re-proposes
  against the new digest. No second conflict mechanism.

*The smallest generalization the tool needs* — the one place "like it
already happens" is not literally true: a replace today lands only into
`<stationsRoot>/<destinationName>` (`station-load.ts:282` `destinationRoot:
{ directory: stationsRoot }`, `:147`), and its source snapshot is collected
with the station-source filter. So `operation` gains a destination for a
carried tree — `{ kind: "replace", expectedStationId, expectedSourceDigest,
carried: { slot, path } }` — the owner's destination root is the station's
`from` for that slot, the snapshot filter is the carry's, and **`path`
scopes the replace to one listed subtree** (decided: the listed subtree
containing the changed files, one per proposal — `pi/agent/`, say) with that
subtree's digest as `expectedSourceDigest`: a one-line `lessons.md` change
otherwise travels as the whole 24–30 MiB tree twice over the one IAP master,
and the relay's RPC replies cap at 128 KiB
(`remote-source-publication-relay.ts:70`) while loads are capacity-bounded
(`station-load.ts:285`). Subtree digests are already computed for the carry
manifest. Authority, relay, approval, History, refusal words: unchanged. No
setup name enters core: `slot` and `path` are whatever the station declared.

**Per-file cost.** The ledger digest is the same `sha256` the host already
computes for every synced file; the only new disk work is hashing the
destination files on apply.

### 2.9 What the person sees

One persistent board status slot and one Settings row. States: `alpha.86
ready` · `alpha.86 ready, untested` · `alpha.86 waits: 1 conversation,
dev-brian syncing` · `Switching to alpha.86` · `dev-brian · updating to
alpha.86` · `dev-brian · alpha.86 · loading 3 of 7 stations` · `Could not
prepare alpha.86: <sentence>` · `alpha.85 is kept: tend rollback`. Buttons,
each with a glyph (`Press` `icon`): **Refresh to install** (`refresh`),
**Switch now** (`bolt`), **Retry** (`refresh`), **Allow replace** (`check`) /
**Refuse** (`x`). Station frames: `reload-failing: <why>`, `carry-declared:
<from> → <slot>, 2,950 files`, `carry-refused: <why>`, `carry-skipped: 4
symlinks`, `carry-conflict: 2 files changed on dev-brian`. Each is a `tend
update status` / `tend board` line and a Tend MCP read.

## 3. What Brian waits for, and does, by slice

| After | Hands | Mac serves nothing | Devbox |
| --- | --- | --- | --- |
| today | script, quit, relaunch, Reload × N, `ssh` pull | 53–79 s measured | rows gone ~150 s |
| S1 | same | drain (0.1–1 s) + boot, unmeasured (remote's 8 s comparable) | same, Mac usable; re-sync measured |
| S2 | same, same-version rebuilds hand over | same | same |
| S7 | `tend rollback` covers both machines | same | same |
| S3 | `bun run release:local`; press `Refresh to install` when he likes | same | same |
| S5 | same | same | rows frozen read-only ~70–150 s, named |
| S6 | no Reloads, local or remote | same | same |
| S8 | no `ssh`; a machine-changed file comes back as a station update, one press | same | same |

Residual hand steps after all slices: edit the three version files, run one
command, press `Refresh to install`, `tend rollback` when needed, press *Allow replace* when the devbox changed a
carried file.

## 4. Slices

**S1 — Serve before the devbox + phase stamps.** `daemon-sidecar.ts:505`,
`:287-500`, `remote-stations.ts` / `machine-provisioner.ts` (re-sync phases).
Ends the Mac's minute. Hours.

**S2 — Build id carries the source digest.** `tooling/build/build-id.ts`,
`build-sidecar.ts`, both Vite configs, `build.rs` + `wire_vocabulary.rs:46-70`,
`wire-vocabulary.ts:118`, `relay-core.ts:45-49`, `wire-contracts.test.ts`,
`release.ts:129`, phone client port. Ends `launchctl kickstart -k`. One day.

**S7 — `--prepare`, `--build-id`, the `.before-` slot, `tend rollback`.**
`bootstrap/daemon-prepare.ts`, `state-document-store.ts:88-166`,
`state-document-version.ts` (export `writtenBy`), `machine-provisioner.ts:2286-2320`,
`apps/cli` `rollback`. Two days. Ships before S3.

**S3 — The updater by channel, `Refresh to install`.** `tooling/release/local-channel.ts`
(`release:local`, `updates:serve --install`, the per-channel `--config`),
`release.ts` (release channel config), `package.json`, `updates.rs` (download
to disk, `stage`, clone, guard, silent phases, waiting-hold line parser,
timed check, `version_comparator`, re-run `--prepare` in the hold),
`updater.rs:202-209, 306-351` (`Staged` phase preserved across `check()`,
`Waiting`), `daemon-server.ts` (`hold-when-idle`) + `conversation-host.ts:1083-1103`
+ the sidecar's idle predicate (`updates.leaseOpen()`) + `daemon-sidecar.ts:710`
(forced hold on the Mac), `station-hosting.ts` + `machine-provisioner.ts`
(refuse while a lease stands), `Shell.tsx` (persistent slot) /
`SettingsPage.tsx` (row and button), `apps/cli` `update status`. Ends the
hand script and press-again; REL-04's N→N+1 proof on the `dev` channel.
Four days. Shipping S3 before S5 means the devbox rows are blank for the
~150 s after a press until S5 lands — accepted, named in the row.

**S5 — `updating` state, frozen rows, words.** `connection-state.ts`,
`remote-machine-supervisor.ts`, `remote-stations.ts`, `snapshot-merge.ts:196-199`
+ retained last snapshot, `remote-routing.ts` words. One to two days.

**S6 — A version that builds activates.** `station-hosting.ts` (`activateWhenQuiet`
over the reload body `:3705-3790`, quiet window, delete `:2182-2210`, `ready`
with a failed view `:2495-2516`, `startNext`/`drainPrevious` in `commit`
`:766-791`, `pruneViewHistory` `:1375-1382`, drop `pendingVersion`
`:1633-1637`), `station-change-log.ts` (file delta on the entry),
`RegionView.tsx` (remount check), `remote-stations.ts:1603`,
`remote-hosting.ts:1099`, protocol decoders, `SettingsPage.tsx:106, 633-645`,
CLI listing. Two days.

**S8 — Carried trees.** `packages/tend/src/station-config.ts` (`carries`,
`defineStation` refusal), daemon `settings.json` `carryRoots` +
`station-hosting.ts` `evaluate` (the fence, `carry-declared`),
`station-discovery.ts` (`.tend-carry` allow-list, symlinks skipped, exec
bits, lstat fingerprint, bounds), `remote-stations.ts` (digest in the
declaration, `carry` payload), `remote-hosting.ts` (stage, journaled apply,
post-apply command, receipt), `station-hosting.ts` (frames; the request),
`wire-vocabulary.ts` `FRAME_KINDS`, `station-requests.ts` (kind),
`examples/stations/brian` (the declaring station, settings, the setup's
`.tend-carry`), mirrored to ai-sharing; the carry-back:
`packages/tend/src/handle.ts:584-593` (`carried: { slot, path }`),
`station-load.ts:239-282` (destination root + subtree digest),
`station-source-snapshot.ts` (carry filter), the Workers verbs in
`examples/stations/brian/lib/replacement-verbs.ts`; the setup's `.tend-carry`
`run:` step that points `~/.pi`/`~/.claude` at the slot. Six days.

Deferred: pre-staging the devbox from `--prepare` (§0); installing from the
staged tree instead of a second extract.

Order: S1, S2, S7, S3, S5, S6, S8. S1 alone ends the Mac's minute.

## 5. Decided (Brian, 2026-10-08)

1. **Ready station versions activate on their own when they build**, local
   and remote; a failing one keeps the running version and shows why;
   `pendingVersion`/Reload go. Quiet window kept at 2 s. Implementation
   (v8): the reload body runs per station, the previous activation drains
   after the next installs, every auto-activation writes a History entry
   with the file delta (§2.7).
2. **Tend carries the setup over** — the generic `carries` path over
   `host.sync`, content-addressed, never silently overwriting a file the
   machine changed; a changed file becomes a frame plus a request, and
   **travels back through the station update tool** (`stations.load`
   replace, one *Allow replace* press, History) like a station change does
   today; a true conflict is the tool's digest refusal. Implementation
   (v8): the carried set is an allow-list manifest `.tend-carry` at `from`
   (not a dot-name exclusion), `from` must sit under the daemon's
   `carryRoots` (§2.8).
3. **Dev builds consult the local endpoint only, for now**; the release
   channel is a second per-build endpoint configuration, selected at build,
   no runtime setting; what changes at public/OTA is in §2.3.
4. **Install in the background, cut over on `Refresh to install`**: check →
   download → stage → dry run → guard, silent; the swap and restart only on
   the press, under the idle-waiting hold with `Switch now` (§2.3).
   Implementation (v8): a staged build survives the ten-minute check, the
   dry run re-runs inside the hold, `Switch now` is wired on the Mac.
5. **Carried paths are declared in the carrying station's `settings.json`**
   (setup); the station's code declares them through `carries`. Tend carries
   no tree a station did not ask for (§2.8).
6. **The carried copy lands in Tend's own state on the machine**, at
   `~/.local/share/dev.michiadas.tend/state/carried/<station>/<slot>/`;
   `slot` is a name, not a path; the devbox's `~/dev/ai-sharing` is never
   touched and the carried copy is not a repository; the machine's `~/.pi` /
   `~/.claude` links are set by the setup's own `.tend-carry` `run:` step
   (§2.8).
7. **Carry-back is one listed subtree per proposal** — the subtree holding
   the changed files, its digest the preflight — keeping the update tool's
   whole-tree-by-digest shape (§2.8).

## 7. Build order and dependencies

Ticket IDs are `IH-NN`; one ticket per slice in build order, big slices
split into independently shippable parts. Each part leaves `main` green on
its own: a feature nobody declares (no `carries`, no staged build, no
channel endpoint) changes no behavior.

| Ticket | Slice | Blocked by | Files it writes (no two concurrent tickets share one) |
| --- | --- | --- | --- |
| IH-01 | S1 serve before the devbox + phase stamps | — | `apps/daemon/src/bootstrap/daemon-sidecar.ts`, `apps/daemon/src/bootstrap/daemon-boot.ts`, `apps/daemon/src/machines/remote-stations.ts` (stamps only), `apps/daemon/src/machines/machine-provisioner.ts` (stamps only) + their tests |
| IH-02 | S2 build id with the source digest | — | `tooling/build/build-id.ts` (new), `tooling/build/build-sidecar.ts`, `apps/desktop/vite.config.ts`, `apps/mobile/web/vite.config.ts`, `native/tend-shell/build.rs`, `native/tend-shell/src/desktop/wire_vocabulary.rs`, `packages/protocol/src/wire-vocabulary.ts`, `packages/protocol/src/wire-contracts.test.ts`, `apps/relay/relay-core.ts`, `tooling/release/release.ts`, `packages/renderer/src/client/page-client.ts`, `packages/renderer/src/boards/board-stream.ts`, `packages/renderer/src/chat/chat-stream.ts`, `packages/protocol/src/build-version.ts`, `apps/desktop/src/tauri-client.ts`, `apps/mobile/web/src/PairedRoot.tsx`, `apps/mobile/web/src/main.tsx`, `native/tend-shell/src/desktop/daemon.rs` (the required `buildRule` and its call sites), `package.json` (`tauri:build`) |
| IH-03 | S7 prepare, `.before-` slot, rollback | — | `apps/daemon/src/bootstrap/daemon-prepare.ts` (new), `apps/daemon/src/bootstrap/daemon-sidecar.ts` (dispatch lines only — serialize after IH-01), `apps/daemon/src/state/state-document-store.ts`, `apps/daemon/src/state/state-document-version.ts`, `apps/daemon/src/machines/machine-provisioner.ts` (downgrade transaction — serialize after IH-01), `apps/daemon/src/machines/remote-downgrade-choice.ts`, `apps/cli/src/*` (`rollback`) |
| IH-04a | S3 channel config, `release:local`, local agent | IH-02 | `tooling/release/local-channel.ts` (new), `tooling/release/release.ts`, `tooling/release/updater.ts`, `tooling/test-shards.ts`, `package.json`, `docs/releases.md` |
| IH-04b | S3 stage: download to disk, `Staged` phase, clone, guard, dry run | IH-03, IH-04a | `native/tend-shell/src/desktop/updater.rs`, `native/tend-shell/src/desktop/updates.rs`, `native/tend-shell/Cargo.toml` |
| IH-04c | S3 waiting hold, idle predicate, `leaseOpen`, Switch now on the Mac | IH-01 | `apps/daemon/src/transport/daemon-server.ts`, `apps/daemon/src/conversations/conversation-host.ts`, `apps/daemon/src/bootstrap/daemon-sidecar.ts` (after IH-03), `apps/daemon/src/stations/station-hosting.ts` (lease check only — serialize with IH-06), `apps/daemon/src/machines/machine-provisioner.ts` (lease check only — after IH-03), `native/tend-shell/src/desktop/updates.rs` (after IH-04b) |
| IH-04d | S3 the row, the button, `tend update status` | IH-04b, IH-04c | `packages/renderer/src/shell/Shell.tsx`, `packages/renderer/src/shell/SettingsPage.tsx`, `apps/desktop/src/adapters/updates.ts`, `packages/renderer/src/client/*` (update port), `apps/cli/src/*` (`update status`), `packages/kit` icons if a glyph is missing |
| IH-05 | S5 `updating` state, frozen rows, words | IH-01 | `packages/protocol/src/connection-state.ts`, `packages/protocol/src/snapshot-merge.ts`, `apps/daemon/src/machines/remote-machine-supervisor.ts`, `apps/daemon/src/machines/remote-stations.ts` (after IH-01's stamps), `apps/daemon/src/machines/remote-routing.ts` |
| IH-06 | S6 a version that builds activates | IH-04c (shares `station-hosting.ts`) | `apps/daemon/src/stations/station-hosting.ts`, `apps/daemon/src/stations/station-change-log.ts`, `apps/daemon/src/machines/remote-stations.ts` (`:1603`, after IH-05), `apps/daemon/src/machines/remote-hosting.ts` (`:1099`), `packages/protocol/src/board-snapshot.ts` + decoders, `packages/renderer/src/boards/board-stream.ts`, `packages/renderer/src/shell/SettingsPage.tsx` (after IH-04d), `packages/renderer/src/stations/RegionView.tsx`, `apps/cli/src/*` |
| IH-07a | S8 declaration, owner fence, collection, fingerprint | IH-06 (shares `station-hosting.ts`) | `packages/tend/src/station-config.ts`, `apps/daemon/src/stations/station-discovery.ts`, `apps/daemon/src/stations/station-hosting.ts`, `apps/daemon/src/bootstrap/daemon-sidecar.ts` (`carryRoots` setting), `packages/protocol/src/wire-vocabulary.ts` (`FRAME_KINDS`) |
| IH-07b | S8 transfer, journaled apply, `run:` step, frames, request | IH-07a | `apps/daemon/src/machines/remote-stations.ts`, `apps/daemon/src/machines/remote-hosting.ts`, `apps/daemon/src/stations/station-requests.ts`, `packages/tend/src/request-rules.ts` |
| IH-07c | S8 carry-back through `stations.load` | IH-07b | `packages/tend/src/handle.ts`, `apps/daemon/src/stations/station-load.ts`, `apps/daemon/src/stations/station-source-snapshot.ts`, `apps/daemon/src/stations/station-source-filesystem.ts` |
| IH-07d | S8 the setup declares its carry | IH-07c | `examples/stations/brian/**` only (mirrored to ai-sharing by Brian) |

Parallel lanes: **IH-01, IH-02, IH-03** start together (IH-03 touches two of
IH-01's files on different lines; run IH-03's `daemon-sidecar.ts` and
`machine-provisioner.ts` edits after IH-01 merges — IH-01 is hours).
**IH-04a** starts with IH-02. **IH-05** starts after IH-01. **IH-04b/04c**
follow their blockers; **IH-04d** closes S3. **IH-06** after IH-04c and
IH-05. **IH-07a–d** are a chain. Nothing in this project touches
`~/.config/tend/` or the installed app; the installed proof (`Done when`
lines naming the daily driver) is Brian's press.
