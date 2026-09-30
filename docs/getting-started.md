# Getting started on the desktop

This page takes a person who has never seen a Tend machine from a release
download to a first station and a first session. Tend is an alpha: a build
matches its daemon and SDK exactly, and the next alpha may ask you to edit a
station you wrote against this one.

## 1. Download

Releases are tagged `v0.0.1-alpha.N` on GitHub. Pick the asset for your
computer — macOS Apple Silicon or Intel (a signed, notarized DMG), Linux x64 or
ARM64 (`.deb`, `.rpm` or AppImage) — and check it against the `SHA256SUMS-<target>`
file beside it. The text under the assets (`INSTALL.txt`) says what each
package expects of the system.

Until the first tagged release is published, the build path is a checkout:
`bun install --frozen-lockfile && bun run tauri:dev` with Bun 1.4.2 or newer.

## 2. Prerequisites

The desktop app carries its own daemon runtime. Three things are yours to
install, because each is a choice Tend does not make for you. None is
needed to open Tend; a session needs only its multiplexer and the one
program it runs, on the machine that runs it:

| Need | What | Why |
| --- | --- | --- |
| An agent program, optional | Any of the four Tend ships adapters for, on your `PATH`: `pi`, **Claude Code** (`claude` 2.1.273 or newer), **Codex** (`codex app-server`) or **OpenCode** (`opencode` 1.18 or newer). None is required to install or open Tend. A new conversation starts on the program its station's `machine` names (`agent`, pi by default), and the conversation's **Provider** menu moves it to any other one, carrying its history across. A program you have not installed, or not signed into, stays in that menu, disabled, with the reason and how to fix it written under its name. Its approvals and permission requests appear as requests on the card. Use a current release; the adapters carry no compatibility layer. See [Providers](agents/providers.md). | Every conversation and Worker is a session of some program; which one is yours to choose. |
| A terminal multiplexer | `zellij` **0.44.1 or newer**, or `tmux`. A station names which one it uses; both adapters ship in the SDK, and you may write your own. | Session terminals live in a private multiplexer namespace so Tend never touches your own. |
| Bun, only when you build from a checkout | Bun 1.4.2 or newer to run the daemon from source or build the sidecar yourself. A packaged release carries the runtime, and installs the same runtime on a remote machine it provisions. | The remote daemon is the same build as the app. |

Install the multiplexer on the machine that will run sessions: the desktop for a
`local(...)` station, the remote machine for an `ssh(...)` one.

## 3. First run

A **station** is your configurable view and actions over sessions. Tend ships
Workers today; Pull requests and Tunnels are planned. You can configure or
customize Workers and write stations of your own. Tend renders the workflow you
write; it does not prescribe one. Managed source updates with the app.
**Customize** copies Workers under the same name into your stations directory;
the copy takes over, keeps your settings, and stops updating with Tend. There
is no return-to-managed action yet; the proposed flow would keep your copy as a
backup before switching back.

Earlier builds called a station a *context*. If you used one, your stations
directory may still be `~/.config/tend/contexts` and your files may still say
`tend.context.ts` and `defineContext`: Tend keeps reading them for now, and
moves its own state to the new names by itself. Write new stations as
`tend.station.ts` with `defineStation`.

1. Open Tend. The app starts one durable daemon for your user and shows Home.
   The connection state in the header names what it is waiting on; a daemon
   that failed to start leaves its reason in the log under the state directory
   (`tend diagnose` prints its tail). The app carries Workers as managed
   source. When no user copy shadows it, Workers runs on this machine as soon
   as the app opens. Configure a repository in Settings › Stations (or
   `workers/settings.json`) before delegating; the GitHub login setting is
   optional. **Configure** saves Workers' `settings.json` in your stations
   directory — `machine` names where Workers runs (`local` is this
   machine, macOS or Linux, with zellij on PATH; a host name means ssh).
   `program` names what new Workers start on — `pi` (the default),
   `claude-code`, `codex` or `opencode` — and its delegations need that
   program on the machine's PATH. Every Worker can switch to any of the four
   from its Provider menu and keeps Workers' guidance there: pi takes it as
   `--skill` files, Claude Code as its appended system prompt, Codex as the
   thread's developer instructions, OpenCode through its launch's
   `OPENCODE_CONFIG_CONTENT` layer; nothing is written into your provider
   setup. Without the named program, Workers still opens, and a delegation
   refuses on that one session with what to install (see *Bring your own
   pi* below). Your own stations can run any program too.
2. The app packages Station builder source and copies it into the stations
   directory during initial setup. When that station is installed, **New
   station…** opens it. If it is absent, Settings › Stations offers available
   packaged sources or a source-directory field; choose Station builder source
   and press **New station…** to copy and activate it. Tend opens the page after
   the source compiles; a refusal shows the field and line on its frame, and the
   last good version keeps running.
3. Once the new station appears on Home, open it and spawn a session from one
   of its declared actions; the session's terminal opens in the multiplexer
   the station named.
   If the program the session needs (pi by default) or that multiplexer is
   missing, that one session refuses to start and says what to install; the
   rest of Tend is unaffected. Install it and spawn again. A missing agent
   program never raises a warning on its own: it is a disabled row in the
   Provider menu until you need it.

## Bring your own pi

If you already use pi, Tend uses your pi as it is. Your `~/.pi`, your
settings, your tools and your extensions stay yours; Tend never edits them.
What Tend adds, it adds on each launch's command line, for that one process:
its own extension (`--extension`) and two skills (`--skill`: how to use the
board, and pairing preferences). The conversation keeps its session file in
Tend's own state directory (`--session`), not beside your terminal sessions.

The chat works with or without your extensions. What an extension draws in
pi's own terminal (its status lines, its dialogs) reaches the card only where
pi speaks it over its RPC mode; the rest will show once CH-04 and CFG-02
land.

One accommodation is worth knowing. pi's own subagent extension overlaps
Tend's Workers: both let an agent start another agent. Brian switched his
subagent extension off so agents start Workers, which are visible and
takeable in Tend. Leave it on and it still works; the two simply overlap.

## Bring your own Claude Code, Codex or OpenCode

The same deal holds for the other three. Each runs on your own home: your
login, settings, plugins, MCP servers and permission policy are the ones it
reads, and Tend writes nothing into them. Tend's guidance (how to reach its
tools through the `tend` command) reaches each program only through that one
process's launch: Claude Code's `--append-system-prompt-file`, Codex's
thread `developerInstructions` (after your own configured developer
instructions, which Codex would otherwise drop for that thread), OpenCode's
`OPENCODE_CONFIG_CONTENT` environment layer. Permission policy stays the program's: Tend shows its
requests, relays your answers, and never answers one for you. Each
program's page says exactly what its launch carries:
[Claude Code](agents/claude-code.md), [Codex](agents/codex.md),
[OpenCode](agents/opencode.md).

## 4. A first remote machine

A station may run on a Linux machine you reach by SSH: `machine: ssh({ host,
terminal })`. On first activation Tend provisions that host with the daemon
build the app carries, installs a user service for it, and keeps it at the
app's exact build afterwards. The host needs a login account with a user
systemd manager (`loginctl enable-linger <user>` if sessions must survive
logout), and the multiplexer the station named. Launch supports Linux x64
hosts; ARM64 hosts are deferred.

This is the least-tested path in the alpha. A new Tend version is meant to
update the remote daemon with no manual work, but that is not proven yet:
after upgrading the app you may have to intervene on the host by hand. The
work is tracked by [REL-04](../backlog/releases/issues/04-app-updates.md).

## 5. The phone

The mobile app renders a daemon you pair it with; it hosts nothing itself.
Follow [Mobile first run](mobile-first-run.md) to pair over the relay or the
LAN, and [Mobile connections](mobile-connections.md) to choose a relay.

## Where to go next

- What a station is and what the SDK promises: [`docs/rebuild-plan.md`](rebuild-plan.md).
- How the runtime is built: [`docs/architecture.md`](architecture.md).
- Cutting a release: [`docs/releases.md`](releases.md).
