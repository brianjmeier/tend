
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDatabaseWrites, configureClone } from "./database-writes";
import { monorepo } from "./database-adapters/monorepo";
import { createManagedWorkspaces, repositoryOfCheckout, WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import type { ManagedRepositories } from "./managed-repositories";
import { createWorkspaceStorage } from "./workspace-storage";

const shell = async (argv: readonly string[], cwd: string, env: Readonly<Record<string, string>> = {}): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${stderr}`);
	return stdout;
};

const authored = { GIT_AUTHOR_NAME: "cleanup", GIT_AUTHOR_EMAIL: "cleanup@example.test", GIT_COMMITTER_NAME: "cleanup", GIT_COMMITTER_EMAIL: "cleanup@example.test" };

describe("inspectCleanup", () => {
	let scratch = "";
	let workspaces: ManagedWorkspaces;
	const catalog: { tend: { origin: string; defaultBranch: string } } = { tend: { origin: "", defaultBranch: "main" } };

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-cleanup-")));
		const seed = join(scratch, "seed");
		const origin = join(scratch, "origin.git");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await writeFile(join(seed, "README.md"), "main\n");
		await writeFile(join(seed, ".gitignore"), "node_modules/\ndist/\n.env.local\nsupabase/.temp/\nsupabase/.branches/\n.pi/npm/\ngenerated/\nbin/\n.env\nnotes.local\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "main"], seed, authored);
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		await mkdir(join(scratch, "root"), { mode: 0o700 });
		let temporaryId = 0;
		workspaces = createManagedWorkspaces({
			namespace: "workers",
			root: join(scratch, "root"),
			home: scratch,
			storage: createWorkspaceStorage(() => `temporary-${++temporaryId}`, () => 0),
			host: { manage: () => Promise.reject(new Error("This cleanup fixture admits no background work.")) },
			report: outcome => { if ("error" in outcome) throw outcome.error; },
			repositories: catalog,
			runner: {
				run: async (argv, options = {}) => {
					const child = Bun.spawn([...argv], { cwd: options.cwd ?? scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
					const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
					return { exitCode, stdout, stderr };
				},
			},
		});
		catalog.tend.origin = `file://${origin}`;
	});

	afterAll(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	let nextSlot = 0;
	const fresh = async (): Promise<{ slot: string; checkout: string }> => {
		const slot = `00000000-0000-4000-8000-${String(++nextSlot).padStart(12, "0")}`;
		const { checkout } = await workspaces.prepare({ slot, repository: "tend", warmSpare: false });
		return { slot, checkout };
	};
	const verdict = async (slot: string) => {
		const { status, fragment } = await workspaces.inspectCleanup!(slot);
		return { status, fragment };
	};

	test("a clone holding only dependencies, caches and build output is clean", async () => {
		const { slot, checkout } = await fresh();
		await mkdir(join(checkout, "node_modules", "left-pad"), { recursive: true });
		await writeFile(join(checkout, "node_modules", "left-pad", "index.js"), "module.exports = 1\n");
		await mkdir(join(checkout, "dist"));
		await writeFile(join(checkout, "dist", "app.js"), "built\n");
		expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
	});

	test("an ignored file that is not build output — a local .env — keeps the clone", async () => {
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, ".env.local"), "SECRET=1\n");
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: ".env.local is not tool output" });
	});

	test("an ignored file that is not tool output keeps the clone, naming the path that kept it", async () => {
		const { slot, checkout } = await fresh();
		await mkdir(join(checkout, "node_modules"));
		await writeFile(join(checkout, "node_modules", "x.js"), "x\n");
		await writeFile(join(checkout, "notes.local"), "mine\n");
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "notes.local is not tool output" });
	});

	for (const left of ["supabase/.temp/x", "supabase/.branches/x", ".pi/npm/x", "packages/a/generated/x", "infra/sdk/bin/x"]) {
		test(`a clone whose only ignored path is ${left}, a tool's own rebuildable state, is clean and removed`, async () => {
			const { slot, checkout } = await fresh();
			await mkdir(join(checkout, left, ".."), { recursive: true });
			await writeFile(join(checkout, left), "state\n");
			expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
			await workspaces.remove(slot);
			expect(await workspaces.list()).not.toContain(slot);
		});
	}

	test("a .env Pantry wrote into the clone is removable; a .env placed by hand keeps the clone and names .env", async () => {
		const writes = createDatabaseWrites({ root: await mkdtemp(join(scratch, "writes-")) });
		const connect = { needs: "db", dbUrl: "postgres://u:p@127.0.0.1:5432/db" } as const;
		const pantrys = await fresh();
		await configureClone(writes, "worker", pantrys.checkout, monorepo, "main", connect, "isolated", () => 0, () => "token");
		expect(await verdict(pantrys.slot)).toEqual({ status: "clean", fragment: "clean" });
		await workspaces.remove(pantrys.slot);
		expect(await workspaces.list()).not.toContain(pantrys.slot);

		const handPlaced = await fresh();
		await writeFile(join(handPlaced.checkout, ".env"), "SECRET=1\n");
		expect(await verdict(handPlaced.slot)).toEqual({ status: "preserved", fragment: ".env is not tool output" });
	});

	test("a .env Pantry only added its lines to keeps the clone: the rest of the file is the owner's", async () => {
		const writes = createDatabaseWrites({ root: await mkdtemp(join(scratch, "writes-")) });
		const connect = { needs: "db", dbUrl: "postgres://u:p@127.0.0.1:5432/db" } as const;
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, ".env"), "SECRET=1\n");
		await configureClone(writes, "worker", checkout, monorepo, "main", connect, "isolated", () => 0, () => "token");
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: ".env is not tool output" });
	});

	test("an edit or an untracked file keeps the clone", async () => {
		const edited = await fresh();
		await writeFile(join(edited.checkout, "README.md"), "changed\n");
		expect(await verdict(edited.slot)).toEqual({ status: "preserved", fragment: "changed or untracked files" });
		const untracked = await fresh();
		await writeFile(join(untracked.checkout, "notes.md"), "draft\n");
		expect(await verdict(untracked.slot)).toEqual({ status: "preserved", fragment: "changed or untracked files" });
	});

	test("a commit origin lacks keeps the clone; one no branch reaches is only in the reflog and does not", async () => {
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, "work.md"), "work\n");
		await shell(["git", "add", "."], checkout);
		await shell(["git", "commit", "-q", "-m", "work"], checkout, authored);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "local commits outside origin" });
		await shell(["git", "checkout", "-q", "--detach", "origin/main"], checkout);
		await shell(["git", "branch", "-D", "main"], checkout);
		expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
	});

	const landRebased = async (branch: string, files: readonly string[]): Promise<void> => {
		const side = await mkdtemp(join(scratch, "side-"));
		await shell(["git", "clone", "-q", catalog.tend.origin, side], scratch);
		await shell(["git", "checkout", "-q", "-b", branch], side);
		await writeFile(join(side, `${branch}-moved.md`), "upstream moved on\n");
		await shell(["git", "add", "."], side);
		await shell(["git", "commit", "-q", "-m", "upstream moved on"], side, authored);
		for (const file of files) {
			await writeFile(join(side, file), `${file}\n`);
			await shell(["git", "add", "."], side);
			await shell(["git", "commit", "-q", "-m", file], side, authored);
		}
		await shell(["git", "push", "-q", "origin", branch], side);
	};
	const commitOn = async (checkout: string, branch: string, files: readonly string[]): Promise<void> => {
		await shell(["git", "checkout", "-q", "-b", branch], checkout);
		for (const file of files) {
			await writeFile(join(checkout, file), `${file}\n`);
			await shell(["git", "add", "."], checkout);
			await shell(["git", "commit", "-q", "-m", file], checkout, authored);
		}
	};

	test("local commits that landed on the PR branch rebased, under other shas, are covered and the clone is removed", async () => {
		const { slot, checkout } = await fresh();
		await commitOn(checkout, "rebased-pr", ["one.md", "two.md"]);
		await landRebased("rebased-pr", ["one.md", "two.md"]);
		expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
		await workspaces.remove(slot);
		expect(await workspaces.list()).not.toContain(slot);
	});

	test("a local commit whose patch never landed keeps the clone, even when its siblings landed rebased", async () => {
		const { slot, checkout } = await fresh();
		await commitOn(checkout, "half-landed", ["landed.md", "unlanded.md"]);
		await landRebased("half-landed", ["landed.md"]);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "local commits outside origin" });
	});

	test("a kept clone drops its dependencies and build output, saying how many bytes it freed, and keeps its work", async () => {
		const { slot, checkout } = await fresh();
		await commitOn(checkout, "kept-pruned", ["mine.md"]);
		await mkdir(join(checkout, "node_modules", "left-pad"), { recursive: true });
		await writeFile(join(checkout, "node_modules", "left-pad", "index.js"), "x".repeat(64 * 1024));
		await mkdir(join(checkout, "dist"));
		await writeFile(join(checkout, "dist", "app.js"), "built\n");
		await writeFile(join(checkout, ".env.local"), "SECRET=1\n");
		const freed = await workspaces.dropRebuildable!(slot);
		expect(freed).toBeGreaterThanOrEqual(64 * 1024);
		expect(await stat(join(checkout, "node_modules")).catch(() => undefined)).toBeUndefined();
		expect(await stat(join(checkout, "dist")).catch(() => undefined)).toBeUndefined();
		expect((await stat(join(checkout, ".env.local"))).isFile()).toBe(true);
		expect((await stat(join(checkout, "mine.md"))).isFile()).toBe(true);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: ".env.local is not tool output" });
	});

	test("a stash keeps the clone", async () => {
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, "README.md"), "stashed\n");
		await shell(["git", "stash", "-q"], checkout, authored);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "local commits outside origin" });
	});

	const keptAndStanding = async (slot: string, checkout: string) => {
		const removal = await workspaces.remove(slot).then(() => undefined, (error: unknown) => error);
		expect(removal).toBeInstanceOf(WorkspacePreservedError);
		expect((await stat(checkout)).isDirectory()).toBe(true);
		return workspaces.inspectCleanup!(slot);
	};

	test("a checkout that gained group-write permission is kept, saying which permission and the chmod that fixes it", async () => {
		const { slot, checkout } = await fresh();
		await chmod(checkout, 0o770);
		const kept = await keptAndStanding(slot, checkout);
		expect(kept).toMatchObject({ status: "preserved", fragment: "checkout permissions changed" });
		expect(kept.reason).toContain(`chmod 700 ${checkout}`);
	});

	test("a clone whose metadata.json is gone is kept as metadata missing", async () => {
		const { slot, checkout } = await fresh();
		await rm(join(checkout, "..", "metadata.json"));
		expect(await keptAndStanding(slot, checkout)).toMatchObject({ status: "preserved", fragment: "metadata missing" });
	});

	test("a clone whose metadata names another slot is kept as metadata mismatched", async () => {
		const { slot, checkout } = await fresh();
		const metadata = join(checkout, "..", "metadata.json");
		const recorded = JSON.parse(await Bun.file(metadata).text()) as Record<string, unknown>;
		await rm(metadata);
		await writeFile(metadata, JSON.stringify({ ...recorded, slot: "someone-else" }), { mode: 0o600 });
		expect(await keptAndStanding(slot, checkout)).toMatchObject({ status: "preserved", fragment: "metadata mismatched" });
	});

	test("a checkout whose .git became a worktree file is kept, saying so", async () => {
		const { slot, checkout } = await fresh();
		await rm(join(checkout, ".git"), { recursive: true, force: true });
		await writeFile(join(checkout, ".git"), "gitdir: /elsewhere\n");
		expect(await keptAndStanding(slot, checkout)).toMatchObject({ status: "preserved", fragment: ".git is not a directory" });
	});

	test("a missing checkout directory is kept, saying so", async () => {
		const { slot, checkout } = await fresh();
		await rm(checkout, { recursive: true, force: true });
		const removal = await workspaces.remove(slot).then(() => undefined, (error: unknown) => error);
		expect(removal).toBeInstanceOf(WorkspacePreservedError);
		expect((await stat(join(checkout, ".."))).isDirectory()).toBe(true);
	});

	test("a clone whose catalog origin changed after it was cloned still matches its own metadata and is reclaimed", async () => {
		const { slot, checkout } = await fresh();
		const recorded = catalog.tend.origin;
		catalog.tend.origin = "https://example.test/tend.git";
		try {
			expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
			await workspaces.remove(slot);
			expect(await stat(checkout).then(() => true, () => false)).toBe(false);
		} finally {
			catalog.tend.origin = recorded;
		}
	});
});

describe("repositoryOfCheckout", () => {
	let scratch = "";
	let storage: ReturnType<typeof createWorkspaceStorage>;
	let repositories: ManagedRepositories;
	let workspaces: ManagedWorkspaces;

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-checkout-")));
		const seed = join(scratch, "seed");
		const origin = join(scratch, "origin.git");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await writeFile(join(seed, "README.md"), "main\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "main"], seed, authored);
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		await mkdir(join(scratch, "root"), { mode: 0o700 });
		repositories = { tend: { origin: `file://${origin}`, defaultBranch: "main" } };
		let temporaryId = 0;
		storage = createWorkspaceStorage(() => `temporary-${++temporaryId}`, () => 0);
		workspaces = createManagedWorkspaces({
			namespace: "workers",
			root: join(scratch, "root"),
			home: scratch,
			storage,
			host: { manage: () => Promise.reject(new Error("This checkout fixture admits no background work.")) },
			report: outcome => { if ("error" in outcome) throw outcome.error; },
			repositories,
			runner: {
				run: async (argv, options = {}) => {
					const child = Bun.spawn([...argv], { cwd: options.cwd ?? scratch, env: { ...process.env, ...authored }, stdout: "pipe", stderr: "pipe" });
					const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
					return { exitCode, stdout, stderr };
				},
			},
		});
	});

	afterAll(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	test("a checkout a managed workspace prepared answers its repository name", async () => {
		const slot = "11111111-1111-4111-8111-111111111111";
		const { checkout } = await workspaces.prepare({ slot, repository: "tend", warmSpare: false });
		expect(await repositoryOfCheckout(storage, repositories, checkout)).toBe("tend");
	});

	test("a checkout with no metadata beside it answers undefined instead of throwing", async () => {
		const bare = join(scratch, "bare", "checkout");
		await mkdir(bare, { recursive: true, mode: 0o700 });
		expect(await repositoryOfCheckout(storage, repositories, bare)).toBeUndefined();
	});

	test("a checkout whose metadata names a repository outside the catalog answers undefined", async () => {
		const slot = "22222222-2222-4222-8222-222222222222";
		const destination = join(scratch, "root", slot);
		await mkdir(join(destination, "checkout"), { recursive: true, mode: 0o700 });
		await storage.writeMetadata(join(destination, "metadata.json"), { version: 1, slot, repository: "elsewhere", origin: `file://${join(scratch, "origin.git")}`, branch: "main", head: "0".repeat(40) });
		expect(await repositoryOfCheckout(storage, repositories, join(destination, "checkout"))).toBeUndefined();
	});

	test("a directory that is not named checkout answers undefined", async () => {
		const plain = join(scratch, "plain");
		await mkdir(plain, { recursive: true, mode: 0o700 });
		expect(await repositoryOfCheckout(storage, repositories, plain)).toBeUndefined();
	});
});
