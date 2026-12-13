# Tend Agent Contract

Tend is gardens of agents. A garden is a Tendy and its Tendies, with their
roles, and a board is how a garden is seen. It is also the surface where the
agents and the person watching them see each other. Tend draws the work; it
never defines a workflow, so no workflow concept ever earns a Tend code path.

The owner's standing rules are in `docs/agents/rules.md`. How a change
reaches main is in `docs/agents/landing.md`.

## The model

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
- A role is tools and rules. Any role can be started in any garden.

The goals and their proofs are in `backlog/gardens/README.md`. The plan the
code follows is `backlog/gardens/rebuild.md`. What is open is the backlog,
indexed in `backlog/README.md`.

## Where the tree stands

The station app in TypeScript and the Rust version in `dioxus/` left `main` on
2026-11-20. Both are kept whole on the branch `backup/main-before-gardens`.
What is here is the rebuild that replaced them. It was built in a folder named
`next/`, which moved to the root; older notes in `backlog/` still write its
paths with that prefix.

- `apps/daemon` is the daemon. `apps/app` is the page the window shows.
  `native/shell` is the window, in Tauri.
- `apps/helper` runs on a linked machine. `apps/pack`, `apps/install` and
  `apps/channel` build, install and update the app.
- `packages/` is shared code: `protocol` (the wire), `world` (clock, ids,
  files, processes, network), `tend` (the SDK: `defineRole`, `defineToolkit`),
  `programs` (one adapter per agent program), `pipe`, `repo`, `client`,
  `view`.
- `roles/` and `toolkits/` are the roles and toolkits that ship with Tend. A
  tool is one thing an agent calls. A toolkit holds tools and what goes
  with them: listeners, a supervisor, settings, a store, the sources it
  publishes for boards, and components.
- `tests/acceptance` is the finish line of `rebuild.md`.
- `tooling/` holds the three checks behind `bun run check-deps`.
- `apps/site` is the landing page. It deploys on its own from `main`.
- `docs/agents/` holds the backlog's conventions.
- Where the old app did a job the code here still lacks, read the old code on
  the backup branch first and copy it on purpose: trim it, own it, bring its
  tests. Never restore a removed folder whole.

## Architecture

- One long-lived per-user TypeScript daemon owns the state, the role and toolkit
  code, the streams, and real resource lifecycles.
- Code in `apps/`, `packages/`, `native/`, `roles/`, `toolkits/` and `tests/`
  imports nothing from outside those folders, and no file there says
  "station". `bun run check-tree` is the gate. `apps/site` stands apart from
  both rules.
- The daemon is plain TypeScript: `async`/`await`, an `AbortSignal` where
  work can be cancelled, no execution library. A daemon owner takes a scope
  from the one runtime in `apps/daemon/src/scope` and hands its background
  work to that scope (`ownTask`); a scope's close, retire or stop is never
  silenced, and a bare `void` has an owner for its failure.
  `bun run check-runtime` is the gate.
- IO is injected. Logic takes the clock, ids, files, processes and network
  from `packages/world`; tests pass the controlled ones through the same
  parameter.
- The render layer is OpenUI: "The ui layer is always openui, even if is not
  on the user or agent to control." Which parts make up a screen is always a
  description (OpenUI Lang, drawn by its React renderer from the kit in
  `apps/app/src/kit`); a part may be as deep as it needs inside. Descriptions
  Tend ships are fixed app constants, built with the same parts a Tendy
  uses. Navigation stays in the host. The plan is
  `backlog/render-layer/spec.md`.
- React renders plain daemon-client view models and owns only ephemeral state.
- UI styling is Tailwind v4. Tokens and named text voices live in
  `apps/app/src/design-system.css`.
- Shared packages may not import application implementations. Only
  `packages/programs/src/adapters.ts` imports a program's adapter. Run
  `bun run check-deps` after changing boundaries.
- Rust and generated outputs live under ignored `.cache/` or native generated
  directories. Never restore a root `target/` tree: Bun discovery can exhaust
  directory descriptors while traversing native outputs.
- The Tauri window is limited to the window, notifications, updates, the
  bridge to the daemon's socket, and on the Mac Home's Tendy over other
  windows (a floating panel) with the keys that open it.
- Role-specific behavior belongs in role and toolkit code, never Tend core.
- Agents do the work; role code makes the flow work. If code can decide it,
  code decides it. An agent never picks, finds or remembers who receives its
  output or where the next step runs: it hands work to a role, and the code
  resolves the rest, including the case where no one holds it yet.
- A tool assists an agent; it never takes control of what the agent owns. The
  agent lends control and stays the owner. What the tool makes carries
  provenance, not ownership.
- Do not spawn a Node/Bun process per SDK call.
- Behavior-first TDD. The suite runs as plain `bun test`, never
  `--pass-with-no-tests`: an accidentally missing suite must not pass.

## What a Tendy reads

Use the `writing-skills` skill for every text an agent inside Tend reads.
Run `bun run guidance` for the shipped roles and skills. Inspect a launch
with `bun run guidance builder`, a skill with `bun run guidance builder role`
or a tool with `bun run guidance messages.ask`. See
[how a Tendy gets its instructions](docs/agents/guidance.md).

Put each fact on the first rung that fits.

1. Leave it out when the Tendy can work it out.
2. A tool's own `says`, answer or refusal.
3. A word in `toolkits/garden/words.ts`, available through `garden.about`.
4. Shared launch instructions in `packages/programs/src/guidance.ts`.
5. A skill in `roles/<role>/skills.ts` or beside the toolkit that gives it.
   The launch points to `role` when present and lists the other skills by
   name and description. Roles without program tools get their skills in full.

## Checks

- `bun run check-types`
- `bun run check-deps`
- `bun run test` (Bun 1.4.4 or newer)
- `bun run test:shell` for a change under `native/shell`
- `bun run test:seal` for a change to the window's policy, its navigation
  rule or `native/shell/src/frames.js`

GitHub runs none of these. They run on the machine that makes the change, and
`bun run install:local` runs them again before it builds.

## Changes and coordination

- Own only the paths named in the task prompt.
- Push your own branch once its work is committed: that is how the work
  leaves the machine. Only the Upkeep garden's reviewed landings push to
  main, as `docs/agents/landing.md` says. Never force push.
- Do not publish, install dependencies, or mutate other external systems.
- **Never touch the installed app or its data.** Tend is Brian's daily
  driver: its data in `~/Library/Application Support/dev.tend` is out of
  bounds. `bun run install:local`
  builds and publishes; the Upkeep garden runs it after each landing. The
  install itself is Brian's "Refresh to install" press, never an agent's.
- Finish with changed paths, decisions, open questions, and verification run.
- Stop at explicit human checkpoints agreed for the current session. Do not
  invent a checkpoint for every slice.

## Agent skills

### Issue tracker

Local markdown. Issues live as committed files under `backlog/<feature>/issues/`,
indexed in `backlog/README.md`.
See `docs/agents/issue-tracker.md`.

### Triage labels

Seven status words: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `in-review`, `done`, `wontfix`. A ticket's header also
carries a `Project:` line, and a `Landed: <commit>` line once it is done.
See `docs/agents/triage-labels.md`.

### Domain docs

`backlog/gardens/README.md` holds the words and the rulings.
