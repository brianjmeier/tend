# Tend

Tend gives each coding agent a board where you can see its work and answer
its questions. A garden holds a Tendy and the Tendies it starts. Roles give
them tools and rules. Personal toolkits can teach those roles new ways to
work.

This alpha source snapshot targets Apple silicon Macs with an optional
linked Linux machine. The phone client pairs with the daemon. Mobile build
commands in this tree target development and testing.

## First run

Choose an agent program for Home. After setup you can try the practice
garden or skip it. Reopen the tour in Settings under Look and keys.
The practice garden uses sample data and does not send messages to your
agents or change your repositories.

[Computer Use on Mac](docs/computer-use.md) is optional and off by default
for every shipped role. Read the permission notes before enabling it.
A Tendy on a linked machine can operate the Mac through the same toolkit.

Tend includes built-in roles and toolkits in each build. In Settings,
**Ask Home** lets you review a request for help with a personal toolkit
before sending it. Updating the app leaves your local edits in place.

## Explore the code

- [The daemon](apps/daemon) holds state and runs the tools.
- [The page](apps/app) draws the boards in a [Tauri window](native/shell).
- [The SDK](packages/tend) defines roles and toolkits.
- [Examples](tests/own/README.md) show how a personal toolkit is put together.
- [The relay](apps/relay/README.md) connects phones and daemons.
- [Update design](docs/updates.md) and [release process](docs/releasing.md)
  describe compatibility and distribution.

## Development

Use the Bun and Rust versions in [mise.toml](mise.toml). The Mac suite
requires the Xcode command line tools and a graphical login.

```sh
bun install --frozen-lockfile
bun run check-types
bun run check-deps
bun run test
bun run test:shell
bun run test:computer
bun run test:seal
```

Run `bun run dev:kit 5299` to explore the UI kit. The local installer can
replace an existing installation. Use a separate development account for
installation and recovery testing.

## License

Tend is distributed under the [MIT license](LICENSE). The bundled Caveat
and Geist fonts are covered by the [SIL Open Font License](apps/app/public/font-licenses.txt).


## Test fixtures

The Pi replay cases retain the event sequence from the original captures.
The public fixtures use sample values for private text, tool descriptions
and prompt sections. Their checksums cover the sanitized fixtures.
