# Tend Agent Contract

For any agent changing Tend's code.

Tend is gardens of agents. A garden is a Tendy and its Tendies, with their
roles, and a board is how a garden is seen. It is also the surface where the
agents and the person watching them see each other. Tend draws the work; it
never defines a workflow, so no workflow concept ever earns a Tend code path.

How a change reaches main is in `docs/agents/landing.md`.

## The model

- A garden is a Tend core container. Home is the root garden and every other
  garden grows inside one. What kind of work a garden holds is the user's to
  choose.
- Every agent is a Tendy. A Tendy is also a garden, has a role, and can start
  more Tendies.
- A board is how a garden is seen, not a separate concept.
- A role is tools and rules.
- A tool is one thing an agent calls. A toolkit holds tools and what goes with
  them: listeners, settings, skills, the sources it publishes for boards, and
  components.

## Where things live

- `apps/daemon` is the daemon. `apps/app` is the page the window shows.
  `native/shell` is the window, in Tauri.
- `apps/helper` runs on a linked machine. `apps/pack` builds the app,
  `apps/install` installs a checkout's build and rolls it back, and
  `apps/channel` signs a release and its update. `apps/relay` carries a
  paired phone's traffic.
- `packages/` is shared code: `protocol` (the wire), `world` (clock, ids,
  files, processes, network), `tend` (the SDK: `defineRole`, `defineToolkit`),
  `programs` (one adapter per agent program), `kit` (the parts a screen is
  described with), `pipe`, `repo`, `client`, `view`.
- `roles/` and `toolkits/` are the roles and toolkits that ship with Tend.
- `tests/acceptance` holds the acceptance tests. `tooling/` holds the checks
  and the test runner.
- `apps/site` is the landing page and the docs.
- `backlog/` holds tickets, indexed in `backlog/README.md`.

## Architecture

- One long-lived per-user TypeScript daemon owns the state, the role and
  toolkit code, the streams, and real resource lifecycles.
- Code in `apps/`, `packages/`, `native/`, `roles/`, `toolkits/` and `tests/`
  imports nothing from outside those folders. `bun run check deps` is
  the gate.
- The daemon is plain TypeScript: `async`/`await`, an `AbortSignal` where
  work can be cancelled, no execution library. A daemon owner takes a scope
  from the one runtime in `apps/daemon/src/scope` and hands its background
  work to that scope (`ownTask`). `bun run check deps` is the gate.
- IO is injected. Logic takes the clock, ids, files, processes and network
  from `packages/world`; tests pass the controlled ones through the same
  parameter.
- The render layer is OpenUI. Which parts make up a screen is always a
  description, drawn from the kit; a part may be as deep as it needs inside.
  Descriptions Tend ships are built with the same parts a Tendy uses.
- React renders plain daemon-client view models and owns only ephemeral
  state.
- UI styling is Tailwind v4. Tokens and named text voices live in
  `apps/app/src/design-system.css`.
- A Shift key that presses a button on a question's card is one row in
  `CARD_KEYS` in `apps/app/src/shell/keys.ts` and `pressedBy` on that button.
  The key, its hint, its Settings row and its test follow from the row. Check
  it with `bun run test ./apps/app/src/shell/card-keys.test.tsx`.
- Shared packages may not import application implementations. Only
  `packages/programs/src/adapters.ts` imports a program's adapter. Run
  `bun run check deps` after changing boundaries.
- A boundary is never a reason for a copy. When one refuses an import of
  something both sides need, that thing is in the wrong module: move it to
  where both may import it, and update its importers.
- Role-specific behavior belongs in role and toolkit code, never Tend core.
- Agents do the work; role code makes the flow work. If code can decide it,
  code decides it. An agent never picks, finds or remembers who receives its
  output or where the next step runs: it hands work to a role, and the code
  resolves the rest, including the case where no one holds it yet.
- A tool assists an agent; it never takes control of what the agent owns. The
  agent lends control and stays the owner. What the tool makes carries
  provenance, not ownership.
- Do not spawn a Node or Bun process per SDK call.
- Behavior-first TDD. The suite runs as plain `bun test`, never
  `--pass-with-no-tests`: an accidentally missing suite must not pass.

## Toolkits build on each other

- What one toolkit declares, another may use. A setting may name any declared
  job, including a job another toolkit declares.
- Given a choice between walling toolkits off from each other and letting one
  build on what another declares, let it build. Toolkits working together is a
  goal of Tend, not a risk to design away.
- Each declared thing still has one owner: Tend or the one toolkit that
  declares it.
- When the owner of something a toolkit uses is not loaded, keep what uses it
  listed and say by name what is missing. Never drop it silently, and never
  refuse the toolkit at load.

## What a Tendy reads

Run `bun run guidance` for the shipped roles and skills. Inspect a launch with
`bun run guidance builder`, a skill with `bun run guidance builder role` or a
tool with `bun run guidance messages.ask`.

Put each fact on the first rung that fits.

1. Leave it out when the Tendy can work it out.
2. A tool's own `says`, answer or refusal.
3. A word in `toolkits/garden/words.ts`, available through `garden.about`.
4. A skill in `roles/<role>/skills.ts` or beside the toolkit that gives it.

Keep behavior out of the launch prompt. The brief holds the assignment.

## Source and test policy

- Write code without comments. Keep only directives the compiler, linter or
  interpreter consumes. Leave generated files alone. Put explanations for
  callers in the docs and deferred work in an indexed `backlog/` ticket.
- `bun run check lint` checks tracked and new non-ignored files, including
  the docs and workflows. It rejects work markers and disabled tests.
- Prove what the caller sees. Pass external dependencies through required
  interfaces and give tests controlled implementations through the same path.
- Run behavioral tests everywhere. Keep checks requiring a device, program
  or operating system in explicit integration runs that fail when a
  prerequisite is missing.

## Checks

- `bun run verify` runs all of these, and only what your change needs
- `bun run check` for types, lint, format and architecture, or one of them,
  as in `bun run check types`
- `bun run test`, or some files, as in `bun run test ./packages/kit`
- `bun run test shell` for a change under `native/shell`
- `bun run test seal` for a change to the window's policy, its navigation
  rule or `native/shell/src/frames.js`

## Changes and coordination

- Own only the paths named in the task.
- Name a branch `<author>/<feature>`. The author is the person the work is
  for, never the agent program.
- Never force push.
- Do not publish or mutate other external systems.
- Keep Tend's own dependencies few. Add a package or crate only when the task
  needs one, and say why. Installing what the lockfiles already pin, or a tool
  on the machine you develop on, is fine.
- Never touch an installed Tend or its data.
- Finish with changed paths, decisions, open questions, and the verification
  you ran.
- Stop at the human checkpoints agreed for the current session. Do not invent
  a checkpoint for every slice.
