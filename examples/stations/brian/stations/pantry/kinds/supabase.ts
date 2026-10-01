// supabase.ts — the one kind of instance Pantry keeps: a Supabase stack
// started from Pantry's own workdir with the Supabase CLI, never from a
// clone. Its digest is what decides sharing; its workdir is a copy of the
// clone's `supabase/` with Pantry's project id and port block.

import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { isRecord } from "../lib/decode";
import { isMissing } from "../lib/private-state";
import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import type { DatabaseConnect } from "../lib/pantry-protocol";
import type { Stray } from "../view";

/** The label the CLI puts on every container of a project. */
export const PROJECT_LABEL = "com.supabase.cli.project";
/** Every project Pantry starts is `pantry-<instance>`. */
export const projectOf = (instance: string): string => `pantry-${instance}`;

/** The containers left out of every instance unless the settings say otherwise. */
export const DEFAULT_EXCLUDED = ["studio", "meta", "inbucket", "analytics", "vector", "imgproxy"] as const;

const PORT_LINE = /^(\s*[a-z_]*port\s*=\s*)(\d+)(.*)$/;
const PROJECT_LINE = /^\s*project_id\s*=/;

/** Instance block `n` serves its ports at `55000 + 100·n + (P mod 100)`. */
export const portBase = (block: number): number => 55_000 + 100 * block;

/** The clone's config.toml as Pantry runs it: its own project id, its own ports. */
export const rewriteConfig = (text: string, project: string, block: number): string =>
	text.split("\n").map((line) => {
		if (PROJECT_LINE.test(line)) return `project_id = "${project}"`;
		const port = PORT_LINE.exec(line);
		if (port === null) return line;
		return `${port[1]}${portBase(block) + (Number(port[2]) % 100)}${port[3]}`;
	}).join("\n");

/** The seed files `[db.seed].sql_paths` names, `./seed.sql` when it names none. */
export const seedPathsOf = (config: string): string[] => {
	const section = /^\[db\.seed\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(config)?.[1] ?? "";
	const listed = /sql_paths\s*=\s*\[([\s\S]*?)\]/.exec(section);
	if (listed === null) return ["./seed.sql"];
	return [...listed[1]!.matchAll(/"([^"]+)"|'([^']+)'/g)].map((match) => match[1] ?? match[2]!);
};

const filesUnder = async (root: string, directory: string): Promise<string[]> => {
	let entries;
	try {
		entries = await readdir(join(root, directory), { withFileTypes: true });
	} catch (error) {
		if (isMissing(error)) return [];
		throw error;
	}
	const files = entries.filter((entry) => entry.isFile()).map((entry) => join(directory, entry.name));
	const nested = await Promise.all(entries.filter((entry) => entry.isDirectory()).map((entry) => filesUnder(root, join(directory, entry.name))));
	return [...files, ...nested.flat()];
};

const seedFiles = async (root: string, patterns: readonly string[]): Promise<string[]> => {
	const found = await Promise.all(patterns.map(async (pattern) => {
		const files: string[] = [];
		for await (const file of new Bun.Glob(pattern.replace(/^\.\//, "")).scan({ cwd: root, onlyFiles: true })) files.push(file);
		return files;
	}));
	return found.flat();
};

/** sha256 over config.toml (less `project_id` and ports), the migrations,
 *  the seed files and the functions: two clones share a database exactly
 *  when all of these agree. */
export const supabaseDigest = async (source: string): Promise<string> => {
	let config: string;
	try {
		config = await readFile(join(source, "config.toml"), "utf8");
	} catch (error) {
		if (isMissing(error)) throw new Error(`There is no supabase/config.toml at ${source}.`);
		throw error;
	}
	const hash = createHash("sha256");
	hash.update(config.split("\n").filter((line) => !PROJECT_LINE.test(line) && !PORT_LINE.test(line)).join("\n"));
	const files = [...new Set([
		...(await filesUnder(source, "migrations")),
		...(await seedFiles(source, seedPathsOf(config))),
		...(await filesUnder(source, "functions")),
	])].sort();
	for (const file of files) {
		hash.update(`\0${file}\0`);
		hash.update(await readFile(join(source, file)));
	}
	return hash.digest("hex");
};

/** The CLI's own scratch, never copied into an instance. */
const isCopied = (source: string) => (path: string): boolean => {
	const [head] = relative(source, path).split("/");
	return head !== ".temp" && head !== ".branches";
};

/** `<workdir>/supabase`: the clone's directory as it stands, with this instance's id and ports. */
export const prepareWorkdir = async (source: string, workdir: string, project: string, block: number): Promise<void> => {
	const target = join(workdir, "supabase");
	await rm(target, { recursive: true, force: true });
	await mkdir(workdir, { recursive: true, mode: 0o700 });
	await cp(source, target, { recursive: true, filter: isCopied(source) });
	const config = join(target, "config.toml");
	await writeFile(config, rewriteConfig(await readFile(config, "utf8"), project, block));
};

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

/** `supabase status -o json`, read the way the monorepo's setup script reads it across CLI renames. */
export const connectOf = (status: unknown): DatabaseConnect => {
	const fields = isRecord(status) ? status : {};
	const apiUrl = text(fields.API_URL) ?? text(fields.REST_URL)?.replace(/\/rest\/v1\/?$/, "");
	const anonKey = text(fields.ANON_KEY) ?? text(fields.PUBLISHABLE_KEY);
	const serviceRoleKey = text(fields.SERVICE_ROLE_KEY) ?? text(fields.SECRET_KEY);
	const dbUrl = text(fields.DB_URL);
	if (apiUrl === undefined || anonKey === undefined || serviceRoleKey === undefined || dbUrl === undefined) {
		throw new Error(`supabase status did not name the API, keys and database URL (it named ${Object.keys(fields).sort().join(", ") || "nothing"}).`);
	}
	return { apiUrl, dbUrl, anonKey, serviceRoleKey };
};

export type { Stray } from "../view";

export type SupabaseDriver = {
	/** Start the instance if it is down, reset its data when asked, and answer how to reach it. */
	bringUp(workdir: string, project: string, options: { reset: boolean }): Promise<DatabaseConnect>;
	/** Stop it; `keepData: false` drops its volumes too. */
	stop(workdir: string, options: { keepData: boolean }): Promise<void>;
	strays(held: ReadonlySet<string>): Promise<Stray[]>;
	stopProject(project: string): Promise<number>;
};

const START_MS = 15 * 60_000;
const RESET_MS = 10 * 60_000;
const STOP_MS = 3 * 60_000;
const PROJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export const createSupabaseDriver = (runner: ManagedCommandRunner, options: { cli: string; exclude: readonly string[] }): SupabaseDriver => {
	const supabase = (workdir: string, argv: readonly string[], timeoutMs: number) =>
		runChecked(runner, [options.cli, ...argv, "--workdir", workdir], { timeoutMs, source: "pantry.supabase" });
	const docker = (argv: readonly string[]) => runChecked(runner, ["docker", ...argv], { source: "pantry.docker" });
	const containersOf = async (project: string, all: boolean): Promise<string[]> =>
		(await docker(["ps", ...(all ? ["-a"] : []), "-q", "--filter", `label=${PROJECT_LABEL}=${project}`])).split("\n").map((line) => line.trim()).filter((line) => line !== "");
	const status = async (workdir: string): Promise<DatabaseConnect | null> => {
		try {
			return connectOf(JSON.parse(await supabase(workdir, ["status", "-o", "json"], STOP_MS)));
		} catch {
			return null;
		}
	};
	return {
		bringUp: async (workdir, project, { reset }) => {
			if ((await status(workdir)) === null) {
				await supabase(workdir, ["start", ...(options.exclude.length === 0 ? [] : ["-x", options.exclude.join(",")])], START_MS);
			}
			/* Nothing Pantry starts may come back by itself after a reboot. */
			const ids = await containersOf(project, true);
			if (ids.length > 0) await docker(["update", "--restart=no", ...ids]);
			if (reset) await supabase(workdir, ["db", "reset"], RESET_MS);
			const connect = await status(workdir);
			if (connect === null) throw new Error("The instance started but supabase status cannot read it.");
			return connect;
		},
		stop: async (workdir, { keepData }) => {
			await supabase(workdir, ["stop", ...(keepData ? [] : ["--no-backup"])], STOP_MS);
		},
		strays: async (held) => {
			const listed = await docker(["ps", "-a", "--filter", `label=${PROJECT_LABEL}`, "--format", `{{.Label "${PROJECT_LABEL}"}}\t{{.State}}`]);
			const byProject = new Map<string, Stray>();
			const rows = listed.split("\n").filter((line) => line.trim() !== "").map((line) => line.split("\t"));
			const isStray = ([project]: string[]): boolean => project !== undefined && project !== "" && !held.has(project);
			for (const [project = "", state] of rows.filter(isStray)) {
				const standing = byProject.get(project) ?? { project, containers: 0, running: 0 };
				byProject.set(project, { project, containers: standing.containers + 1, running: standing.running + (state === "running" ? 1 : 0) });
			}
			return [...byProject.values()].sort((left, right) => left.project.localeCompare(right.project));
		},
		stopProject: async (project) => {
			if (!PROJECT_NAME.test(project)) throw new Error(`"${project}" is not a Supabase project name.`);
			const ids = await containersOf(project, false);
			if (ids.length > 0) await docker(["stop", ...ids]);
			return ids.length;
		},
	};
};

/** The workdir goes with an instance whose data went. */
export const removeWorkdir = (workdir: string): Promise<void> => rm(workdir, { recursive: true, force: true });

