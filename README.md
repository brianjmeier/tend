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

## Status: mid-demolition

The tree is **bedrock plus the UI, and nothing else yet.** Tend's architecture
was re-founded on 2026-08-02 around five verbs, and the rebuild begins by
subtracting: the TypeScript core, the examples, and the whole authoring layer
the verbs replace have been deleted, so the SDK can be built from the law
rather than around what was already here.

What stands today:

- `ui/` — the React renderer, the component library the rebuild treats as
  shadcn-style droppable source, and the visual harness.
- `src-tauri/` — the native shell: window, session attachment (PTY / zellij
  attach), settings, and the daemon ensure/probe/retire handshake.
- `src/` — four files. Two are wire vocabulary the renderer and the shell both
  read; one is a **stub daemon** (`daemon-sidecar.ts`, marked
  `// fresh-canvas shim`) that answers the health probe and serves an empty
  canvas so the app still opens.

So the app builds and runs, and it opens to an empty canvas. Nothing spawns a
session yet — that comes back with the rebuild.

**The law is [`docs/rebuild-plan.md`](docs/rebuild-plan.md).** Read it first;
it is what the rebuild is graded against. The demolition is charted in
[`.scratch/fresh-canvas/map.md`](.scratch/fresh-canvas/map.md). Everything
deleted is in git — the full pre-demolition tree is
`claude/two-props-daily-driver` at `da96f33b`, which is also what the installed
0.1.7 app was built from.

## Running it

```sh
bun install
bun run dev                        # the renderer on :5173
bun run build:sidecar && bun run build   # the stub daemon, then the bundle
bun run tauri:dev                  # the whole app
```

Gates:

```sh
bun test                  # from the root
bun run check-types       # root project + ui
cd src-tauri && cargo test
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
