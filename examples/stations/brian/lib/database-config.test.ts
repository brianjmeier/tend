
import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { monorepo } from "./database-adapters/monorepo";
import { databaseConfigDrift, planDatabaseConfig, restoreDatabaseConfig, writeDatabaseConfig } from "./database-config";
import type { ManagedCommandRunner } from "./managed-command";

const CONNECT = { needs: "full" as const, apiUrl: "http://127.0.0.1:55021", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55022/postgres", anonKey: "anon-1", serviceRoleKey: "service-1", storageUrl: "http://127.0.0.1:55099" };

const runner: ManagedCommandRunner = {
	run: async (argv, options) => {
		const child = Bun.spawn([...argv], { cwd: options?.cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
		const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return { exitCode, stdout, stderr };
	},
};

const sh = async (cwd: string, ...argv: string[]) => {
	const result = await runner.run(argv, { cwd });
	if (result.exitCode !== 0) throw new Error(result.stderr);
	return result.stdout;
};

let directories: string[] = [];
const scratch = async () => {
	const directory = await mkdtemp(join(tmpdir(), "tend-database-config-"));
	directories.push(directory);
	return directory;
};
afterEach(async () => {
	await Promise.all(directories.map((directory) => rm(directory, { recursive: true, force: true })));
	directories = [];
});

const applyDatabaseConfig = async (...args: Parameters<typeof planDatabaseConfig>) => {
	const plan = await planDatabaseConfig(...args);
	await writeDatabaseConfig(plan);
	return plan;
};

const CONFIG = `project_id = "monorepo"\n\n[api]\nenabled = true\nport = 54321\n\n[db]\nport = 54322\n\n[auth]\nsite_url = "http://127.0.0.1:3000"\n`;

const clone = async (files: Record<string, string> = {}) => {
	const directory = await scratch();
	const origin = join(directory, "origin");
	await mkdir(join(origin, "supabase"), { recursive: true });
	await writeFile(join(origin, "supabase", "config.toml"), CONFIG);
	await writeFile(join(origin, ".gitignore"), ".env\n");
	for (const [path, text] of Object.entries(files)) await writeFile(join(origin, path), text);
	await sh(origin, "git", "init", "-q", "-b", "main");
	await sh(origin, "git", "add", "-A");
	await sh(origin, "git", "commit", "-q", "-m", "init");
	await sh(directory, "git", "clone", "-q", origin, "checkout");
	const root = join(directory, "checkout");
	await sh(root, "git", "switch", "-q", "-c", "brian/work");
	return root;
};

describe("pointing a clone at a Pantry database", () => {
	test("the monorepo's root .env gets every key its setup script derives, under the lease's marker, and keeps the person's own lines", async () => {
		const root = await scratch();
		await writeFile(join(root, ".env"), "OPENAI_API_KEY=sk-mine\nSUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres\n# tend pantry lease old-1\nSUPABASE_URL=http://127.0.0.1:54321\n");
		expect((await applyDatabaseConfig(root, monorepo, "lease-7", CONNECT)).configured).toEqual({ file: ".env", keys: [...monorepo.keys] });
		const lines = (await readFile(join(root, ".env"), "utf8")).trimEnd().split("\n");
		expect(lines.slice(0, 3)).toEqual(["OPENAI_API_KEY=sk-mine", "", "# tend pantry lease lease-7"]);
		expect(lines).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55022/postgres");
		expect(lines).toContain("SUPABASE_DB_APP_URL=postgresql://app_user:app_user_local_dev@127.0.0.1:55022/postgres");
		expect(lines).toContain("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55021");
		expect(lines).toContain("SUPABASE_SERVICE_ROLE_KEY=service-1");
		expect(lines).toContain("STORAGE_EMULATOR_HOST=http://127.0.0.1:55099");
		expect(lines.filter((line) => line.startsWith("SUPABASE_URL="))).toEqual(["SUPABASE_URL=http://127.0.0.1:55021"]);
		expect(lines.some((line) => line.includes("old-1") || line.includes("54322"))).toBe(false);
	});

	test("a db database writes the database keys and puts the API keys back to what the person had, so .env never names a kong that is not running", async () => {
		const root = await scratch();
		await writeFile(join(root, ".env"), "OPENAI_API_KEY=sk-mine\nSUPABASE_URL=https://staging.example.test\n");
		const full = await applyDatabaseConfig(root, monorepo, "lease-1", CONNECT);
		expect((await readFile(join(root, ".env"), "utf8"))).toContain("SUPABASE_URL=http://127.0.0.1:55021");
		const db = await applyDatabaseConfig(root, monorepo, "lease-2", { needs: "db", dbUrl: "postgresql://postgres:postgres@127.0.0.1:55122/postgres" }, full.baseline);
		const lines = (await readFile(join(root, ".env"), "utf8")).trimEnd().split("\n");
		expect(db.configured.keys).toEqual(["DB_SSL", "SUPABASE_DB_URL", "SUPABASE_DB_MIGRATION_URL", "SUPABASE_DB_APP_URL", "SUPABASE_APP_USER_PASSWORD"]);
		expect(lines).toContain("SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:55122/postgres");
		expect(lines.filter((line) => line.startsWith("SUPABASE_URL="))).toEqual(["SUPABASE_URL=https://staging.example.test"]);
		expect(lines.some((line) => line.includes("55021") || line.startsWith("SUPABASE_ANON_KEY=") || line.startsWith("SUPABASE_SERVICE_ROLE_KEY="))).toBe(false);
		await restoreDatabaseConfig(db.baseline);
		expect(await readFile(join(root, ".env"), "utf8")).toBe("OPENAI_API_KEY=sk-mine\nSUPABASE_URL=https://staging.example.test\n");
	});

	test("a clone with no .env gets one holding only the lease", async () => {
		const root = await scratch();
		await applyDatabaseConfig(root, monorepo, "lease-1", CONNECT);
		const lines = (await readFile(join(root, ".env"), "utf8")).trimEnd().split("\n");
		expect(lines[0]).toBe("# tend pantry lease lease-1");
		expect(lines).toHaveLength(1 + monorepo.keys.length);
	});
});

describe("the done gate", () => {
	test("a clean clone, or one that changed other parts of config.toml, passes", async () => {
		const root = await clone();
		expect(await databaseConfigDrift(runner, root, monorepo)).toEqual([]);
		await writeFile(join(root, "supabase", "config.toml"), CONFIG.replace('site_url = "http://127.0.0.1:3000"', 'site_url = "http://127.0.0.1:3001"'));
		await sh(root, "git", "commit", "-qam", "auth change");
		expect(await databaseConfigDrift(runner, root, monorepo)).toEqual([]);
	});

	test("a local project_id or port, committed or only in the working tree, is refused", async () => {
		const root = await clone();
		await writeFile(join(root, "supabase", "config.toml"), CONFIG.replace('"monorepo"', '"the5324fix"'));
		expect(await databaseConfigDrift(runner, root, monorepo)).toEqual([expect.stringContaining("supabase/config.toml carries a local project_id or port change")]);
		await writeFile(join(root, "supabase", "config.toml"), CONFIG.replace("54322", "55022"));
		await sh(root, "git", "commit", "-qam", "port");
		expect(await databaseConfigDrift(runner, root, monorepo)).toHaveLength(1);
	});

	test("the gitignored .env Pantry writes never counts; a tracked file holding an adapter key does", async () => {
		const root = await clone();
		await applyDatabaseConfig(root, monorepo, "lease-1", CONNECT);
		expect(await databaseConfigDrift(runner, root, monorepo)).toEqual([]);
		const tracked = await clone({ "env.local": "SUPABASE_URL=http://127.0.0.1:54321\nOTHER=1\n" });
		const adapter = { ...monorepo, file: "env.local" };
		await writeFile(join(tracked, "env.local"), "SUPABASE_URL=http://127.0.0.1:54321\nOTHER=2\n");
		expect(await databaseConfigDrift(runner, tracked, adapter)).toEqual([]);
		await applyDatabaseConfig(tracked, adapter, "lease-2", CONNECT);
		expect(await databaseConfigDrift(runner, tracked, adapter)).toEqual([expect.stringContaining("env.local is tracked and your diff changes the database keys Pantry writes (SUPABASE_URL")]);
	});
});
