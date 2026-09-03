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

The fresh-canvas rebuild is complete at **0.1.8**. Tend is ready for local
daily-driver use: the native app starts one durable TypeScript daemon, discovers
trusted context directories, renders their views and sessions, and carries the
same scoped SDK to context code, the app, and agents.

What stands today:

- `ui/` — the React renderer, context-view runtime, session windows, and the
  droppable `tend/ui` component source.
- `src-tauri/` — the deliberately thin native shell: windows, PTY attachment,
  settings, login startup, and daemon ensure/probe/retire.
- `src/` — the daemon, SDK, state writer, context hosting, session custody,
  remote-machine provisioning/routing, and Pi program adapter.
- `examples/contexts/` — the copy-owned Shells, Planner, PR Babysitters, PR
  Reviewers, and Workers templates.

The product contract is [`docs/rebuild-plan.md`](docs/rebuild-plan.md). The
implemented architecture and main user flows are in
[`docs/architecture.md`](docs/architecture.md).

## Tend on a phone

The Mac is the only place Tend runs. A phone is a window onto it, and the
daemon serves the phone its page, so the phone app never goes stale against
the Mac. What changes is how the bytes get there.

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
              │                                                            │ never inbound
   ═══ same network (LAN / IPv6) ═══► straight to the gateway ◄════════════╡
              │                                                            │
   ═══ anywhere ══► wss://<relay>/h/<home>/pipe ══► RELAY ◄════════════════╛
                                                   carries ciphertext only
                                                   Cloudflare Worker (default, free)
                                                   or the same code on any box (Bun)
```

- **Phone gateway** — the daemon's network arm. Pairing is a short code the
  desktop shows; the phone trades it for a credential and proves itself per
  session from then on. Nothing is ever open inbound on the Mac.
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
- **Relay** — one TypeScript program in two runtimes. The Cloudflare Worker is
  the default and costs nothing; the Bun build runs on any machine you own.
  Settings › Phone is a single URL field, so bringing your own relay is one
  edit. A relay remembers nothing and any relay serves any home.

A phone without the launcher can still open `https://<relay>/h/<home>/` in a
browser; that path is read by the relay, since TLS ends there, and it is one
home per phone. The launcher's sealed line is the recommended way.

The detail — doors, frames, identity, bounds — is in
[`docs/architecture.md` §10](docs/architecture.md#10-the-phone-path-gateway-lines-seal-relay-launcher),
with deploy recipes in [`relay/README.md`](relay/README.md) and the phone
build in [`launcher/README.md`](launcher/README.md).

## Running it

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
cd src-tauri && cargo test --locked && cargo check --locked
```

The visual harness needs no daemon — it renders from fixtures. Open
`visual.html?state=<name>` against `bun run dev`; the states live in
`ui/src/visual-fixtures.ts`.

## Terminal interaction

Session terminals run agent TUIs inside Zellij, which is an alternate-screen
application, so the browser terminal keeps no scrollback of its own. Zellij's
mouse reporting must stay on: the wheel then scrolls the pane scrollback that
holds the agent transcript. With reporting off, xterm.js instead turns each
wheel tick into an Up/Down arrow, which agent TUIs read as prompt history.

Two things keep that working, and both are load-bearing:

- **`src-tauri/src/attachment.rs` passes no attach-time mouse flag.** In zellij
  0.44.3, `zellij attach <id> options --mouse-mode <value>` disables mouse
  reporting for *any* value — `true` included. Omitting it is what leaves
  reporting on. (A `mouse_mode` line in a creation layout has no effect on
  attach clients either way.) Both verified empirically against a live client.
- **`macOptionClickForcesSelection` is set on the xterm instance.** With
  reporting on, plain drags go to zellij, so selecting text for Cmd+C is
  **Option+drag** on macOS. Shift+drag does not work there — xterm only honors
  Shift on non-Mac platforms.

Agents working in this tree also read [AGENTS.md](AGENTS.md).
