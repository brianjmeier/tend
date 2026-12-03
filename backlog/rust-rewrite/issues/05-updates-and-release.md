# 05 · Updates running, Rust release pipeline

Status: ready-for-agent
Status was: ready-for-agent (run sheet step 10, `03` section 5, second item)
Created: 2026-11-04

## Why
N3 (`tend-update`) and A16 (`tend-app/src/updater.rs`) exist and are tested, but nothing runs them:
the app never starts its update loop, Settings › Updates says "This daemon does not serve these
settings yet", and no tooling makes a Rust release the loop could take. Read against a real daemon,
three more gaps:

1. The running daemon names its build `tend-daemon-<version>` (`tend-daemon/src/main.rs:193`), and
   N3 parses the whole id as a version, so every stage is refused "below the floor".
2. C3's `Files` keeps no mode, so a staged app's programs land without their x bit: a swapped
   build cannot run (the `shortcut:` in `tend-update/src/lib.rs`).
3. The loop swaps by itself once the daemon holds. The design (`05-forms-settings` "This Mac",
   `gardens.html` Settings) draws "1.4.2 is ready. You're on 1.4.1." with **Install and restart**,
   as TS's `updates.install` was a press. The person presses; the hold until idle follows.

## What
### C3 `tend-world`
- `Files::write_program(p, bytes)`: as `write_atomic`, a file the system may run (0755).
- `Files::is_program(p)`: whether a file is one. Both real and fake keep the contract; any other
  `Files` (test wrappers) answers both `Unsupported` until it needs them.

### N3 `tend-update`
- The running build's version is read from `tend-daemon-X.Y.Z` (a bare `X.Y.Z` still reads).
- An archive entry with any x bit is staged with `write_program`; others with `write_atomic`.
- `version_of(text)` is public, so the app reads its own version the same way.

### A16 `tend-app`
- `run_updates` stages by itself, then shows the ready line with the Install press and waits for
  the person's press before the hold. Its lines are `UpdatesView`s (line, press, version chip):
  - nothing newer: "Tend is up to date." with the running version as an ok chip;
  - staged: "X is ready. You're on Y." with **Install and restart**;
  - pressed: "X installs once no agent is working.";
  - swapped: "X is installed; restarting into it.", then `Relaunch`;
  - refusals and waits as today.
- Settings › This Mac draws Updates from the app's own updater (a root context), not a daemon read.
  A build with no channel says "This build has no update channel." and offers nothing.
- R1: the channel (feed URL and the app's update key) is compiled in from `TEND_UPDATE_FEED` and
  `TEND_UPDATE_KEY`; the loop runs only when both are set and the app runs from a `.app` bundle.
  `Install.version` is the app's own package version.
- R1 relaunch: once swapped, the app starts a shell that waits for this process to end and then
  `open -n`s the bundle with the same arguments, and exits. The new app's N1 replaces the daemon of
  the old build (D34's handover keeps it serving).

### Release pipeline: `cargo xtask release`
`cargo xtask release --version X.Y.Z --floor A.B.C --out <dir> (--key <file> | --dry-run)` (since `11-signing.md`: no `--base-url`; GitHub Releases, `rust-v<version>`, feed on `rust-latest`)
1. Clones HEAD into `<out>/source` (a shared local clone: the daemon's build reads the commits it
   was built from), stamps X.Y.Z as `tend-app`'s and `tend-daemon`'s package versions there (so the
   app's `BUILD` and the daemon's build id agree), and builds `tend-app` (desktop), `tend-daemon`
   and `tend-helper` in release into the target folder's `release-export`, with the feed
   `<url>/latest.json` and the update key compiled in. The checkout's own sources are untouched.
2. Assembles `Tend.app` (`Contents/Info.plist` naming X.Y.Z and `dev.tend`, `Contents/MacOS/` the
   three programs) and packs `Tend-X.Y.Z.app.tar.gz`, x bits kept.
3. Signs it with minisign (prehashed), the trusted comment
   `timestamp:T\tfile:<name>\tversion:X.Y.Z\tfloor:A.B.C\tsha256:<digest>`, and writes the feed
   `latest.json` `{ "url": "<url>/<name>", "signature": … }`.
4. `--dry-run` generates a throwaway key in `<out>` instead of reading one. Nothing is uploaded,
   tagged or published, ever: publishing is a later, separate step.

Test: the packaging and signing functions make an archive that N3's real `MinisignKey` and
`UpdateCore` stage from a fake feed (`xtask/tests/release.rs`). Proof: one dry run into a temp folder.

## Needs Brian (not guessed)
- The Rust app's update key pair (minisign, password-protected): its public half compiled into
  releases as `TEND_UPDATE_KEY`, its secret half for `--key`, with `TEND_UPDATE_KEY_PASSWORD`.
- Where releases are served (the `--base-url`), and the tag/upload step that publishes them.
- A Developer ID identity and notarization for the bundle; the dry run's programs carry only the
  linker's ad-hoc signature.
- ~~A Finder-launched bundle has no `--under`, and R1 refuses to start without one.~~ Ruled and
  built (run sheet 9i (j)): a release with no `--under` runs on the person's install file
  (`dev.tend/install.json`: repository, data folder, machine), shown and changed in Settings › This
  Mac for the next launch.

## Left
- Download progress ("Downloading 8 of 20 MB") has no source: the fake and real `Http` answer whole bodies.
- Linux far daemons' update (D16's `update`) and the phone builds are not part of this pipeline.
- `Switch now` (cut running work) is not offered; the press waits for idle.
