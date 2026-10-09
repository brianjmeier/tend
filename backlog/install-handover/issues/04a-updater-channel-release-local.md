# IH-04a — The updater has a channel per build, and `bun run release:local` publishes to the local one (S3)

ID: IH-04a
Status: ready-for-agent
Type: task
Created: 2026-10-08
Priority: high
Blocked by: IH-02
Spec: [install-handover](../spec.md) §2.3

## Why

The Rust updater (REL-04, `native/tend-shell/src/desktop/updates.rs:128-215`)
already checks, downloads, verifies (minisign) and swaps, but it is
unreachable: `plugins.updater.endpoints` is `[]` (`native/tend-shell/tauri.conf.json:47`)
and the repository is private. Installs are a hand script
(`~/dev/tend/.cache/install-alpha84.sh`). Brian decided: dev builds consult a
**local endpoint only**; the release channel is a second per-build endpoint
configuration selected at build time, no runtime setting. The plugin refuses
`http` endpoints in release builds unless `dangerousInsecureTransportProtocol`
is set (tauri-plugin-updater 2.11 `config.rs:143-172`) and does not accept
`file://`; it stops at the first parseable manifest (`updater.rs:544-546`).
`createUpdaterArtifacts` needs `TAURI_SIGNING_PRIVATE_KEY` (+`_PASSWORD`),
the key at `~/.tauri/tend.key`, pubkey committed (`tauri.conf.json:45`).
Gates are scattered: the kit promise test lives in the `ui` shard, not
`gateFiles` (`tooling/test-shards.ts:27-33`); `test-shards.ts:208-211`
refuses Bun < 1.4.2; `TEND_CHROMIUM` is needed by `wry-main-frame.gate.ts:116`.

## What

- `bun run release:local` is one command: install deps, compute the build
  id (IH-02), run the tests, write a gate receipt, build with updater
  artifacts and the `dev` channel config, publish
  `~/dev/tend/.cache/updates/{latest.json, Tend-<v>-macos-arm64.app.tar.gz, .sig}`
  — only if the receipt matches the built digest. It refuses a version
  already published and says so.
- `bun run updates:serve --install` installs a tooling-owned LaunchAgent
  that serves that directory on `http://127.0.0.1:5198`; `--uninstall`
  removes it. Dev machine only; nothing of it ships.
- Channel table: `dev` → endpoints `["http://127.0.0.1:5198/latest.json"]` +
  `dangerousInsecureTransportProtocol: true`; `release` →
  `["https://github.com/brianjmeier/tend/releases/download/updates/latest.json"]`.
  `release.ts build` passes the `release` config. When the repo goes public
  nothing else changes.
- `latest.json` carries the full build id (version + digest) in `notes`.

## How

- `tooling/release/local-channel.ts` (new; Bun; all IO injected — spawn,
  fs, clock, env): `release:local` = `bun install --frozen-lockfile` →
  `build-id.ts digest` → tests: by default the shards whose roots changed
  since the last receipt plus `test:gate`; `--full` runs all five shards;
  `--untested` skips tests and writes a receipt marked `untested: true` →
  `.cache/gate-receipts/<digest>.json` → `build-id.ts build` with
  `--config '{"bundle":{"createUpdaterArtifacts":true},"plugins":{"updater":{"endpoints":[…],"dangerousInsecureTransportProtocol":true}}}'`
  → copy the tarball and `.sig` from `.cache/cargo/release/bundle/macos/`
  → write `latest.json` (`version`, `notes: <full build id>`, `pub_date`,
  `platforms["darwin-aarch64"]`) atomically. Resolve `bun` ≥ 1.4.2
  explicitly (refuse with the path otherwise); require `TEND_CHROMIUM`,
  `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` and name
  the missing one.
- `updates:serve`: a 30-line static server (Bun.serve, `127.0.0.1:5198`,
  the updates directory, no directory listing); `--install` writes
  `~/Library/LaunchAgents/dev.michiadas.tend.local-updates.plist` (program =
  the bun binary, this script) and bootstraps it; idempotent.
- `tooling/release/release.ts:60-105`: the build goes through `build-id.ts`
  and passes the `release` endpoint config; `release.ts:129` compares the
  version part (IH-02); the `updater` job (`tooling/release/updater.ts`)
  writes `notes` = full build id.
- `tooling/test-shards.ts`: a `receipt` subcommand writes
  `.cache/gate-receipts/<digest>.json` = `{ digest, shards, gate, untested,
  at }`; `gateFiles` unchanged (the kit promise test is covered by running
  the `ui` shard — `release:local` includes it in its default when
  `packages/kit` or `packages/renderer/src/stations` changed).
- `package.json`: `release:local`, `updates:serve`; `tauri:build` stays the
  plain wrapper from IH-02.
- `docs/releases.md`: a "Local channel" section with the two commands and
  the channel table.

## Tests

- `tooling/release/local-channel.test.ts` (new): with injected spawn/fs/env,
  the command refuses when the receipt digest differs from the built one;
  refuses a version already present in `latest.json`; writes `latest.json`
  with `notes` = the full build id; `--untested` marks the receipt; the
  default shard selection follows changed roots; missing env names the
  variable; a Bun below 1.4.2 is refused with its path.
- `tooling/release/release.test.ts`: `build` passes the `release` endpoint
  and no insecure-transport flag; `updater.ts` manifest carries `notes`.
- `tooling/test-shards.test.ts` (extend or add): `receipt` writes the
  expected shape.
- Serve: a test starts the server on an ephemeral port with a fixture
  directory and asserts `latest.json` is served, a directory listing is not,
  and a non-loopback bind is refused.

## Done when

- `bun run test core` green; `bun run release:local --untested` on a
  worktree produces a signed tarball + manifest the plugin can parse (run
  `bunx tauri signer verify` or the updater's own `verifyMinisign` from
  `tooling/release/updater.ts` against it).
- `updates:serve --install` on Brian's machine serves the manifest at
  `http://127.0.0.1:5198/latest.json` after a logout/login.

## Ref

Spec §2.3 (channel table, `release:local`, serving).
