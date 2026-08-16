# Tend Agent Contract

Tend is a UI for the workflows its user writes: contexts hold the sessions they
control, sessions move between them, and the work stays visible and takeable. It
is also the surface where the agents in those sessions and the person watching
them see each other. Tend renders the workflow; it never defines one — so no
workflow concept ever earns a Tend code path.

**Read `docs/rebuild-plan.md` before planning or implementing anything.** It is
the law: six verbs, one SDK held by humans and agents alike, framework-calls-
you, shadcn-style droppable components, plain `async`/`await` on the authoring
surface, and Tend interpreting nothing it is handed. Everything below is
subordinate to it.

## Where the tree stands

The rebuild is underway; `.scratch/rebuild/` is the charter and the ledger
(spec + one file per ticket, statuses current). The walking skeleton stands:
`src/` holds the real daemon — the state document and its one writer, the
wire (health, the coalescing board stream, `POST /v1/rpc/<name>` with the
invocation store), the `tend` authoring surface, discovery/build/hot-reload
hosting, and the loop host. `ui/` renders the new snapshot (regions, frames,
session facts); `src-tauri/` stands whole with its allowlist re-cut to
health + the rpc namespace. Sessions, cards/views, agents, machines, and the
daily driver are the remaining arcs.

- Do not restore deleted machinery by copying it out of git history. The old
  implementation (branch `claude/two-props-daily-driver` @ `da96f33b`) is an
  archive for *deliberate salvage only* — copy, trim to the plan, own it.

## Architecture

- One long-lived per-user TypeScript daemon owns the registry, trusted context
  code, streams, and real resource lifecycles.
- Effect lives inside the daemon, where concurrency, typed failure, resources,
  schedules, or streams are real. Ordinary TypeScript for plain data and pure
  transformations — and never on the authoring surface.
- React renders plain daemon-client view models and owns only ephemeral state.
- UI styling is Tailwind v4: tokens in `@theme`, named text voices
  (`@utility type-*`), semantic component classes `@apply`ing them in
  `ui/src/styles.css`. Selectors are frozen (tests and copied userland views
  depend on the names); declarations gated by `styles.test.ts` /
  `appearance.test.ts` stay literal. See `docs/design-system.md`.
  Context-authored views may use Tailwind utilities: the daemon compiles a
  content-fingerprinted, cached sheet per contexts root against the shared
  tokens and embeds it in each view bundle (`src/context-view-styles.ts`).
- Tauri is limited to window, attachment, settings, and daemon lifecycle.
- Zellij is the first session transport.
- Context-specific behavior belongs in trusted context code, never Tend core.
- Do not spawn a Node/Bun process per SDK call.
- Behavior-first TDD. The suite runs as plain `bun test`, never
  `--pass-with-no-tests`: an accidentally missing suite must not pass.

## Changes and coordination

- Own only the paths named in the task prompt.
- Do not push, publish, install dependencies, or mutate external systems.
- **Never touch `~/.config/tend/`.** The installed 0.1.8 app is Brian's daily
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
