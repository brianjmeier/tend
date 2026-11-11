
import { createHash } from "node:crypto";
import { chmod, cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative } from "node:path";

import { isRecord } from "../lib/decode";
import type { StationIo } from "../lib/station-io";
import { messageOf } from "../lib/errors";
import { isMissing, whenMissing } from "../lib/private-state";
import { runChecked, type ManagedCommandRunner } from "../lib/managed-command";
import { troubleTold } from "../lib/pantry-protocol";
import { causeOf, clip, linesOf, listOf } from "../lib/text";
import { groupBy } from "../lib/group-by";
import type { DatabaseConnect, Need, Trouble } from "../lib/pantry-protocol";
import type { Stray } from "../view";

export const PROJECT_LABEL = "com.supabase.cli.project";
export const projectOf = (instance: string): string => `pantry-${instance}`;

export const SUPABASE_SERVICES = [
	"gotrue", "realtime", "storage-api", "imgproxy", "kong", "mailpit", "postgrest",
	"postgres-meta", "studio", "edge-runtime", "logflare", "vector", "supavisor",
] as const;
type Service = typeof SUPABASE_SERVICES[number];

const MIB = 1024 ** 2;
const AUTH_SET: readonly Service[] = ["kong", "gotrue", "postgrest", "mailpit"];

export const NEED_OF: Record<Need, { kept: readonly Service[]; bytes: number }> = {
	db: { kept: [], bytes: 512 * MIB },
	auth: { kept: AUTH_SET, bytes: 768 * MIB },
	full: { kept: [...AUTH_SET, "realtime"], bytes: 1280 * MIB },
};

const PORT_LINE = /^(\s*[a-z_]*port\s*=\s*)(\d+)(.*)$/;
const PROJECT_LINE = /^\s*project_id\s*=/;

export const portBase = (block: number): number => 55_000 + 100 * block;
export const databasePortOf = (block: number): number => portBase(block) + 22;

export const rewriteConfig = (text: string, project: string, block: number): string =>
	text.split("\n").map((line) => {
		if (PROJECT_LINE.test(line)) return `project_id = "${project}"`;
		const port = PORT_LINE.exec(line);
		if (port === null) return line;
		return `${port[1]}${portBase(block) + (Number(port[2]) % 100)}${port[3]}`;
	}).join("\n");

export const blockOfPort = (port: number): number => Math.floor((port - portBase(0)) / 100);

const BOUND_PORT = /:(\d+)(?:-(\d+))?->/g;

export const boundPortsOf = (listed: string): Set<number> => {
	const ports = new Set<number>();
	for (const [, first, last = first] of listed.matchAll(BOUND_PORT)) {
		for (let port = Number(first); port <= Number(last); port += 1) ports.add(port);
	}
	return ports;
};

const PORT_TAKEN = ["address already in use", "port is already allocated"];

export const isPortTaken = (error: unknown): boolean => PORT_TAKEN.some((words) => messageOf(error).includes(words));

export const seedPathsOf = (config: string): string[] => {
	const section = /^\[db\.seed\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(config)?.[1] ?? "";
	const listed = /sql_paths\s*=\s*\[([\s\S]*?)\]/.exec(section);
	if (listed === null) return ["./seed.sql"];
	return [...listed[1]!.matchAll(/"([^"]+)"|'([^']+)'/g)].map((match) => match[1] ?? match[2]!);
};

const filesUnder = async (root: string, directory: string): Promise<string[]> => {
	const entries = await whenMissing(readdir(join(root, directory), { withFileTypes: true }), []);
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

const openFoldersTo = async (workdir: string, folder: string): Promise<void> => {
	let at = workdir;
	for (const part of folder.split("/").filter((name) => name !== "." && name !== "")) {
		at = join(at, part);
		await mkdir(at, { recursive: true, mode: 0o755 });
		await chmod(at, 0o755);
	}
};

const copyContentFiles = async (projectRoot: string, workdir: string, config: string): Promise<void> => {
	for (const path of contentPathsOf(config)) {
		try {
			await openFoldersTo(workdir, dirname(path));
			await cp(join(projectRoot, path), join(workdir, path));
			await chmod(join(workdir, path), 0o644);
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

export const reblockWorkdir = async (workdir: string, project: string, block: number): Promise<void> => {
	const config = join(workdir, "supabase", "config.toml");
	await writeFile(config, rewriteConfig(await readFile(config, "utf8"), project, block));
};

const text = (value: unknown): string | undefined => (typeof value === "string" && value.trim() !== "" ? value : undefined);

export const connectOf = (status: unknown, needs: Need): DatabaseConnect => {
	const fields = isRecord(status) ? status : {};
	const named = Object.keys(fields).sort().join(", ") || "nothing";
	const dbUrl = text(fields.DB_URL);
	if (dbUrl === undefined) throw new Error(`supabase status did not name the database URL (it named ${named}).`);
	if (needs === "db") return { needs, dbUrl };
	const apiUrl = text(fields.API_URL) ?? text(fields.REST_URL)?.replace(/\/rest\/v1\/?$/, "");
	const anonKey = text(fields.ANON_KEY) ?? text(fields.PUBLISHABLE_KEY);
	const serviceRoleKey = text(fields.SERVICE_ROLE_KEY) ?? text(fields.SECRET_KEY);
	if (apiUrl === undefined || anonKey === undefined || serviceRoleKey === undefined) {
		throw new Error(`supabase status did not name the API, keys and database URL (it named ${named}).`);
	}
	return { needs, apiUrl, dbUrl, anonKey, serviceRoleKey };
};

export type { Stray } from "../view";

export const volumeOf = (project: string): string => `supabase_db_${project}`;

export type SupabaseDriver = {
	cliVersion(): Promise<string>;
	buildGolden(workdir: string, project: string): Promise<{ image: string }>;
	cloneVolume(golden: { project: string; image: string }, project: string): Promise<void>;
	bringUp(workdir: string, project: string, options: { needs: Need }): Promise<DatabaseConnect>;
	diskFree(): Promise<number>;
	volumeBytes(): Promise<ReadonlyMap<string, number>>;
	stop(workdir: string, project: string, options: { keepData: boolean }): Promise<void>;
	pantryVolumes(): Promise<{ name: string; changedAt: number }[]>;
	takeDown(project: string): Promise<void>;
	strays(held: ReadonlySet<string>): Promise<Stray[]>;
	stopProject(project: string): Promise<number>;
	boundPorts(): Promise<ReadonlySet<number>>;
	activity(project: string, connect: DatabaseConnect): Promise<Activity>;
};

export type Activity = { transactions: number; connections: number };

const DATABASE_NAME = /^[A-Za-z0-9_]+$/;

export const activityOf = (stdout: string): Activity => {
	const [transactions, connections] = stdout.trim().split("|").map(Number);
	if (transactions === undefined || connections === undefined || !Number.isSafeInteger(transactions) || !Number.isSafeInteger(connections)) throw new Error(`pg_stat_database answered "${stdout.trim()}", not its counters.`);
	return { transactions, connections };
};

export const activityProbeOf = (connect: DatabaseConnect): { url: string; sql: string } => {
	const url = new URL(connect.dbUrl);
	const database = url.pathname.slice(1);
	if (!DATABASE_NAME.test(database)) throw new Error(`The database name "${database}" is not one Pantry reads counters for.`);
	url.hostname = "127.0.0.1";
	url.port = "5432";
	url.pathname = "/template1";
	return { url: url.toString(), sql: `select xact_commit + xact_rollback, numbackends from pg_stat_database where datname = '${database}'` };
};

const MAILPIT_SINCE = [2, 17, 0] as const;

const isOlder = (parts: readonly number[], than: readonly number[]): boolean => {
	const differs = parts.findIndex((part, index) => part !== than[index]);
	return differs !== -1 && parts[differs]! < than[differs]!;
};

export const excludedFor = (version: string, needs: Need): readonly string[] => {
	const excluded = SUPABASE_SERVICES.filter((service) => !NEED_OF[needs].kept.includes(service));
	const parts = /(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
	if (parts === undefined || !isOlder(parts, MAILPIT_SINCE)) return excluded;
	return excluded.map((name) => (name === "mailpit" ? "inbucket" : name));
};

const SIZE_UNITS: Record<string, number> = { B: 1, kB: 1e3, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12, PB: 1e15 };
const SIZE = /^([\d.]+)\s*([kKMGTP]?B)$/;

export const bytesOf = (size: string): number => {
	const parsed = SIZE.exec(size.trim());
	if (parsed === null) throw new Error(`docker named a volume size Pantry cannot read: ${JSON.stringify(size)}.`);
	return Math.round(Number(parsed[1]) * SIZE_UNITS[parsed[2]!]!);
};

const volumeSizesOf = (listed: string): ReadonlyMap<string, number> => {
	const volumes: unknown = JSON.parse(listed.trim() === "" ? "[]" : listed);
	if (!Array.isArray(volumes)) throw new Error("docker system df did not list its volumes.");
	return new Map(volumes.flatMap((volume) => (isRecord(volume) && typeof volume.Name === "string" && typeof volume.Size === "string" && SIZE.test(volume.Size.trim()) ? [[volume.Name, bytesOf(volume.Size)] as const] : [])));
};

export const availableOf = (listed: string, root: string): number => {
	const fields = linesOf(listed).at(-1)?.trim().split(/\s+/) ?? [];
	const capacity = fields.findIndex((field) => /^\d+%$/.test(field));
	const available = capacity > 0 ? fields[capacity - 1]! : "";
	if (!/^\d+$/.test(available)) throw new Error(`df did not say how much is free under ${root}.`);
	return Number(available) * 1024;
};

const PANTRY_PROJECT = /^pantry-(?:g-[0-9a-f]{12}|[0-9a-f]{8})$/;

export const pantryVolumesOf = (inspected: string): { name: string; changedAt: number }[] => {
	const oldest = new Map<string, number>();
	for (const [project = "", createdAt = ""] of linesOf(inspected).map((line) => line.split("\t"))) {
		const at = Date.parse(createdAt);
		if (PANTRY_PROJECT.test(project) && !Number.isNaN(at)) oldest.set(project, Math.min(at, oldest.get(project) ?? at));
	}
	return [...oldest].map(([name, changedAt]) => ({ name, changedAt }));
};

const MIGRATION_FILE = /^(\d+)_.*\.sql$/;

const byVersion = (left: string, right: string): number => left.length - right.length || left.localeCompare(right);

export const migrationProblemOf = (files: readonly string[]): string | null => {
	const migrations = files.flatMap((file) => {
		const version = MIGRATION_FILE.exec(file)?.[1];
		return version === undefined ? [] : [{ version, file }];
	});
	const filesOf = groupBy(migrations, (migration) => migration.version);
	const versions = [...filesOf.keys()].sort(byVersion);
	const shared = versions.find((version) => filesOf.get(version)!.length > 1);
	if (shared === undefined) return null;
	const named = filesOf.get(shared)!.map((migration) => migration.file).sort();
	return `supabase/migrations has more than one migration with version ${shared}: ${listOf(named)}. ` +
		"Supabase records each version once in supabase_migrations.schema_migrations, so the second one fails with a duplicate key and the database never comes up. " +
		`Give one of them a new, unused version newer than main's latest (the newest here is ${versions[versions.length - 1]}); a version older than main's latest is rejected by CI.`;
};

export const preflightOf = async (source: string): Promise<string | null> =>
	migrationProblemOf(await whenMissing(readdir(join(source, "migrations")), []));

const SERVER_TROUBLE: readonly RegExp[] = [/\bPANIC:/, /\bFATAL:/, /\bERROR:/];
const CLIENT_LINE = /\s[^\s@[\]]+@[^\s@[\]]+\s+[A-Z]+:/;
const SOURCE_FAILURE = /SQLSTATE|Applying migration|Seeding data/;
const DATABASE_SAID_MAX = 600;

const isDatabaseTrouble = (line: string): boolean => !CLIENT_LINE.test(line) && SERVER_TROUBLE.some((pattern) => pattern.test(line));

const databaseErrorOf = (logs: string): string =>
	clip(linesOf(logs).filter(isDatabaseTrouble).slice(-3).join("\n"), DATABASE_SAID_MAX);

export class ToldFailure extends Error {
	constructor(readonly trouble: Trouble, what: string) {
		super(troubleTold(trouble, what));
	}
}

export const troubleOf = (error: unknown): Trouble => (error instanceof ToldFailure ? error.trouble : "pantry");

const failureOf = (cli: string, logs: string): ToldFailure => {
	const database = databaseErrorOf(logs);
	const isSource = SOURCE_FAILURE.test(cli) || SOURCE_FAILURE.test(database);
	const told = isSource || database === "" ? cli : `The database said: ${database}`;
	return new ToldFailure(isSource ? "source" : "pantry", told);
};

const told = async <T>(work: () => Promise<T>): Promise<T> => {
	try {
		return await work();
	} catch (error) {
		throw error instanceof ToldFailure ? error : failureOf(messageOf(error), "");
	}
};

const isWorkdirOf = async (workdir: string, project: string): Promise<boolean> =>
	(await whenMissing(readFile(join(workdir, "supabase", "config.toml"), "utf8"), "")).split("\n").includes(`project_id = "${project}"`);

const START_MS = 15 * 60_000;
const STOP_MS = 3 * 60_000;
const PROJECT_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

const LOG_POLL_MS = 1_000;
const LOG_GRACE_MS = 2_000;

export const createSupabaseDriver = (runner: ManagedCommandRunner, options: { cli: string; wait: StationIo["wait"] }): SupabaseDriver => {
	const supabase = (workdir: string, argv: readonly string[], timeoutMs: number) =>
		runChecked(runner, [options.cli, ...argv, "--workdir", workdir], { timeoutMs, source: "pantry.supabase" });
	let version: string | null = null;
	const cliVersion = async (): Promise<string> => version ??= (await runChecked(runner, [options.cli, "--version"], { source: "pantry.supabase" })).trim();
	const docker = (argv: readonly string[]) => runChecked(runner, ["docker", ...argv], { source: "pantry.docker" });
	let dockerRoot: string | null = null;
	const dockerRootDir = async (): Promise<string> => dockerRoot ??= linesOf(await docker(["info", "-f", "{{.DockerRootDir}}"])).at(-1)?.trim() ?? "";
	const databaseLogs = async (project: string, signal: AbortSignal): Promise<string> => {
		while (!signal.aborted) {
			const followed = await runner.run(["docker", "logs", "--follow", "--tail", "400", `supabase_db_${project}`], { source: "pantry.docker", signal, timeoutMs: START_MS }).catch(() => null);
			if (followed !== null && followed.exitCode === 0) return `${followed.stdout}\n${followed.stderr}`;
			await options.wait(LOG_POLL_MS, signal);
		}
		return "";
	};
	const start = async (workdir: string, project: string, exclude: readonly string[]): Promise<void> => {
		const watching = new AbortController();
		const logs = databaseLogs(project, watching.signal);
		try {
			const result = await runner.run([options.cli, "start", ...(exclude.length === 0 ? [] : ["-x", exclude.join(",")]), "--workdir", workdir], { timeoutMs: START_MS, source: "pantry.supabase" });
			if (result.exitCode === 0) return;
			const said = await Promise.race([logs, options.wait(LOG_GRACE_MS, watching.signal).then(() => "")]);
			throw failureOf(causeOf(result.stderr), said);
		} finally {
			watching.abort();
		}
	};
	const containersOf = async (project: string, all: boolean): Promise<string[]> =>
		linesOf(await docker(["ps", ...(all ? ["-a"] : []), "-q", "--filter", `label=${PROJECT_LABEL}=${project}`]));
	const takenDown = async (project: string, { keepData }: { keepData: boolean }): Promise<void> => {
		const containers = await containersOf(project, true);
		if (containers.length > 0) await docker(["rm", "-f", ...containers]);
		const labelled = (kind: "volume" | "network") => docker([kind, "ls", "-q", "--filter", `label=${PROJECT_LABEL}=${project}`]).then(linesOf);
		const [volumes, networks] = await Promise.all([keepData ? [] : labelled("volume"), labelled("network")]);
		if (volumes.length > 0) await docker(["volume", "rm", ...volumes]);
		if (networks.length > 0) await docker(["network", "rm", ...networks]);
	};
	const status = async (workdir: string, needs: Need): Promise<DatabaseConnect | null> => {
		try {
			return connectOf(JSON.parse(await supabase(workdir, ["status", "-o", "json"], STOP_MS)), needs);
		} catch {
			return null;
		}
	};
	return {
		cliVersion,
		buildGolden: (workdir, project) => told(async () => {
			await start(workdir, project, excludedFor(await cliVersion(), "db"));
			const image = (await docker(["inspect", "-f", "{{.Config.Image}}", `supabase_db_${project}`])).trim();
			await supabase(workdir, ["stop"], STOP_MS);
			return { image };
		}),
		cloneVolume: (golden, project) => told(async () => {
			const volume = volumeOf(project);
			await docker(["volume", "rm", "-f", volume]);
			await docker(["volume", "create", "--label", `${PROJECT_LABEL}=${project}`, volume]);
			try {
				await docker(["run", "--rm", "-v", `${volumeOf(golden.project)}:/from:ro`, "-v", `${volume}:/to`, golden.image, "cp", "-a", "/from/.", "/to/"]);
			} catch (error) {
				await docker(["volume", "rm", "-f", volume]).catch(() => undefined);
				throw error;
			}
		}),
		bringUp: (workdir, project, { needs }) => told(async () => {
			if ((await status(workdir, needs)) === null) {
				await start(workdir, project, excludedFor(await cliVersion(), needs));
			}
			const ids = await containersOf(project, true);
			if (ids.length > 0) await docker(["update", "--restart=no", ...ids]);
			const connect = await status(workdir, needs);
			if (connect === null) throw new Error("The instance started but supabase status cannot read it.");
			return connect;
		}),
		diskFree: async () => {
			const root = await dockerRootDir();
			const listed = await runner.run(["df", "-P", "-k", root], { source: "pantry.disk" });
			if (listed.exitCode !== 0) throw new Error(`df cannot read ${root}, where Docker keeps its data; Docker may keep it inside a VM this machine cannot see (${causeOf(listed.stderr)}).`);
			return availableOf(listed.stdout, root);
		},
		volumeBytes: async () => volumeSizesOf(await docker(["system", "df", "-v", "--format", "{{json .Volumes}}"])),
		stop: async (workdir, project, { keepData }) => {
			if (await isWorkdirOf(workdir, project)) {
				await supabase(workdir, ["stop", ...(keepData ? [] : ["--no-backup"])], STOP_MS);
				if (!keepData) await takenDown(project, { keepData });
				return;
			}
			await takenDown(project, { keepData });
		},
		pantryVolumes: async () => {
			const names = linesOf(await docker(["volume", "ls", "-q", "--filter", `label=${PROJECT_LABEL}`]));
			if (names.length === 0) return [];
			const inspected = await runner.run(["docker", "volume", "inspect", "--format", `{{index .Labels "${PROJECT_LABEL}"}}\t{{.CreatedAt}}`, ...names], { source: "pantry.docker" });
			return pantryVolumesOf(inspected.stdout);
		},
		takeDown: (project) => takenDown(project, { keepData: false }),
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
		boundPorts: async () => boundPortsOf(await docker(["ps", "--format", "{{.Ports}}"])),
		activity: async (project, connect) => {
			const probe = activityProbeOf(connect);
			return activityOf(await docker(["exec", `supabase_db_${project}`, "psql", probe.url, "-tA", "-c", probe.sql]));
		},
	};
};

export const removeWorkdir = (workdir: string): Promise<void> => rm(workdir, { recursive: true, force: true });

export const foldersIn = async (directory: string): Promise<{ name: string; changedAt: number }[]> => {
	const entries = (await whenMissing(readdir(directory, { withFileTypes: true }), [])).filter((entry) => entry.isDirectory());
	const folders = await Promise.all(entries.map(async ({ name }) => {
		const found = await whenMissing(stat(join(directory, name)), null);
		return found === null ? [] : [{ name, changedAt: found.mtimeMs }];
	}));
	return folders.flat();
};

