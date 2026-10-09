# IH-04b — The updater stages a build silently: download to disk, keep it staged, clone the previous bundle, guard, dry-run (S3)

ID: IH-04b
Status: done
Type: task
Created: 2026-10-08
Priority: high
Blocked by: IH-03, IH-04a
Spec: [install-handover](../spec.md) §2.3 (install flow steps 1–4)

## Why

Brian decided the install prepares in the background and swaps only on a
press. Today's updater cannot: `Updater::check` clears the artifact and
resets to `Checking` whatever the phase (`native/tend-shell/src/desktop/updater.rs:202-209`),
so a ten-minute re-check would discard a staged build; downloaded bytes are
held in memory (`:306-309`, 189 MB); `install` requires `Phase::Ready` with
the same token (`:329, :351`); macOS `install_inner` (plugin
`updater.rs:1288-1373`) extracts into a TempDir, moves the old bundle into
another TempDir, swaps, and deletes both — so nothing keeps the previous
bundle unless we do before `artifact.install`; `$TMPDIR` and `/Applications`
must share a mount (`:1117`). The minisign signature covers the artifact,
not the manifest, so a local process could serve a newer version string
with an older signed tarball; an older build would then refuse the newer
state document (`state-document-version.ts:478-487`) and crash-loop.

## What

Automatic and silent: every ten minutes and on wake the shell checks,
downloads a newer build to disk, extracts it beside the app, clones the
current bundle for rollback, refuses a build that is not newer than the
running daemon, dry-runs the state migration with the staged daemon — and
then does nothing until the press (IH-04d). A staged build survives later
checks and is replaced only by a newer one. The only words before a press:
`Could not prepare alpha.86: <sentence>` with Retry. Nothing under
`/Applications` and no running daemon is touched by staging.

## How

`native/tend-shell/src/desktop/updater.rs` (the owner) and `updates.rs` (the
plugin backend):

- `Phase::Staged { build_id, path }`: `check()` keeps a staged artifact and
  replaces it only when `relateBuilds` on the manifest's full build id
  (`notes`, IH-04a) says newer; the `version_comparator` hook (plugin
  `updater.rs:211`) refuses a manifest whose full build id is not newer than
  the running one (the alpha bump stays mandatory — the plugin's own compare
  is SemVer-newer, `:576-578`).
- `download` writes to `<state>/installs/staged/<build id>/Tend-<v>.app.tar.gz`
  through a bounded writer (the existing 512 MiB cap, `:277-280`) instead of
  `Vec<u8>`; `Bytes` becomes the path.
- `stage` (new backend step after `download`, before `prepare_install`):
  extract with `flate2` + `tar` (direct deps in `native/tend-shell/Cargo.toml`)
  to `<state>/installs/staged/<build id>/Tend.app`; refuse if free space <
  2 × bundle size; `clonefile(2)` `/Applications/Tend.app` →
  `<state>/installs/previous/Tend.app` (replace the old previous); run
  `<staged>/Contents/MacOS/tend-daemon --build-id` and refuse unless
  `relateBuilds(running, staged)` is newer (the running id from
  `/v1/health`); run `<staged>/Contents/MacOS/tend-daemon --prepare
  --state-directory <state> --native-stations-directory
  <staged>/Contents/Resources/native` (the arguments `daemon.rs:200-222`
  passes) with `PATH = DAEMON_PATH` (`daemon.rs:25-26, 249`) and a 10-minute
  bound; a non-zero exit is the `Could not prepare` sentence from stderr.
- Timed check: a tokio interval of 10 min plus the existing wake rearm
  (`desktop/rearm.rs`) call `native_update_check` (`updates.rs:266`); a
  socket poke from `release:local` (`POST /native/update-check` on the
  shell's local bridge) triggers one at once.
- The swap stays in `install` (`updates.rs:199-208`, unchanged) and is only
  reached from IH-04d's press; `prepare_install` (the hold, `:191-196`) is
  not entered by staging.
- Snapshot (`updater.rs` `Snapshot`) gains `staged: Option<{ build_id,
  untested }>` for the renderer (IH-04d); `untested` is read from
  `latest.json` `notes` (IH-04a writes it).

## Tests

Rust unit tests in `updater.rs` / `updates.rs` (the existing
`a_newer_signed_release_is_checked_downloaded_and_verified` family, with the
in-process channel at `updates.rs:350-393` and injected fs/spawn/clock):

- a check after a staged build keeps it; a manifest with the same version
  and an older digest is refused; a newer digest replaces the staged build
  and removes the old staged directory;
- download lands on disk and the owner holds no bytes (assert memory shape
  through the snapshot, not internals: `downloaded` bytes equal the file);
- `stage` refuses below the free-space bound with the sentence; clones the
  previous bundle before anything is installed (the fake `artifact.install`
  asserts `previous/` exists when called); refuses when the staged
  `--build-id` is not newer; surfaces `--prepare`'s stderr as the message
  and leaves phase `Ready` for Retry;
- the timed check fires on the injected interval and on the poke route.

## Done when

- `cargo test` (shell) and `cargo clippy` green; `bun run test core`.
- On the daily driver (Brian's press): with `updates:serve` running and a
  newer local build published, within ten minutes
  `<state>/installs/staged/<id>/Tend.app` and `installs/previous/Tend.app`
  exist, `/Applications/Tend.app` is untouched (digest unchanged), the daemon
  pid is unchanged, and the Settings row (IH-04d) reads `alpha.86 ready`.

## Ref

Spec §2.3 steps 1–4, §2.4.

## Comments

- 2026-10-09 (build agent, review round): `stage` hashes the tarball before anything is unpacked. A digest mismatch is `StageFailure::Discarded`: the stager removes that build's staged directory, and the owner forgets the candidate, so the next check downloads it again. A person's check rests `Failed` with `Could not prepare alpha.N: …`, and a scheduled one rests `Idle`. A refused preparation is still `StageFailure::Refused` and rests `ready` with its sentence. A write that fails removes the new build's directory, so a partial tarball is not left on a near-full disk. An `Untouched` install failure clears the candidate from the snapshot. Design note: `stage` runs `keep_only` first, so a newer download that is then refused (guard, dry-run, free space) replaces the older staged build; the refused build is what a person's Retry stages. The renderer decoder (`apps/desktop/src/adapters/updates.ts`) and `UpdateSnapshot` now accept `staging`, `staged` and `staged: { buildId, untested }`. They refuse `available`, which the shell no longer sends, a `ready` without its sentence, and a `failed` that carries a token. Until IH-04d replaces the row, `UpdateSettings.tsx` still reads `ready` as installable and shows no button for `staged`. Left for Brian: the daily-driver check in "Done when" (staged and previous bundles appear within ten minutes, `/Applications/Tend.app` and the daemon pid are unchanged).
- 2026-10-09 (land): Done. Landed on main: the shell stages a newer build silently (download to disk under `<state>/installs/staged/<build id>/`, digest check, extract, `clonefile` of the running bundle to `installs/previous/Tend.app`, free-space bound, `--build-id` newer guard, `--prepare` dry-run with a 10-minute bound), `Phase::Staged` that survives later checks and is replaced only by a newer build, the 10-minute and wake timed check plus the local-bridge poke, and the renderer decoder for `staging`/`staged`. Tests: shell `cargo test` and `cargo clippy` green, `bun run test core`, `check-types`, `check-deps`. Left for Brian: the daily-driver "Done when" (with `updates:serve` and a newer local build, staged and previous bundles appear within ten minutes, `/Applications/Tend.app` digest and the daemon pid unchanged; the `alpha.N ready` Settings row arrives with IH-04d).
