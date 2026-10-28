
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { DatabaseAdapter } from "./database-adapters";
import { isMissing } from "./private-state";
import type { ManagedCommandRunner } from "./managed-command";
import type { Configured, DatabaseConnect } from "./pantry-protocol";

const MARKER = "# tend pantry lease";

const keyOf = (line: string): string | undefined => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];

export const readOrMissing = async (path: string): Promise<string | undefined> => {
	try {
		return await readFile(path, "utf8");
	} catch (error) {
		if (isMissing(error)) return undefined;
		throw error;
	}
};

export type CloneBaseline = {
	clone: string;
	file: string;
	hadFile: boolean;
	keys: Record<string, { original: string[]; written: string[] }>;
};

export type DatabaseConfigPlan = { path: string; text: string; configured: Configured; baseline: CloneBaseline };

const linesOf = (lines: readonly string[], key: string): string[] => lines.filter((line) => keyOf(line) === key);
const isPantrys = (lines: readonly string[], key: string, written: readonly string[]): boolean => {
	const held = linesOf(lines, key);
	return held.length === 1 && written.includes(held[0]!);
};

const withoutTrailingBlanks = (lines: readonly string[]): string[] => {
	const kept = [...lines];
	while (kept.length > 0 && kept[kept.length - 1]!.trim() === "") kept.pop();
	return kept;
};

export const planDatabaseConfig = async (clone: string, adapter: DatabaseAdapter, lease: string, connect: DatabaseConnect, baseline?: CloneBaseline): Promise<DatabaseConfigPlan> => {
	const path = join(clone, adapter.file);
	const before = await readOrMissing(path);
	const lines = (before ?? "").split("\n");
	const owned = new Set<string>(adapter.keys);
	const isKept = (line: string): boolean => !line.startsWith(MARKER) && !owned.has(keyOf(line) ?? "");
	const values = adapter.values(connect);
	const writes = adapter.keys.filter((key) => values.has(key));
	const originalOf = (key: string): string[] => {
		const earlier = baseline?.keys[key];
		const standing = linesOf(lines, key);
		if (earlier === undefined) return standing;
		return standing.length === 0 || isPantrys(lines, key, earlier.written) ? earlier.original : standing;
	};
	const unwritten = withoutTrailingBlanks([...withoutTrailingBlanks(lines.filter(isKept)), ...adapter.keys.filter((key) => !values.has(key)).flatMap(originalOf)]);
	const writtenOf = (key: string): string => `${key}=${values.get(key)}`;
	const keyBaseline = (key: string) => {
		if (!values.has(key)) return { original: originalOf(key), written: [] };
		const earlier = baseline?.keys[key];
		const current = earlier !== undefined && isPantrys(lines, key, earlier.written) ? linesOf(lines, key) : [];
		return { original: earlier?.original ?? linesOf(lines, key), written: [...new Set([...current, writtenOf(key)])] };
	};
	const written = [`${MARKER} ${lease}`, ...writes.map(writtenOf)];
	return {
		path,
		text: `${[...unwritten, ...(unwritten.length === 0 ? [] : [""]), ...written].join("\n")}\n`,
		configured: { file: adapter.file, keys: [...writes] },
		baseline: { clone, file: adapter.file, hadFile: baseline?.hadFile ?? before !== undefined, keys: Object.fromEntries(adapter.keys.map((key) => [key, keyBaseline(key)])) },
	};
};

const LEASE_ENV_DIR = ".pantry";

export const leaseEnvFileOf = (slot: string): string => join(LEASE_ENV_DIR, `${slot}.env`);

export const writeLeaseEnv = async (clone: string, slot: string, values: ReadonlyMap<string, string>): Promise<string> => {
	await mkdir(join(clone, LEASE_ENV_DIR), { recursive: true, mode: 0o700 });
	await writeFile(join(clone, LEASE_ENV_DIR, ".gitignore"), "*\n");
	const file = leaseEnvFileOf(slot);
	await writeFile(join(clone, file), [...values].map(([key, value]) => `${key}=${value}\n`).join(""), { mode: 0o600 });
	return file;
};

export const removeLeaseEnv = (clone: string, slot: string | undefined): Promise<void> =>
	rm(slot === undefined ? join(clone, LEASE_ENV_DIR) : join(clone, leaseEnvFileOf(slot)), { recursive: true, force: true });

export const writeDatabaseConfig = (plan: DatabaseConfigPlan): Promise<void> => writeFile(plan.path, plan.text, { mode: 0o600 });

export const cloneStateOf = async (baseline: CloneBaseline): Promise<"missing" | "marked" | "clean"> => {
	const isThere = await stat(baseline.clone).then(() => true, (error: unknown) => {
		if (isMissing(error)) return false;
		throw error;
	});
	if (!isThere) return "missing";
	const text = await readOrMissing(join(baseline.clone, baseline.file));
	return (text ?? "").split("\n").some((line) => line.startsWith(MARKER)) ? "marked" : "clean";
};

export const restoreDatabaseConfig = async (baseline: CloneBaseline): Promise<void> => {
	const path = join(baseline.clone, baseline.file);
	const text = await readOrMissing(path);
	if (text === undefined) return;
	const lines = text.split("\n");
	const isRestored = (key: string): boolean => isPantrys(lines, key, baseline.keys[key]!.written);
	const restored = new Set(Object.keys(baseline.keys).filter(isRestored));
	const back = withoutTrailingBlanks(lines.filter((line) => !line.startsWith(MARKER)).flatMap((line) => {
		const key = keyOf(line) ?? "";
		return restored.has(key) ? baseline.keys[key]!.original : [line];
	}));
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

const baseOf = async (runner: ManagedCommandRunner, root: string): Promise<string> => {
	for (const upstream of ["origin/HEAD", "@{upstream}"]) {
		const merged = await git(runner, root, "merge-base", "HEAD", upstream);
		if (merged.exitCode === 0 && merged.stdout.trim() !== "") return merged.stdout.trim();
	}
	return "HEAD";
};

const isTracked = async (runner: ManagedCommandRunner, root: string, file: string): Promise<boolean> =>
	(await git(runner, root, "ls-files", "--error-unmatch", "--", file)).exitCode === 0;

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
