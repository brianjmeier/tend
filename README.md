# Tend

> **Alpha — actively changing, breaking changes expected.**
>
> - The public alpha has no compatibility promise between builds: the daemon,
>   SDK, wire and station authoring surface all move, and a station written
>   against one alpha may need edits for the next.
> - The main value proposition is still being discussed. Expect drastic
>   changes — nothing here is stable, including the shape of the product.
> - **Remote Linux machines (devboxes)** are the least-tested part of the
>   tree. Everything under `machine: ssh(...)` — provisioning, the hosting
>   daemon, its cutover between builds — may break between alphas. The goal
>   is that a new version installs with no manual work; today you may still
>   have to do something by hand. That is tracked by
>   [REL-04 — update Tend without manually replacing the app](backlog/releases/issues/04-app-updates.md)
>   (the remote-daemon half is REL-03, not yet on `main`).
> - `main` is linear and never rewritten, and every change to it is a PR that
>   Brian approved (a ruleset enforces both). Everyone else — people and agents alike — opens a pull request. See
>   [Contributing](#contributing).

**A UI for the workflows you write.** You write a workflow as trusted
TypeScript — a station — and Tend gives it a place on screen: stations hold the
sessions they control, sessions move between them, and the work stays visible,
takeable, and there when you come back. Tend renders your workflow; it never
defines one. What counts as a worker, a review, or a pull request is your
code's business — Tend core has never heard of them.

It is also the surface where the agents inside those sessions and the person
watching them see each other. The same SDK is in every hand: what an agent can
draw, your station code can draw, and the other way round.

## Status

The current alpha is `TEND_BUILD_VERSION` in
`packages/protocol/src/wire-vocabulary.ts`, and a build matches its daemon and
SDK exactly (see [Versions](#versions-and-installing-an-older-build)). The
earlier `0.1.x` development builds precede this reset.

Tend supports local daily-driver use on macOS: the native app starts one
durable TypeScript daemon, discovers trusted station directories, renders their
views and sessions, and carries the same scoped SDK to station code, the app,
and agents. Linux desktop, remote Linux hosting and the phone app exist and
work, with the caveats in the banner above.

### The Rust rewrite (`dioxus/`), in parallel

A Rust version of Tend is being built **next to** this one, on `main`, in
[`dioxus/`](dioxus/README.md): a Dioxus app for desktop and phone, then a Rust
daemon and stations. It is not the product yet.

- **The TypeScript/Tauri app stays the product** and keeps shipping until the
  Dioxus app is stable enough for daily work. Nothing is deleted before then.
- The two apps share no code. Their only seam is the wire contract, generated
  from `packages/tend/src/catalogue.ts` and checked against it.
- `dioxus/` has its own gates (`cargo test` and WebKit component tests), is not in
  the `bun test` shards and is never in a release build.
- It runs isolated: its own data folder, never `~/.config/tend` or the installed
  daemon.

Plan, rulings and progress: [`backlog/rust-rewrite/`](backlog/rust-rewrite/README.md).

## How it fits together

One sentence per layer; the full picture — modules, seams, sources of truth,
failure invariants — is [`docs/architecture.md`](docs/architecture.md).
The public authoring surface lives in [`packages/tend/`](packages/tend/README.md).

```
   your station code (trusted TypeScript)          agents (pi sessions)
              │  Tend SDK                                 │  same SDK, as tools
              ▼                                           ▼
   ┌──────────────────────────────────────────────────────────────────┐
   │  daemon  (apps/daemon, Bun + Effect)  — one per user, long-lived │
   │  state · station hosting · sessions · machines · phone gateway   │
   └───────────────┬──────────────────────────────┬───────────────────┘
                   │ wire (packages/protocol)      │ ssh + provisioning
                   ▼                               ▼
   ┌───────────────────────────┐        ┌──────────────────────────┐
   │ native shell (Rust/Tauri) │        │ hosting daemon on a      │
   │ desktop · Android · iOS   │        │ remote Linux machine     │
   │  └ webview: renderer+kit  │        │ (same build as the app)  │
   └───────────────────────────┘        └──────────────────────────┘
```

- **Station code** — your workflow, installed and trusted. It runs inside the
  daemon and speaks the SDK (`packages/tend/`). Tend interprets nothing it is
  handed: draws are opaque, and no workflow concept earns a core code path.
- **Daemon** (`apps/daemon/`) — one long-lived process per user. Owns state,
  hosts stations, runs sessions in a terminal multiplexer, reaches remote
  machines, and serves the phone gateway. Effect lives here and only here.
- **Native shell** (`native/tend-shell/`) — one Rust crate. On the desktop it
  supervises the daemon and owns windows, settings and updates; on every
  platform it holds the sealed connection to a daemon.
- **Renderer and kit** (`packages/renderer/`, `packages/kit/`) — React over
  plain daemon view models, shared by the desktop and mobile webviews, holding
  only ephemeral state. `apps/desktop/` and `apps/mobile/` are the platform
  entries and adapters around it.
- **Contracts** (`packages/protocol/`, `packages/boards/`) — the wire
  vocabulary and the pure board model both ends agree on.
- **Remote machines** — a station may run on a Linux host over SSH; the
  reading daemon on your Mac provisions a hosting daemon there at the app's
  exact build and keeps it converged. Alpha-grade; see the banner.
- **Phone** — the mobile app is a window onto a home daemon, through a
  sealed line direct on the LAN or via a relay. Details in
  [Tend on phones and tablets](#tend-on-phones-and-tablets).

The tree follows those layers, plus `apps/cli/`, `apps/relay/`, `apps/site/`
(separate executable/deployment roots) and `tooling/`, `tests/acceptance/`,
`examples/` (build tools, cross-feature tests, copy-owned workflow templates).
Unit tests stay beside their code. The directory map with extension guidance is
[`docs/architecture.md` §8](docs/architecture.md#8-directory-map-and-extension-guidance).

## Getting started (using Tend)

[`docs/getting-started.md`](docs/getting-started.md) takes you from a release
download to a first station and session. A station is your configurable view
and actions over sessions. Tend ships Workers today; Pull requests and Tunnels
are planned. You can configure or customize Workers and write stations of your
own. Managed source updates with Tend. **Customize** copies Workers under the
same name into your stations directory; the copy takes over, keeps your
settings, and stops updating with Tend. There is no return-to-managed action
yet; the proposed flow would preserve your copy before switching back. Tend
renders the workflow you write; it does not prescribe one. The short version:

1. **Install a release** — `v0.0.1-alpha.N` on this repository's GitHub
   releases: a signed DMG for macOS, `.deb` / `.rpm` / AppImage for Linux.
   The repository is private and you are here by invitation, so the release
   page is behind your GitHub login; if no tagged release is up yet, build
   from a checkout instead (below).
2. **Install what Tend does not carry** — an agent program (`pi` on your
   `PATH`, current release) and a terminal multiplexer (`zellij` ≥ 0.44.1 or
   `tmux`). The multiplexer goes on whichever machine runs sessions.
3. **Open Tend**. The app packages Station builder source and copies it into
   the stations directory during initial setup. When installed, **New
   station…** opens the builder. If it is absent, Settings › Stations offers
   available packaged sources or a source-directory field; choose Station
   builder source and press **New station…** to copy and activate it. Then
   spawn a session from an action the new station declares.
4. Optionally add a **remote Linux machine** (`machine: ssh({ host, terminal })`)
   or pair a **phone** (Settings › Connections). Both are alpha-grade.

## Developing

Use Bun 1.4.2 or newer when running the daemon from a checkout or compiling
sidecars (`release.yml` pins the same version); mobile terminal attachments
require its PTY support, and `tooling/build/build-sidecar.ts` refuses an older
Bun before producing artifacts. A packaged app carries its own runtime and needs
no Bun on the desktop. The Rust side needs a stable toolchain and the Tauri
prerequisites for your platform.

```sh
bun install --frozen-lockfile
bun run dev                        # the renderer on :5173
bun run tauri:dev                  # the whole app
bun run tauri:build                # the packaged macOS app
```

Gates — run them locally before opening a PR. CI runs them too:
`.github/workflows/tests.yml` runs all five shards and
`.github/workflows/gate.yml` runs the full gate on every pull request.

```sh
bun run test              # the five shards: core, stations, machines, ui, examples, in parallel (tooling/test-shards.ts)
bun test                  # the same files in one process, from the root; not the gate's *.gate.ts
bun run test:gate         # real binaries, sidecars and bounds; every pull request, plus main, tags, nightly and manual (.github/workflows/gate.yml)
bun run check-types       # core + ui + examples
bun run build
bun run build:mobile
bun run build:sidecar
bun run check-deps        # dependency direction + runtime cycles + runtime ownership
bun run check-runtime     # daemon owners take scopes from the one runtime
cd native/tend-shell && cargo test --locked && cargo check --locked
```

The visual harness needs no daemon — it renders from fixtures. Open
`visual.html?state=<name>` against `bun run dev`; the states live in
`tooling/visual/src/visual-fixtures.ts`.

Where to read before changing things:

- [AGENTS.md](AGENTS.md) — the working contract for anyone (or any agent) in
  this tree: the architecture rules, what never goes in core, how tests run.
- [`packages/tend/`](packages/tend/README.md) — the public SDK and authored
  station contracts.
- [`docs/architecture.md`](docs/architecture.md) — the implemented runtime.
- [`docs/releases.md`](docs/releases.md) — cutting a release and the updater.
- `backlog/` — the tickets; see [Backlog](#backlog) below.

### Backlog

Tickets live in the repository, not in an external tracker: `backlog/` is
the issue tracker, and [`backlog/README.md`](backlog/README.md) is its index.
The conventions are short and mechanical
([`docs/agents/issue-tracker.md`](docs/agents/issue-tracker.md)):

- **One directory per feature**, `backlog/<feature>/`, with an optional
  `spec.md` that keeps the station and `issues/NN-slug.md` for each ticket,
  numbered from `01`. Never a combined tickets file.
- **A ticket is a Markdown file with a header**: `ID:` (`CS-08`, `REL-04`,
  …), `Status:`, `Type:` (`task` · `bug` · `feature` · `research`),
  `Created:`, and optional `Priority:`, `Blocked by:`, `Spec:`. Then the
  problem, the outcome, acceptance criteria as checkboxes, and decisions.
- **Status is the triage state**
  ([`docs/agents/triage-labels.md`](docs/agents/triage-labels.md)):
  `needs-triage` (Brian has not scoped it), `needs-info` (waiting on Brian),
  `ready-for-agent` (fully specified, an agent can take it unattended),
  `ready-for-human`, `in-progress`, `built — evidence below` (landed on
  `main`, awaiting Brian's close), `done`, `wontfix`.
- **Discussion appends to the file** under `## Comments` (or `## Evidence
  and comments`), dated. Closing a ticket sets `Status: done` and records the
  result there; a ticket's row in the index changes with it.
- **Filing a ticket is a PR** that adds the file *and* its row in the feature
  table of `backlog/README.md` — a file without an index row is not filed.
  Code that closes or changes a ticket updates it in the same PR.
- [`backlog/launch-priorities.md`](backlog/launch-priorities.md) ranks what
  is closest to launch; pick from there if you want something that matters.

### Contributing

- **`main` is linear and never rewritten.** PRs land by rebase or squash —
  merge commits are off — and history is rewritten only when strictly
  necessary. A repository ruleset enforces this: every change to `main`
  comes through a PR that Brian has approved (`CODEOWNERS`), and no one can
  force-push or delete it.
- **Brian pushes to `main`; everyone else opens a pull request.** That
  includes agents — Brian sometimes has agents open PRs so their work can be
  checked, and sometimes commits directly himself. If you are not Brian, a PR
  is the way in.
- **Commit messages follow the log.** `feat(scope):`, `fix(scope):`, `docs:`,
  `chore:` — with a body that says what changed and why, not a summary of the
  diff. `git log` shows the house style.
- **Keep the gates green** and add or update the test beside the code you
  touch; the suite runs as plain `bun test` and a missing suite must not pass.
- Docs that describe a decision (`docs/`, ADRs under `docs/adr/`, the ticket
  in `backlog/`) change in the same PR as the code they describe.

## Tend on phones and tablets

The mobile app reads the home and its enrolled machines together. Its bundled
trusted shell opens a sealed line to each owning daemon, and the shared
installation view combines their stations. The home owns pairing and the
trusted machine catalog. Saved machine routes remain usable with the home
offline; a remote station's data and operations go directly to its daemon.

Open **Settings › Connections** on the trusted Mac or Linux computer running
Tend and show its pairing QR. Scan it in the installed mobile app. Only that
computer mints the one-use, short-lived invitation; the QR carries its sealed
home address and key fingerprint. The phone pins that native home door before
creating its device key. A relay page or another machine cannot mint the QR,
and there is no typed-code lookup through the relay.

Mobile Shells use the session's recorded terminal and machine. An SSH-backed
Shells station opens a terminal on that remote machine, with its ordinary
filesystem and programs available. The phone or tablet renders the terminal
and sends input and resize events; it does not run a local shell.

```
PHONE / IPAD — trusted bundled app, one installation view
   │
   └─ native connection owner — independent pinned lines
        ├─ LAN or sealed relay ─► HOME DAEMON
        │                         pairing · catalog · its own stations
        ├─ sealed relay ────────► MACHINE A DAEMON — its own stations
        └─ sealed relay ────────► MACHINE B DAEMON — its own stations

RELAY carries ciphertext. Each daemon owns its reads and operations.
DESKTOP keeps its socket/SSH transports and the same shared ownership rules.
```

- **Phone gateway** — the daemon's network arm. The trusted installation
  shows a QR with a one-use pairing secret; the phone exchanges it for a
  device grant on that pinned home door and proves itself per session from
  then on. Direct LAN access uses the gateway listener; remote relay access
  uses an outbound connection.
- **Lines** — the ways to reach the gateway. On the same network the phone
  goes straight to it. Away, it goes through a relay the daemon dialled out
  to. The phone tries the nearest line first and redials a dropped one on the
  next request, the way autossh keeps a tunnel.
- **Seal** — end-to-end encryption between the phone and the daemon. The
  pairing QR carries the home's key fingerprint; the phone pins it, and a relay
  sees only that a line exists. Implemented once in TypeScript for the Mac
  and once in Rust for the phone, with interop tests holding them to one
  wire.
- **Launcher** — the Android/iOS shell. It pins the home and verified machine
  catalog, keeps independent lines, and serves the bundled trusted app from a
  local door. Each source has its own native session cookies and proof
  audience. Authored views run in opaque frames outside the phone-key origin.
- **Relay** — one TypeScript program with three shipped hosts, chosen the
  way a station chooses its terminal: the Cloudflare Worker (free, the app's
  default), Bun on Fly.io or any container, or Bun on a machine of your own —
  a LAN box or a Tailscale node. Each deploys with one command and Settings ›
  Phone is a single URL field, so bringing your own relay is one paste. The
  catalogue is in [`apps/relay/README.md`](apps/relay/README.md).

The relay reads no door. Every route it offers is a sealed pipe or an
authentication control; the browser page door is gone. Application requests,
responses, views and conversations travel inside the seal the phone pins from
the pairing QR. The relay and its host see metadata — home and route ids,
authentication outcomes, addresses, timing, frame sizes, the opaque ownership
fences — and on the Worker host Cloudflare's observability retains logs of it.
A browser opening a relay URL receives installation and pairing guidance only.
Direct LAN access remains available.

The detail — doors, frames, identity, bounds — is in
[`docs/architecture.md` §10](docs/architecture.md#10-the-phone-path-gateway-lines-seal-relay-launcher),
with deploy recipes in [`apps/relay/README.md`](apps/relay/README.md) and the phone
build in [`apps/mobile/README.md`](apps/mobile/README.md).

## Versions and installing an older build

The public version is SemVer, beginning with `0.0.1-alpha.1`. Its exact value
is shared by `TEND_BUILD_VERSION` in `packages/protocol/src/wire-vocabulary.ts`,
`native/tend-shell/Cargo.toml` (and its lockfile entry), and the base
`native/tend-shell/tauri.conf.json`. Keep them aligned for every release.

The app selects the daemon build it carries; it does not select the highest
version number. A different installed build replaces the local daemon through
the existing retirement handshake. Remote Linux provisioning likewise selects
that app's exact build identity and verified artifact digest, including a lower
version, and retains its guarded cutover and failure rollback. Matching builds
are reused. This supports the `0.1.96` → `0.0.1-alpha.1` reset without clearing
sessions or changing protocol/schema version numbers.

For an intentional downgrade, quit Tend, back up the app and consistent daemon
state/configuration, and install the selected matching app bundle. Its startup
reconciles local and remote daemons to that build. Keep the matching backup:
an arbitrary historical binary is not guaranteed to understand data written by
a later schema.

The desktop app also carries an **in-app updater** (macOS and Linux, from
REL-04): it checks a signed `latest.json` on the rolling `updates` GitHub
release, verifies the artifact against the public key committed in
`tauri.conf.json`, and only a finished install asks for the restart. While
the repository is private no installed build can reach that channel, so
Settings reports that the build has no update channel and a new alpha is
installed by hand as above. The remote-daemon half of the same story is
REL-03. Details in [`docs/releases.md`](docs/releases.md#in-app-updates).

Mobile packaging uses numeric version `0.0.1` and independent build **1105**:
Android `versionCode` and iOS `CFBundleVersion` keep increasing even when the
public version decreases. The overrides live in the native Android/iOS Tauri
configuration files. For future releases, bump both build counters together;
to distribute older source in place, package it with a fresh higher build
counter and the same signing identity. Do not uninstall to reset the counter.

## Terminal interaction

A session's terminal is an authored choice, not a prerequisite of Tend. The
SDK's terminal interface (`packages/tend/src/terminals.ts`) ships two adapters,
`zellij` (≥ 0.44.1) and `tmux`, and a station names one in its `machine`
(`local({ terminal })` or `ssh({ host, terminal })`); a user can also write
their own adapter against the same interface. Each adapter addresses a private
universe (`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, `tmux -L tend-<uid>`), so
Tend never collides with your own multiplexer. Whichever the station chooses
must be installed on the machine that runs the session; the desktop app does
not bundle either.

Agent TUIs run inside the multiplexer, which is an alternate-screen application,
so the browser terminal keeps no scrollback of its own: scrolling reads the
multiplexer's own pane scrollback. Two zellij details are load-bearing for that:

- **`native/tend-shell/src/desktop/attachment.rs` passes no attach-time mouse flag.** In zellij
  0.44.3, `zellij attach <id> options --mouse-mode <value>` disables mouse
  reporting for *any* value — `true` included. Omitting it is what leaves
  reporting on, so the wheel scrolls the transcript instead of becoming
  Up/Down arrows that agent TUIs read as prompt history. (A `mouse_mode` line
  in a creation layout has no effect on attach clients either way.) Both
  verified empirically against a live client.
- **`macOptionClickForcesSelection` is set on the xterm instance.** With
  reporting on, plain drags go to the multiplexer, so selecting text for Cmd+C is
  **Option+drag** on macOS. Shift+drag does not work there — xterm only honors
  Shift on non-Mac platforms.

Agents working in this tree also read [AGENTS.md](AGENTS.md).
