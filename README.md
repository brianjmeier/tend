# Tend

Tend gives each coding agent a board where you can see its work and answer
its questions. A garden holds a Tendy and the Tendies it starts. Roles give
them tools and rules. Personal toolkits can teach those roles new ways to
work.

[Try the interactive demo](https://tend.brianmeier.dev/scenes/index.html#decide) · [Read the docs](https://tend.brianmeier.dev/docs/)

Open Fern’s question about pull request #41. You can decide whether to
merge, add a changelog entry and tell Moss. The demo uses sample data in
your browser. It needs no account and makes no changes on GitHub.

This is alpha source for Apple silicon Macs and Linux. The phone client
pairs with the daemon. Mobile builds here are for development and testing.

## First run

Install and sign in to Claude Code, Pi or OpenCode. If Tend finds one
program, it starts Home with it. If it finds several, choose one.
After setup you can try the practice
garden or skip it. Reopen the tour in Settings under Look and keys.
The practice garden uses sample data and does not send messages to your
agents or change your repositories.

[Computer Use on Mac](docs/computer-use.md) is optional and off by default
for every shipped role. Read the permission notes before enabling it.
A Tendy on a linked machine can operate the Mac through the same toolkit.

Tend includes built-in roles and toolkits in each build. In Settings,
**Ask Home** lets you review a request for help with a personal toolkit
before sending it. Updating the app leaves your local edits in place.

## Share a board

Ask a Tendy to export its board as HTML or Mermaid. Check the file before
sharing it. Tend makes a static copy and leaves out scripts, form controls
and comments. A page’s own styles and scripts can conceal text that still
appears in a static copy. Export selected cards to limit what you share.

On macOS, the export uses WebKit. On Linux the daemon needs a local Chrome
or Chromium installation for exports and their previews.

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
requires the Xcode command line tools and a graphical login. These
commands are for Apple silicon Macs. The Computer Use tests require macOS.

```sh
bun install --frozen-lockfile
bun run check-types
bun run check-deps
bun run test
bun run test:shell
bun run test:computer
bun run test:seal
```

From a clean checkout, `bun run build` creates a development build under
`.cache/tend/build/` without installing it. Keep development builds and
public builds on separate OS accounts. [Release and upgrade notes](docs/releasing.md)
explain why their version numbers and update channels differ.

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
