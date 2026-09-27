# Alpha.51 local checkpoint, 2026-09-27

This is an installed daily-driver smoke, not the signed public N→N+1 or
Mac↔Linux update proof. Main `3b195b4f1` was built as `0.0.1-alpha.51` and
installed at `/Applications/Tend.app` after the reviewed code slices.

## Exact-source local gates

- `bun run check-types` and `bun run check-deps` passed.
- The complete ordinary five-shard `bun run test` passed: 9,504 pass, 139
  skip, 18 todo, zero fail, 9,661 tests in 632 files. It took 694.2 seconds;
  REL-02's separate under-seven-minute target remains open. The ordinary
  sandbox denied disposable Unix-socket binds, so the passing run used the
  authorized local socket permission; its log is outside the repo.
- `bun run tauri:build` succeeded. The installed bundle's version is
  `0.0.1-alpha.51`, and strict deep code-signature verification passed. This
  local bundle is ad hoc signed and has no public update channel.
- Packaged `bun run test:gate` passed: 169 pass, eight expected skips, zero
  fail across 177 tests. The loopback OpenSSH fault harness is among the
  skipped cases because this Mac has no loopback SSH server.

## Backup and install

Before stopping alpha.50, private archives of the app-support, Tend config and
Tend state roots were created and checked by file count and SHA-256. After
quitting the app and stopping its launch agent, exact stopped-state archives
were created and checked. The old app was copied and signature verified before
replacement; a second copy remains under `/Applications/.tend-install.alpha51.HZr6fR/`.
The private receipt is `/private/tmp/tend-alpha51-rollback.HZr6fR/`; it is not
committed. Archives exclude only the live Unix socket.

`~/.config/tend/contexts` is a symlink into the ai-sharing checkout. Its target
is not contained inside the config archive. The four reviewed Workers source
files synced for this smoke were clean at ai-sharing HEAD `4acca194a`; their
previous bytes were separately archived from that commit. The entire station
target was privately archived after the sync. Workers `settings.json`, other
stations and the unfinished Day station were not changed by this overlay.

The installed daemon returned `ready` with build ID `0.0.1-alpha.51`. The app
opened through computer use, Settings → Updates showed that version and no
update channel, and Workers rendered `Work · Local · 0 workers` without the
former hardcoded Devbox subtitle or roster validation refusal.
The Backlog remote frame showed `Reconnecting · dev-brian` with the typed
reason `SSH credentials need interactive reauthentication` (attempt 208),
matching the direct IAP refusal instead of calling it a dropped connection.

## Open proof

- Brian approved one disposable Mac-local Worker through computer use. The
  installed intake selected OpenCode and explicit
  `opencode-go/gpt-5.6-luna`, then accepted a one-sentence, no-file prompt in
  a fresh Tend clone. No turn started: the durable Workers launch failure was
  `The conversation refused its configuration: "Method not found":
  session/set_config_option.` The row showed `launch failed` without this
  reason. The first failed row was cleared only after its reason was recorded.
  Tend had launched an old global OpenCode development build. With Brian's
  explicit approval, that existing npm installation was updated to 1.18.32;
  its old package is backed up privately under
  `/private/tmp/tend-opencode-rollback.G9VJiX/`. The updated binary listed the
  exact Go route. A retry reached `Done · settled` with Provider OpenCode, and
  its durable Workers recipe records `opencode-go/gpt-5.6-luna`. The session
  departed before its chat sentence could be captured in the UI, so response
  content and idle-after-restart remain unproven. The retained test clone is
  clean and recoverable. Workers settings were restored exactly to ai-sharing
  main and the installed Stations list returned to `dev-brian reconnecting`.
- Dev-brian's Google Cloud IAP credential still requires interactive human
  reauthentication. The installed reason is proven, but loaded recovery and
  remote daemon update are not.
- AL-01's portable three-station first-run proof, BD-57's physical iPad
  check, BD-61's selected-shape conversion UI/Undo path, REL-01/04 signed OTA,
  AL-07 remote update, and AL-06 loaded reconnect proof remain open.
