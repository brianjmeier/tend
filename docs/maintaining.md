# Maintaining Tend

A contributor needs only the [README](../README.md). This page holds the rest.

## Toolchain

[mise.toml](../mise.toml) names the Bun and Rust versions CI uses, and
`rust-toolchain.toml` pins Rust for `rustup`. The check and test scripts
move themselves onto the pinned Bun when `mise` installed it.

## Checks and tests

```sh
bun run check             # types, lint, format and architecture deps in parallel
bun run verify --changed main  # gates + tests affected since main
bun run verify --fast     # gates + non-tracer test suite
bun run verify            # gates + full Bun test suite (suite + lane)
bun run verify --auto     # gates + full suite + shell/seal/computer/words when touched
bun run verify --all      # everything including shell, seal and computer tests
```

Each suite also runs alone: `bun run test`, `bun run test:fast`,
`bun run test:shell`, `bun run test:seal` and `bun run test:computer`.
`bun run check-deps` already runs `check-tree`, `check-boundaries` and
`check-runtime`. The full Mac suite needs the Xcode command line tools and a
graphical login. The Computer Use tests need macOS.

`bun run dev:kit 5299` shows the UI kit with no daemon.

## The Mac's local update channel

On a Mac that holds the update signing key (`~/.tauri/tend.key`, or
`TAURI_SIGNING_PRIVATE_KEY` and its password), `bun run install:local`
publishes instead of only installing. It raises the version in a commit,
runs the tests, signs the build, serves it to the installed Tend as an
update, then pushes the commit and a `local/v` tag to `origin`. `--full` runs
every test and `--untested` runs none. Without the key it builds and installs
the checkout, and leaves its commits and remote alone.

Keep development builds and public builds on separate OS accounts, and use a
separate account for installation and recovery tests.
[Release and upgrade notes](releasing.md) explain why their version numbers
and update channels differ.

## Benchmarks

`bun run bench:backend` runs the [backend benchmarks](backend-benchmark.md)
with local stand-ins. The second argument sets the agent count, so
`bun run bench:backend 3 100` runs three rounds with 100 agents.
Use `--mixed` for inherited tools, `--boards` for a distinct board per
agent or `--cold` to [measure peer linking](backend-review.md).
On Apple silicon with Docker, `bun run bench:cross 3 100` measures
[concurrent macOS to Linux links](backend-cross.md) over OpenSSH.

## CI and releases

[CI](../.github/workflows/ci.yml) runs on pull requests except components
targeting `codex/public/pre-main`. On a push to main,
[the main workflow](../.github/workflows/main.yml) reuses a successful PR
check only for the same tree and base commit. Otherwise it runs CI again.
[Upgrade checks](../.github/workflows/update.yml) run during delivery or when
a maintainer explicitly starts a rehearsal.

- [Landing a change](agents/landing.md)
- [Update design](updates.md) and [release process](releasing.md)
- [Resource leases](leases.md) for browser and database use with Leasehold

## Test fixtures

The Pi replay cases retain the event sequence from the original captures.
The public fixtures use sample values for private text, tool descriptions
and prompt sections. Their checksums cover the sanitized fixtures.
