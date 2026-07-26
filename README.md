# Tend Next

Greenfield rebuild of Tend: one long-lived TypeScript/Effect daemon, one generic
toolkit, trusted code-defined contexts, a minimal dynamic React UI, a minimal
Tauri shell, and Zellij as the first session transport.

## Start here

1. [Authoritative core direction](docs/core-direction.md)
2. [User-story backlog](docs/rebuild-backlog.md)

Current status: the three product concepts and core architecture are approved;
production implementation is intentionally empty. Choose the smallest coherent
set of approved user stories when implementation begins. Do not reconstruct
behavior from the removed startup spike or historical Tend implementation.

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

For why the production tree is intentionally empty, see the optional
[implementation reset note](docs/implementation-reset.md).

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
