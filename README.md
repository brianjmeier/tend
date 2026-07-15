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

For why the production tree is intentionally empty, see the optional
[implementation reset note](docs/implementation-reset.md).

Brian's PR workflow is an optional configuration example:
[docs/examples/brian-pr-setup.md](docs/examples/brian-pr-setup.md).

An opt-in Workers context demonstrates context-owned session preparation,
generic harness selection, and tracked isolated shallow clones:
[examples/contexts/workers/README.md](examples/contexts/workers/README.md).

## Execution policy

- Codex implementation/review agents: `gpt-5.6-sol`, `xhigh`, ChatGPT
  authentication.
- Pi test agent: `scripts/pi-test`, pinned to
  `openai-codex/gpt-5.4-mini` with API-key variables removed.
- Human approval is required at the explicit UI checkpoints agreed for an
  implementation session; user stories are not automatic checkpoints.
- New agents must follow [AGENTS.md](AGENTS.md).
