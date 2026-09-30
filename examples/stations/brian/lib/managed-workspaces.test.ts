/**
 * What an archive may throw away: a clone is kept only for work nothing else
 * holds — edits, untracked files, commits or stashes origin lacks, ignored
 * files that are not build output. Dependencies, caches and build output are
 * rebuilt from the checkout, and a commit reachable only through the reflog
 * is one the agent already threw away itself.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createManagedWorkspaces, type ManagedWorkspaces } from "./managed-workspaces";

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

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-cleanup-")));
		const seed = join(scratch, "seed");
		const origin = join(scratch, "origin.git");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await writeFile(join(seed, "README.md"), "main\n");
		await writeFile(join(seed, ".gitignore"), "node_modules/\ndist/\n.env.local\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "main"], seed, authored);
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		await mkdir(join(scratch, "root"), { mode: 0o700 });
		workspaces = createManagedWorkspaces({
			namespace: "workers",
			root: join(scratch, "root"),
			repositories: { tend: { origin: `file://${origin}`, defaultBranch: "main" } },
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

	const fresh = async (): Promise<{ slot: string; checkout: string }> => {
		const slot = crypto.randomUUID();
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
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "ignored local files" });
	});

	test("an edit or an untracked file keeps the clone", async () => {
		const edited = await fresh();
		await writeFile(join(edited.checkout, "README.md"), "changed\n");
		expect(await verdict(edited.slot)).toEqual({ status: "preserved", fragment: "changed or untracked files" });
		const untracked = await fresh();
		await writeFile(join(untracked.checkout, "notes.md"), "draft\n");
		expect(await verdict(untracked.slot)).toEqual({ status: "preserved", fragment: "changed or untracked files" });
	});

	test("a commit origin lacks keeps the clone; one the agent reset away is only in the reflog and does not", async () => {
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, "work.md"), "work\n");
		await shell(["git", "add", "."], checkout);
		await shell(["git", "commit", "-q", "-m", "work"], checkout, authored);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "local commits outside origin" });
		await shell(["git", "reset", "-q", "--hard", "origin/main"], checkout);
		expect(await verdict(slot)).toEqual({ status: "clean", fragment: "clean" });
	});

	test("a clone's size is what it holds on disk, build output included", async () => {
		const { slot, checkout } = await fresh();
		const before = await workspaces.size!(slot);
		await mkdir(join(checkout, "node_modules"));
		await writeFile(join(checkout, "node_modules", "big.bin"), new Uint8Array(512 * 1024));
		expect(await workspaces.size!(slot)).toBeGreaterThanOrEqual(before + 512 * 1024);
	});

	test("a stash keeps the clone", async () => {
		const { slot, checkout } = await fresh();
		await writeFile(join(checkout, "README.md"), "stashed\n");
		await shell(["git", "stash", "-q"], checkout, authored);
		expect(await verdict(slot)).toEqual({ status: "preserved", fragment: "local commits outside origin" });
	});
});
