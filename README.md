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
