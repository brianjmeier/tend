# Audit delivery preflight

The inspected source is `87f159e02` on `codex/ui-audit-backlog`, based on `origin/main` `957d94bd3`. The installed app and ready local daemon are alpha.69. This is a read-only preparation receipt, not a built candidate or install receipt. Brian's delivery authorization supersedes the earlier isolated-only restriction; Root owns PR/merge, setup integration, build and daily-driver actions.

[preflight.json](preflight.json) records sanitized paths, selected settings, toolchains, installed binary hashes and current owner. [station-mirror-plan.json](station-mirror-plan.json) identifies the eleven authored source paths. Raw settings, session tokens, transcripts and credentials stay out of committed evidence.

**Resolve before the daily swap.** Source still has the installed alpha.69 identity. Use a new unique version, proposed alpha.70, so the shell retires an older daemon rather than adopting an old same-version process. The Linux bundle currently has only 23,179 bytes below its unchanged 8 MiB bound. Day's saved remote declaration currently says `confirmed=false`; re-read actual local/remote readiness instead of treating REL-16's earlier all-ready receipt as current. The dirty older `/Users/brianmeier/dev/tend` checkout is not candidate source.

**Freeze and build.** Complete the collective PR/admin merge and reviewed ai-sharing integration first, then record the exact merged source commit. Never reset or build the older dirty main checkout. Move these fields together in the candidate commit:

| Field | Proposed next value |
| --- | --- |
| `native/tend-shell/tauri.conf.json` version | `0.0.1-alpha.70` |
| `native/tend-shell/Cargo.toml` package.version | `0.0.1-alpha.70` |
| `native/tend-shell/Cargo.lock` tend-native crate version | `0.0.1-alpha.70` |
| `packages/protocol/src/wire-vocabulary.ts` TEND_BUILD_ID | `0.0.1-alpha.70` |
| Android/iOS numeric marketing versions | retain `0.0.1` |
| Android versionCode / iOS bundleVersion | `1112` / `"1112"`, or a higher already-reserved counter |

Reuse already installed dependencies and cached toolchains. The current node_modules link is Root's new delivery link; do not treat it as the cleaned audit link. Bun 1.4.2, Rust/Cargo 1.93.1, Xcode 26.6 and 128 GiB free were observed. Cargo registry/source caches exist; availability of every required offline crate has not been proved. Use a candidate-owned `.cache/cargo` target, avoiding stale bundle output and writes to the dirty checkout's build tree. A cache miss is a concrete blocker, not permission to run setup/install.

The local daily bundle is ad-hoc signed. `release.ts build` is the public Developer-ID/notarized/updater path and requires signing credentials; it is unnecessary for this authorized local installation. The repeatable local release-mode pipeline below equals `tauri:build`, with explicit locked/offline Cargo and an app-only output. Tauri's beforeBuildCommand builds the desktop renderer; mobile must precede sidecar because the daemon embeds those exact assets.

```sh
# Run from the final, frozen candidate checkout. Commands are proposed, not executed here.
audit_repo='/Users/brianmeier/.codex/worktrees/2c4b/tend'
cd "$audit_repo"
audit_sha=$(git rev-parse HEAD)
audit_version='0.0.1-alpha.70'
audit_run="$audit_repo/.cache/release-preflight/alpha70-$audit_sha"
mkdir -p "$audit_run"
chmod 700 "$audit_run"
export PATH="/opt/homebrew/bin:$PATH"
export CARGO_TARGET_DIR="$audit_repo/.cache/cargo"
export CARGO_NET_OFFLINE=true
/opt/homebrew/bin/bun tooling/release/release.ts check "v$audit_version"
/opt/homebrew/bin/bun run build:mobile > "$audit_run/mobile-build.log" 2>&1
/opt/homebrew/bin/bun run build:sidecar > "$audit_run/sidecar-build.log" 2>&1
/opt/homebrew/bin/bun run tauri build --bundles app -- --locked --offline > "$audit_run/desktop-build.log" 2>&1

audit_candidate="$CARGO_TARGET_DIR/release/bundle/macos/Tend.app"
/usr/bin/codesign --verify --deep --strict "$audit_candidate"
/usr/bin/plutil -extract CFBundleShortVersionString raw -o - "$audit_candidate/Contents/Info.plist"
shasum -a 256 "$audit_candidate/Contents/MacOS/tend-native" "$audit_candidate/Contents/MacOS/tend-daemon" "$audit_candidate/Contents/MacOS/tend"
/opt/homebrew/bin/bun run tooling/verification/packaged-daemon.ts "$audit_candidate"
```

Do not consume output from a failed build or an older commit. Record start/end source SHA, all output logs, complete candidate file inventory, native/daemon/CLI hashes, signature/version, embedded mobile assets, Linux runtime/daemon descriptor and generation. Keep the 8 MiB sidecar guard and asset parity checks. Root's current source gates, isolated acceptance and review receipts belong to the final source; a build ID bump requires version consistency checks. The packaged-daemon gate proves the signed daemon actually starts and drains on a fresh private socket. It does not prove the release shell's normal daily startup, native style isolation, providers or phone pairing. The isolated debug desktop-preview is not release performance evidence.

**Integrate the authored source independently.** Binary installation updates shared renderer/Kit/runtime and bundled native Workers; it does not mirror the user's editable Day/Workers/Backlog/Retrospective/Tunnels copies. Live configuration selects `/Users/brianmeier/.config/tend/contexts`, a symlink to ai-sharing's `brian-setup/tend/contexts`. Seven saved remote declarations target dev-brian; local Tunnels is the local state document's station.

Use narrow reviewed audit hunks for Backlog's desk/region/command-center, Retrospective region, Tunnels view and Workers' view plus four desk modules. Day already has a separate uncommitted redesign: carry the [seven convergence requirements](../convergence/integration.json) into its view/dialog/home implementation; never replace that whole view with the audit snapshot. Preserve all settings.json values, account/provider/machine paths, operational identities and unrelated source dirt. Do not apply the reference agent-policy seed: the current default is configured and fallback absent.

Capture the full setup subtree and its tracked/untracked baseline privately before integration. Validate a private integration copy against the candidate SDK, then compile the actual entries and authored views. `install-types` replaces generated types/ and tsconfig.json; `scripts/prs-typecheck.sh` invokes it and the setup runtime-type helper. The generator includes both stations/ and contexts/; that helper still writes stations/* rootDirs while this setup uses contexts/*. Review the generated resolution against the preserved layout in the private copy. It is not a read-only live preflight command. Setup tests use `TEND_REPO` to avoid the old dirty Tend checkout:

```sh
# Point at an already prepared private setup copy, never the live tree for these mutations.
audit_setup_candidate='/absolute/owned/private/setup-candidate'
TEND_REPO="$audit_repo" /opt/homebrew/bin/bun run "$audit_setup_candidate/scripts/test.ts" \
  contexts/workers/tend.view.test.tsx contexts/workers/desk/worker-desk.test.tsx \
  contexts/backlog/tend.view.test.tsx contexts/retrospective/tend.view.test.tsx \
  contexts/tunnels/tend.view.test.tsx contexts/day/tend.view.test.tsx
```

Publish only approved source paths, then activate by the normal Settings Reload or exact catalogued `host.reload` payload `{stationId, expectedFingerprint}` from the current pending version. Preserve the receipt/invocation ID when unconfirmed. Replacing an activation runs trusted station lifecycle code: verify the protected Day assistant and existing work, rather than generating asks/spawns/archive operations for QA. Do not use an invalid all-stations reload payload, blanket rsync --delete or copied generated declarations as maintained source. Root owns remote connections and cutover; no remote command was run in this preflight.

**Stage a verified candidate and a paired rollback.** Store raw backups only in the ignored private run, mode0700; they can contain credentials and session tokens. The current app-data/config root is `~/Library/Application Support/dev.michiadas.tend`, containing settings, state-document plus rotations, conversations/files, remote ownership, policy, gateway/source authority, board/window preferences and logs. Also preserve the exact LaunchAgent plist/applied file, `.config/tend` link metadata/types, and the full ai-sharing setup subtree with untracked Day work. Do not archive credentials into delivery/ or Git.

```sh
umask 077
audit_backup="$audit_run/qa/daily-driver-backup"
mkdir -p "$audit_backup"
/usr/bin/ditto '/Applications/Tend.app' "$audit_backup/Tend-alpha69.app"
/usr/bin/codesign --verify --deep --strict "$audit_backup/Tend-alpha69.app"
/usr/bin/ditto '/Users/brianmeier/dev/ai-sharing/brian-setup/tend' "$audit_backup/setup-live-before"
/usr/bin/ditto '/Users/brianmeier/.config/tend' "$audit_backup/config-links-before"

# Stage before quitting. Verify the stage's entire file inventory matches the candidate.
audit_stage="/Applications/.Tend-alpha70-$audit_sha-stage.app"
test ! -e "$audit_stage"
/usr/bin/ditto "$audit_candidate" "$audit_stage"
/usr/bin/codesign --verify --deep --strict "$audit_stage"
```

For a consistent cold local-state backup, Root should quit the actual app at the agreed delivery boundary, then quiesce only its recorded launchd service. Native quit alone leaves the independently supervised daemon running. Re-read the lock PID, UID, executable and launchd service before any action; PID35108 is this preflight observation, not a later kill instruction. The exact service is `gui/<current uid>/dev.michiadas.tend.daemon` with its plist under `~/Library/LaunchAgents/`. A bounded join after normal bootout must show that exact owner/socket gone before copying the data directory. Refusal means stop the swap and report it; never kill by name or silently escalate. Root must arrange any necessary remote paired backup separately before normal startup upgrades dev-brian; its live state root has not been inspected here.

```sh
# Root-only delivery actions; execute after ownership/state guards and backup validation.
/usr/bin/osascript -e 'tell application id "dev.michiadas.tend" to quit'
/bin/launchctl bootout "gui/$(id -u)/dev.michiadas.tend.daemon"
# Boundedly verify recorded PID exited and explicit socket no longer answers.
/usr/bin/ditto '/Users/brianmeier/Library/Application Support/dev.michiadas.tend' "$audit_backup/app-data-alpha69"
/usr/bin/ditto '/Users/brianmeier/Library/LaunchAgents/dev.michiadas.tend.daemon.plist' "$audit_backup/dev.michiadas.tend.daemon.plist"
/usr/bin/ditto '/Users/brianmeier/Library/LaunchAgents/dev.michiadas.tend.daemon.applied' "$audit_backup/dev.michiadas.tend.daemon.applied"

audit_preserved="/Applications/.Tend-alpha69-$audit_sha-preserved.app"
test ! -e "$audit_preserved"
mv '/Applications/Tend.app' "$audit_preserved"
mv "$audit_stage" '/Applications/Tend.app'
/usr/bin/codesign --verify --deep --strict '/Applications/Tend.app'
/usr/bin/open '/Applications/Tend.app'
```

Keep preserved app/state/source backups after success. Rollback is paired: normally quit the candidate and quiesce its exact owners; preserve the failed bundle/current state as evidence; restore alpha.69 app **and the alpha.69 cold state** plus corresponding approved setup source and required remote state. An older daemon refuses a document written by a newer build even when its schema number matches. Do not rewrite buildId or discard records to force downgrade. Any work performed after the backup needs explicit recovery before restoring state; forward repair may preserve it better. Missing remote backup limits rollback and must be stated before cutover, not discovered after it.

**Prove the actual daily build.** Root should record the post-launch local daemon lock/health/build ID and executable hash matching the installed bundle, remote health/artifact generation matching the new Linux descriptor, and all intended station fingerprints/views/conditions/pending versions. Reconfirm selected Light, configured directory, unchanged agent policy, Day/calendar/assistant settings, existing session records and board/file preferences. Capture actual Day/Workers/Backlog/Retrospective/Tunnels plus desktop/phone audit flows with no manufactured provider work. Observe native borrowed Board geometry and focused editor/goal fonts on the actual native surface; the earlier browser audit's six-ID stylesheet-prefix double did not prove sealed/native styles. General prefill/Save was deferred by SSC-01; re-open it against cold normal settings and report honestly. Earlier first-install Android camera and broader phone workflow QA remain open unless independently exercised now. No QA result substitutes for installation or normal startup.

References: `docs/releases.md`; `tooling/build/build-sidecar.ts`; `tooling/verification/desktop-preview.md`; `tooling/verification/packaged-daemon.ts`; `native/tend-shell/src/desktop/{mod,daemon,launch_agent,settings}.rs`; `apps/daemon/src/state/state-document-version.ts`; the latest alpha.69 section of `backlog/releases/issues/16-followups-integration-qa.md`. Historical August install notes are not the current launchd lifecycle contract.
