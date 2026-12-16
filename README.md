# Tend

<img align="right" width="116" src="apps/app/src/spawn/tendy-peek.webp" alt="Tendy">

Tend gives each coding agent a board where you can see its work and answer
its questions. Each agent is a Tendy with a garden of its own, where it puts
the Tendies it starts. Roles give them tools and rules. Personal toolkits can
teach those roles new ways to work.

[Try the interactive demo](https://tend.brianmeier.dev/scenes/index.html#decide) · [Read the docs](https://tend.brianmeier.dev/docs/)

Open Fern’s question about pull request #41. You can decide whether to
merge, add a changelog entry and tell Moss. The demo uses sample data in
your browser. It needs no account and makes no changes on GitHub.

> [!WARNING]
> Tend is in early alpha. It changes every week, things break, and there
> are no downloads yet: you build it from source. Adopt it at your own
> risk, keep backups, and try it on work you can afford to redo.

Tend runs on Apple silicon Macs and Linux. The phone client pairs with the
daemon. Mobile builds here are for development and testing.

## First run

Install and sign in to Claude Code, Pi or OpenCode. If Tend finds one
program, it starts Home with it. If it finds several, choose one.
After setup you can try the practice garden or skip it. Reopen the tour in Settings under Look and keys.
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

## What’s waiting on me?

Fern needs you to pick a day for the newsletter. Press <kbd>T</kbd> to
jump to the question. Answer it, then press <kbd>T</kbd> again to find
the next one.

<img src="docs/boards/fern.png" width="354" alt="Fern is waiting for a decision on the newsletter. The choices are Tuesday and Thursday.">

## Can a Tendy walk me through my code?

Yes. A Tendy can trace an input through a function, annotate the lines
that decide the result, and show how the output changes for different
inputs. You can ask a follow-up right on the diagram.

Here’s Petunia’s walkthrough of the distance calculation behind
<kbd>T</kbd>. When nothing on your board needs you, Tend looks for the
[nearest waiting agent](apps/app/src/frame/next.ts). **Fern comes up
first, even though Moss asked earlier.** From Draft, Fern is two links
away and Moss is four.

<img src="docs/boards/distance.png" width="729" alt="Petunia’s board connects a tree diagram to the distance function and a table of four calls. Draft and Fern share Home and Newsletter, so only one link up and one down count.">

Petunia used [OpenUI Lang](https://www.openui.com/) to combine a diagram,
annotated code, and a table in one card. Agents build their boards with
the same [components](apps/app/src/descriptions/drawn.tsx) Tend uses.

## How does one phone reach agents on several machines?

**Your phone pairs with one computer at a time.** Pair it with the
computer that links to your other machines and you can see their agents
on the same board. Home can run on a different machine.

Both the phone and the paired computer connect to a [relay](apps/relay/README.md).
The relay carries encrypted messages between them. When you answer a
question from a linked machine, the paired computer forwards your reply
over SSH to the machine that holds the question.

<img src="docs/boards/phone.png" width="850" alt="The paired daemon connects to a relay and reaches other machines over SSH. The phone connects to the same relay. Push notifications wake the phone separately.">

## What’s a listener in Tend?

> A listener is a small piece of code that watches something outside your conversation on a timer and mails a Tendy only when there is a reason to wake it.

That’s how Daffodil explained it. Listeners run while **Automations** are
on for that garden. In a separate session, we asked Lily to draw an
example on the board.

![A listener checks CI periodically while Automations are on. Running checks need no action. A failed check sends the agent a message.](docs/boards/listener.png)

These examples came from isolated sessions with Claude Code. To see
how your own build works, ask Home to check the code. The
[`garden.source` tool](toolkits/garden/source.ts) fetches the public
archive for the daemon’s exact commit. It searches locally and reports
when the revision is unavailable.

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

## Contributing

Add a test beside the behavior you change. Run the relevant checks from
the repository root. Open a pull request with the problem you saw, how to
reproduce it and the result you expect. [CI](.github/workflows/ci.yml)
runs on pull requests and pushes to main. [Upgrade checks](.github/workflows/update.yml)
run during delivery or when a maintainer explicitly starts a rehearsal.

## License

Tend is distributed under the [MIT license](LICENSE). The bundled Caveat
and Geist fonts are covered by the [SIL Open Font License](apps/app/public/font-licenses.txt).


## Test fixtures

The Pi replay cases retain the event sequence from the original captures.
The public fixtures use sample values for private text, tool descriptions
and prompt sections. Their checksums cover the sanitized fixtures.
