
import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandOptions, ManagedCommandRunner } from "../lib/managed-command";
import { answerFor } from "../lib/request-pass";
import { connectOf, contentPathsOf, createSupabaseDriver, DEFAULT_EXCLUDED, prepareWorkdir, rewriteConfig, seedPathsOf, supabaseDigest } from "./supabase";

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

	const fake = (statusAnswers: number[], startFailure?: string) => {
		const calls: string[] = [];
		const runner: ManagedCommandRunner = {
			run: async (argv: readonly string[], _options?: ManagedCommandOptions) => {
				calls.push(argv.join(" "));
				if (argv[1] === "start" && startFailure !== undefined) return { exitCode: 1, stdout: "", stderr: startFailure };
				if (argv[1] === "status") {
					const code = statusAnswers.shift() ?? 0;
					return { exitCode: code, stdout: code === 0 ? STATUS : "", stderr: code === 0 ? "" : "not running" };
				}
				if (argv[0] === "docker" && argv[1] === "ps" && argv.includes("--format")) {
					return { exitCode: 0, stdout: "monorepo\trunning\nmonorepo\texited\npantry-1\trunning\nthe5322phv\trunning\n", stderr: "" };
				}
				if (argv[0] === "docker" && argv[1] === "ps") return { exitCode: 0, stdout: "c1\nc2\n", stderr: "" };
				return { exitCode: 0, stdout: "", stderr: "" };
			},
		};
		return { calls, driver: createSupabaseDriver(runner, { cli: "supabase", exclude: DEFAULT_EXCLUDED }) };
	};

	test("a stopped instance is started without the heavy containers, pinned to restart=no, and read through status", async () => {
		const { calls, driver } = fake([1, 0]);
		expect(await driver.bringUp("/pantry/1", "pantry-1", { reset: false })).toEqual({
			apiUrl: "http://127.0.0.1:55121", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres", anonKey: "sb_publishable_x", serviceRoleKey: "sb_secret_y",
		});
		expect(calls).toEqual([
			"supabase status -o json --workdir /pantry/1",
			"supabase start -x studio,postgres-meta,mailpit,logflare,vector,imgproxy --workdir /pantry/1",
			"docker ps -a -q --filter label=com.supabase.cli.project=pantry-1",
			"docker update --restart=no c1 c2",
			"supabase status -o json --workdir /pantry/1",
		]);
	});

	test("a running instance of a new lease generation is reset, not restarted", async () => {
		const { calls, driver } = fake([0, 0]);
		await driver.bringUp("/pantry/1", "pantry-1", { reset: true });
		expect(calls.filter((call) => call.startsWith("supabase"))).toEqual([
			"supabase status -o json --workdir /pantry/1",
			"supabase db reset --workdir /pantry/1",
			"supabase status -o json --workdir /pantry/1",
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
		const { driver } = fake([1], stderr);
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { reset: false }).then(() => null, (error: Error) => error.message);
		const told = answerFor({ refusal: `The database failed to start: ${failure}` });
		expect(told).toEqual({ refusal: expect.stringContaining('Applying migration 20261014030926_the_5772_notification_subject_organization_stage1.sql... ERROR: duplicate key value violates unique constraint "schema_migrations_pkey" (SQLSTATE 23505) At statement: 0') });
		expect(told).toEqual({ refusal: expect.not.stringContaining("Skipped") });
	});

	test("a start that fails without an ERROR line tells the CLI's last words", async () => {
		const { driver } = fake([1], ["Using workdir /pantry/1", ...PULLED, "supabase start is already running.", "supabase_db_pantry-1 container is not running: exited", RERUN].join("\n"));
		const failure = await driver.bringUp("/pantry/1", "pantry-1", { reset: false }).then(() => null, (error: Error) => error.message);
		expect(answerFor({ refusal: `The database failed to start: ${failure}` })).toEqual({ refusal: expect.stringContaining("supabase start is already running. supabase_db_pantry-1 container is not running: exited") });
	});

	test("stopping keeps the data unless told otherwise", async () => {
		const { calls, driver } = fake([]);
		const kept = join(await supabaseDir(), "..");
		const dropped = join(await supabaseDir(), "..");
		await driver.stop(kept, { keepData: true });
		await driver.stop(dropped, { keepData: false });
		expect(calls).toEqual([`supabase stop --workdir ${kept}`, `supabase stop --no-backup --workdir ${dropped}`]);
	});

	test("an instance whose workdir is already gone has nothing left to stop", async () => {
		const { calls, driver } = fake([]);
		await driver.stop("/pantry/gone", { keepData: false });
		await driver.stop("/pantry/gone", { keepData: true });
		expect(calls).toEqual([]);
	});

	test("strays are the projects Pantry does not hold, counted; Stop stops their running containers and nothing else", async () => {
		const { calls, driver } = fake([]);
		expect(await driver.strays(new Set(["pantry-1"]))).toEqual([
			{ project: "monorepo", containers: 2, running: 1 },
			{ project: "the5322phv", containers: 1, running: 1 },
		]);
		expect(await driver.stopProject("monorepo")).toBe(2);
		expect(calls.slice(-2)).toEqual(["docker ps -q --filter label=com.supabase.cli.project=monorepo", "docker stop c1 c2"]);
		await expect(driver.stopProject("a; rm -rf /")).rejects.toThrow("is not a Supabase project name");
	});

	test("status keys the CLI renamed are read under either name; missing ones are named", () => {
		expect(connectOf({ API_URL: "http://a", DB_URL: "postgresql://d", ANON_KEY: "k", SERVICE_ROLE_KEY: "s" })).toEqual({ apiUrl: "http://a", dbUrl: "postgresql://d", anonKey: "k", serviceRoleKey: "s" });
		expect(() => connectOf({ DB_URL: "postgresql://d" })).toThrow("it named DB_URL");
	});
});
