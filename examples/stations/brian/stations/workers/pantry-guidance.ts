import type { AgentProgram } from "tend";

import { withSkill } from "./lib/launch-files";

export const pantryGuidance = `---
name: worker-databases
description: Call actions.workers.database before you run the app, its tests or its migrations against a local database; the Pantry station keeps the databases and points your clone's .env at yours. Never run supabase start/stop/status/db reset or bun run db:start.
---

Databases on this machine belong to the Pantry station. You ask for one with
the Workers \`database\` tool; Pantry starts or reuses a Supabase stack built
from your clone's \`supabase/\` directory, and Workers writes how to reach it
into your clone's gitignored \`.env\` before the tool answers. The answer
names the URLs it wrote.

## When and how

- Call \`database\` before anything that needs a database: the app, tests,
  \`db:migrate\`, \`db:seed\`. Call it again after you add or change a
  migration — your schema changed, so you get a database of the new schema.
- \`mode: "shared"\` (the default) puts you on the one database every Worker
  with exactly your schema uses. The data only has to exist there.
- \`mode: "isolated"\` gets a database nobody else touches, gone when you
  release it. Ask for it when you write migrations, reset, truncate, or load
  bulk data.
- The tool may wait for a database to start or for room (Pantry runs a
  limited number). If it answers that you are still waiting, call it again
  to keep your place; when the database comes later you are sent a message.
- Call \`releaseDatabase\` when you no longer need it. Archiving you releases
  it too.

## Never

- Never run \`supabase start\`, \`supabase stop\`, \`supabase status\`,
  \`supabase db reset\` or \`bun run db:start\`: the \`supabase\` on your PATH
  refuses them. Every other \`supabase\` command (\`migration new\`,
  \`gen types\`, \`db diff\` against \`SUPABASE_DB_URL\`) runs as usual.
- Never edit \`project_id\` or any \`port\` in \`supabase/config.toml\`, and
  never commit the database keys Pantry writes. \`done\` refuses a diff that
  does.
`;

export const withPantryGuidance = (agent: AgentProgram): AgentProgram =>
	withSkill(agent, "worker-databases.md", pantryGuidance);
