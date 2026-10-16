
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative } from "node:path";

import { isRecord } from "../lib/decode";
import { isMissing } from "../lib/private-state";
import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import { clip } from "../lib/text";
import type { DatabaseConnect } from "../lib/pantry-protocol";
import type { Stray } from "../view";

export const PROJECT_LABEL = "com.supabase.cli.project";
export const projectOf = (instance: string): string => `pantry-${instance}`;

export const DEFAULT_EXCLUDED = ["studio", "postgres-meta", "mailpit", "logflare", "vector", "imgproxy"] as const;

const PORT_LINE = /^(\s*[a-z_]*port\s*=\s*)(\d+)(.*)$/;
const PROJECT_LINE = /^\s*project_id\s*=/;

export const portBase = (block: number): number => 55_000 + 100 * block;

export const rewriteConfig = (text: string, project: string, block: number): string =>
	text.split("\n").map((line) => {
		if (PROJECT_LINE.test(line)) return `project_id = "${project}"`;
		const port = PORT_LINE.exec(line);
		if (port === null) return line;
		return `${port[1]}${portBase(block) + (Number(port[2]) % 100)}${port[3]}`;
	}).join("\n");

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

const isCopied = (source: string) => (path: string): boolean => {
	const [head] = relative(source, path).split("/");
	return head !== ".temp" && head !== ".branches";
};

export const contentPathsOf = (config: string): string[] =>
	[...config.matchAll(/^\s*content_path\s*=\s*(?:"([^"]+)"|'([^']+)')/gm)]
		.map((match) => normalize(match[1] ?? match[2]!))
		.filter((path) => !isAbsolute(path) && path !== ".." && !path.startsWith("../") && !path.startsWith("supabase/"));

const copyContentFiles = async (projectRoot: string, workdir: string, config: string): Promise<void> => {
	for (const path of contentPathsOf(config)) {
		try {
			await mkdir(dirname(join(workdir, path)), { recursive: true, mode: 0o700 });
			await cp(join(projectRoot, path), join(workdir, path));
		} catch (error) {
			if (!isMissing(error)) throw error;
		}
	}
};

export const prepareWorkdir = async (source: string, workdir: string, project: string, block: number): Promise<void> => {
	const target = join(workdir, "supabase");
	await rm(target, { recursive: true, force: true });
	await mkdir(workdir, { recursive: true, mode: 0o700 });
	await cp(source, target, { recursive: true, filter: isCopied(source) });
	const config = join(target, "config.toml");
	const text = await readFile(config, "utf8");
	await copyContentFiles(dirname(source), workdir, text);
	await writeFile(config, rewriteConfig(text, project, block));
};

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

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
	bringUp(workdir: string, project: string, options: { reset: boolean }): Promise<DatabaseConnect>;
	stop(workdir: string, options: { keepData: boolean }): Promise<void>;
	strays(held: ReadonlySet<string>): Promise<Stray[]>;
	stopProject(project: string): Promise<number>;
};

const RERUN_HINT = /^Try rerunning the command with --debug/;
const ERROR_LINE = /^(ERROR|FATAL|Error):/;
const CAUSE_MAX = 800;

const causeOf = (stderr: string): string => {
	const lines = stderr.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !RERUN_HINT.test(line));
	const errorAt = lines.findIndex((line) => ERROR_LINE.test(line));
	if (errorAt !== -1) return clip(lines.slice(Math.max(0, errorAt - 1)).join(" "), CAUSE_MAX);
	const told = lines.join(" ");
	return told.length <= CAUSE_MAX ? told : `…${told.slice(-(CAUSE_MAX - 1))}`;
};

const hasWorkdir = async (workdir: string): Promise<boolean> => {
	try {
		await stat(join(workdir, "supabase", "config.toml"));
		return true;
	} catch (error) {
		if (isMissing(error)) return false;
		throw error;
	}
};

const START_MS = 15 * 60_000;
const RESET_MS = 10 * 60_000;
const STOP_MS = 3 * 60_000;
const PROJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export const createSupabaseDriver = (runner: ManagedCommandRunner, options: { cli: string; exclude: readonly string[] }): SupabaseDriver => {
	const supabase = async (workdir: string, argv: readonly string[], timeoutMs: number): Promise<string> => {
		const result = await runner.run([options.cli, ...argv, "--workdir", workdir], { timeoutMs, source: "pantry.supabase" });
		if (result.exitCode !== 0) throw new Error(`supabase ${argv[0]} exited with status ${result.exitCode}: ${causeOf(result.stderr) || "it said nothing"}`);
		return result.stdout;
	};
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
			const ids = await containersOf(project, true);
			if (ids.length > 0) await docker(["update", "--restart=no", ...ids]);
			if (reset) await supabase(workdir, ["db", "reset"], RESET_MS);
			const connect = await status(workdir);
			if (connect === null) throw new Error("The instance started but supabase status cannot read it.");
			return connect;
		},
		stop: async (workdir, { keepData }) => {
			if (!(await hasWorkdir(workdir))) return;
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

export const removeWorkdir = (workdir: string): Promise<void> => rm(workdir, { recursive: true, force: true });

