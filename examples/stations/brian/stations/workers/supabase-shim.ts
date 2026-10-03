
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

export const shimDirectoryOf = (environment: Readonly<Record<string, string | undefined>>): string => stateRoot(environment, "workers", "bin");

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

export const withPathFront = (program: AgentProgram, directoryOf: (environment: Readonly<Record<string, string | undefined>>) => string = shimDirectoryOf): AgentProgram => ({
	...program,
	command: (input) => {
		const launch = program.command(input);
		if (input.environment === undefined) throw new Error("The Supabase shim needs the program's supplied launch environment.");
		const front = directoryOf(input.environment);
		const base = launch.env?.PATH ?? input.environment?.PATH;
		return { ...launch, env: { ...launch.env, TEND_PATH_FRONT: front, ...(base === undefined ? {} : { PATH: `${front}:${base}` }) } };
	},
});
