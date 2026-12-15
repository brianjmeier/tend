# Tend your agents.

<img align="right" width="116" src="apps/site/tendy/peek.webp" alt="Tendy">

Tend is a desktop app for working with agents. You choose what runs
automatically and when to step in.

Each agent is a **Tendy** with its own live board. A Tendy can draw a
diagram, update a single card without redrawing the rest, or propose
a new layout.

Choose **Lock layout** to keep all proposed changes. On **Home** or a
board you create for **Reviewers**, the layout stays in place across
sessions while new questions and reviews come in.

[**Try the practice garden**](https://tend.brianmeier.dev/) · [Get started](#get-started) · [Skills and docs](https://tend.brianmeier.dev/docs/) · [Contribute](#contributing)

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

The examples come from isolated Tend sessions with Claude Code.
For the phone diagram, we asked Fable just the question above. It used
[`garden.source`](toolkits/garden/source.ts) to check the
[public source](https://github.com/brianjmeier/tend-app) at the running
daemon’s commit. If the exact revision is unavailable, the tool says so.

## Get started

Try the [practice garden](https://tend.brianmeier.dev/) in your browser.
It uses a scripted example and needs no account. To run it locally,
use [Bun 1.4.5](mise.toml) and Node.js 22.12+ for Vite. From the repository
root, run the following commands.

```sh
bun install --frozen-lockfile
bun run dev:scenes 5300
```

Open [Plotmate](http://127.0.0.1:5300/#hero). When Fern asks about the merge,
press <kbd>T</kbd> to jump to the question, then choose **Open**.
The [demo scenes](apps/site/README.md#scenes) use sample data and run
without a daemon or an agent account.

### Your first garden

**Tend is in alpha.** Signed downloads aren’t available yet. You can
[build the desktop app](#desktop-builds) on Apple silicon Macs and Linux
(x64 or arm64).

1. On [first run](https://tend.brianmeier.dev/docs/install.html#first-run),
   choose an agent program for **Home**, your garden of gardens.
   Tend looks for **Claude Code**, **Pi**, and **OpenCode** on your computer.
2. Tell Home’s agent, the **Gardener**, what you need. You can also
   choose **New Tendy** to pick a role and start an agent yourself.
3. Open a Tendy’s board to see its work or leave a comment. Press
   <kbd>T</kbd> to jump to the next agent waiting for your answer.

## Boards, roles and toolkits

### Board

A **garden** is a Tendy and the Tendies under it. Each garden has a
[board](https://tend.brianmeier.dev/docs/board.html) where agents show
their work. Comment on a diagram to ask about a specific step. The
comment goes to the agent that drew it.

### Roles

A [role](roles) gives a Tendy its tools and rules. Two agents can
work on the same draft with different jobs. One writes, the other
reviews. Each has its own board.

### Toolkits

A [toolkit](toolkits) can give agents tools, listeners, and parts to draw
on a board. Its code can also define a **flow**. For example, when a
writer finishes a draft, the toolkit can send it for review and return
the notes automatically.

## Explore the code

| Task | Start here |
| --- | --- |
| Change how a board looks | [React app](apps/app) · [UI kit](apps/app/src/kit) · [Tauri window](native/shell) |
| Write a role or toolkit | [SDK](packages/tend) · [Roles](roles) · [Toolkits](toolkits) · [Worked examples](tests/own/README.md) |
| Try a small example | [Greeter role](tests/own/roles/greeter.ts) · [Greeting toolkit](tests/own/README.md#greeting-the-smallest-toolkit) |
| See how a flow works | [Guide to flows](https://tend.brianmeier.dev/docs/flows.html) · [Review toolkit](toolkits/review-loop) |
| Follow a request | [Client](packages/client) · [Protocol](packages/protocol) · [Daemon](apps/daemon) · [Agent programs](packages/programs) |
| Connect another device | [Machine helper](apps/helper) · [Phone relay](apps/relay/README.md) |
| Build or update the app | [Packaging](apps/pack) · [Installer](apps/install) · [Update channel](apps/channel) · [Releases](docs/releasing.md) |
| Understand the design | [Garden model](backlog/gardens/README.md) · [Rebuild plan](backlog/gardens/rebuild.md) · [Acceptance tests](tests/acceptance) |

## Desktop builds

Use the [pinned Rust toolchain](mise.toml). On macOS you’ll also need the
Xcode command line tools. The [Nix shell](flake.nix) lists the native
Linux dependencies.

From a clean checkout, run `bun install --frozen-lockfile` and
`bun run build`. The build prints the path to the app under
`.cache/tend/build/`.

Back up your data before upgrading. Alpha builds can break compatibility
with older daemons, protocols, SDKs, and custom roles.

- **macOS** stores data in `~/Library/Application Support/dev.tend`
  and logs to `~/Library/Logs/dev.tend/daemon.log`.
- **Linux** stores data in `~/.local/share/dev.tend`
  and logs to `~/.local/state/dev.tend/daemon.log`.

<details>
<summary>Local installs and recovery for maintainers</summary>

**On Apple silicon Macs, `bun run install:local` commits a version and
pushes the tag and branch to `origin`.** It needs a clean, up-to-date
branch tracking `origin` and a Tauri updater key. It checks the build,
signs it, and publishes to the local update channel. Add `--full` to run
all test groups.

Move any other app at `/Applications/Tend.app` aside first. The first run
places Tend and its daemon on the Mac. Later builds appear in the app as
**Refresh to install**.

On Linux, `bun run install:local` builds the desktop app and installs it
for the current user. See the [Linux installer](apps/install/src/linux.ts).

`bun run rollback:local` previews the recovery plan. Adding `--yes`
applies it. `bun run install:local remove` removes the app and daemon.

</details>

## Contributing

Start with the [backlog](backlog/README.md). Tickets live in the repository.
See [how to file a ticket](docs/agents/issue-tracker.md) and
[what the statuses mean](docs/agents/triage-labels.md).

Add a test beside the behavior you change. Run these checks from the root.

```sh
bun run check-types
bun run check-deps
bun run test
```

For native window changes, also run `bun run test:shell`. For its security
policy, navigation rules, or `frames.js`, run `bun run test:seal` too.
[CI](.github/workflows/ci.yml) and the [upgrade checks](docs/releasing.md)
run on pull requests and pushes to `main`.

Follow the commit style in `git log` and open a pull request from your
branch. Brian and the [Upkeep garden](docs/agents/landing.md) handle
landings on `main`, which stays linear and is never rewritten. Agents
follow [AGENTS.md](AGENTS.md).

<details>
<summary>Looking for the earlier apps?</summary>

The [archive branch](https://github.com/brianjmeier/tend/tree/backup/main-before-gardens)
keeps the TypeScript station app and the Rust version in `dioxus/` as they
stood on 20 November 2026. The last station build was `v0.0.1-alpha.268`.

</details>

## License

[MIT](LICENSE) · [Font licenses](apps/app/public/font-licenses.txt)
