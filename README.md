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

To run it from source, see [Contributing](#contributing).

## Contributing

### Run your copy

You need [Bun](https://bun.sh) 1.5 or newer and Git. To give Tend something
to run, have Claude Code, Pi or OpenCode installed too.

```sh
git clone https://github.com/brianjmeier/tend.git
cd tend
bun install --frozen-lockfile
bun run dev
```

Open <http://127.0.0.1:5299>. Edits to the page show at once. An edit to
the daemon starts the daemon again and leaves the page open.

This copy keeps its own data and never touches a Tend you have installed.
It has no desktop window, so window features such as updates are missing.

### Check and send a change

1. Fork the repository on GitHub and make a branch.
2. Make the change, with a test beside it. `bun test <file>` runs one test file.
3. Run the checks and the tests your change affects:

   ```sh
   bun run verify --changed main
   ```

4. Open a pull request. Say what was wrong, how to see it and what happens now.

CI runs everything else.

### Try it as the real app

You only need this for a change to the desktop window or the installer.

```sh
bun run install:local
```

**This replaces the Tend installed on your computer** and keeps its data.
Quit Tend first. Uncommitted changes are included. If your computer is
missing something, such as Rust, it lists everything at once with the
commands to run. `bun run install:local remove` takes the app away again and
keeps the data.

To build the app without installing it, run `bun run build --dirty`. It
prints where the app is.

### Find your way around

- [The daemon](apps/daemon) holds state and runs the tools.
- [The page](apps/app) draws the boards in a [Tauri window](native/shell).
- [The SDK](packages/tend) defines roles and toolkits, with
  [examples](tests/own/README.md).
- [The relay](apps/relay/README.md) connects phones and daemons.
- [Maintaining Tend](docs/maintaining.md) covers every test suite, benchmarks,
  CI and releases.

## License

Tend is distributed under the [MIT license](LICENSE). The bundled Caveat
and Geist fonts are covered by the [SIL Open Font License](apps/app/public/font-licenses.txt).
