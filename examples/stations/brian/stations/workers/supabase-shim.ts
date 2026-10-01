// supabase-shim.ts — Workers keep off `supabase start`. Every program Workers
// launches finds this directory first on its PATH; in it, `supabase` refuses
// the verbs that make or read a local stack (the Pantry station keeps those)
// and runs the real CLI for everything else. `bun run db:start` inherits the
// PATH, so it meets the same refusal.

import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentProgram } from "tend";

import { isMissing, stateRoot } from "./lib/private-state";

export const SUPABASE_SHIM = `#!/bin/sh
# Tend Workers: databases come from the Pantry station (actions.workers.database).
here=$(cd "$(dirname "$0")" && pwd -P)
skip=0
first=
second=
for word in "$@"; do
  if [ "$skip" = 1 ]; then
    skip=0
  else
    case "$word" in
      --workdir|--profile|--network-id|--output|-o|--log-level|--output-format|--dns-resolver|--agent) skip=1 ;;
      -*) ;;
      *) if [ -z "$first" ]; then first=$word; elif [ -z "$second" ]; then second=$word; fi ;;
    esac
  fi
done
refuse() {
  printf '%s\\n' "supabase $1 is the Pantry station's job here: call the database tool (actions.workers.database) for a database and releaseDatabase when you are done; your clone's .env already points at it." >&2
  exit 1
}
case "$first" in
  start|stop|status) refuse "$first" ;;
  db) if [ "$second" = reset ]; then refuse "db reset"; fi ;;
esac
rest=
IFS=:
for entry in $PATH; do
  if [ -n "$entry" ] && [ "$(cd "$entry" 2>/dev/null && pwd -P)" != "$here" ]; then rest="\${rest:+$rest:}$entry"; fi
done
unset IFS
PATH=$rest
export PATH
exec supabase "$@"
`;

/** Where the shim lives on the machine the programs run on. */
export const shimDirectoryOf = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "workers", "bin");

/** Write the shim unless it already stands as written; answers its directory. */
export const installSupabaseShim = async (directory: string): Promise<string> => {
	const path = join(directory, "supabase");
	let standing: string | null = null;
	try {
		standing = await readFile(path, "utf8");
	} catch (error) {
		if (!isMissing(error)) throw error;
	}
	if (standing !== SUPABASE_SHIM) {
		await mkdir(directory, { recursive: true, mode: 0o700 });
		await writeFile(path, SUPABASE_SHIM, { mode: 0o755 });
	}
	await chmod(path, 0o755);
	return directory;
};

/** The program with the shim's directory first on its PATH. `TEND_PATH_FRONT`
 *  carries the same directory through a dev shell that rewrites PATH
 *  (lib/shell-agent.ts puts it back in front). */
export const withPathFront = (program: AgentProgram, directoryOf: (environment: Readonly<Record<string, string | undefined>>) => string = shimDirectoryOf): AgentProgram => ({
	...program,
	command: (input) => {
		const launch = program.command(input);
		const front = directoryOf(input.environment ?? process.env);
		const base = launch.env?.PATH ?? input.environment?.PATH;
		return { ...launch, env: { ...launch.env, TEND_PATH_FRONT: front, ...(base === undefined ? {} : { PATH: `${front}:${base}` }) } };
	},
});
