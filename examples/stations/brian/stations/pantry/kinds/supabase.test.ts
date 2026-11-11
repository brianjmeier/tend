
import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandOptions, ManagedCommandRunner } from "../lib/managed-command";
import { answerFor } from "../lib/request-pass";
import { activityOf, activityProbeOf, boundPortsOf, bytesOf, connectOf, isPortTaken, pantryVolumesOf, contentPathsOf, createSupabaseDriver, excludedFor, foldersIn, migrationProblemOf, preflightOf, prepareWorkdir, reblockWorkdir, rewriteConfig, seedPathsOf, supabaseDigest } from "./supabase";

const CONFIG = `project_id = "monorepo"

[api]
enabled = true
port = 54321

[db]
port = 54322
shadow_port = 54320

[db.seed]
enabled = true
sql_paths = ["./seed.sql", "./seeds/*.sql"]

[studio]
port = 54323

[edge_runtime]
inspector_port = 8083
`;

let directories: string[] = [];
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const supabaseDir = async (files: Record<string, string> = {}, config = CONFIG): Promise<string> => {
	const root = await mkdtemp(join(tmpdir(), "tend-pantry-kind-"));
	directories.push(root);
	const source = join(root, "supabase");
	await mkdir(source, { recursive: true });
	await writeFile(join(source, "config.toml"), config);
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(source, path, ".."), { recursive: true });
		await writeFile(join(source, path), text);
	}
	return source;
};

describe("the instances folder", () => {
	test("lists each folder with when it was last changed, and nothing for a file or a folder that is not there", async () => {
		const root = join(await supabaseDir(), "..");
		await writeFile(join(root, "note.txt"), "");
		const listed = await foldersIn(root);
		expect(listed.map((folder) => folder.name)).toEqual(["supabase"]);
		expect(listed[0]!.changedAt).toBeGreaterThan(0);
		expect(await foldersIn(join(root, "gone"))).toEqual([]);
	});

	test("a prepared folder reads as changed when it was copied, not when its source last changed, so a new folder is never older than its record", async () => {
		const source = await supabaseDir();
		const long = new Date("2020-01-01T00:00:00.000Z");
		for (const path of [join(source, "config.toml"), source]) await utimes(path, long, long);
		const instances = join(source, "..", "instances");
		await prepareWorkdir(source, join(instances, "pantry-1"), "pantry-1", 0);
		const [folder] = await foldersIn(instances);
		expect(folder!.changedAt).toBeGreaterThan(long.getTime() + 60_000);
	});
});

describe("an instance's config", () => {
	test("takes Pantry's project id and its port block, and keeps every other line", () => {
		const rewritten = rewriteConfig(CONFIG, "pantry-7", 3);
		expect(rewritten).toContain('project_id = "pantry-7"');
		expect(rewritten).toContain("port = 55321");
		expect(rewritten).toContain("port = 55322");
		expect(rewritten).toContain("shadow_port = 55320");
		expect(rewritten).toContain("port = 55323");
		expect(rewritten).toContain("inspector_port = 55383");
		expect(rewritten).toContain('sql_paths = ["./seed.sql", "./seeds/*.sql"]');
		expect(rewritten).not.toContain("5432");
	});

	test("moved to another block, every port line takes the new block and keeps its own offset", () => {
		const moved = rewriteConfig(rewriteConfig(CONFIG, "pantry-g-30b7cbd36447", 13), "pantry-g-30b7cbd36447", 25);
		const ports = moved.split("\n").filter((line) => /port\s*=/.test(line));
		expect(ports).toEqual(["port = 57521", "port = 57522", "shadow_port = 57520", "port = 57523", "inspector_port = 57583"]);
		expect(moved).toBe(rewriteConfig(CONFIG, "pantry-g-30b7cbd36447", 25));
	});

	test("a workdir moved to another block has its config rewritten in place", async () => {
		const source = await supabaseDir({}, rewriteConfig(CONFIG, "pantry-1", 13));
		await reblockWorkdir(join(source, ".."), "pantry-1", 25);
		expect(await readFile(join(source, "config.toml"), "utf8")).toBe(rewriteConfig(CONFIG, "pantry-1", 25));
	});

	test("the host ports Docker has bound are read from each container's published ports, ranges included", () => {
		const listed = "0.0.0.0:56322->5432/tcp, [::]:56322->5432/tcp\n\n5432/tcp\n0.0.0.0:54321-54323->8000-8002/tcp\n";
		expect([...boundPortsOf(listed)].sort()).toEqual([54321, 54322, 54323, 56322]);
	});

	test("a start that lost its ports to something else is told apart from any other failure", () => {
		expect(isPortTaken(new Error("failed to bind host port 0.0.0.0:56322/tcp: address already in use"))).toBe(true);
		expect(isPortTaken(new Error("Bind for 0.0.0.0:56322 failed: port is already allocated"))).toBe(true);
		expect(isPortTaken(new Error("ERROR: the migration broke"))).toBe(false);
	});

	test("names the seed files [db.seed] lists, and ./seed.sql when it lists none", () => {
		expect(seedPathsOf(CONFIG)).toEqual(["./seed.sql", "./seeds/*.sql"]);
		expect(seedPathsOf('project_id = "x"\n[db.seed]\nenabled = true\n')).toEqual(["./seed.sql"]);
		expect(seedPathsOf('[db.seed]\nsql_paths = []\n[studio]\nport = 1\n')).toEqual([]);
	});

	test("the workdir is a copy of the clone's directory, less the CLI's own scratch", async () => {
		const source = await supabaseDir({ "migrations/001.sql": "create table a();", ".temp/cli-latest": "v2" });
		const workdir = join(source, "..", "instance");
		await prepareWorkdir(source, workdir, "pantry-1", 0);
		expect(await readFile(join(workdir, "supabase", "migrations", "001.sql"), "utf8")).toBe("create table a();");
		expect(await readFile(join(workdir, "supabase", "config.toml"), "utf8")).toContain('project_id = "pantry-1"');
		await expect(readFile(join(workdir, "supabase", ".temp", "cli-latest"), "utf8")).rejects.toThrow();
	});

	test("the workdir carries the files content_path names from beside supabase/, such as email templates", async () => {
		const config = `${CONFIG}\n[auth.email.template.recovery]\ncontent_path = "./infra/supabase/templates/recovery.html"\n[auth.email.template.invite]\ncontent_path = "./infra/supabase/templates/missing.html"\n`;
		const source = await supabaseDir({}, config);
		await mkdir(join(source, "..", "infra", "supabase", "templates"), { recursive: true });
		await writeFile(join(source, "..", "infra", "supabase", "templates", "recovery.html"), "<p>reset</p>");
		const workdir = join(source, "..", "instance");
		await prepareWorkdir(source, workdir, "pantry-1", 0);
		expect(await readFile(join(workdir, "infra", "supabase", "templates", "recovery.html"), "utf8")).toBe("<p>reset</p>");
		await expect(readFile(join(workdir, "infra", "supabase", "templates", "missing.html"), "utf8")).rejects.toThrow();
	});

	test("content_path files are copied readable by the containers that serve them, whatever mode the clone gave them", async () => {
		const config = `${CONFIG}\n[auth.email.template.recovery]\ncontent_path = "./infra/supabase/templates/recovery.html"\n`;
		const source = await supabaseDir({}, config);
		await mkdir(join(source, "..", "infra", "supabase", "templates"), { recursive: true, mode: 0o700 });
		await writeFile(join(source, "..", "infra", "supabase", "templates", "recovery.html"), "<p>reset</p>", { mode: 0o600 });
		const workdir = join(source, "..", "instance");
		await prepareWorkdir(source, workdir, "pantry-1", 0);
		expect((await stat(join(workdir, "infra", "supabase", "templates", "recovery.html"))).mode & 0o777).toBe(0o644);
		for (const folder of ["infra", "infra/supabase", "infra/supabase/templates"]) expect((await stat(join(workdir, folder))).mode & 0o777).toBe(0o755);
	});

	test("content_path files are only copied from inside the project, never from above it or an absolute path", () => {
		const config = [
			'content_path = "./infra/a.html"',
			"content_path = '/etc/passwd'",
			'content_path = "../outside.html"',
			'content_path = "./infra/../../outside.html"',
			'content_path = "./supabase/templates/b.html"',
		].join("\n");
		expect(contentPathsOf(config)).toEqual(["infra/a.html"]);
	});
});

describe("the digest", () => {
	test("is the same for clones whose schema agrees, whatever their project id or ports", async () => {
		const files = { "migrations/001.sql": "create table a();", "seed.sql": "insert into a default values;", "functions/hello/index.ts": "export {}" };
		const one = await supabaseDigest(await supabaseDir(files));
		expect(await supabaseDigest(await supabaseDir(files, rewriteConfig(CONFIG, "the5324fix", 4)))).toBe(one);
		expect(await supabaseDigest(await supabaseDir({ ...files, "migrations/002.sql": "create table b();" }))).not.toBe(one);
		expect(await supabaseDigest(await supabaseDir({ ...files, "seeds/users.sql": "insert;" }))).not.toBe(one);
		expect(await supabaseDigest(await supabaseDir({ ...files, "functions/hello/index.ts": "export const x = 1" }))).not.toBe(one);
		expect(await supabaseDigest(await supabaseDir(files, CONFIG.replace("enabled = true", "enabled = false")))).not.toBe(one);
	});

	test("a clone with no supabase/config.toml has none, and says so", async () => {
		await expect(supabaseDigest("/nowhere/supabase")).rejects.toThrow("There is no supabase/config.toml at /nowhere/supabase.");
	});
});

describe("the driver", () => {
	const STATUS = JSON.stringify({ REST_URL: "http://127.0.0.1:55121/rest/v1", DB_URL: "postgresql://postgres:postgres@127.0.0.1:55122/postgres", PUBLISHABLE_KEY: "sb_publishable_x", SECRET_KEY: "sb_secret_y" });

	type Fake = { status: number[]; startFailure: string | null; version: string; dbLogs: string | null };
	const QUIET: Fake = { status: [], startFailure: null, version: "2.109.1", dbLogs: null };
	const fake = ({ status: statusAnswers, startFailure, version, dbLogs }: Fake) => {
		const calls: string[] = [];
		const runner: ManagedCommandRunner = {
			run: async (argv: readonly string[], _options?: ManagedCommandOptions) => {
				calls.push(argv.join(" "));
				if (argv[0] === "docker" && argv[1] === "logs") return dbLogs === null ? { exitCode: 1, stdout: "", stderr: "Error response from daemon: No such container" } : { exitCode: 0, stdout: "", stderr: dbLogs };
				if (argv[1] === "--version") return { exitCode: 0, stdout: `${version}\n`, stderr: "" };
				if (argv[1] === "start" && startFailure !== null) return { exitCode: 1, stdout: "", stderr: startFailure };
				if (argv[1] === "status") {
					const code = statusAnswers.shift() ?? 0;
					return { exitCode: code, stdout: code === 0 ? STATUS : "", stderr: code === 0 ? "" : "not running" };
				}
				if (argv[0] === "docker" && argv[1] === "ps" && argv.includes("{{.Ports}}")) return { exitCode: 0, stdout: "0.0.0.0:56322->5432/tcp\n", stderr: "" };
				if (argv[0] === "docker" && argv[1] === "ps" && argv.includes("--format")) {
					return { exitCode: 0, stdout: "monorepo\trunning\nmonorepo\texited\npantry-1\trunning\nthe5322phv\trunning\n", stderr: "" };
				}
				if (argv[0] === "docker" && argv[1] === "volume" && argv[2] === "ls") return { exitCode: 0, stdout: "v1\nv2\n", stderr: "" };
				if (argv[0] === "docker" && argv[1] === "network" && argv[2] === "ls") return { exitCode: 0, stdout: "n1\n", stderr: "" };
				if (argv[0] === "docker" && argv[1] === "ps") return { exitCode: 0, stdout: "c1\nc2\n", stderr: "" };
				return { exitCode: 0, stdout: "", stderr: "" };
			},
		};
		return { calls, driver: createSupabaseDriver(runner, { cli: "supabase", wait: async () => {} }) };
	};

	test("the bound ports are read once from every running container", async () => {
		const { calls, driver } = fake(QUIET);
		expect([...await driver.boundPorts()]).toEqual([56322]);
		expect(calls).toEqual(["docker ps --format {{.Ports}}"]);
	});

	test("a stopped instance is started without the heavy containers, pinned to restart=no, and read through status", async () => {
		const { calls, driver } = fake({ ...QUIET, status: [1, 0] });
		expect(await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" })).toEqual({
			needs: "full", apiUrl: "http://127.0.0.1:55121", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres", anonKey: "sb_publishable_x", serviceRoleKey: "sb_secret_y",
		});
		expect(calls).toEqual([
			"supabase status -o json --workdir /pantry/1",
			"supabase --version",
			"docker logs --follow --tail 400 supabase_db_pantry-1",
			"supabase start -x storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor --workdir /pantry/1",
			"docker ps -a -q --filter label=com.supabase.cli.project=pantry-1",
			"docker update --restart=no c1 c2",
			"supabase status -o json --workdir /pantry/1",
		]);
	});

	test("each need keeps only its own services, on a CLI from before Mailpit (Inbucket) and after it; storage never runs", () => {
		const ALL_BUT = (kept: string[]) => ["gotrue", "realtime", "storage-api", "imgproxy", "kong", "mailpit", "postgrest", "postgres-meta", "studio", "edge-runtime", "logflare", "vector", "supavisor"].filter((service) => !kept.includes(service));
		expect(excludedFor("2.105.0", "db")).toEqual(ALL_BUT([]));
		expect(excludedFor("2.105.0", "auth")).toEqual(ALL_BUT(["kong", "gotrue", "postgrest", "mailpit"]));
		expect(excludedFor("2.105.0", "full")).toEqual(ALL_BUT(["kong", "gotrue", "postgrest", "mailpit", "realtime"]));
		expect(excludedFor("2.16.3", "db")).toContain("inbucket");
		expect(excludedFor("2.16.3", "db")).not.toContain("mailpit");
		expect(excludedFor("2.16.3", "auth")).not.toContain("inbucket");
		for (const needs of ["db", "auth", "full"] as const) expect(excludedFor("2.105.0", needs)).toContain("storage-api");
	});

	test("a db database starts with every other service left out, reads only its URL, and the CLI is asked its version once", async () => {
		const { calls, driver } = fake({ ...QUIET, status: [1, 0, 1, 0], version: "2.105.0" });
		expect(await driver.bringUp("/pantry/1", "pantry-1", { needs: "db" })).toEqual({ needs: "db", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres" });
		await driver.bringUp("/pantry/2", "pantry-2", { needs: "auth" });
		expect(calls.filter((call) => call.startsWith("supabase --version") || call.startsWith("supabase start"))).toEqual([
			"supabase --version",
			"supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor --workdir /pantry/1",
			"supabase start -x realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor --workdir /pantry/2",
		]);
	});

	test("a golden volume is built from a db-only start, its image read, and the stack stopped with its volume kept", async () => {
		const { calls, driver } = fake({ ...QUIET, version: "2.105.0" });
		expect(await driver.buildGolden("/pantry/golden/k1", "pantry-g-k1")).toEqual({ image: "" });
		expect(calls.filter((call) => !call.startsWith("docker logs"))).toEqual([
			"supabase --version",
			"supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor --workdir /pantry/golden/k1",
			"docker inspect -f {{.Config.Image}} supabase_db_pantry-g-k1",
			"supabase stop --workdir /pantry/golden/k1",
		]);
	});

	test("a database's volume is a labelled copy of its golden volume, made with the golden's own image", async () => {
		const { calls, driver } = fake(QUIET);
		await driver.cloneVolume({ project: "pantry-g-k1", image: "public.ecr.aws/supabase/postgres:17.6.1.132" }, "pantry-7");
		expect(calls).toEqual([
			"docker volume rm -f supabase_db_pantry-7",
			"docker volume create --label com.supabase.cli.project=pantry-7 supabase_db_pantry-7",
			"docker run --rm -v supabase_db_pantry-g-k1:/from:ro -v supabase_db_pantry-7:/to public.ecr.aws/supabase/postgres:17.6.1.132 cp -a /from/. /to/",
		]);
	});

	const PULLED = Array.from({ length: 60 }, (_, index) => `service-${index} Skipped - Image is already pulled.`);
	const RERUN = "Try rerunning the command with --debug to troubleshoot the error.";

	test("a start that fails tells Workers the CLI's own error, past its warnings and image lines", async () => {
		const stderr = [
			"Using workdir /pantry/1",
			"WARNING: The following container names are not valid to exclude: meta, inbucket, analytics",
			...PULLED,
			"Applying migration 20261014030926_the_5772_notification_subject_organization_stage1.sql...",
			'ERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505)',
			"At statement: 0",
			`INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES($1, $2, $3) ${"-- statement ".repeat(200)}`,
			RERUN,
		].join("\n");
		const { driver } = fake({ ...QUIET, status: [1], startFailure: stderr });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => null, (error: Error) => error.message);
		const told = answerFor({ refusal: `The database failed to start: ${failure}` });
		expect(told).toEqual({ refusal: expect.stringContaining('Applying migration 20261014030926_the_5772_notification_subject_organization_stage1.sql... ERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505) At statement: 0') });
		expect(told).toEqual({ refusal: expect.not.stringContaining("Skipped") });
		expect(told).toEqual({ refusal: expect.stringContaining("Your source is broken: fix it, then ask again; asking again without a fix fails the same way.") });
	});

	test("a start whose database dies leads with the database's own words, kept before the CLI removes it, and says Pantry is at fault", async () => {
		const dbLogs = [
			"2026-10-16 01:50:00.000 UTC [1] LOG:  starting PostgreSQL 17.6",
			"2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory",
			"2026-10-16 01:50:01.000 UTC [1] LOG:  database system is shut down",
		].join("\n");
		const { calls, driver } = fake({ ...QUIET, status: [1], startFailure: ["Using workdir /pantry/1", "WARNING: The following container names are not valid to exclude: meta", ...PULLED, "supabase start is already running.", "supabase_db_pantry-1 container is not running: exited", RERUN].join("\n"), dbLogs });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => "", (error: Error) => error.message);
		expect(failure).toStartWith("The database said: 2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory");
		expect(failure).toEndWith("This is Pantry's trouble, not your source's: ask again, and report it if it repeats.");
		expect(failure).not.toContain("WARNING");
		expect(calls).toContain("docker logs --follow --tail 400 supabase_db_pantry-1");
	});

	test("a start whose database logs hold only clients' query errors tells the CLI's own words, not the clients'", async () => {
		const dbLogs = [
			"2026-10-26 15:20:00.000 UTC [1] LOG:  starting PostgreSQL 17.6",
			'2026-10-26 15:20:03.000 UTC [88] postgres@postgres ERROR:  relation "x" does not exist at character 15',
			'2026-10-26 15:20:04.000 UTC [89] postgres@postgres FATAL:  terminating connection due to administrator command',
			"2026-10-26 15:20:05.000 UTC [90] authenticator@postgres ERROR:  cannot use subquery in check constraint",
		].join("\n");
		const { driver } = fake({ ...QUIET, status: [1], startFailure: ["Using workdir /pantry/1", "failed to start docker container: address already in use", RERUN].join("\n"), dbLogs });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => "", (error: Error) => error.message);
		expect(failure).not.toContain("The database said");
		expect(failure).not.toContain("relation");
		expect(failure).toContain("failed to start docker container: address already in use");
	});

	test("a server's own ERROR, with no client before it, is still the database's trouble", async () => {
		const dbLogs = "2026-10-26 15:20:01.000 UTC [12] ERROR:  could not extend file \"base/5/1259\": No space left on device";
		const { driver } = fake({ ...QUIET, status: [1], startFailure: "supabase_db_pantry-1 container is not running: exited", dbLogs });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => "", (error: Error) => error.message);
		expect(failure).toStartWith("The database said: 2026-10-26 15:20:01.000 UTC [12] ERROR:  could not extend file");
	});

	test("a database whose logs end just after the CLI gives up is still heard, and the log follower is stopped once it is", async () => {
		const FATAL = "2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory";
		let endLogs = (): void => {};
		const waits: number[] = [];
		const following: AbortSignal[] = [];
		const runner: ManagedCommandRunner = {
			run: async (argv, options) => {
				if (argv[1] === "--version") return { exitCode: 0, stdout: "2.109.1\n", stderr: "" };
				if (argv[1] === "status") return { exitCode: 1, stdout: "", stderr: "not running" };
				if (argv[1] === "start") return { exitCode: 1, stdout: "", stderr: "supabase_db_pantry-1 container is not running: exited" };
				if (argv[1] === "logs") {
					following.push(options!.signal!);
					return new Promise((resolve, reject) => {
						options!.signal!.addEventListener("abort", () => reject(new Error("docker was cancelled.")));
						endLogs = () => resolve({ exitCode: 0, stdout: "", stderr: FATAL });
					});
				}
				return { exitCode: 0, stdout: "", stderr: "" };
			},
		};
		const wait = (ms: number, signal?: AbortSignal) => {
			waits.push(ms);
			endLogs();
			return new Promise<void>((resolve) => signal?.addEventListener("abort", () => resolve()));
		};
		const driver = createSupabaseDriver(runner, { cli: "supabase", wait });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => "", (error: Error) => error.message);
		expect(failure).toStartWith(`The database said: ${FATAL}`);
		expect(waits).toEqual([2_000]);
		expect(following.every((signal) => signal.aborted)).toBe(true);
	});

	test("a pin, a copy or a golden build that fails after the start says whose trouble it is too", async () => {
		const failing = (step: string, stderr: string): ManagedCommandRunner => ({
			run: async (argv) => {
				if (argv.join(" ").includes(step)) return { exitCode: 1, stdout: "", stderr };
				if (argv[1] === "status") return { exitCode: 0, stdout: STATUS, stderr: "" };
				return { exitCode: 0, stdout: argv[1] === "ps" ? "c1\n" : "", stderr: "" };
			},
		});
		const driverOf = (runner: ManagedCommandRunner) => createSupabaseDriver(runner, { cli: "supabase", wait: async () => {} });
		const PANTRY = "This is Pantry's trouble, not your source's: ask again, and report it if it repeats.";
		const pinned = await driverOf(failing("update", "Error response from daemon: Cannot connect to the Docker daemon")).bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => "", (error: Error) => error.message);
		expect(pinned).toEndWith(PANTRY);
		const copied = await driverOf(failing("cp -a", "no space left on device")).cloneVolume({ project: "pantry-g-k1", image: "postgres" }, "pantry-1").then(() => "", (error: Error) => error.message);
		expect(copied).toEndWith(PANTRY);
		const removals: string[] = [];
		const halfCopied = failing("cp -a", "no space left on device");
		await createSupabaseDriver({ run: async (argv, options) => { if (argv.join(" ").startsWith("docker volume rm")) removals.push(argv.join(" ")); return halfCopied.run(argv, options); } }, { cli: "supabase", wait: async () => {} })
			.cloneVolume({ project: "pantry-g-k1", image: "postgres" }, "pantry-1").catch(() => undefined);
		expect(removals).toEqual(["docker volume rm -f supabase_db_pantry-1", "docker volume rm -f supabase_db_pantry-1"]);
		const built = await driverOf(failing("start", "Applying migration 20261014030926_a.sql...\nERROR: column \"x\" does not exist (SQLSTATE 42703)")).buildGolden("/pantry/golden/k1", "pantry-g-k1").then(() => "", (error: Error) => error.message);
		expect(built).toEndWith("Your source is broken: fix it, then ask again; asking again without a fix fails the same way.");
	});

	test("a start that fails without an ERROR line tells the CLI's last words", async () => {
		const { driver } = fake({ ...QUIET, status: [1], startFailure: ["Using workdir /pantry/1", ...PULLED, "supabase start is already running.", "supabase_db_pantry-1 container is not running: exited", RERUN].join("\n") });
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { needs: "full" }).then(() => null, (error: Error) => error.message);
		expect(answerFor({ refusal: `The database failed to start: ${failure}` })).toEqual({ refusal: expect.stringContaining("supabase start is already running. supabase_db_pantry-1 container is not running: exited") });
	});

	test("a source whose migrations share a version is told which files, why, and how to fix it", () => {
		expect(migrationProblemOf(["20261001000000_init.sql", "20261014030926_the_5321_rename.sql", "20261014030926_the_5772_stage1.sql", "20261015120000_last.sql", "README.md"])).toBe(
			"supabase/migrations has more than one migration with version 20261014030926: 20261014030926_the_5321_rename.sql and 20261014030926_the_5772_stage1.sql. " +
			"Supabase records each version once in supabase_migrations.schema_migrations, so the second one fails with a duplicate key and the database never comes up. " +
			"Give one of them a new, unused version newer than main's latest (the newest here is 20261015120000); a version older than main's latest is rejected by CI.",
		);
		expect(migrationProblemOf(["20261001000000_init.sql", "20261002000000_next.sql"])).toBeNull();
	});

	test("the preflight reads the migrations of the supabase directory a Worker names, and passes its seed and notes", async () => {
		const broken = await supabaseDir({ "migrations/20261014030926_a.sql": "", "migrations/20261014030926_b.sql": "", "seed.sql": "" });
		expect(await preflightOf(broken)).toStartWith("supabase/migrations has more than one migration with version 20261014030926: 20261014030926_a.sql and 20261014030926_b.sql.");
		expect(await preflightOf(await supabaseDir({ "migrations/20261014030926_a.sql": "", "migrations/README.md": "", "seed.sql": "" }))).toBeNull();
		expect(await preflightOf(await supabaseDir())).toBeNull();
	});

	test("stopping keeps the data unless told otherwise, and a drop leaves no container, volume or network of its project behind", async () => {
		const { calls, driver } = fake(QUIET);
		const kept = join(await supabaseDir({}, rewriteConfig(CONFIG, "pantry-1", 1)), "..");
		const dropped = join(await supabaseDir({}, rewriteConfig(CONFIG, "pantry-2", 2)), "..");
		await driver.stop(kept, "pantry-1", { keepData: true });
		await driver.stop(dropped, "pantry-2", { keepData: false });
		expect(calls).toEqual([
			`supabase stop --workdir ${kept}`,
			`supabase stop --no-backup --workdir ${dropped}`,
			"docker ps -a -q --filter label=com.supabase.cli.project=pantry-2",
			"docker rm -f c1 c2",
			"docker volume ls -q --filter label=com.supabase.cli.project=pantry-2",
			"docker network ls -q --filter label=com.supabase.cli.project=pantry-2",
			"docker volume rm v1 v2",
			"docker network rm n1",
		]);
	});

	test("an instance whose workdir is gone is taken down by its project's label: containers and network always, volumes unless its data is kept", async () => {
		const { calls, driver } = fake(QUIET);
		await driver.stop("/pantry/gone", "pantry-gone", { keepData: true });
		await driver.stop("/pantry/gone", "pantry-gone", { keepData: false });
		expect(calls).toEqual([
			"docker ps -a -q --filter label=com.supabase.cli.project=pantry-gone",
			"docker rm -f c1 c2",
			"docker network ls -q --filter label=com.supabase.cli.project=pantry-gone",
			"docker network rm n1",
			"docker ps -a -q --filter label=com.supabase.cli.project=pantry-gone",
			"docker rm -f c1 c2",
			"docker volume ls -q --filter label=com.supabase.cli.project=pantry-gone",
			"docker network ls -q --filter label=com.supabase.cli.project=pantry-gone",
			"docker volume rm v1 v2",
			"docker network rm n1",
		]);
	});

	test("a folder whose config still names its source's project is taken down by Pantry's label, never by the CLI, so the source's own database stays", async () => {
		const { calls, driver } = fake(QUIET);
		const halfPrepared = join(await supabaseDir(), "..");
		await driver.stop(halfPrepared, "pantry-7", { keepData: false });
		expect(calls.some((call) => call.startsWith("supabase"))).toBe(false);
		expect(calls.every((call) => !call.includes("monorepo"))).toBe(true);
		expect(calls).toContain("docker volume ls -q --filter label=com.supabase.cli.project=pantry-7");
	});

	test("strays are the projects Pantry does not hold, counted; Stop stops their running containers and nothing else", async () => {
		const { calls, driver } = fake(QUIET);
		expect(await driver.strays(new Set(["pantry-1"]))).toEqual([
			{ project: "monorepo", containers: 2, running: 1 },
			{ project: "the5322phv", containers: 1, running: 1 },
		]);
		expect(await driver.stopProject("monorepo")).toBe(2);
		expect(calls.slice(-2)).toEqual(["docker ps -q --filter label=com.supabase.cli.project=monorepo", "docker stop c1 c2"]);
		await expect(driver.stopProject("a; rm -rf /")).rejects.toThrow("is not a Supabase project name");
	});

	test("free disk is read under Docker's root with POSIX df, as Linux and macOS both print it, and volume sizes as docker prints them", async () => {
		let df = { exitCode: 0, stdout: "Filesystem     1024-blocks      Used Available Capacity Mounted on\n/dev/root        252838256 198546796  54275076      79% /\n", stderr: "" };
		const runner: ManagedCommandRunner = {
			run: async (argv) => {
				if (argv[1] === "info") return { exitCode: 0, stdout: "/var/lib/docker\n", stderr: "" };
				if (argv[0] === "df") return df;
				if (argv[1] === "system") return { exitCode: 0, stdout: JSON.stringify([{ Name: "supabase_db_pantry-1", Size: "155.5MB" }, { Name: "supabase_db_pantry-g-k1", Size: "1.2GB" }, { Name: "remote", Size: "N/A" }]), stderr: "" };
				return { exitCode: 0, stdout: "", stderr: "" };
			},
		};
		const driver = createSupabaseDriver(runner, { cli: "supabase", wait: async () => {} });
		expect(await driver.diskFree()).toBe(54_275_076 * 1024);
		df = { exitCode: 0, stdout: "Filesystem   1024-blocks     Used Available Capacity  Mounted on\nmap auto_home          0        0         0   100%    /System/Volumes/Data/home\n", stderr: "" };
		expect(await driver.diskFree()).toBe(0);
		df = { exitCode: 1, stdout: "", stderr: "df: /var/lib/docker: No such file or directory" };
		await expect(driver.diskFree()).rejects.toThrow("df cannot read /var/lib/docker, where Docker keeps its data; Docker may keep it inside a VM this machine cannot see (df: /var/lib/docker: No such file or directory).");
		expect([...await driver.volumeBytes()]).toEqual([["supabase_db_pantry-1", 155_500_000], ["supabase_db_pantry-g-k1", 1_200_000_000]]);
		expect(bytesOf("0B")).toBe(0);
		expect(bytesOf("3.4kB")).toBe(3_400);
		expect(() => bytesOf("lots")).toThrow("cannot read");
	});

	test("Pantry's own volumes are its projects' by name, each dated by its oldest volume; any other project is never one", () => {
		expect(pantryVolumesOf([
			"pantry-0a1b2c3d\t2026-10-15T18:12:53Z",
			"pantry-0a1b2c3d\t2026-10-15T18:10:00Z",
			"pantry-g-0123456789ab\t2026-10-14T14:28:41-03:00",
			"pantry-smoke-db\t2026-10-15T18:12:53Z",
			"monorepo\t2026-10-02T15:31:51-03:00",
			"pantry-deadbeef\tnot a date",
		].join("\n"))).toEqual([
			{ name: "pantry-0a1b2c3d", changedAt: Date.parse("2026-10-15T18:10:00Z") },
			{ name: "pantry-g-0123456789ab", changedAt: Date.parse("2026-10-14T14:28:41-03:00") },
		]);
	});

	test("status keys the CLI renamed are read under either name; missing ones are named", () => {
		expect(connectOf({ API_URL: "http://a", DB_URL: "postgresql://d", ANON_KEY: "k", SERVICE_ROLE_KEY: "s" }, "auth")).toEqual({ needs: "auth", apiUrl: "http://a", dbUrl: "postgresql://d", anonKey: "k", serviceRoleKey: "s" });
		expect(() => connectOf({ DB_URL: "postgresql://d" }, "full")).toThrow("it named DB_URL");
		expect(connectOf({ DB_URL: "postgresql://d" }, "db")).toEqual({ needs: "db", dbUrl: "postgresql://d" });
	});
});

describe("reading whether a database is used", () => {
	test("the probe reads the lease database's counters from template1, so its own connection and transactions are not counted", () => {
		expect(activityProbeOf({ needs: "db", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55422/postgres" })).toEqual({
			url: "postgresql://postgres:postgres@127.0.0.1:5432/template1",
			sql: "select xact_commit + xact_rollback, numbackends from pg_stat_database where datname = 'postgres'",
		});
		expect(() => activityProbeOf({ needs: "db", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55422/x';drop" })).toThrow("is not one Pantry reads counters for");
	});

	test("its answer reads as transactions and connections, and anything else is an error", () => {
		expect(activityOf("1234|2\n")).toEqual({ transactions: 1234, connections: 2 });
		expect(() => activityOf("")).toThrow("not its counters");
	});
});
