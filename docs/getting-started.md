# Getting started on the desktop

This page takes a person who has never seen a Tend machine from a release
download to a first context and a first session. Tend is an alpha: a build
matches its daemon and SDK exactly, and the next alpha may ask you to edit a
context you wrote against this one.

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
install, because each is a choice Tend does not make for you:

| Need | What | Why |
| --- | --- | --- |
| An agent program | `pi` on your `PATH`. Tend speaks its RPC mode (`pi --mode rpc`) and loads its own extension into it. Use a current release; the adapter carries no compatibility layer, so an old `pi` is upgraded, not accommodated. | Every conversation and Worker is a `pi` session Tend hosts. |
| A terminal multiplexer | `zellij` **0.44.1 or newer**, or `tmux`. A context names which one it uses; both adapters ship in the SDK, and you may write your own. | Session terminals live in a private multiplexer namespace so Tend never touches your own. |
| Bun, only when you build from a checkout | Bun 1.4.2 or newer to run the daemon from source or build the sidecar yourself. A packaged release carries the runtime, and installs the same runtime on a remote machine it provisions. | The remote daemon is the same build as the app. |

Install the multiplexer on the machine that will run sessions: the desktop for a
`local(...)` context, the remote machine for an `ssh(...)` one.

## 3. First run

1. Open Tend. The app starts one durable daemon for your user and shows Home.
   The connection state in the header names what it is waiting on; a daemon
   that failed to start leaves its reason in the log under the state directory
   (`tend diagnose` prints its tail). The shipped station — Workers — runs on
   this machine as soon as the app opens; add your GitHub login and a
   repository in Settings › Stations (or `workers/settings.json`) before
   delegating. **Customize** copies it into your stations directory (your copy
   is the configuration), then **Configure** in Settings › Stations writes its
   `settings.json` — `machine` names where Workers runs (`local` is this
   machine, macOS or Linux, with zellij and pi on PATH; a host name means
   ssh).
2. Home is empty until a context exists. Choose **New context…**: the shipped
   Context builder is installed through the same path every context uses and
   opens as a session.
3. Tell the builder what the context is for. It writes a context directory
   under your contexts root, and Tend activates it as soon as the source
   compiles; a refused source shows the field and line on the context's frame,
   and the last good version keeps running.
4. Open the new context. Spawn its first session from the action the context
   declares; the session's terminal opens in the multiplexer the context named.
   If `pi` or that multiplexer is missing, the spawn fails with the executable
   it could not find — install it and spawn again.

## 4. A first remote machine

A context may run on a Linux machine you reach by SSH: `machine: ssh({ host,
terminal })`. On first activation Tend provisions that host with the daemon
build the app carries, installs a user service for it, and keeps it at the
app's exact build afterwards. The host needs a login account with a user
systemd manager (`loginctl enable-linger <user>` if sessions must survive
logout), and the multiplexer the context named. Launch supports Linux x64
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

- What a context is and what the SDK promises: [`docs/rebuild-plan.md`](rebuild-plan.md).
- How the runtime is built: [`docs/architecture.md`](architecture.md).
- Cutting a release: [`docs/releases.md`](releases.md).
