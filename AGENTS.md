# Tend Agent Contract

Tend is a UI for the workflows its user writes: contexts hold the sessions they
control, sessions move between them, and the work stays visible and takeable. It
is also the surface where the agents in those sessions and the person watching
them see each other. Tend renders the workflow; it never defines one — so no
workflow concept ever earns a Tend code path.

**Read `docs/rebuild-plan.md` before planning or implementing anything.** It is
the law: one catalogued SDK held by humans and agents alike, framework-calls-
you, shadcn-style droppable components, plain `async`/`await` on the authoring
surface, and Tend interpreting nothing it is handed. Everything below is
subordinate to it.

## Where the tree stands

The runtime and feature layout is in `docs/architecture.md`. `apps/daemon/src/`
owns daemon features; `apps/desktop/` and `apps/mobile/` own platform entries and
adapters. `packages/renderer/`, `packages/kit/`, `packages/protocol/`,
`packages/boards/`, and `packages/tend/` are shared code. One Rust crate in
`native/tend-shell/` holds desktop-only supervision and the shared sealed
connection. `tooling/` owns development/build tools; `tests/acceptance/` owns
cross-feature scenarios. The implementation ledger is
`.scratch/architecture-cleanup/`.

- Do not restore deleted machinery by copying it out of git history. The old
  implementation (branch `claude/two-props-daily-driver` @ `da96f33b`) is an
  archive for *deliberate salvage only* — copy, trim to the plan, own it.

## Architecture

- One long-lived per-user TypeScript daemon owns the registry, trusted context
  code, streams, and real resource lifecycles.
- Effect lives inside the daemon, where concurrency, typed failure, resources,
  schedules, or streams are real. Ordinary TypeScript for plain data and pure
  transformations — and never on the authoring surface. A daemon owner takes a
  scope from the one runtime and brings foreign work in through the adapter;
  `docs/daemon-runtime-ownership.md` is the rule and `bun run check-runtime`
  the gate.
- React renders plain daemon-client view models and owns only ephemeral state.
- UI styling is Tailwind v4: tokens and named text voices live in
  `packages/kit/src/design-system.css`; presentational kit components compose
  utilities. Shared fonts live in `packages/renderer/public/fonts/`. Keep the
  design-system and contrast tests green; see `docs/design-system.md`.
  Context views receive a content-fingerprinted sheet from
  `apps/daemon/src/contexts/context-view-styles.ts` using these same tokens.
- Authored draws remain opaque. Context `inbox(draw)` supplies generic durable
  inbox rows; view `present(ctx)` supplies renderer-local navigation and actions.
  Core must not infer PR, worker, or ticket semantics from arbitrary JSON.
- Shared packages may not import application implementations. Native API calls
  belong in desktop adapters. Run `bun run check-deps` after changing boundaries.
- Rust and generated outputs live under ignored `.cache/` or native generated
  directories. Never restore a root `target/` tree: Bun discovery can exhaust
  directory descriptors while traversing native outputs.
- Tauri is limited to window, attachment, settings, and daemon lifecycle.
- Zellij is the first session transport.
- Context-specific behavior belongs in trusted context code, never Tend core.
- Do not spawn a Node/Bun process per SDK call.
- Behavior-first TDD. The suite runs as plain `bun test`, never
  `--pass-with-no-tests`: an accidentally missing suite must not pass.

## Changes and coordination

- Own only the paths named in the task prompt.
- Do not push, publish, install dependencies, or mutate external systems.
- **Never touch `~/.config/tend/`.** The installed app (the build named by
  `TEND_BUILD_ID`) is Brian's daily driver and is out of bounds; never install
  over it from a task.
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
