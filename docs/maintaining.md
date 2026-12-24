# Maintaining Tend

A contributor needs only the [README](../README.md). This page holds the rest.

## Toolchain

[mise.toml](../mise.toml) names the Bun and Rust versions CI uses, and
`rust-toolchain.toml` pins Rust for `rustup`. The check and test scripts
move themselves onto the pinned Bun when `mise` installed it.

## Checks and tests

```sh
bun run verify                 # check, then test, then what else your change needs
bun run verify --fast          # checks and the quick suite
bun run verify --changed main  # checks and the tests a change since main reaches
bun run verify --all           # everything, whatever changed

bun run check                  # types, lint, format and deps, together
bun run check types            # one of them, or words or clippy
bun run test                   # every Bun test
bun run test seal              # one suite: suite, lane, mac, shell, seal, computer,
                               # journeys, or driver on GitHub's Macs only
bun run test ./packages/kit    # some files
```

`verify` adds the shell, seal and Computer Use tests when the change since
`origin/main` touches them. When it touches shipped roles or toolkits, it
also runs `check words`, which needs a signed-in `claude`.
`bun tooling/verify-mcp.ts` checks inherited MCP servers against the agent
programs installed on this Mac.

The checks and tests move themselves onto the pinned Bun when `mise`
installed it. The full Mac suite needs the Xcode command line tools and a
graphical login. The Computer Use tests need macOS.

`bun run test journeys` starts a Tend in development for a person who does not
exist and uses it in a real page, step by step. Name one, such as `first-run`,
to run it alone. Each keeps its pictures, the page's text, Tend's log and its
result under `.cache/tend/journeys/<name>/<commit>/`. On a Mac it uses WebKit, and
elsewhere it needs Chrome or Chromium. `verify` does not run them.

`TEND_DEV_PORT=5311 bun run dev` serves the page on another port, so two
checkouts run side by side.

`bun run dev:kit 5299` shows the UI kit with no daemon, and
`bun run dev:scenes 5299` shows the app on made-up data.

## The Mac's local update channel

`bun run publish:local` publishes the checkout to the Tend installed on this
Mac. It needs the update signing key: `~/.tauri/tend.key`, or
`TAURI_SIGNING_PRIVATE_KEY` and its password. It raises the version in a
commit, runs the tests, signs the build, serves it to the installed Tend as
an update, then pushes the commit and a `local/v` tag to `origin`. `--full`
runs every test and `--untested` runs none.

`bun run install:local` only builds and installs. It never commits or pushes.

Keep development builds and public builds on separate OS accounts, and use a
separate account for installation and recovery tests.
[Release and upgrade notes](releasing.md) explain why their version numbers
and update channels differ.

## Benchmarks

`bun run bench` runs the [backend benchmarks](backend-benchmark.md)
with local stand-ins. The second argument sets the agent count, so
`bun run bench 3 100` runs three rounds with 100 agents.
Use `--mixed` for inherited tools, `--boards` for a distinct board per
agent or `--cold` to [measure peer linking](backend-review.md).
On Apple silicon with Docker, `bun run bench cross 3 100` measures
[concurrent macOS to Linux links](backend-cross.md) over OpenSSH.

## Branches

Name a branch `<author>/<feature>`, such as `ada/calmer-cards`. The author is
the person the work is for, never the agent program that wrote it. Workflows
use `ci/`. A ruleset on GitHub lists the authors and refuses any other new
branch, so add a maintainer there before their first push.

GitHub deletes a branch when its pull request merges.
[An hourly workflow](../.github/workflows/closed-branch.yml) deletes it when the
pull request is closed, unless the branch moved or an open pull request uses it.
**Restore branch** on the pull request brings it back. The workflow deletes it
again if the pull request closed less than 6 hours ago and is still closed.

## CI and releases

[CI](../.github/workflows/ci.yml) runs on pull requests except components
targeting an `<author>/pre-main` batch. On a push to main,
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
