// database-config.ts — a clone pointed at a Pantry database, and the gate
// that keeps that pointing out of its commits. The write is the adapter's
// keys in its env file, every other line kept, under one marker line naming
// the lease, and the clone's baseline so ending a lease puts the file back;
// the gate reads the Worker's diff for a local `project_id` or
// port in `supabase/config.toml`, or a changed adapter key in a tracked file.

import { readFile, rm, stat, writeFile } from "node:fs/promises";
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

/** A clone's env file as Pantry first found it — each adapter key's lines
 *  (none when absent) and whether the file was there — and the lines Pantry
 *  wrote for each key on its last two configures: a re-lease cut short
 *  leaves either in the file. Taken once per clone, before the first write. */
export type CloneBaseline = {
	clone: string;
	file: string;
	hadFile: boolean;
	keys: Record<string, { original: string[]; written: string[] }>;
};

/** The env file one configure writes, and the baseline that undoes every configure so far. */
export type DatabaseConfigPlan = { path: string; text: string; configured: Configured; baseline: CloneBaseline };

const linesOf = (lines: readonly string[], key: string): string[] => lines.filter((line) => keyOf(line) === key);
const isPantrys = (lines: readonly string[], key: string, written: readonly string[]): boolean => {
	const held = linesOf(lines, key);
	return held.length === 1 && written.includes(held[0]!);
};

/** The adapter's keys for `lease` in `clone`: earlier values of those keys and
 *  earlier marker lines go, everything else stays. `baseline` is the clone's
 *  from an earlier configure; without one, this configure takes it. */
export const planDatabaseConfig = async (clone: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, baseline?: CloneBaseline): Promise<DatabaseConfigPlan> => {
	const path = join(clone, adapter.file);
	const before = await readOrMissing(path);
	const lines = (before ?? "").split("\n");
	const owned = new Set<string>(adapter.keys);
	const isKept = (line: string): boolean => !line.startsWith(MARKER) && !owned.has(keyOf(line) ?? "");
	const kept = lines.filter(isKept);
	while (kept.length > 0 && kept[kept.length - 1]!.trim() === "") kept.pop();
	const values = adapter.values(connect);
	const writtenOf = (key: string): string => `${key}=${values[key as keyof typeof values]}`;
	const keyBaseline = (key: string) => {
		const earlier = baseline?.keys[key];
		return { original: earlier?.original ?? linesOf(lines, key), written: [...(earlier?.written ?? []).slice(-1), writtenOf(key)] };
	};
	const written = [`${MARKER} ${lease}`, ...adapter.keys.map(writtenOf)];
	return {
		path,
		text: `${[...kept, ...(kept.length === 0 ? [] : [""]), ...written].join("\n")}\n`,
		configured: { file: adapter.file, keys: [...adapter.keys] },
		baseline: { clone, file: adapter.file, hadFile: baseline?.hadFile ?? before !== undefined, keys: Object.fromEntries(adapter.keys.map((key) => [key, keyBaseline(key)])) },
	};
};

export const writeDatabaseConfig = (plan: DatabaseConfigPlan): Promise<void> => writeFile(plan.path, plan.text, { mode: 0o600 });

/** Where a recorded clone stands: gone, carrying Pantry's marker, or without it. */
export const cloneStateOf = async (baseline: CloneBaseline): Promise<"missing" | "marked" | "clean"> => {
	const isThere = await stat(baseline.clone).then(() => true, (error: unknown) => {
		if (isMissing(error)) return false;
		throw error;
	});
	if (!isThere) return "missing";
	const text = await readOrMissing(join(baseline.clone, baseline.file));
	return (text ?? "").split("\n").some((line) => line.startsWith(MARKER)) ? "marked" : "clean";
};

/** Put the clone back to its baseline: each key still holding a line Pantry
 *  wrote gets its original lines back (a key someone edited since is left
 *  alone), Pantry's marker goes, and a file Pantry created is deleted when
 *  nothing else is left in it. */
export const restoreDatabaseConfig = async (baseline: CloneBaseline): Promise<void> => {
	const path = join(baseline.clone, baseline.file);
	const text = await readOrMissing(path);
	if (text === undefined) return;
	const lines = text.split("\n");
	const isRestored = (key: string): boolean => isPantrys(lines, key, baseline.keys[key]!.written);
	const restored = new Set(Object.keys(baseline.keys).filter(isRestored));
	const back = lines.filter((line) => !line.startsWith(MARKER)).flatMap((line) => {
		const key = keyOf(line) ?? "";
		return restored.has(key) ? baseline.keys[key]!.original : [line];
	});
	while (back.length > 0 && back[back.length - 1]!.trim() === "") back.pop();
	if (!baseline.hadFile && back.length === 0) {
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
