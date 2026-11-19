# Tend Agent Contract

Tend is a UI for the workflows its user writes: stations hold the sessions they
control, sessions move between them, and the work stays visible and takeable. It
is also the surface where the agents in those sessions and the person watching
them see each other. Tend renders the workflow; it never defines one — so no
workflow concept ever earns a Tend code path.

One catalogued SDK is held by humans and agents alike. The daemon calls authored
station closures; authors write plain `async`/`await`. Components and adapters
ship as droppable source the user owns. Tend carries authored draws without
interpreting their workflow meaning. Read the documentation relevant to the
area being changed; there is no mandatory historical plan to read.

## Gardens (being built, not yet the product)

Brian ruled on 2026-11-11 that Tend moves from stations to gardens. The rest of
this contract describes the station product, which stays as it is until the
garden shell replaces it. Work under `packages/gardens/` and
`backlog/gardens/` follows these lines instead:

- A garden is a Tend core container. Home is the root garden and every other
  garden grows inside one. A garden is a Tendy and its Tendies, with their
  roles. What kind of work it holds is the user's to choose.
- Every agent is a Tendy. A Tendy is also a garden, has a role, and can
  start more Tendies: in its own garden, or beside itself in the garden it
  stands in.
- A board is how a garden is seen, not a separate concept. There is no UI
  outside a garden's board.
- A board is data: a template of regions, each a catalogue component bound to
  a source. Changing a layout never changes Tend code.
- A station's tools and rules become a role. Any role can be started in
  any garden. "No workflow
  concept ever earns a Tend code path" still holds for roles and their rules.

The goals and their proofs are in `backlog/gardens/README.md`.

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

- One long-lived per-user TypeScript daemon owns the registry, trusted station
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
  Station views receive a content-fingerprinted sheet from
  `apps/daemon/src/stations/station-view-styles.ts` using these same tokens.
- Authored draws remain opaque. View `present(ctx)` supplies renderer-local
  navigation and actions.
  Core must not infer PR, worker, or ticket semantics from arbitrary JSON.
- Shared packages may not import application implementations. Native API calls
  belong in desktop adapters. Run `bun run check-deps` after changing boundaries.
- Rust and generated outputs live under ignored `.cache/` or native generated
  directories. Never restore a root `target/` tree: Bun discovery can exhaust
  directory descriptors while traversing native outputs.
- Tauri is limited to window, attachment, settings, daemon lifecycle, and notifications.
- Zellij is the first session transport.
- Station-specific behavior belongs in trusted station code, never Tend core.
- Agents do the work; stations make the flow work. If code can decide it,
  code decides it. An agent never picks, finds or remembers who receives its
  output or where the next step runs: it hands work to a role ("back to
  Workers", "for self-review") and the stations resolve the rest, including
  the case where no one holds it yet. Routing state lives in station state,
  never in an agent's memory or brief. See `docs/agents/station-rules.md`
  ("Agents see work, not routing") and the `tend-flows-in-code` skill.
- Stations assist agents; they never take control of what an agent owns. When
  a station must keep invariants on an agent's own space (its board, its files),
  it offers a tool the agent chooses to delegate to: the agent lends control and
  stays the owner. What the tool makes carries provenance ("drawn by"), not
  ownership; the tool reconciles its own work on its next run. Nothing refuses
  the owner's own edits, and guidance says "use X's tool; it does Y for you".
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

Use the current SDK, architecture and relevant ADRs for domain terms and
contracts. See `docs/agents/domain.md`.
Before changing how a station in `examples/stations/` decides, read `docs/agents/station-rules.md`.
