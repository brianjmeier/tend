# Tend Agent Contract

Tend is a UI for the workflows its user writes: contexts hold the sessions they
control, sessions move between them, and the work stays visible and takeable. It
is also the surface where the agents in those sessions and the person watching
them see each other. Tend renders the workflow; it never defines one — so no
workflow concept ever earns a Tend code path.

**Read `docs/rebuild-plan.md` before planning or implementing anything.** It is
the law: five verbs, one SDK held by humans and agents alike, framework-calls-
you, shadcn-style droppable components, plain `async`/`await` on the authoring
surface, and Tend interpreting nothing it is handed. Everything below is
subordinate to it.

## Where the tree stands

Demolition (`.scratch/fresh-canvas/`) has stripped Tend to bedrock plus the UI.
`ui/` and `src-tauri/` stand whole; `src/` holds four files, one of which is a
stub daemon marked `// fresh-canvas shim` that exists only so the app opens to
an empty canvas. The rebuild writes the new daemon from the law.

- Do not restore deleted machinery by copying it out of git history. The old
  implementation is an archive, not a reference — if the rebuild needs a
  behavior back, it earns its way in through the verbs.
- Do not grow the shim. It answers `/v1/health` and `/v1/canvas/stream` and
  nothing else, on purpose.

## Architecture

- One long-lived per-user TypeScript daemon owns the registry, trusted context
  code, streams, and real resource lifecycles.
- Effect lives inside the daemon, where concurrency, typed failure, resources,
  schedules, or streams are real. Ordinary TypeScript for plain data and pure
  transformations — and never on the authoring surface.
- React renders plain daemon-client view models and owns only ephemeral state.
- Tauri is limited to window, attachment, settings, and daemon lifecycle.
- Zellij is the first session transport.
- Context-specific behavior belongs in trusted context code, never Tend core.
- Do not spawn a Node/Bun process per SDK call.
- Behavior-first TDD. The suite runs as plain `bun test`, never
  `--pass-with-no-tests`: an accidentally missing suite must not pass.

## Changes and coordination

- Own only the paths named in the task prompt.
- Do not push, publish, install dependencies, or mutate external systems.
- **Never touch `~/.config/tend/`.** The installed 0.1.7 app is Brian's daily
  driver and is out of bounds; no installs during demolition.
- Finish with changed paths, decisions, open questions, and verification run.
- Stop at explicit human checkpoints agreed for the current session. Do not
  invent a checkpoint for every slice.

## Agent skills

### Issue tracker

Local markdown — issues live as committed files under `tend/.scratch/<feature>/`,
including `/wayfinder` maps. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical five (`needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `docs/rebuild-plan.md` is both the glossary and the product
contract. See `docs/agents/domain.md`.
