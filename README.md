# Tend

<img align="right" width="136" src="apps/site/tendy/peek.webp" alt="Tendy peeking over the edge">

**Tendy loves Gardens.** He loves them so much he has a Garden of Gardens.
He calls it **Home**.

He doesn’t trust anyone else to take care of them, so he clones himself.

The clone, of course, feels exactly the same way.

By breakfast, six Tendies have watered the same tomato plant.

So Tendy gives everyone a name and a **role**. Tendies are
**coding agents**, after all. Moss, the Builder, writes a little program
to water the plant once a day. Clover, the Reviewer, reads it twice.

> “Once a day per plant, or once a day per Tendy?”

“Ah,” says Moss.

Clover’s notes go straight to Moss. The fix goes straight back to Clover.
That’s how work [**flows**](https://tend.brianmeier.dev/docs/flows.html)
in this Garden. Tendy gets to finish his breakfast.

Every Garden has a **Board** where you and the Tendies can follow the
work. Back at Home, you can see the new watering schedule and Clover’s
approval.

Then it starts to rain.

Press <kbd>T</kbd> to jump to Moss’s question for you.

> “Does that count?”

## Try Tend

[**Try the practice garden**](https://tend.brianmeier.dev/) · [Run locally](#run-it-locally) · [Docs](https://tend.brianmeier.dev/docs/) · [Contribute](#contributing)

<a href="https://tend.brianmeier.dev/">
  <picture>
    <source media="(max-width: 540px) and (prefers-color-scheme: dark)" srcset="apps/site/preview-390-dark.png">
    <source media="(max-width: 540px)" srcset="apps/site/preview-390-light.png">
    <source media="(prefers-color-scheme: dark)" srcset="apps/site/preview-1440-dark.png">
    <img src="apps/site/preview-1440-light.png" alt="Try the Plotmate practice garden. Sprig’s code has one approval. Moss is writing the error message. Fern asks whether to merge now or wait.">
  </picture>
</a>

In the [practice garden](https://tend.brianmeier.dev/), Fern has a
different question. Should the code go in while Moss is still writing
the error message? Choose **Wait** to leave the pull request open, then
**Try again** and **Now** to watch Fern merge it. Only the example changes.

## Run it locally

Use [Bun 1.4.5](mise.toml) and Node.js 22.12+ for Vite. Start the demo
from the repository root.

```sh
bun install --frozen-lockfile
bun run dev:scenes 5300
```

Open [Plotmate](http://127.0.0.1:5300/#hero). When Fern asks about the merge,
press <kbd>T</kbd> to jump to the question, then choose **Open**.
The [demo scenes](apps/site/README.md#scenes) use sample data and run
without a daemon or an agent account.

## Your first garden

**Tend is in alpha.** Signed downloads aren’t available yet. You can
[build the desktop app](#desktop-builds) on Apple silicon Macs and Linux
(x64 or arm64).

On [first run](https://tend.brianmeier.dev/docs/install.html#first-run),
Tend looks for **Claude Code**, **Pi**, or **OpenCode** on your computer.
Choose one for **Home**, your first garden. Tell its Gardener what you
need, or choose **New Tendy** to start an agent yourself.

Every Tendy has a garden of its own and can start more Tendies. Open
any Tendy’s board to see its work, comment on a drawing, or answer it
directly.

A role gives a Tendy its tools and rules. A **flow** is how work moves
between Tendies. The [review toolkit](toolkits/review-loop) handles the
handoffs between Moss and Clover. You can write a different flow for
your own garden.

The [Greeter role](tests/own/roles/greeter.ts) and its
[Greeting toolkit](tests/own/README.md#greeting-the-smallest-toolkit)
show how to give an agent a tool and a board of its own.

## Explore the code

| Task | Start here |
| --- | --- |
| Change how a board looks | [React app](apps/app) · [UI kit](apps/app/src/kit) · [Tauri window](native/shell) |
| Write a role or toolkit | [SDK](packages/tend) · [Roles](roles) · [Toolkits](toolkits) · [Worked examples](tests/own/README.md) |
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
