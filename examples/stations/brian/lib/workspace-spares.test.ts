/**
 * A claimed spare is brought to the requested branch's head and, afterwards,
 * proves disposable: the fetch writes the remote-tracking ref, so nothing on
 * the checkout looks like local work to the cleanup's rev-list.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, realpath, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ManagedCommandOptions } from "./managed-command";
import type { ManagedRoot } from "./workspace-checkout";
import { claimSpare, warmSpare } from "./workspace-spares";

const shell = async (argv: readonly string[], cwd: string, env: Readonly<Record<string, string>> = {}): Promise<string> => {
	const child = Bun.spawn([...argv], { cwd, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
	if (exitCode !== 0) throw new Error(`${argv.join(" ")} failed: ${stderr}`);
	return stdout;
};

const authored = { GIT_AUTHOR_NAME: "spares", GIT_AUTHOR_EMAIL: "spares@example.test", GIT_COMMITTER_NAME: "spares", GIT_COMMITTER_EMAIL: "spares@example.test" };

const isSpareStand = (name: string): boolean => name.startsWith(".spare-");
const isTemporary = (name: string): boolean => name.endsWith(".tmp");

const untilSpareStands = async (root: string): Promise<void> => {
	for (let attempt = 0; attempt < 200; attempt += 1) {
		const names = await readdir(root);
		if (names.some(isSpareStand) && !names.some(isTemporary)) return;
		await Bun.sleep(25);
	}
	throw new Error("No spare came to stand.");
};

describe("claimSpare", () => {
	let scratch = "";
	let origin = "";
	let root: ManagedRoot;

	beforeAll(async () => {
		scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-spares-")));
		origin = join(scratch, "origin.git");
		const seed = join(scratch, "seed");
		await mkdir(seed);
		await shell(["git", "init", "-q", "-b", "main"], seed);
		await writeFile(join(seed, "README.md"), "main\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "main"], seed, authored);
		await shell(["git", "checkout", "-q", "-b", "feature"], seed);
		await writeFile(join(seed, "feature.md"), "feature\n");
		await shell(["git", "add", "."], seed);
		await shell(["git", "commit", "-q", "-m", "feature"], seed, authored);
		await shell(["git", "clone", "-q", "--bare", seed, origin], scratch);
		const path = join(scratch, "root");
		await mkdir(path, { mode: 0o700 });
		root = {
			path,
			configured: path,
			git: (argv: readonly string[], options: ManagedCommandOptions) => shell(["git", ...argv], options.cwd ?? path),
		};
	});

	afterAll(async () => {
		await rm(scratch, { recursive: true, force: true });
	});

	test("a spare of main claimed for a feature branch reaches the feature head and owes no local commits", async () => {
		warmSpare(root, "tend", origin, "main");
		await untilSpareStands(root.path);
		const destination = join(root.path, "slot-one");
		const prepared = await claimSpare(root, { version: 1, slot: "slot-one", repository: "tend", origin, branch: "feature" }, destination, "main");
		expect(prepared).toBeDefined();
		const checkout = join(destination, "checkout");
		expect((await shell(["git", "rev-parse", "--abbrev-ref", "HEAD"], checkout)).trim()).toBe("feature");
		expect((await shell(["git", "rev-parse", "refs/remotes/origin/feature"], checkout)).trim()).toBe((await shell(["git", "rev-parse", "HEAD"], checkout)).trim());
		const local = await shell(["git", "rev-list", "--max-count=1", "--all", "--reflog", "HEAD", "--not", "--remotes=origin"], checkout);
		expect(local.trim()).toBe("");
	});

	test("a spare a warm brought forward moments ago is claimed as it stands, with no fetch; a stale one is brought forward by the next warm", async () => {
		const fetches: string[] = [];
		const counted: ManagedRoot = { ...root, git: (argv, options) => { if (argv[0] === "fetch") fetches.push(argv.join(" ")); return root.git(argv, options); } };
		warmSpare(counted, "tend", origin, "main");
		await untilSpareStands(root.path);
		const fresh = await claimSpare(counted, { version: 1, slot: "slot-fresh", repository: "tend", origin, branch: "main" }, join(root.path, "slot-fresh"), "main");
		expect(fresh).toBeDefined();
		expect(fetches).toEqual([]);

		warmSpare(counted, "tend", origin, "main");
		await untilSpareStands(root.path);
		const stand = (await readdir(root.path)).find(isSpareStand)!;
		const before = (await shell(["git", "rev-parse", "HEAD"], join(root.path, stand, "checkout"))).trim();
		const work = join(scratch, "work");
		await shell(["git", "clone", "-q", "-b", "main", origin, work], scratch);
		await writeFile(join(work, "next.md"), "next\n");
		await shell(["git", "add", "."], work);
		await shell(["git", "commit", "-q", "-m", "next"], work, authored);
		await shell(["git", "push", "-q", "origin", "main"], work);
		const long = new Date(Date.now() - 10 * 60 * 1000);
		await utimes(join(root.path, stand, "checkout", ".git", "index"), long, long);
		warmSpare(counted, "tend", origin, "main");
		for (let attempt = 0; attempt < 200 && (await shell(["git", "rev-parse", "HEAD"], join(root.path, stand, "checkout"))).trim() === before; attempt += 1) await Bun.sleep(25);
		expect((await shell(["git", "rev-parse", "HEAD"], join(root.path, stand, "checkout"))).trim()).toBe((await shell(["git", "rev-parse", "HEAD"], work)).trim());
		expect(fetches).toHaveLength(1);
	});
});
