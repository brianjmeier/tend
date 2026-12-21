# Local CD Rehearsals (`tend-cd`)

`tend-cd` ([tooling/cd](../tooling/cd)) is a native Rust CLI that rehearses Tend's desktop, Linux container, iOS simulator, and Android emulator upgrade checks locally on Apple Silicon before tagging a release.

## Trust boundary (Mode A)

Local rehearsals introduce **zero supply-chain trust regression**:

- `tend-cd` never touches Apple Developer ID certificates, notarization keys, production updater signing keys, Play signing keys, or App Store Connect credentials.
- All official shipped release binaries, signing, notarization, `remote` verification, GitHub Release promotion, and TestFlight uploads remain strictly on disposable GitHub-hosted runners triggered by pushing an annotated `vX.Y.Z` tag.
- `tend-cd` replaces the slow pre-tag GitHub rehearsal loop locally using warm persistent caches and APFS zero-copy clones.

## Quick start

```sh
# Inspect local toolchains, APFS clonefile, Docker/Kiri, Xcode simulators, Android SDK, and CAS cache
bun run cd -- doctor

# Fast desktop rehearsal (baseline -> candidate -> forward next, with Rust upgrade probe + loopback SSH)
bun run rehearse

# Rehearse desktop + Linux arm64 containers in parallel
bun run rehearse -- --desktop --linux --linux-distros ubuntu-24.04,debian-13

# Full Linux matrix across all pinned GHCR distros (arm64 native + x64 via Rosetta)
bun run rehearse -- --linux --linux-distros all --linux-arch both

# Rehearse iOS (iPhone + iPad concurrently) and Android HVF emulator
bun run rehearse -- --ios --android

# Run everything in parallel + static gates
bun run rehearse -- --all --gates

# Dry-run release cut (verifies clean main preconditions + runs local rehearsal)
bun run cd -- cut

# Only when ready to trigger the official GitHub-hosted release pipeline:
bun run cd -- cut --push
```

## How `tend-cd` makes local rehearsals fast

1. **Content-addressed stage cache (`~/.cache/tend-cd/cas`)**: computes parallel `blake3` hashes of exact stage inputs (`desktop`, `linux-fixture`, `ios-ui-runner`, `ios-sim-app`, `android-apk`) and materializes cache hits in milliseconds via macOS `clonefile(2)`.
2. **Zero-copy APFS scratch workspaces**: isolates `baseline`, `candidate`, and forward-probe `next` checkouts without mutating your working tree, APFS-cloning `.cache/cargo` so incremental `tend-window` and `upgrade` driver links complete in seconds.
3. **Single-pass streaming packaging**: creates deterministic `.tar.gz` update archives and computes `SHA-256` digests in a single write pass with zero `tar` / `shasum` subprocesses.
4. **Native Rust desktop upgrade probe (`tend-cd probe desktop`)**: drop-in Tokio + Hyper replacement for `desktop-upgrade.py` featuring APFS fixture cloning, an event-driven Unix-socket stream proxy, and an in-process `127.0.0.1:0` update feed server.
5. **Parallel mobile and Linux fan-out**: runs iPhone and iPad simulator upgrades concurrently with cached `ios-ui-runner` products, and fans out pinned GHCR Linux distro containers from `tooling/release/runtime-images.json` in parallel under the same hardened sandbox (`--read-only`, `--cap-drop ALL`, `--network none`).

## Cache management

```sh
bun run cd -- cache status
bun run cd -- cache prune --keep-days 14
bun run cd -- cache prune --all
```

## macOS CI checks on this Mac

`bun run ci:mac` runs the macOS jobs of [ci.yml](../.github/workflows/ci.yml) here, in a throwaway clone of your commit merged into its base. After pushing to a pull request, run it straight away:

```sh
git push && bun run ci:mac
```

It posts the tree it is testing to the pull request. CI then waits up to 15 minutes for the result and skips GitHub's Macs if the checks pass. GitHub runs them itself if the checks fail here, if this Mac stops responding, or if the base moved so that the tree no longer matches. Only a status posted by the repository's owner counts. Releases and pull requests from forks always use GitHub's Macs, and main runs them after such a pull request lands.

The checks run as you, on your own Mac, with your installed Xcode. They get a temporary home folder and none of your tokens, but that is not a sandbox: the command refuses commits from a fork's pull request. Ctrl-C stops the checks and hands them back to GitHub. A tree that passed is not tested again with the same macOS, Xcode, Rust and Bun, unless you add `--again`. Logs are in `.cache/tend/mac-ci`; Rust output is kept in `~/.cache/tend-ci` (about 6 GB).

`tooling/mac-test-timings.json` balances the two tracer jobs on GitHub. Refresh it from the `mac-timings.json` a run leaves in its logs when the split drifts.
