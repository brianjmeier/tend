// database-config.ts — a clone pointed at a Pantry database, and the gate
// that keeps that pointing out of its commits. The write is the adapter's
// keys in its env file, every other line kept, under one marker line naming
// the lease, and a record of what it changed so a release puts the file back;
// the gate reads the Worker's diff for a local `project_id` or
// port in `supabase/config.toml`, or a changed adapter key in a tracked file.

import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DatabaseAdapter } from "./database-adapters";
import { isMissing } from "./private-state";
import type { ManagedCommandRunner } from "./managed-command";
import type { Configured, DatabaseConnect } from "./pantry-protocol";

const MARKER = "# tend pantry lease";

const keyOf = (line: string): string | undefined => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];

const readOrMissing = async (path: string): Promise<string | undefined> => {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
};

/** What Pantry changed in one clone's env file, so a release undoes exactly that:
 *  each key's lines before Pantry wrote it (none when absent) and the line it wrote.
 *  A pending record is written before the file; the file may never have changed. */
export type DatabaseWrites = {
	cwd: string;
	file: string;
	lease: string;
	didCreateFile: boolean;
	isPending: boolean;
	keys: Record<string, { prior: string[]; written: string }>;
};

/** The env file one configure would write, and the record that undoes it, still pending. */
export type DatabaseConfigPlan = { path: string; text: string; configured: Configured; writes: DatabaseWrites };

const markerOf = (lease: string): string => `${MARKER} ${lease}`;
const linesOf = (lines: readonly string[], key: string): string[] => lines.filter((line) => keyOf(line) === key);
const isStillWritten = (lines: readonly string[], key: string, written: string): boolean => {
	const held = linesOf(lines, key);
	return held.length === 1 && held[0] === written;
};
const hasLanded = (lines: readonly string[], writes: DatabaseWrites): boolean => !writes.isPending || lines.includes(markerOf(writes.lease));

/** The adapter's keys for `lease` in the clone at `root`: earlier values of
 *  those keys and earlier marker lines go, everything else stays. `earlier`
 *  is what an earlier lease wrote here, so its priors carry over. */
export const planDatabaseConfig = async (root: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, earlier?: DatabaseWrites): Promise<DatabaseConfigPlan> => {
	const path = join(root, adapter.file);
	const before = await readOrMissing(path);
	const lines = (before ?? "").split("\n");
	const carried = earlier !== undefined && hasLanded(lines, earlier) ? earlier : undefined;
	const owned = new Set<string>(adapter.keys);
	const isKept = (line: string): boolean => !line.startsWith(MARKER) && !owned.has(keyOf(line) ?? "");
	const kept = lines.filter(isKept);
	while (kept.length > 0 && kept[kept.length - 1]!.trim() === "") kept.pop();
	const values = adapter.values(connect);
	const writtenOf = (key: string): string => `${key}=${values[key as keyof typeof values]}`;
	const priorOf = (key: string): string[] => {
		const previous = carried?.keys[key];
		return previous !== undefined && isStillWritten(lines, key, previous.written) ? previous.prior : linesOf(lines, key);
	};
	const written = [markerOf(lease), ...adapter.keys.map(writtenOf)];
	const keys = Object.fromEntries(adapter.keys.map((key) => [key, { prior: priorOf(key), written: writtenOf(key) }]));
	return {
		path,
		text: `${[...kept, ...(kept.length === 0 ? [] : [""]), ...written].join("\n")}\n`,
		configured: { file: adapter.file, keys: [...adapter.keys] },
		writes: { cwd: root, file: adapter.file, lease, didCreateFile: carried?.didCreateFile ?? before === undefined, isPending: true, keys },
	};
};

export const writeDatabaseConfig = (plan: DatabaseConfigPlan): Promise<void> => writeFile(plan.path, plan.text, { mode: 0o600 });

/** Undo what `writes` records: each key Pantry wrote and nobody changed since
 *  goes back to its prior lines, Pantry's marker goes, and a file Pantry
 *  created is deleted when nothing else is left in it. A pending record whose
 *  write never landed changes nothing. */
export const restoreDatabaseConfig = async (writes: DatabaseWrites): Promise<void> => {
	const path = join(writes.cwd, writes.file);
	const text = await readOrMissing(path);
	if (text === undefined) return;
	const lines = text.split("\n");
	if (!hasLanded(lines, writes)) return;
	const isRestored = (key: string): boolean => isStillWritten(lines, key, writes.keys[key]!.written);
	const restored = new Set(Object.keys(writes.keys).filter(isRestored));
	const back = lines.filter((line) => !line.startsWith(MARKER)).flatMap((line) => {
		const key = keyOf(line) ?? "";
		return restored.has(key) ? writes.keys[key]!.prior : [line];
	});
	while (back.length > 0 && back[back.length - 1]!.trim() === "") back.pop();
	if (writes.didCreateFile && back.length === 0) {
		await rm(path, { force: true });
		return;
	}
	await writeFile(path, `${back.join("\n")}\n`);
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
