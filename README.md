# Tend

**A UI for the workflows you write.** You write a workflow as trusted
TypeScript — a context — and Tend gives it a place on screen: contexts hold the
sessions they control, sessions move between them, and the work stays visible,
takeable, and there when you come back. Tend renders your workflow; it never
defines one. What counts as a worker, a review, or a pull request is your
code's business — Tend core has never heard of them.

It is also the surface where the agents inside those sessions and the person
watching them see each other. The same SDK is in every hand: what an agent can
draw, your context code can draw, and the other way round.

## Status

The current alpha is `TEND_BUILD_ID` in
`packages/protocol/src/wire-vocabulary.ts`, and a build matches its daemon and
SDK exactly (see [Versions](#versions-and-installing-an-older-build)). The
earlier `0.1.x` development builds precede this reset; this is an actively
evolving alpha with no compatibility promise between builds. To install a
release and reach a first session, read
[Getting started](docs/getting-started.md).

Tend supports local daily-driver use: the native app starts one durable TypeScript daemon, discovers
trusted context directories, renders their views and sessions, and carries the
same scoped SDK to context code, the app, and agents.

The source is organized by runtime and ownership:

- `apps/daemon/src/` — state, context hosting, sessions, conversations, machines,
  transport, phone gateway, and agent adapters, grouped by feature.
- `apps/desktop/` and `apps/mobile/` — separate entries, build configurations,
  and platform adapters for the shared renderer.
- `packages/renderer/`, `packages/kit/`, `packages/protocol/`, `packages/boards/`,
  `packages/tend/` — shared UI, components, wire contracts, board model, and SDK.
- `native/tend-shell/` — one native crate with desktop-only daemon supervision
  and a shared sealed connection for desktop, Android, and iOS.
- `apps/cli/`, `apps/relay/`, `apps/site/` — separate executable/deployment roots.
- `tooling/`, `tests/acceptance/`, `examples/` — development tools, cross-feature
  tests, and copy-owned workflow templates. Unit tests stay beside their code.

The product contract is [`docs/rebuild-plan.md`](docs/rebuild-plan.md). The
implemented architecture and main user flows are in
[`docs/architecture.md`](docs/architecture.md).

## Tend on phones and tablets

The mobile app is a window onto a home daemon, which serves its matching page.
A shared native connection reaches that daemon directly or through a relay.
The daemon can also own sessions on remote Linux machines.

Open **Settings › Connections** on the Mac and generate a pairing code. On the
mobile device, enter the code directly or choose **Scan** beside the input.
A complete code connects automatically; Enter retries a refused code. The
iPad/tablet camera opens below the same form, while phones use a full-screen
preview. Cancel restores the original form and its draft, with the same palette
and typography throughout.

Mobile Shells use the session's recorded terminal and machine. An SSH-backed
Shells context opens a terminal on that remote machine, with its ordinary
filesystem and programs available. The phone or tablet renders the terminal
and sends input and resize events; it does not run a local shell.

```
        PHONE                                              HOME MAC
┌──────────────────────────┐                     ┌─────────────────────────────┐
│ Tend page (webview)      │                     │ daemon                      │
│    │ plain http          │                     │   phone gateway :7420       │
│    ▼                     │                     │     pairing · sessions      │
│ launcher (Rust)          │                     │     /pipe   sealed door     │
│   seal + line keeper     │                     │     home link ──────────┐   │
│   local door 127.0.0.1   │                     └─────────────────────────┼───┘
└─────────────┬────────────┘                                               │
              │ sealed bytes                                               │ dials out,
              │                                                            │ outbound relay
   ═══ same network (LAN / IPv6) ═══► straight to the gateway ◄════════════╡
              │                                                            │
   ═══ anywhere ══► wss://<relay>/h/<home>/pipe ══► RELAY ◄════════════════╛
                                                   carries ciphertext only
                                                   Cloudflare Worker (default)
                                                   or the same code on any box (Bun)
```

- **Phone gateway** — the daemon's network arm. Pairing is a short code the
  desktop shows; the phone trades it for a credential and proves itself per
  session from then on. Direct LAN access uses the gateway listener; remote
  relay access uses an outbound connection.
- **Lines** — the ways to reach the gateway. On the same network the phone
  goes straight to it. Away, it goes through a relay the daemon dialled out
  to. The phone tries the nearest line first and redials a dropped one on the
  next request, the way autossh keeps a tunnel.
- **Seal** — end-to-end encryption between the phone and the daemon. The
  pairing QR carries the Mac's key fingerprint; the phone pins it, and a relay
  sees only that a line exists. Implemented once in TypeScript for the Mac
  and once in Rust for the phone, with interop tests holding them to one
  wire.
- **Launcher** — the Android/iOS shell. It holds the seal, keeps the line, and
  serves the daemon's page to its own webview from a local door, so the page
  fetches normally and knows nothing about relays.
- **Relay** — one TypeScript program with three shipped hosts, chosen the
  way a context chooses its terminal: the Cloudflare Worker (free, the app's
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
is shared by `TEND_BUILD_ID` in `packages/protocol/src/wire-vocabulary.ts`,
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
a later schema. There is no release-feed updater or automatic "latest" selector.

Mobile packaging uses numeric version `0.0.1` and independent build **1105**:
Android `versionCode` and iOS `CFBundleVersion` keep increasing even when the
public version decreases. The overrides live in the native Android/iOS Tauri
configuration files. For future releases, bump both build counters together;
to distribute older source in place, package it with a fresh higher build
counter and the same signing identity. Do not uninstall to reset the counter.

## Running it

Use Bun 1.4.2 or newer when running the daemon from a checkout or compiling
sidecars (`release.yml` pins the same version); mobile terminal attachments
require its PTY support, and `tooling/build/build-sidecar.ts` refuses an older
Bun before producing artifacts. A packaged app carries its own runtime and needs
no Bun on the desktop.

```sh
bun install --frozen-lockfile
bun run dev                        # the renderer on :5173
bun run tauri:dev                  # the whole app
bun run tauri:build                # the packaged macOS app
```

Gates:

```sh
bun test                  # from the root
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

## Terminal interaction

A session's terminal is an authored choice, not a prerequisite of Tend. The
SDK's terminal interface (`packages/tend/src/terminals.ts`) ships two adapters,
`zellij` (≥ 0.44.1) and `tmux`, and a context names one in its `machine`
(`local({ terminal })` or `ssh({ host, terminal })`); a user can also write
their own adapter against the same interface. Each adapter addresses a private
universe (`ZELLIJ_SOCKET_DIR=/tmp/tend-zellij-<uid>`, `tmux -L tend-<uid>`), so
Tend never collides with your own multiplexer. Whichever the context chooses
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
