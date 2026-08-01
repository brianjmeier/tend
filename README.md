# Tend

Tend is two things, in this order.

**A UI for the workflows you write.** You write a workflow as trusted
TypeScript — a context — and Tend gives it a place on screen: contexts hold the
sessions they control, sessions move between them, and the work stays visible,
takeable, and there when you come back. Tend renders your workflow; it never
defines one. What counts as a worker, a review, or a pull request is your code's
business — Tend core has never heard of them.

**A surface where agents and people can see each other.** The agents inside
those sessions write back: a status in their own hand, a stamp when they need
you, a board they draw on when a sentence isn't enough. You glance instead of
polling.

The first is what makes Tend worth opening every day. The second is what makes
it worth looking at.

## Status

Tend is a real macOS app, not a plan: one long-lived TypeScript/Effect daemon,
one generic typed toolkit, trusted code-defined contexts, a React canvas in a
minimal Tauri shell, and Zellij as the first session transport. It builds,
installs, and runs, with 814 Bun tests and 97 Rust tests standing behind it.

Current work hardens the first proposition for daily use — sessions that survive
a restart, painless upgrades, watchers you can see, ad-hoc contexts that cost
nothing to start. The second keeps its craft and moves behind a settings flag
until the first carries the day. The plan is charted in
[`.scratch/two-props-daily-driver/map.md`](.scratch/two-props-daily-driver/map.md).

## Read in this order

1. [`CONTEXT.md`](CONTEXT.md) — the vocabulary: context, session, canvas.
2. [`docs/core-direction.md`](docs/core-direction.md) — the authoritative
   product and architecture contract.
3. [`docs/rebuild-backlog.md`](docs/rebuild-backlog.md) — the user-story backlog.

Agents working in this tree also read [AGENTS.md](AGENTS.md).

## Remote session execution

Trusted context code can keep Tend's local Zellij transport while running its
session programs through `autossh` and a persistent Zellij session on a remote
machine. Declare a default on the context:

```typescript
export default defineContext({
  id: "workers",
  title: "Workers",
  sessionExecution: {
    kind: "ssh",
    host: "dev-brian",
    workingDirectory: "/home/example/project",
    commandPrefix: ["nix", "develop", "--command"],
  },
})
```

`host` is a literal alias from `~/.ssh/config`. OpenSSH continues to own the
user, identity file, proxy command, and authentication policy; Tend never copies
private credential contents into context code. The local machine needs
`autossh`, while the selected host needs the configured command prefix, Zellij,
and the session program. Executable, argument, environment, and
working-directory paths in the launch must be valid on that host; Tend does not
synchronize or rewrite machine-specific paths. Tend's local agent-capability
file is deliberately not forwarded; remote programs need a future explicit
bridge before they can call the local Tend agent API. Context Builder lists
literal aliases from the user's SSH config and its `Include` files. When one
existing context already declares an SSH target, it announces and offers that
same machine as the default for the next context.

For why an early startup spike was removed and must not be reconstructed, see
the [implementation reset note](docs/implementation-reset.md).

Brian's PR workflow is an optional configuration example:
[docs/examples/brian-pr-setup.md](docs/examples/brian-pr-setup.md).

An opt-in Workers context demonstrates context-owned session preparation,
generic harness selection, and tracked isolated shallow clones:
[examples/contexts/workers/README.md](examples/contexts/workers/README.md).

## Terminal interaction

Session terminals run agent TUIs inside Zellij, which is an alternate-screen
application, so the browser terminal keeps no scrollback of its own. Zellij's
mouse reporting must stay on: the wheel then scrolls the pane scrollback that
holds the agent transcript. With reporting off, xterm.js instead turns each wheel
tick into an Up/Down arrow, which agent TUIs read as prompt history.

Two things keep that working, and both are load-bearing:

- **`src-tauri/src/attachment.rs` passes no attach-time mouse flag.** In zellij
  0.44.3, `zellij attach <id> options --mouse-mode <value>` disables mouse
  reporting for *any* value — `true` included. Omitting it is what leaves
  reporting on. (A `mouse_mode` line in a creation layout has no effect on attach
  clients either way.) Both verified empirically against a live client.
- **`macOptionClickForcesSelection` is set on the xterm instance.** With
  reporting on, plain drags go to zellij, so selecting text for Cmd+C is
  **Option+drag** on macOS. Shift+drag does not work there — xterm only honors
  Shift on non-Mac platforms.

## Execution policy

- Codex implementation/review agents: `gpt-5.6-sol`, `xhigh`, ChatGPT
  authentication.
- Pi test agent: `scripts/pi-test`, pinned to
  `openai-codex/gpt-5.4-mini` with API-key variables removed.
- Human approval is required at the explicit UI checkpoints agreed for an
  implementation session; user stories are not automatic checkpoints.
- New agents must follow [AGENTS.md](AGENTS.md).
