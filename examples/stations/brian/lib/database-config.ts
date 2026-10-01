// database-config.ts — a clone pointed at a Pantry database, and the gate
// that keeps that pointing out of its commits. The write is the adapter's
// keys in its env file, every other line kept, under one marker line naming
// the lease; the gate reads the Worker's diff for a local `project_id` or
// port in `supabase/config.toml`, or a changed adapter key in a tracked file.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DatabaseAdapter } from "./database-adapters";
import { isMissing } from "./private-state";
import type { ManagedCommandRunner } from "./managed-command";
import type { Configured, DatabaseConnect } from "./pantry-protocol";

const MARKER = "# tend pantry lease";

const keyOf = (line: string): string | undefined => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];

const readOrEmpty = async (path: string): Promise<string> => {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error)) return "";
		throw error;
	}
};

/** Write the adapter's keys for `lease` into the clone at `root`: earlier
 *  values of those keys and earlier marker lines go, everything else stays. */
export const applyDatabaseConfig = async (root: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect): Promise<Configured> => {
	const path = join(root, adapter.file);
	const owned = new Set<string>(adapter.keys);
	const isKept = (line: string): boolean => !line.startsWith(MARKER) && !owned.has(keyOf(line) ?? "");
	const kept = (await readOrEmpty(path)).split("\n").filter(isKept);
	while (kept.length > 0 && kept[kept.length - 1]!.trim() === "") kept.pop();
	const values = adapter.values(connect);
	const written = [`${MARKER} ${lease}`, ...adapter.keys.map((key) => `${key}=${values[key]}`)];
	await writeFile(path, `${[...kept, ...(kept.length === 0 ? [] : [""]), ...written].join("\n")}\n`, { mode: 0o600 });
	return { file: adapter.file, keys: [...adapter.keys] };
};

const CONFIG = "supabase/config.toml";
const LOCAL_CONFIG_LINE = /^[+-]\s*(project_id|[a-z_]*port)\s*=/;

const changedLines = (diff: string | undefined): string[] =>
	(diff ?? "").split("\n").filter((line) => /^[+-]/.test(line) && !line.startsWith("+++") && !line.startsWith("---"));

const git = (runner: ManagedCommandRunner, root: string, ...argv: string[]) =>
	runner.run(["git", "-C", root, ...argv], { source: "workers.database-drift" });

/** What the Worker's diff is measured from: where it left the default branch, else its last commit. */
const baseOf = async (runner: ManagedCommandRunner, root: string): Promise<string> => {
	for (const upstream of ["origin/HEAD", "@{upstream}"]) {
		const merged = await git(runner, root, "merge-base", "HEAD", upstream);
		if (merged.exitCode === 0 && merged.stdout.trim() !== "") return merged.stdout.trim();
	}
	return "HEAD";
};

const isTracked = async (runner: ManagedCommandRunner, root: string, file: string): Promise<boolean> =>
	(await git(runner, root, "ls-files", "--error-unmatch", "--", file)).exitCode === 0;

/** Each local database change the clone at `root` would commit, as a sentence; none when clean. */
export const databaseConfigDrift = async (runner: ManagedCommandRunner, root: string, adapter: DatabaseAdapter | undefined): Promise<string[]> => {
	const base = await baseOf(runner, root);
	const drift: string[] = [];
	const config = await git(runner, root, "diff", "--unified=0", base, "--", CONFIG);
	if (changedLines(config.stdout).some((line) => LOCAL_CONFIG_LINE.test(line))) {
		drift.push(`${CONFIG} carries a local project_id or port change; revert those lines (git checkout ${base} -- ${CONFIG}, then re-apply any other edit).`);
	}
	if (adapter === undefined || !(await isTracked(runner, root, adapter.file))) return drift;
	const owned = new Set<string>(adapter.keys);
	const env = await git(runner, root, "diff", "--unified=0", base, "--", adapter.file);
	const touched = [...new Set(changedLines(env.stdout).map((line) => keyOf(line.slice(1)) ?? "").filter((key) => owned.has(key)))];
	if (touched.length > 0) drift.push(`${adapter.file} is tracked and your diff changes the database keys Pantry writes (${touched.join(", ")}); revert them.`);
	return drift;
};
