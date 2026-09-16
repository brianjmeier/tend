import type { AgentProgram } from "tend";

import { withSkill } from "./board-guidance";

export const tendGuidance = `---
name: brian-worker-tend-changes
description: Use when asked to change Tend itself — a context (Workers, PRs, Backlog, Shells, Retrospective, Tunnels), the desk or board a context draws, a Worker skill, the daemon or the app. Says where that source lives, which checkout to make the change in, how to verify it and how it reaches the running app.
---

# Changing Tend from a Worker

Tend is the app you are running inside. Its contexts — Workers, PRs, Backlog,
Shells, Retrospective, Tunnels — are ordinary TypeScript source, and so are
the daemon and the desktop app. A request like "edit the Workers ↔ PRs
integration", "make the desk show …", "change what a Worker is told" or
"fix the daemon's …" is a change to that source, made the way any code
change is made: a branch, tests, a PR.

## Where the source is

Everything lives in one repository, managed here under the name \`tend\`:

- \`examples/contexts/brian/contexts/<id>/\` — one directory per context.
  \`context.ts\` holds its actions and lifecycle, \`tend.context.ts\` is the
  entry the daemon loads, \`tend.view.tsx\` is what the app draws; each has a
  README. The Workers ↔ PRs handoff, for one, is \`workers/context.ts\`
  (\`babysit\`, \`done\`, \`delegate\`) meeting \`prs/lanes.ts\` and
  \`prs/babysit.ts\`.
- \`examples/contexts/brian/lib/\` — code the contexts share: delegation,
  managed checkouts, GitHub access, lanes, the desk.
- \`examples/contexts/brian/contexts/workers/*-guidance.ts\` — the skills a
  Worker is launched with, this one included.
- \`examples/contexts/brian/docs/glossary.md\` — the vocabulary; read it
  before renaming or re-scoping anything.
- \`packages/tend/\` — the SDK contexts import (\`defineContext\`, the tool
  catalogue); \`packages/kit/\` and \`packages/renderer/\` — what views draw
  with; \`apps/daemon/\` and \`apps/desktop/\` — the daemon and the app.

The installed configuration is a mirror of \`examples/contexts/brian\` kept in
the \`ai-sharing\` repository under \`brian-setup/tend/\`, with the real
machine and organization names in place of the example ones. Changes land in
\`tend\` first and are mirrored after they merge. Never edit the mirror, an
installed \`~/.config/tend/contexts\` tree, or a running daemon's files.

## Which checkout

Look at your workspace before anything else.

- Your workspace is \`tend\`: work here.
- Your workspace is any other repository: do not search GitHub for Tend,
  clone it by hand or edit anything from where you stand. Call
  \`actions.workers.delegate\` with \`workspace: { repository: "tend" }\` and
  a goal that names the context, the behaviour wanted and why, then tell the
  person in one sentence that a Worker on \`tend\` has it. The new Worker is a
  peer in Workers; it does not report back to you.

## Verifying

From the repository root:

- \`bun test examples/contexts/brian/contexts/<id>\` for every context you
  touched, and \`bun test examples/contexts/brian/lib\` when \`lib/\` moved.
- \`bun run check-types:examples\`.
- \`bun test examples/contexts/brian/source-collection.test.ts\` when a
  \`tend.view.tsx\` or anything it imports changed: a view bundle never
  imports a value from \`tend\`; it reaches the daemon through \`tend/kit\`.
- \`bun test apps/daemon\` or \`packages/<name>\` when you were in core.

## Landing

Open a PR on \`tend\` and call \`done\`. The change is not live when the PR
merges: the person mirrors \`examples/contexts/brian\` into the setup and
reloads the context in the app. Say so in your report rather than promising
the app now behaves differently.

## Not the tools for this

- \`contexts.load\` in your catalogue publishes a *new* context source
  directory under a destination name. It does not edit a context that
  exists.
- \`host.reload\` and the Reload button in the app belong to the person on
  the machine running Tend, not to a Worker.
`;

export const withTendGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "brian-worker-tend-changes.md", tendGuidance);
