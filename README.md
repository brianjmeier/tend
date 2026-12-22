# Tend

<img align="right" width="116" src="apps/app/src/spawn/tendy-peek.webp" alt="Tendy">

Tend gives each coding agent a board where you can see its work and answer
its questions. It runs your agents on Claude Code, Pi or OpenCode.

[Website](https://tend.brianmeier.dev) · [Docs](https://tend.brianmeier.dev/docs/) · [Interactive demo](https://tend.brianmeier.dev/scenes/index.html#decide)

Tend runs on Apple silicon Macs and Linux. It is in alpha, so expect rough
edges and changes between builds. Adopt it at your own risk.

## Install

[Download the latest release](https://github.com/brianjmeier/tend/releases/latest)
for an Apple silicon Mac or Linux, then follow
[Install and first run](https://tend.brianmeier.dev/docs/install.html).

To build from source instead, you need
the Bun version in [mise.toml](mise.toml) and Claude Code, Pi or OpenCode.

```sh
git clone https://github.com/brianjmeier/tend.git
cd tend
bun install --frozen-lockfile
bun run install:local
```

## Open source

### Explore the code

- [The daemon](apps/daemon) holds state and runs the tools.
- [The page](apps/app) draws the boards in a [Tauri window](native/shell).
- [The SDK](packages/tend) defines roles and toolkits.
- [Resource leases](docs/leases.md) cover browser and database use with Leasehold.
- [Examples](tests/own/README.md) show how a personal toolkit is put together.
- [The relay](apps/relay/README.md) connects phones and daemons.
- [Update design](docs/updates.md) and [release process](docs/releasing.md)
  describe compatibility and distribution.

### Development

Use the Bun and Rust versions in [mise.toml](mise.toml) (`rust-toolchain.toml`
pins Rust automatically for `rustup`, and the check/test scripts re-exec onto
the pinned Bun when installed via `mise`). The Mac suite requires the Xcode
command line tools and a graphical login. These commands are for Apple silicon
Macs. The Computer Use tests require macOS.

```sh
bun install --frozen-lockfile
bun run check             # types, lint, format and architecture deps in parallel
bun run verify --changed  # gates + tests affected by your changes
bun run verify --fast     # gates + non-tracer test suite
bun run verify            # gates + full Bun test suite (suite + lane)
bun run verify --auto     # gates + full suite + shell/seal/computer/words when touched
bun run verify --all      # everything including shell, seal and computer tests
```

Individual suites are also available directly (`bun run test`,
`bun run test:fast`, `bun run test:shell`, `bun run test:computer`,
`bun run test:seal`). Note that `bun run check-deps` already runs `check-tree`,
`check-boundaries` and `check-runtime`.

Use `bun run bench:backend` for [backend benchmarks](docs/backend-benchmark.md)
with local stand-ins. The second argument sets the agent count, so
`bun run bench:backend 3 100` runs three rounds with 100 agents.
Use `--mixed` for inherited tools, `--boards` for a distinct board per
agent or `--cold` to [measure peer linking](docs/backend-review.md).
On Apple Silicon with Docker, `bun run bench:cross 3 100` measures
[concurrent macOS to Linux links](docs/backend-cross.md) over OpenSSH.

From a clean checkout, `bun run build` creates a development build under
`.cache/tend/build/` without installing it. Keep development builds and
public builds on separate OS accounts. [Release and upgrade notes](docs/releasing.md)
explain why their version numbers and update channels differ.

Run `bun run dev:kit 5299` to explore the UI kit. The local installer can
replace an existing installation. Use a separate development account for
installation and recovery testing.

### Contributing

Add a test beside the behavior you change. Run the relevant checks from
the repository root. Open a pull request with the problem you saw, how to
reproduce it and the result you expect. [CI](.github/workflows/ci.yml)
runs on pull requests except components targeting `codex/public/pre-main`.
On a push to main, [the main workflow](.github/workflows/main.yml) reuses a successful PR check
only for the same tree and base commit. Otherwise it runs CI again. [Upgrade checks](.github/workflows/update.yml)
run during delivery or when a maintainer explicitly starts a rehearsal.

### License

Tend is distributed under the [MIT license](LICENSE). The bundled Caveat
and Geist fonts are covered by the [SIL Open Font License](apps/app/public/font-licenses.txt).

### Test fixtures

The Pi replay cases retain the event sequence from the original captures.
The public fixtures use sample values for private text, tool descriptions
and prompt sections. Their checksums cover the sanitized fixtures.
