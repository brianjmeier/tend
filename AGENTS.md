# Tend Agent Contract

Tend is a UI for the workflows its user writes: contexts hold the sessions they
control, sessions move between them, and the work stays visible and takeable. It
is also the surface where the agents in those sessions and the person watching
them see each other. Tend renders the workflow; it never defines one — so no
workflow concept ever earns a Tend code path.

This canonical `tend/` directory is that implementation. The pre-rebuild Tend is
not in the working tree and is not a reference.

## Isolation

- Do not read, search, copy, import, or inspect the previous Tend implementation
  through git history, deleted files, temporary backups, prior screenshots, or
  prototypes.
- Work only from this directory, the approved rebuild brief, explicit reference
  behavior documents, and primary upstream documentation.
- If information is missing, record the question for the human checkpoint.
  Do not answer it by mining the old implementation.

## Architecture

- Read `docs/core-direction.md` before planning or implementation.
- One long-lived per-user TypeScript/Effect daemon owns the registry, toolkit,
  trusted context code, streams, and real resource lifecycles.
- Use Effect where concurrency, typed failure, resources, schedules, or streams
  are real. Use ordinary TypeScript for plain data and pure transformations.
- React renders plain daemon-client view models and owns only ephemeral state.
- Tauri is limited to window and login-daemon lifecycle capabilities.
- Zellij is the first session transport.
- Context-specific behavior belongs in trusted context code, never the Tend
  core.
- Do not spawn a Node/Bun process per toolkit call.
- Implement the smallest coherent set of approved user stories with
  behavior-first TDD. User stories are not implementation slices by default.
- The suite runs as plain `bun test`, never `--pass-with-no-tests`: an
  accidentally missing suite must not pass.

## Models and cost

- Implementation/review agents run through Codex with ChatGPT authentication,
  model `gpt-5.6-sol`, reasoning effort `xhigh`.
- Pi test runs use `scripts/pi-test`, which pins
  `openai-codex/gpt-5.4-mini` and removes API-key provider variables.
- Never use OpenAI API, Anthropic API, Vertex, OpenRouter, or another billed API
  provider for agent or test execution.

## Changes and coordination

- Own only the paths named in the task prompt.
- Do not commit, push, publish, install dependencies, or mutate external systems.
- Finish with changed paths, decisions, open questions, and verification run.
- Stop at explicit human checkpoints agreed for the current implementation
  session. Do not invent a checkpoint for every user story.
- Do not reconstruct the removed window-owned startup spike; see
  `docs/implementation-reset.md`.

## Agent skills

### Issue tracker

Local markdown — issues live as committed files under `tend/.scratch/<feature>/`,
including `/wayfinder` maps. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical five (`needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `tend/CONTEXT.md` is the glossary, `docs/core-direction.md` the
product contract, ADRs under `docs/adr/` when they exist. See
`docs/agents/domain.md`.
