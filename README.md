# Tend

> **Alpha — actively changing, breaking changes expected.**
>
> - There is no compatibility promise between builds: the daemon, the SDK, the
>   wire and the role authoring surface all move.
> - `main` is linear and never rewritten. Brian pushes to it; everyone else,
>   people and agents alike, opens a pull request. See
>   [Contributing](#contributing).

**Gardens of agents.**

> Every Tendy has a garden, that you visualize through a board. Boards are the
> visual representation of a garden, not a different concept. Tendy also has a
> role and can spawn more Tendies.

Tend starts with the Home garden, which hosts the rest. Tend draws the work;
what counts as a builder, a review or a pull request is the business of a
role's code, and Tend core has never heard of them.

| Word | Meaning |
|---|---|
| Garden | A Tendy and its Tendies, with their roles. Every Tendy is also a garden. What kind of work it holds is yours to choose. |
| Tendy | The creature. Every agent is one, and it starts more Tendies to do work. |
| Role | What a Tendy is doing: its tools and its rules. |
| Board | How you see a garden. |

## Status

- The product is **Tend**. It runs on macOS on Apple silicon, with a
  helper for a linked Linux machine.
- What is open is the backlog, indexed in
  [`backlog/README.md`](backlog/README.md). The
  goals are in [`backlog/gardens/README.md`](backlog/gardens/README.md) and
  the plan in [`backlog/gardens/rebuild.md`](backlog/gardens/rebuild.md).
- The station app (TypeScript and Tauri) and the Rust version (`dioxus/`) left
  `main` on 20 November 2026. Both are kept whole on the branch
  [`backup/main-before-gardens`](https://github.com/brianjmeier/tend/tree/backup/main-before-gardens).
  The last build of the station app is `v0.0.1-alpha.268`.

## Where things are

| Path | Holds |
|---|---|
| `apps/daemon` | The daemon: one per user, long-lived |
| `apps/app` | The page the window shows, in React |
| `native/shell` | The window, in Tauri |
| `apps/helper` | What runs on a linked machine |
| `apps/pack`, `install`, `channel` | Build, install and update |
| `packages` | The wire, the world (clock, files, processes, network), the SDK, one adapter per agent program |
| `roles`, `toolkits` | The roles and toolkits that ship with Tend |
| `tests/own` | Example toolkits and roles, laid out as your own folder: [what each one is for, and how to put it on a role](tests/own/README.md) |
| `tests/acceptance` | The finish line of the plan |
| `tooling` | The three checks behind `bun run check-deps` |
| `apps/site` | The landing page |
| `backlog` | The tickets and the plans |

## Developing

Bun 1.4.4 or newer, and Rust for the window.

```sh
bun install
bun run check-types
bun run check-deps
bun run test
bun run test:shell
```

Run these locally before landing. [CI](.github/workflows/ci.yml) also checks
pull requests and pushes to main. The Mac job runs the suite, window and
seal tests after the Linux job checks types and dependencies.

The [upgrade gate](docs/releasing.md) runs on pull requests and main.
Pushing a new version tag runs it again before publishing signed Mac,
Linux and Android downloads and uploading the iOS build to TestFlight.
The local installer below serves a separate development channel.

### Installing

```sh
bun run install:local
```

On a Mac with Apple silicon, from a clean checkout that is not behind its
upstream. It commits the next version, runs the types, the checks and the
tests on that commit, builds and signs the update with your Tauri updater key,
and places
`/Applications/Tend.app` with its daemon. Later runs publish an update
the open window offers as "Refresh to install". Move any other app at
`/Applications/Tend.app` away first, such as the older Tend: an install takes
what is there for Tend.

- `bun run install:local --full` runs every test group, not only the ones the
  changes since the last install touch.
- `bun run install:local remove` takes the app and its daemon away.
- `bun run rollback:local` goes back to the build before.

The app keeps its data in `~/Library/Application Support/dev.tend` and its
daemon's log in `~/Library/Logs/dev.tend/daemon.log`.

### Backlog

Tickets live in the repository, not in an external tracker: `backlog/` is
the issue tracker, and [`backlog/README.md`](backlog/README.md) is its index.
The conventions are in
[`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md) and the
statuses in [`docs/agents/triage-labels.md`](docs/agents/triage-labels.md).

### Contributing

- **`main` is linear and never rewritten.** A repository ruleset refuses a
  force-push or a delete, and merge commits are off.
- **Brian pushes to `main`; everyone else opens a pull request.** That
  includes agents.
- **Commit messages follow the log.** `feat(scope):`, `fix(scope):`, `docs:`,
  `chore:`, with a subject that says what changed. `git log` shows the house
  style.
- **Keep the checks green** and add or update the test beside the code you
  touch. The suite runs as plain `bun test`, and a missing suite must not
  pass.
- The agent contract is [`AGENTS.md`](AGENTS.md).
