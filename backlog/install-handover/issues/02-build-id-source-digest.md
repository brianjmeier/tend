# IH-02 — The build id carries the source digest (S2)

ID: IH-02
Status: done
Type: task
Created: 2026-10-08
Priority: high — ends `launchctl kickstart -k` and is the identity the updater guards on
Blocked by: none
Spec: [install-handover](../spec.md) §2.2

## Why

Sameness is string equality everywhere — the shell retires a daemon whose
health build id differs from its own (`native/tend-shell/src/desktop/daemon.rs:159-160`),
the renderer reports skew on `hello` (`packages/renderer/src/boards/board-stream.ts:474`)
— so a same-version rebuild installed over the running one is never replaced
and needs `launchctl kickstart -k`. `relateBuilds` orders by SemVer and
ignores `+metadata` (`packages/protocol/src/build-version.ts:13-14, 55-78`),
and `isBuildIdentity` admits `+` up to 64 chars (`wire-vocabulary.ts:120-124`),
so metadata is the free slot for a digest. The shell reads `TEND_BUILD_ID`
out of the TypeScript source text at compile time and panics unless it is a
quoted literal (`wire_vocabulary.rs:46-70`); `release.ts:129` matches the
same literal; the relay already appends `+<stamp>` (`apps/relay/relay-core.ts:45-49`),
so a second `+` would make `parseBuildVersion` return `undefined`
("incomparable"). `tauri:build` is three processes (`package.json:38`), so a
digest computed inside one of them would skew the others — a skewed sidecar
is a permanent retire loop (`daemon.rs:62-70`).

## What

`TEND_BUILD_ID` = `<version>+<source digest>[.<relay stamp>]`, the same
string in the daemon sidecar, the desktop renderer, the phone renderer and
the Rust shell of one build. Two builds of one version with different
sources are different build ids: the shell replaces the daemon, the remote
re-provisions, the state document records the writer. Direction keeps
coming from `relateBuilds` on the version part. No new field crosses a
wire decoder.

## How

- `tooling/build/build-id.ts` (new): computes the **source digest** once —
  `git write-tree` against a temporary index (`GIT_INDEX_FILE`) of the
  working tree with a pathspec excluding `.cache`, `dist`, `binaries`,
  `.scratch` (partly tracked; exclude explicitly) + `bun.lock` + `Bun.version`
  + `rustc --version`, 12 hex — and is the **one wrapper** that runs
  `build:mobile`, `build:sidecar` and `tauri build` with
  `TEND_BUILD_METADATA=<digest>` exported to all three. `package.json`
  `tauri:build` becomes `bun run tooling/build/build-id.ts build`. Git, Bun
  and rustc are invoked through an injected runner so the digest function
  is testable without a repository.
- Consumers: `tooling/build/build-sidecar.ts` passes `--define
  TEND_BUILD_METADATA`; `apps/desktop/vite.config.ts` and
  `apps/mobile/web/vite.config.ts` gain `define` (neither has one today);
  `native/tend-shell/build.rs` emits `cargo:rustc-env=TEND_BUILD_METADATA`
  and `cargo:rerun-if-env-changed=TEND_BUILD_METADATA`;
  `wire_vocabulary.rs:46-70` becomes `env!`-based (version part still read
  from the source literal, metadata from the env; a dev build without the
  env is the bare version, as today).
- `packages/protocol/src/wire-vocabulary.ts:118`: `TEND_BUILD_ID` =
  version literal + (`TEND_BUILD_METADATA` define, if present).
- `packages/protocol/src/wire-contracts.test.ts` and `tooling/release/release.ts:129`
  compare the **version part** against `tauri.conf.json` and `Cargo.toml`.
- `apps/relay/relay-core.ts:45-49`: the relay stamp joins after the digest
  with a dot (`+<digest>.<stamp>`), one `+`; cap the stamp so the whole id
  stays ≤ 64.
- Comparison rule, stated in `build-version.ts` as two exported helpers:
  `sameBuild(a, b)` (exact string; shell↔daemon, desktop renderer↔daemon) and
  `sameVersion(a, b)` (`relateBuilds` `same`; cross-device: phone↔daemon,
  Mac↔remote). The phone renderer is embedded in the shell with its own
  stamp (`build.rs embed_mobile_app`), so `packages/renderer/src/client/page-client.ts:498-508`
  takes the rule from the client port: the desktop port passes exact, the
  phone port passes version.
- `release.ts build` (`:60-105`) runs through the same wrapper so release
  builds are stamped too.

## Tests

- `tooling/build/build-id.test.ts` (new): with an injected runner returning
  fixed `write-tree`, lockfile bytes and versions, the digest is stable
  across calls and changes when any input changes; the wrapper exports the
  same `TEND_BUILD_METADATA` to all three child commands (assert on the
  injected spawn's env).
- `packages/protocol/src/build-version.test.ts`: `relateBuilds("0.0.1-alpha.86+ab12", "0.0.1-alpha.86+cd34")`
  is `same`; `sameBuild` of those is false; a relay id
  `0.0.1-alpha.86+ab12.fc89ef849` parses and orders equal; an id over 64
  chars is refused by `isBuildIdentity`.
- `packages/protocol/src/wire-contracts.test.ts`: the version part matches
  `tauri.conf.json` and `Cargo.toml`; a metadata suffix does not fail the
  ring.
- `native/tend-shell` unit tests (`wire_vocabulary.rs` tests): the shell's
  id equals the daemon's for one build; absent env yields the bare version.
- `packages/renderer/src/client/page-client` tests: the desktop port flags
  skew on a metadata-only difference; the phone port does not.
- `tooling/release/release.test.ts`: `check` accepts a stamped id.

## Done when

- `bun run test core ui` and `cargo test` (shell) green; `bun run check-deps`.
- A rebuild of the same version from a changed tree produces a different
  `TEND_BUILD_ID` in `tend-daemon`, `tend-native` and the renderer bundle
  (assert by reading the three artifacts in a build smoke script).
- On the daily driver (Brian's press): installing a same-version rebuild
  replaces the daemon without `launchctl kickstart -k` (the log shows
  `SIGTERM received; draining` then the new id `starting`).

## Ref

Spec §2.2.

## Comments

- 2026-10-09 (build agent, landed): Landed on main. `tooling/build/build-id.ts` computes the source digest once (`git write-tree` through a scratch index with build outputs excluded and `GIT_*` dropped, + `bun.lock`, `Bun.version`, `rustc --version`, 12 hex) and is the one wrapper running `build:mobile`, `build:sidecar` and `tauri build` with `TEND_BUILD_METADATA`; `tauri:build` and `release.ts build` go through it. `TEND_BUILD_ID` = `TEND_BUILD_VERSION` + the define; build-sidecar, both Vite configs and `build.rs` pass it, the shell reads the digest through `option_env!`. `build-version.ts` exports `sameBuild` (exact; desktop and shell renderers) and `sameVersion` (`relateBuilds` same; phone); stream consumers take a required `buildRule`. The relay stamp joins after the digest with a dot, capped so the id stays at most 64. Release check and wire-contracts compare the version part. Review round: a smoke build (`build-id.ts smoke`) builds twice around a one-byte untracked change and checks the digest in `tend-daemon`, `tend`, the Linux daemon bundle, `tend-native` and both renderer bundles; the stray tracked `binaries/tend-station-sources` stub was dropped. Tests: `build-id.test.ts`, `build-version.test.ts`, `wire-contracts.test.ts`, `relay.test.ts`, `release.test.ts`, page-client tests, shell `wire_vocabulary` unit tests; `check-types` and `check-deps` green. Left for Brian: the daily-driver press — installing a same-version rebuild replaces the daemon without `launchctl kickstart -k` (`SIGTERM received; draining`, then the new id `starting` in `daemon.log`).
